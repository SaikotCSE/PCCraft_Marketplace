"""
Development settings.

- DEBUG on; Django serves uploaded media itself.
- Works without Redis or a Celery worker: tasks run in-process.
- Emails (including OTP codes) are printed to the runserver console unless
  SMTP credentials are configured in ``backend/.env``.
"""
from .base import *  # noqa: F401,F403
from .base import EMAIL_HOST_USER, config

DEBUG = True

# Set CELERY_TASK_ALWAYS_EAGER=False in backend/.env to use a real worker.
CELERY_TASK_ALWAYS_EAGER = config("CELERY_TASK_ALWAYS_EAGER", default=True, cast=bool)

EMAIL_BACKEND = config(
    "EMAIL_BACKEND",
    default=(
        "django.core.mail.backends.smtp.EmailBackend"
        if EMAIL_HOST_USER
        else "django.core.mail.backends.console.EmailBackend"
    ),
)
