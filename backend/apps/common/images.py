"""Pictures for web pages.

People upload what their phone or camera gives them: several megabytes, lying
on its side, with the place it was taken written inside.
"""
from __future__ import annotations

from io import BytesIO
from pathlib import PurePath

from django.core.exceptions import ValidationError
from django.core.files.base import ContentFile
from django.db import models
from django.db.models.fields.files import ImageFieldFile
from PIL import Image, ImageOps

QUALITY = 82


def web_image(file, max_side: int) -> ContentFile:
    """The picture as WebP, upright and at most ``max_side`` pixels a side.

    Only the picture and its colour profile are kept.
    """
    out = BytesIO()
    file.seek(0)
    try:
        with Image.open(file) as source:
            # Without this a photo is decoded in full, just to be shrunk.
            source.draft(None, (max_side * 2, max_side * 2))
            picture = ImageOps.exif_transpose(source)
            profile = source.info.get("icc_profile") if source.mode in ("RGB", "RGBA", "P") else None
            if picture.mode not in ("RGB", "RGBA"):
                picture = picture.convert("RGBA" if picture.has_transparency_data else "RGB")
            picture.thumbnail((max_side, max_side), Image.Resampling.LANCZOS)
            picture.save(out, "WEBP", quality=QUALITY, icc_profile=profile or b"")
    except (OSError, ValueError, SyntaxError) as exc:
        raise ValidationError(
            "This picture can't be read. Try to save it again as JPG or PNG.", code="invalid_image",
        ) from exc
    return ContentFile(out.getvalue(), PurePath(file.name or "picture").stem + ".webp")


class WebImageFieldFile(ImageFieldFile):
    def save(self, name, content, save=True):
        picture = web_image(content, self.field.max_side)
        super().save(PurePath(name).stem + ".webp", picture, save)


class WebImageField(models.ImageField):
    """An image field that stores what :func:`web_image` makes of an upload."""

    attr_class = WebImageFieldFile

    def __init__(self, *args, max_side: int = 1600, **kwargs) -> None:
        self.max_side = max_side
        super().__init__(*args, **kwargs)

    def deconstruct(self):
        # The database can't tell the difference, so migrations needn't either.
        name, _, args, kwargs = super().deconstruct()
        return name, "django.db.models.ImageField", args, kwargs
