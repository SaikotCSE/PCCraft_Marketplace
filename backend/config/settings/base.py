"""
Base Django settings shared by every deployment environment.

Environment-specific overrides live in ``development.py`` and
``production.py``. Keep this file declarative and side-effect free -- it
should be safe to import from management commands and Celery workers.
"""
from datetime import timedelta
from pathlib import Path

from celery.schedules import crontab
from decouple import Csv, config
from django.utils.csp import CSP

# ─────────────────────────────────────────────────────────────────
# Paths
# ─────────────────────────────────────────────────────────────────
BASE_DIR = Path(__file__).resolve().parent.parent.parent

# ─────────────────────────────────────────────────────────────────
# Security
# ─────────────────────────────────────────────────────────────────
SECRET_KEY = config(
    "DJANGO_SECRET_KEY",
    default="dev-insecure-secret-key-change-me-in-production",
)
DEBUG = config("DJANGO_DEBUG", default=False, cast=bool)
ALLOWED_HOSTS = config("DJANGO_ALLOWED_HOSTS", default="localhost,127.0.0.1", cast=Csv())
# The website has pages under /admin itself. Where both share a host, Django's
# own admin needs another place.
DJANGO_ADMIN_PATH = config("DJANGO_ADMIN_PATH", default="admin/")

# What the pages that Django draws itself may load: its admin and the API
# docs. The website has a policy of its own, see deploy/Caddyfile.
SECURE_CSP = {
    "default-src": [CSP.SELF],
    "img-src": [CSP.SELF, "data:", "https:"],
    "style-src": [CSP.SELF, CSP.UNSAFE_INLINE],
    "worker-src": [CSP.SELF, "blob:"],
    "object-src": [CSP.NONE],
    "base-uri": [CSP.SELF],
    "form-action": [CSP.SELF],
    "frame-ancestors": [CSP.NONE],
}

# ─────────────────────────────────────────────────────────────────
# Apps & middleware
# ─────────────────────────────────────────────────────────────────
DJANGO_APPS = [
    "django.contrib.admin",
    "django.contrib.auth",
    "django.contrib.contenttypes",
    "django.contrib.sessions",
    "django.contrib.sitemaps",
    "django.contrib.messages",
    "django.contrib.staticfiles",
    "django.contrib.postgres",  # full-text search (Postgres-only; safe in dev too)
]

THIRD_PARTY_APPS = [
    "rest_framework",
    "rest_framework_simplejwt",
    "rest_framework_simplejwt.token_blacklist",
    "corsheaders",
    "django_filters",
    "drf_spectacular",
    "drf_spectacular_sidecar",
    "storages",
]

LOCAL_APPS = [
    "apps.common.apps.CommonConfig",
    "apps.accounts.apps.AccountsConfig",
    "apps.categories.apps.CategoriesConfig",
    "apps.brands.apps.BrandsConfig",
    "apps.products.apps.ProductsConfig",
    "apps.cart.apps.CartConfig",
    "apps.wishlist.apps.WishlistConfig",
    "apps.orders.apps.OrdersConfig",
    "apps.reviews.apps.ReviewsConfig",
    "apps.recommendations.apps.RecommendationsConfig",
    "apps.compatibility.apps.CompatibilityConfig",
    "apps.dashboard.apps.DashboardConfig",
]

INSTALLED_APPS = DJANGO_APPS + THIRD_PARTY_APPS + LOCAL_APPS

MIDDLEWARE = [
    "corsheaders.middleware.CorsMiddleware",
    "django.middleware.security.SecurityMiddleware",
    "django.contrib.sessions.middleware.SessionMiddleware",
    "django.middleware.common.CommonMiddleware",
    "django.middleware.csrf.CsrfViewMiddleware",
    "django.contrib.auth.middleware.AuthenticationMiddleware",
    "django.contrib.messages.middleware.MessageMiddleware",
    "django.middleware.clickjacking.XFrameOptionsMiddleware",
    "django.middleware.csp.ContentSecurityPolicyMiddleware",
    "apps.common.security.SecurityHeadersMiddleware",
]

ROOT_URLCONF = "config.urls"

