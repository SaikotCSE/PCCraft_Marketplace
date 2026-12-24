from django.contrib.sitemaps.views import index, sitemap
from django.urls import path
from django.views.decorators.cache import cache_page

from apps.seo import views
from apps.seo.sitemaps import SITEMAPS

app_name = "seo"

_hourly = cache_page(60 * 60)

urlpatterns = [
    path("robots.txt", views.robots_txt, name="robots"),
    path(
        "sitemap.xml",
        _hourly(index),
        {"sitemaps": SITEMAPS, "sitemap_url_name": "seo:sitemap"},
        name="sitemap-index",
    ),
    path("sitemap-<section>.xml", _hourly(sitemap), {"sitemaps": SITEMAPS}, name="sitemap"),
    path("share/", views.share_site),
    path("share/products/<slug:slug>", views.share_product, name="product"),
    path("share/picture/<slug:slug>.jpg", views.product_picture, name="product-picture"),
    path("share/vendors/<slug:slug>", views.share_store, name="store"),
    path("share/builds/share/<uuid:token>", views.share_build, name="build"),
    path("share/<path:page>", views.share_site),
]
