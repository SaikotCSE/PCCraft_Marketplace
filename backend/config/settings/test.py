"""Test-only settings.

Used via the ``DJANGO_SETTINGS_MODULE=config.settings.test`` env var.
Switches:

* Database → in-memory SQLite, or with ``TEST_ON_POSTGRES=1`` the PostgreSQL
  server from the usual ``DB_*`` settings, in a database of its own.
* Email backend → ``locmem`` so password-reset / OTP flows don't hit SMTP.
* Celery → eager, so no broker is needed.
* Throttling → disabled so rate limits don't interfere with parallel tests.
"""
from .base import *  # noqa: F401,F403
from .base import REST_FRAMEWORK, config

if not config("TEST_ON_POSTGRES", default=False, cast=bool):
    DATABASES = {
        "default": {
            "ENGINE": "django.db.backends.sqlite3",
            "NAME": ":memory:",
        }
    }

REST_FRAMEWORK = {
    **REST_FRAMEWORK,
    "DEFAULT_THROTTLE_CLASSES": [],
    # ``None`` disables a scope; the per-view throttles still look theirs up.
    "DEFAULT_THROTTLE_RATES": dict.fromkeys(REST_FRAMEWORK["DEFAULT_THROTTLE_RATES"]),
}

EMAIL_BACKEND = "django.core.mail.backends.locmem.EmailBackend"
CELERY_TASK_ALWAYS_EAGER = True
# The default hasher is slow on purpose; tests create many users.
PASSWORD_HASHERS = ["django.contrib.auth.hashers.MD5PasswordHasher"]

# Cache for things like throttling / permissions that touch cache.
CACHES = {
    "default": {
        "BACKEND": "django.core.cache.backends.locmem.LocMemCache",
        "LOCATION": "test",
    }
}

# Quieter logging during the test run.
LOGGING = {
    "version": 1,
    "disable_existing_loggers": False,
    "handlers": {"null": {"class": "logging.NullHandler"}},
    "root": {"handlers": ["null"], "level": "WARNING"},
}