TEMPLATES = [
    {
        "BACKEND": "django.template.backends.django.DjangoTemplates",
        "DIRS": [BASE_DIR / "templates"],
        "APP_DIRS": True,
        "OPTIONS": {
            "context_processors": [
                "django.template.context_processors.request",
                "django.contrib.auth.context_processors.auth",
                "django.contrib.messages.context_processors.messages",
            ],
        },
    },
]

WSGI_APPLICATION = "config.wsgi.application"
ASGI_APPLICATION = "config.asgi.application"

# ─────────────────────────────────────────────────────────────────
# Database -- PostgreSQL 18+ is the only supported engine.
# ─────────────────────────────────────────────────────────────────
DATABASES = {
    "default": {
        "ENGINE": "django.db.backends.postgresql",
        "NAME": config("DB_NAME", default="pccraft"),
        "USER": config("DB_USER", default="pccraft"),
        "PASSWORD": config("DB_PASSWORD", default="pccraft"),
        "HOST": config("DB_HOST", default="127.0.0.1"),
        "PORT": config("DB_PORT", default="5432"),
        "CONN_MAX_AGE": 60,
        # Notice when the database was restarted, instead of failing once.
        "CONN_HEALTH_CHECKS": True,
        "OPTIONS": {
            "connect_timeout": 5,
        },
    }
}

DEFAULT_AUTO_FIELD = "django.db.models.BigAutoField"

# ─────────────────────────────────────────────────────────────────
# Custom user model (MUST be set before any migration runs)
# ─────────────────────────────────────────────────────────────────
AUTH_USER_MODEL = "accounts.CustomUser"

# ─────────────────────────────────────────────────────────────────
# Password validation
# ─────────────────────────────────────────────────────────────────
AUTH_PASSWORD_VALIDATORS = [
    {"NAME": "django.contrib.auth.password_validation.UserAttributeSimilarityValidator"},
    {"NAME": "django.contrib.auth.password_validation.MinimumLengthValidator",
     "OPTIONS": {"min_length": 8}},
    {"NAME": "django.contrib.auth.password_validation.CommonPasswordValidator"},
    {"NAME": "django.contrib.auth.password_validation.NumericPasswordValidator"},
]

# ─────────────────────────────────────────────────────────────────
# Internationalisation
# ─────────────────────────────────────────────────────────────────
LANGUAGE_CODE = "en-us"
TIME_ZONE = "Asia/Dhaka"
USE_I18N = True
USE_TZ = True

# ─────────────────────────────────────────────────────────────────
# Static & media
# ─────────────────────────────────────────────────────────────────
STATIC_URL = "/static/"
STATIC_ROOT = BASE_DIR / "staticfiles"

MEDIA_URL = "/media/"
MEDIA_ROOT = BASE_DIR / "media"

# Uploaded media is exposed by the dev server through ``config/urls.py``.

# Identity documents and photos of returns. No web server may serve this
# folder, see apps/common/storage.py.
PRIVATE_MEDIA_ROOT = BASE_DIR / "private"

STORAGES = {
    "default": {"BACKEND": "django.core.files.storage.FileSystemStorage"},
    "private": {"BACKEND": "apps.common.storage.PrivateFileStorage"},
    "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
}

