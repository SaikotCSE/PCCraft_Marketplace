"""Uploaded pictures and private files."""
from __future__ import annotations

from importlib import import_module
from io import BytesIO, StringIO
from unittest import mock

from django.apps import apps
from django.core.files.base import ContentFile
from django.core.files.storage import storages
from django.core.files.uploadedfile import SimpleUploadedFile
from django.core.management import call_command
from django.utils import timezone
from PIL import Image

from apps.common.storage import private_storage
from apps.common.testing import API, ApiTestCase, pdf, png
from apps.common.validators import ImageValidator
from apps.products.models import ProductImage

MINE = f"{API}/vendor/products/"
ORIENTATION, GPS = 0x0112, 0x8825


def photo(width=3000, height=2000, name="IMG_1.jpg", *, exif=None, mode="RGB", form="JPEG"):
    """A picture that is red at the left edge and blue elsewhere."""
    picture = Image.new(mode, (width, height), "blue")
    picture.paste("red", (0, 0, width // 4, height))
    buffer = BytesIO()
    picture.save(buffer, form, **({"exif": exif} if exif else {}))
    return SimpleUploadedFile(name, buffer.getvalue(), content_type=f"image/{form.lower()}")


class PictureTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.vendor = self.make_vendor()
        self.product = self.make_product(self.vendor)
        self.url = f"{MINE}{self.product.slug}/images/"

    def upload(self, file):
        return self.client_for(self.vendor.user).post(self.url, {"images": [file]}, format="multipart")

    def test_photos_are_shrunk_turned_and_stripped(self):
        exif = Image.Exif()
        exif[ORIENTATION] = 6  # lies on its side: turn it clockwise
        exif.get_ifd(GPS)[1] = "N"
        self.ok(self.upload(photo(exif=exif)), 201)
        image = ProductImage.objects.get()
        self.assertTrue(image.image.name.endswith("/IMG_1.webp"), image.image.name)
        with Image.open(image.image) as stored:
            self.assertEqual((stored.format, stored.size), ("WEBP", (1067, 1600)))
            self.assertFalse(dict(stored.getexif()))
            red, _, blue = stored.convert("RGB").getpixel((500, 10))
            self.assertGreater(red, blue)  # the left edge is on top now
        with Image.open(image.thumbnail) as small:
            self.assertEqual(small.size, (427, 640))

    def test_lists_show_the_thumbnail_and_the_product_page_the_picture(self):
        self.ok(self.upload(photo()), 201)
        image = ProductImage.objects.get()
        card = self.rows(self.anonymous.get(f"{API}/products/"))[0]
        self.assertTrue(card["primary_image"].endswith(image.thumbnail.url))
        shown = self.ok(self.anonymous.get(f"{API}/products/{self.product.slug}/"))["images"][0]
        self.assertTrue(shown["image"].endswith(image.image.url))
        self.assertTrue(shown["thumbnail"].endswith(image.thumbnail.url))

    def test_logos_stay_transparent(self):
        logo = photo(40, 40, "logo.png", mode="RGBA", form="PNG")
        with Image.open(logo) as picture:
            picture.putalpha(0)
            buffer = BytesIO()
            picture.save(buffer, "PNG")
        self.vendor.store_logo.save("logo.png", ContentFile(buffer.getvalue(), "logo.png"))
        with Image.open(self.vendor.store_logo) as stored:
            self.assertEqual((stored.mode, stored.getpixel((5, 5))[3]), ("RGBA", 0))

    def test_broken_and_huge_pictures_are_refused(self):
        whole = photo().read()
        self.fails(self.upload(SimpleUploadedFile("half.jpg", whole[: len(whole) // 2])), 400)
        self.fails(self.upload(SimpleUploadedFile("text.png", b"\x89PNG\r\n\x1a\nnot really")), 400)
        with mock.patch.object(ImageValidator, "max_megapixels", 1):
            error = self.fails(self.upload(photo()), 400, "invalid_image")
        self.assertIn("megapixels", error["message"])
        self.assertFalse(ProductImage.objects.exists())

    def test_older_pictures_can_be_converted(self):
        self.ok(self.upload(photo()), 201)
        image = ProductImage.objects.get()
        storage = image.image.storage
        old = storage.save("products/old/photo.jpg", photo())
        ProductImage.objects.filter(pk=image.pk).update(image=old, thumbnail="")
        item = self.make_delivered_item(self.make_user(), self.product)
        type(item).objects.filter(pk=item.pk).update(primary_image_url=old)

        call_command("optimize_images", dry_run=True, stdout=StringIO())
        self.assertTrue(storage.exists(old))
        call_command("optimize_images", stdout=StringIO())

        image.refresh_from_db()
        item.refresh_from_db()
        self.assertFalse(storage.exists(old))
        self.assertTrue(image.image.name.endswith("photo.webp"))
        self.assertTrue(storage.exists(image.thumbnail.name))
        self.assertEqual(item.primary_image_url, image.image.name)
        out = StringIO()
        call_command("optimize_images", stdout=out)
        self.assertIn("Converted 0 pictures", out.getvalue())


class PrivateFileTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.vendor = self.make_vendor()
        self.vendor.nid_doc.save("nid.pdf", pdf())

    def link(self):
        return self.ok(self.client_for(self.vendor.user).get(f"{API}/auth/profile/"))["nid_doc"]

    def test_a_link_opens_the_document(self):
        reply = self.anonymous.get(self.link())
        self.assertEqual((reply.status_code, reply["Content-Type"]), (200, "application/pdf"))
        self.assertIn("private", reply["Cache-Control"])
        self.assertTrue(b"".join(reply.streaming_content).startswith(b"%PDF"))

    def test_a_link_cannot_be_made_up_and_runs_out(self):
        link = self.link()
        self.assertEqual(self.anonymous.get(link.replace("/files/", "/files/x")).status_code, 404)
        with mock.patch("apps.common.storage.time.time", return_value=4e9):
            self.assertEqual(self.anonymous.get(link).status_code, 404)

    def test_documents_are_not_in_public_media(self):
        name = self.vendor.nid_doc.name
        self.assertTrue(private_storage().exists(name))
        self.assertFalse(storages["default"].exists(name))

    def test_documents_of_earlier_versions_are_moved(self):
        old = storages["default"].save("documents/nid_docs/old.pdf", pdf())
        type(self.vendor).objects.filter(pk=self.vendor.pk).update(nid_doc=old)
        import_module("apps.accounts.migrations.0006_private_documents").move_files(apps, None)
        self.assertFalse(storages["default"].exists(old))
        self.assertTrue(private_storage().exists(old))

    def test_photos_of_a_return_are_private(self):
        customer = self.make_user()
        item = self.make_delivered_item(customer, self.make_product(self.vendor))
        type(item).objects.filter(pk=item.pk).update(delivered_at=timezone.now())
        made = self.ok(self.client_for(customer).post(f"{API}/orders/items/{item.pk}/return/", {
            "reason": "DAMAGED", "description": "It arrived with a cracked corner.", "images": [png()],
        }, format="multipart"), 201)
        link = made["evidence"][0]["image_url"]
        self.assertIn("/api/v1/common/files/", link)
        self.assertEqual(self.anonymous.get(link)["Content-Type"], "image/webp")
