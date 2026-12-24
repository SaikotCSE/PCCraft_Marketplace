"""Bring pictures uploaded by earlier versions up to date.

New uploads are shrunk and converted by ``WebImageField`` when they are saved.
This does the same for older files, and makes the thumbnails that product
photos lack. It can be run again at any time.
"""
from __future__ import annotations

from pathlib import PurePath

from django.apps import apps
from django.core.exceptions import ValidationError
from django.core.files.base import File
from django.core.management.base import BaseCommand

from apps.common.images import WebImageField
from apps.orders.models import OrderItem
from apps.products.models import ProductImage


class Command(BaseCommand):
    help = "Shrink and convert the pictures that were uploaded by earlier versions."

    def add_arguments(self, parser):
        parser.add_argument("--dry-run", action="store_true", help="Only count them.")

    def handle(self, *args, dry_run: bool, **options):
        self.converted = self.failed = self.saved_bytes = 0
        for model in apps.get_models():
            fields = [f for f in model._meta.concrete_fields if isinstance(f, WebImageField)]
            for row in model._base_manager.iterator() if fields else ():
                for field in fields:
                    self.convert(row, field.name, dry_run)

        self.stdout.write(self.style.SUCCESS(
            "%s %d pictures, %.1f MB less. %d could not be read."
            % ("Would convert" if dry_run else "Converted", self.converted, self.saved_bytes / 1e6, self.failed)
        ))

    def convert(self, row, field: str, dry_run: bool) -> None:
        file = getattr(row, field)
        old, storage = file.name, file.storage
        if field == "thumbnail" and not old and row.image:
            source = row.image  # a product photo without a thumbnail
        elif old and not old.endswith(".webp"):
            source = file
        else:
            return
        try:
            if dry_run:
                self.converted += 1
                return
            before = source.size if old else 0
            with source.storage.open(source.name) as original:
                file.save(PurePath(source.name).name, File(original), save=False)
        except (OSError, ValidationError) as exc:
            self.failed += 1
            self.stderr.write(f"{source.name}: {exc}")
            return
        row.save(update_fields=[field])
        if old:
            if isinstance(row, ProductImage):
                # Orders remember the picture as it was when they were placed.
                OrderItem.objects.filter(primary_image_url=old).update(primary_image_url=file.name)
            storage.delete(old)
            self.saved_bytes += before - file.size
        self.converted += 1