# ─────────────────────────────────────────────────────────────────
# DRF, JWT, OpenAPI
# ─────────────────────────────────────────────────────────────────
REST_FRAMEWORK = {
    "DEFAULT_AUTHENTICATION_CLASSES": (
        "rest_framework_simplejwt.authentication.JWTAuthentication",
    ),
    "DEFAULT_PERMISSION_CLASSES": (
        "rest_framework.permissions.IsAuthenticated",
    ),
    "DEFAULT_PAGINATION_CLASS": "apps.common.pagination.StandardResultsPagination",
    "DEFAULT_FILTER_BACKENDS": (
        "django_filters.rest_framework.DjangoFilterBackend",
        "rest_framework.filters.OrderingFilter",
        "rest_framework.filters.SearchFilter",
    ),
    "DEFAULT_RENDERER_CLASSES": (
        "rest_framework.renderers.JSONRenderer",
    ),
    "DEFAULT_PARSER_CLASSES": (
        "rest_framework.parsers.JSONParser",
        "rest_framework.parsers.MultiPartParser",
        "rest_framework.parsers.FormParser",
    ),
    "EXCEPTION_HANDLER": "apps.common.exceptions.api_exception_handler",
    "DEFAULT_THROTTLE_CLASSES": [
        "rest_framework.throttling.AnonRateThrottle",
        "rest_framework.throttling.UserRateThrottle",
    ],
    "DEFAULT_THROTTLE_RATES": {
        # One page view is about ten requests, and mobile carriers put many
        # shoppers behind one address. Counted per minute, so whoever does
        # reach the limit is back within a minute rather than an hour.
        "anon": "300/min",
        "user": "600/min",
        # Spec Module 12 overrides: auth endpoints get tighter limits
        # via ``LoginRateThrottle`` and ``RegisterRateThrottle``.
        "login": "30/hour",
        "register": "10/hour",
        "otp_send": "5/hour",
        "otp_verify": "10/hour",
        "password_reset": "5/hour",
    },
    # Number of trusted reverse proxies in front of the app. With 0 the
    # ``X-Forwarded-For`` header is ignored, so a client cannot dodge the
    # throttles by inventing addresses. Set it to 1 behind a single proxy.
    "NUM_PROXIES": config("NUM_PROXIES", default=0, cast=int),
    "DEFAULT_SCHEMA_CLASS": "apps.common.schema.EnvelopeAutoSchema",
    "TEST_REQUEST_DEFAULT_FORMAT": "json",
}

SIMPLE_JWT = {
    "ACCESS_TOKEN_LIFETIME": timedelta(minutes=15),
    "REFRESH_TOKEN_LIFETIME": timedelta(days=7),
    "ROTATE_REFRESH_TOKENS": True,
    "BLACKLIST_AFTER_ROTATION": True,
    "ALGORITHM": "HS256",
    "AUTH_HEADER_TYPES": ("Bearer",),
    "USER_ID_FIELD": "id",
    "USER_ID_CLAIM": "user_id",
}
# Browsers keep the refresh token in a cookie, see apps/accounts/session_cookie.py.
# "None" is only for a site and an API under different domains, over HTTPS.
REFRESH_COOKIE_SAMESITE = config("REFRESH_COOKIE_SAMESITE", default="Strict")

SPECTACULAR_SETTINGS = {
    "TITLE": "PCCraft Marketplace API",
    "DESCRIPTION": (
        "REST API for the PCCraft Marketplace platform -- multi-vendor "
        "PC components e-commerce with recommendations and a data-driven "
        "compatibility engine."
    ),
    "VERSION": "1.0.0",
    "SERVE_INCLUDE_SCHEMA": False,
    "COMPONENT_SPLIT_REQUEST": True,
    "SCHEMA_PATH_PREFIX": "/api/v1",
    # Assets ship with drf-spectacular-sidecar, so the docs work offline.
    "SWAGGER_UI_DIST": "SIDECAR",
    "SWAGGER_UI_FAVICON_HREF": "SIDECAR",
    "REDOC_DIST": "SIDECAR",
}

# ─────────────────────────────────────────────────────────────────
# CORS
# ─────────────────────────────────────────────────────────────────
CORS_ALLOWED_ORIGINS = config(
    "CORS_ALLOWED_ORIGINS",
    default="http://localhost:5173,http://127.0.0.1:5173",
    cast=Csv(),
)
CORS_ALLOW_CREDENTIALS = True

# ─────────────────────────────────────────────────────────────────
# Celery + Redis
# ─────────────────────────────────────────────────────────────────
REDIS_URL = config("REDIS_URL", default="redis://127.0.0.1:6379/0")

CELERY_BROKER_URL = REDIS_URL
CELERY_RESULT_BACKEND = REDIS_URL
# The soft limit has to be the lower one: it raises inside the task so it
# can clean up before the hard limit kills the worker process.
CELERY_TASK_SOFT_TIME_LIMIT = 4 * 60
CELERY_TASK_TIME_LIMIT = 5 * 60
# Run tasks in-process instead of queueing them. Development turns this on
# so the app works without a Redis server or a Celery worker.
CELERY_TASK_ALWAYS_EAGER = config("CELERY_TASK_ALWAYS_EAGER", default=False, cast=bool)
CELERY_ACCEPT_CONTENT = ["json"]
CELERY_TASK_SERIALIZER = "json"
CELERY_RESULT_SERIALIZER = "json"
CELERY_TIMEZONE = TIME_ZONE

