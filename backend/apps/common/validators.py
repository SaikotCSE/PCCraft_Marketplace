"""Reusable field validators.

- ``FileMimeTypeValidator`` -- uses ``python-magic`` to read the actual
  file header, not just the extension. ``allowed_mime`` is a list of
  MIME prefixes (e.g. ``["image/"]`` to allow any image).
- ``BDPhoneValidator`` -- Bangladesh mobile numbers, E.164-friendly.
"""
from __future__ import annotations

import re
import warnings
from math import inf
from pathlib import Path

from django.core.exceptions import ValidationError
from django.utils.deconstruct import deconstructible
from PIL import Image

try:  # python-magic raises at import on systems without libmagic.
    import magic as _magic  # type: ignore
except Exception:  # pragma: no cover -- handled gracefully
    _magic = None


# The upload keeps its extension and the web server picks the Content-Type
# from it, so the name has to be as harmless as the content. SVG is left out
# on purpose: it is an image that can carry scripts.
_SAFE_EXTENSIONS = {
    "pdf": "application/pdf",
    "jpg": "image/jpeg",
    "jpeg": "image/jpeg",
    "png": "image/png",
    "webp": "image/webp",
    "gif": "image/gif",
    "avif": "image/avif",
}


@deconstructible
class FileMimeTypeValidator:
    """Reject files whose real MIME type isn't in the allow-list."""

    code = "invalid_mime_type"
    message = "Uploaded file has a disallowed MIME type."

    def __init__(self, allowed_mime: list[str], max_size_mb: int | None = None) -> None:
        self.allowed_mime = [m.lower() for m in allowed_mime]
        self.max_size_bytes = max_size_mb * 1024 * 1024 if max_size_mb else None

    def _is_allowed(self, mime: str) -> bool:
        return any(mime.startswith(prefix) for prefix in self.allowed_mime)

    def __call__(self, value) -> None:
        if self.max_size_bytes and value.size > self.max_size_bytes:
            raise ValidationError(
                f"File exceeds the {self.max_size_bytes // (1024 * 1024)} MB limit.",
                code="file_too_large",
            )
        extension = Path(value.name or "").suffix.lower().lstrip(".")
        expected = _SAFE_EXTENSIONS.get(extension)
        if expected is None or not self._is_allowed(expected):
            raise ValidationError(self.message, code=self.code)
        if _magic is None:
            # Without libmagic the extension check above is all we have.
            return
        head = value.read(2048)
        value.seek(0)
        detected = _magic.from_buffer(head, mime=True)
        if detected not in _SAFE_EXTENSIONS.values() or not self._is_allowed(detected):
            raise ValidationError(
                f"Detected MIME '{detected}' is not allowed.",
                code=self.code,
            )


_BD_MOBILE = re.compile(r"^(?:\+?880|0)1[3-9]\d{8}$")


@deconstructible
class BDPhoneValidator:
    """Bangladesh mobile number validator.

    Accepts the local 11-digit form (``01XXXXXXXXX``) as well as the
    international 13-digit form with or without a leading ``+``
    (``+8801XXXXXXXXX`` / ``8801XXXXXXXXX``). The ``0`` separator between
    the country code and the subscriber number is mandatory in all cases.
    """

    code = "invalid_phone"
    message = (
        "Enter a valid Bangladesh mobile number "
        "(e.g. 01XXXXXXXXX or +8801XXXXXXXXX)."
    )

    def __call__(self, value: str) -> None:
        if not value or not _BD_MOBILE.match(value):
            raise ValidationError(self.message, code=self.code)


@deconstructible
class ImageValidator(FileMimeTypeValidator):
    """Common image upload validator: <=10 MB, image/* MIME only."""

    # A small file can unfold into gigabytes. Phones take up to 50 megapixels.
    max_megapixels = 60

    def __init__(self, max_size_mb: int = 10) -> None:
        super().__init__(allowed_mime=["image/"], max_size_mb=max_size_mb)

    def __call__(self, value) -> None:
        super().__call__(value)
        try:
            with warnings.catch_warnings():
                warnings.simplefilter("ignore", Image.DecompressionBombWarning)
                width, height = Image.open(value).size  # reads the header only
        except Image.DecompressionBombError:
            width = height = inf
        except (OSError, SyntaxError, ValueError) as exc:
            raise ValidationError("This is not a picture that can be shown.", code=self.code) from exc
        finally:
            value.seek(0)
        if width * height > self.max_megapixels * 1_000_000:
            raise ValidationError(
                f"The picture has more than {self.max_megapixels} megapixels.", code="image_too_large",
            )
