"""robots.txt, and the cards that link previews show.

The shop is drawn in the browser. Google runs its JavaScript; the previews of
Facebook, WhatsApp and most others don't, so for them every page would look
the same. The web server sends those programs to ``/share/<page>`` instead
(see ``deploy/Caddyfile``): the same page as a few lines of plain HTML.
"""
from __future__ import annotations

from io import BytesIO

from django.conf import settings
from django.http import Http404, HttpRequest, HttpResponse
from django.shortcuts import get_object_or_404, render
from django.urls import reverse
from django.utils.text import Truncator
from PIL import Image, ImageOps

from apps.accounts.models import VendorProfile
from apps.compatibility.models import PCBuild
from apps.products.models import Product

SITE = "PCCraft Marketplace"
ABOUT = (
    "PC components, laptops and accessories from verified vendors in Bangladesh. "
    "Build your PC and check that the parts fit together."
)
PICTURE_SIZE = (1200, 630)

# Pages that belong to one person, and lists that never end.
PRIVATE_PAGES = (
    "/admin", "/builds$", "/cart", "/checkout", "/compare", "/login", "/orders", "/profile",
    "/register", "/returns", "/search", "/vendor/", "/vendor$", "/wishlist",
)


def robots_txt(request: HttpRequest) -> HttpResponse:
    lines = ["User-agent: *", *(f"Disallow: {page}" for page in PRIVATE_PAGES)]
    lines += ["", f"Sitemap: {settings.FRONTEND_URL}/sitemap.xml", ""]
    return HttpResponse("\n".join(lines), content_type="text/plain; charset=utf-8")


def _card(request: HttpRequest, page: str, *, title: str, text: str, **more) -> HttpResponse:
    return render(request, "seo/share.html", {
        "site": SITE,
        "title": title,
        "text": Truncator(" ".join(text.split())).chars(200),
        "url": settings.FRONTEND_URL + page,
        "picture": f"{settings.FRONTEND_URL}/share.png",
        **more,
    })


def share_site(request: HttpRequest, page: str = "") -> HttpResponse:
    """Any page without a card of its own."""
    return _card(request, f"/{page}", title=SITE, text=ABOUT)


def share_product(request: HttpRequest, slug: str) -> HttpResponse:
    product = get_object_or_404(
        Product.objects.public().select_related("brand", "vendor").prefetch_related("images"),
        slug=slug,
    )
    picture = {}
    if product.primary_image_file:
        path = reverse("seo:product-picture", args=[slug])
        picture = {"picture": settings.FRONTEND_URL + path}
    stock = "In stock" if product.is_in_stock else "Out of stock"
    facts = f"৳{product.effective_price:,.0f} · {stock} · Sold by {product.vendor.store_name}"
    return _card(
        request,
        f"/products/{slug}",
        title=product.name,
        text=f"{facts}. {product.short_description}",
        price=product.effective_price,
        **picture,
    )


def share_store(request: HttpRequest, slug: str) -> HttpResponse:
    store = get_object_or_404(VendorProfile.public(), store_slug=slug)
    return _card(
        request,
        f"/vendors/{slug}",
        title=f"{store.store_name} on {SITE}",
        text=store.store_description or f"See what {store.store_name} sells on {SITE}.",
    )


def share_build(request: HttpRequest, token) -> HttpResponse:
    build = get_object_or_404(PCBuild.objects.filter(is_public=True), share_token=token)
    parts = [item.product.name for item in build.items.select_related("product")]
    return _card(
        request,
        f"/builds/share/{token}",
        title=f"{build.name} · PC build",
        text=", ".join(parts) or "A PC build that is still empty.",
    )


def product_picture(request: HttpRequest, slug: str) -> HttpResponse:
    """The product's photo in the shape and format that every preview takes."""
    product = get_object_or_404(Product.objects.public().prefetch_related("images"), slug=slug)
    file = product.primary_image_file
    if file is None or not file.storage.exists(file.name):
        raise Http404
    with file.open("rb") as source, Image.open(source) as photo:
        photo = photo.convert("RGBA")
        backdrop = Image.new("RGBA", photo.size, "white")
        picture = ImageOps.pad(
            Image.alpha_composite(backdrop, photo).convert("RGB"), PICTURE_SIZE, color="white",
        )
    out = BytesIO()
    picture.save(out, "JPEG", quality=85)
    return HttpResponse(
        out.getvalue(), content_type="image/jpeg", headers={"Cache-Control": "public, max-age=86400"},
    )