# Celery beat schedule -- Module 7 (recommendations).
CELERY_BEAT_SCHEDULE = {
    "warm-trending-cache": {
        "task": "apps.recommendations.warm_trending_cache",
        # Every 15 minutes, per spec §7.4.
        "schedule": 15 * 60,
    },
    "warm-co-occurrence-cache": {
        "task": "apps.recommendations.warm_co_occurrence_cache",
        # Every 30 minutes -- co-occurrence is cheaper than personalized
        # but still the second-most expensive feed.
        "schedule": 30 * 60,
    },
    "warm-all-personalized": {
        "task": "apps.recommendations.warm_all_personalized",
        # Nightly at 03:00 (CELERY_TIMEZONE) for the 100 most recent buyers.
        "schedule": crontab(hour=3, minute=0),
    },
    "purge-stale-product-views": {
        "task": "apps.recommendations.purge_stale_product_views",
        # Nightly at 04:00 (CELERY_TIMEZONE), keep 90 days.
        "schedule": crontab(hour=4, minute=0),
    },
    # Phase A of the redesigned order/payment flow -- auto-cancel stale
    # online orders stuck in PENDING_PAYMENT. Runs every minute so the
    # buyer isn't surprised by a sudden "out of stock" if they come
    # back hours later. COD orders are excluded by the task itself.
    "auto-cancel-stale-pending-payments": {
        "task": "apps.orders.tasks.auto_cancel_stale_pending_payments",
        "schedule": 60.0,
    },
    "send-stock-alerts": {
        "task": "apps.products.tasks.send_stock_alerts",
        "schedule": 5 * 60,
    },
}

# ─────────────────────────────────────────────────────────────────
# Cache -- shared by the web processes and the Celery workers
# ─────────────────────────────────────────────────────────────────
# The workers warm the recommendation caches the web processes read, so a
# per-process cache is not enough. The backend treats an unreachable Redis
# as a cache miss, which keeps the site up during an outage.
CACHES = {
    "default": {
        "BACKEND": "apps.common.cache.ResilientRedisCache",
        "LOCATION": config("CACHE_URL", default=REDIS_URL),
        "KEY_PREFIX": "pccraft",
        "OPTIONS": {"socket_connect_timeout": 1, "socket_timeout": 2},
    }
}

# ─────────────────────────────────────────────────────────────────
# Email
# ─────────────────────────────────────────────────────────────────
# Credentials come from the environment only -- never put a default here,
# this file is committed. Development prints mail to the console unless
# EMAIL_HOST_USER is set (see development.py).
EMAIL_BACKEND = config(
    "EMAIL_BACKEND",
    default="django.core.mail.backends.smtp.EmailBackend",
)
EMAIL_HOST = config("EMAIL_HOST", default="localhost")
EMAIL_PORT = config("EMAIL_PORT", default=587, cast=int)
EMAIL_HOST_USER = config("EMAIL_HOST_USER", default="")
EMAIL_HOST_PASSWORD = config("EMAIL_HOST_PASSWORD", default="")
EMAIL_TIMEOUT = 15
# 465 uses implicit TLS, 587 upgrades with STARTTLS, anything else is plain.
EMAIL_USE_SSL = EMAIL_PORT == 465
EMAIL_USE_TLS = EMAIL_PORT == 587
DEFAULT_FROM_EMAIL = config("EMAIL_FROM", default="PCCraft <no-reply@pccraft.local>")

# Public address of the React app. Used for links inside emails.
FRONTEND_URL = config("FRONTEND_URL", default="http://localhost:5173").rstrip("/")

# ─────────────────────────────────────────────────────────────────
# Logging
# ─────────────────────────────────────────────────────────────────
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "formatters": {
        "verbose": {
            "format": "[{asctime}] {levelname} {name} {process:d} {thread:d} -- {message}",
            "style": "{",
        },
    },
    "handlers": {
        "console": {
            "class": "logging.StreamHandler",
            "formatter": "verbose",
        },
    },
    "root": {
        "handlers": ["console"],
        "level": config("LOG_LEVEL", default="INFO"),
    },
    "loggers": {
        "django.db.backends": {"level": "WARNING"},
        "django.request": {"level": "WARNING"},
        "apps": {"level": "INFO", "propagate": True},
    },
}
