"""
Production settings.

- DEBUG off, secure cookies, HSTS, uploads on S3 when it is configured.
- Email via the configured SMTP relay (see ``.env.example``).
"""
from django.core.exceptions import ImproperlyConfigured

from .base import *  # noqa: F401,F403
from .base import SECRET_KEY, config

DEBUG = False

# Anyone who knows the key can forge login tokens, so refuse to start with a
# value that is published in this repository.
if SECRET_KEY in {
    "dev-insecure-secret-key-change-me-in-production",
    "replace-with-a-long-random-secret",
}:
    raise ImproperlyConfigured(
        "Set DJANGO_SECRET_KEY to a long random value before running in production."
    )

# ─────────────────────────────────────────────────────────────────
# Security hardening
# ─────────────────────────────────────────────────────────────────
SECURE_CONTENT_TYPE_NOSNIFF = True
SECURE_SSL_REDIRECT = config("SECURE_SSL_REDIRECT", default=True, cast=bool)
SECURE_HSTS_SECONDS = 60 * 60 * 24 * 30  # 30 days
SECURE_HSTS_INCLUDE_SUBDOMAINS = True
SECURE_HSTS_PRELOAD = True
SESSION_COOKIE_SECURE = True
CSRF_COOKIE_SECURE = True
# The proxy in front of the app must set (and overwrite) this header.
SECURE_PROXY_SSL_HEADER = ("HTTP_X_FORWARDED_PROTO", "https")

# ─────────────────────────────────────────────────────────────────
# Storage -- S3-compatible backend when AWS_* keys are configured
# ─────────────────────────────────────────────────────────────────
AWS_ACCESS_KEY_ID = config("AWS_ACCESS_KEY_ID", default="")
AWS_STORAGE_BUCKET_NAME = config("AWS_STORAGE_BUCKET_NAME", default="")

if AWS_ACCESS_KEY_ID and AWS_STORAGE_BUCKET_NAME:
    AWS_SECRET_ACCESS_KEY = config("AWS_SECRET_ACCESS_KEY")
    AWS_S3_REGION_NAME = config("AWS_S3_REGION_NAME", default="ap-southeast-1")
    AWS_S3_ENDPOINT_URL = config("AWS_S3_ENDPOINT_URL", default="") or None  # MinIO etc.
    AWS_DEFAULT_ACL = None
    AWS_S3_OBJECT_PARAMETERS = {"CacheControl": "max-age=86400"}
    AWS_QUERYSTRING_AUTH = True  # links are signed and work for an hour

    # A public address for product photos and other media, such as a CDN in
    # front of the bucket. It must not serve ``documents/`` or ``returns/``.
    MEDIA_DOMAIN = config("AWS_MEDIA_DOMAIN", default="")

    STORAGES = {
        "default": {
            "BACKEND": "storages.backends.s3boto3.S3Boto3Storage",
            "OPTIONS": (
                {"custom_domain": MEDIA_DOMAIN, "querystring_auth": False} if MEDIA_DOMAIN else {}
            ),
        },
        "private": {
            "BACKEND": "storages.backends.s3boto3.S3Boto3Storage",
        },
        # Styles and scripts stay on the server: in the bucket they could only
        # be read if all of it were public.
        "staticfiles": {
            "BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage",
        },
    }
