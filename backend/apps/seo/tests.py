from __future__ import annotations

from io import BytesIO
from xml.etree import ElementTree

from django.core.files.base import ContentFile
from django.test import override_settings
from PIL import Image

from apps.common.testing import ApiTestCase, png
from apps.compatibility.models import PCBuild, PCBuildItem
from apps.products.models import ProductImage, ProductStatus

SHOP = "https://shop.example"


@override_settings(FRONTEND_URL=SHOP)
class SearchEngineTests(ApiTestCase):
    def addresses(self, path):
        reply = self.client.get(path)
        self.assertEqual(reply.status_code, 200)
        tree = ElementTree.fromstring(reply.content)
        return [node.text for node in tree.iter("{http://www.sitemaps.org/schemas/sitemap/0.9}loc")]

    def test_the_sitemap_lists_what_everybody_may_see(self):
        product = self.make_product()
        hidden = self.make_product(status=ProductStatus.DRAFT)
        listed = self.addresses("/sitemap-products.xml")
        self.assertEqual(listed, [f"{SHOP}/products/{product.slug}"])
        self.assertNotIn(hidden.slug, str(listed))
        stores = self.addresses("/sitemap-stores.xml")
        self.assertIn(f"{SHOP}/vendors/{product.vendor.store_slug}", stores)
        self.assertEqual(self.addresses("/sitemap-categories.xml"), [f"{SHOP}/products?category=gpu"])
        self.assertIn(f"{SHOP}/", self.addresses("/sitemap-pages.xml"))
        self.assertEqual(len(self.addresses("/sitemap.xml")), 4)

    def test_robots_are_told_where_not_to_go(self):
        lines = self.client.get("/robots.txt").content.decode().splitlines()
        self.assertIn("Disallow: /checkout", lines)
        self.assertIn(f"Sitemap: {SHOP}/sitemap.xml", lines)


@override_settings(FRONTEND_URL=SHOP)
class PreviewTests(ApiTestCase):
    def test_a_product(self):
        product = self.make_product(name='Card "8 GB" <new>', price=45000, short_description="Fast.")
        page = self.client.get(f"/share/products/{product.slug}").content.decode()
        self.assertIn('content="Card &quot;8 GB&quot; &lt;new&gt;"', page)
        self.assertIn("৳45,000 · In stock", page)
        self.assertIn('content="45000.00"', page)
        self.assertIn(f'href="{SHOP}/products/{product.slug}"', page)
        self.assertIn(f"{SHOP}/share.png", page)  # it has no photo

    def test_its_photo_fits_the_card(self):
        product = self.make_product()
        address = f"/share/picture/{product.slug}.jpg"
        self.assertEqual(self.client.get(address).status_code, 404)
        ProductImage.objects.create(product=product, image=png(), is_primary=True)
        self.assertIn(SHOP + address, self.client.get(f"/share/products/{product.slug}").content.decode())
        reply = self.client.get(address)
        self.assertEqual(reply["Content-Type"], "image/jpeg")
        with Image.open(BytesIO(reply.content)) as picture:
            self.assertEqual(picture.size, (1200, 630))

    def test_a_transparent_photo_gets_a_white_background(self):
        product = self.make_product()
        buffer = BytesIO()
        Image.new("RGBA", (30, 30), (0, 0, 0, 0)).save(buffer, "PNG")
        ProductImage.objects.create(
            product=product, image=ContentFile(buffer.getvalue(), "clear.png"), is_primary=True,
        )
        reply = self.client.get(f"/share/picture/{product.slug}.jpg")
        with Image.open(BytesIO(reply.content)) as picture:
            self.assertGreater(min(picture.getpixel((600, 315))), 250)

    def test_hidden_products_and_private_builds_have_none(self):
        hidden = self.make_product(status=ProductStatus.PAUSED)
        self.assertEqual(self.client.get(f"/share/products/{hidden.slug}").status_code, 404)
        build = PCBuild.objects.create(user=self.make_user(), name="Secret")
        self.assertEqual(self.client.get(f"/share/builds/share/{build.share_token}").status_code, 404)

    def test_a_shared_build_names_its_parts(self):
        cpu = self.make_product(category="cpu", name="Ryzen 7")
        build = PCBuild.objects.create(user=self.make_user(), name="My rig", is_public=True)
        PCBuildItem.objects.create(build=build, slot="CPU", product=cpu)
        page = self.client.get(f"/share/builds/share/{build.share_token}").content.decode()
        self.assertIn("My rig · PC build", page)
        self.assertIn("Ryzen 7", page)

    def test_stores_and_every_other_page(self):
        store = self.make_vendor(store_description="Parts from Dhaka.")
        self.assertContains(self.client.get(f"/share/vendors/{store.store_slug}"), "Parts from Dhaka.")
        for page in ("", "pc-builder", "a/b"):
            self.assertContains(self.client.get(f"/share/{page}"), f'href="{SHOP}/{page}"')
