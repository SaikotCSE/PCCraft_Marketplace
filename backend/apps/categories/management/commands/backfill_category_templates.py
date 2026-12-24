"""Add the spec fields of the seed catalog that a category doesn't have yet.

Fields that exist stay as they are, whatever was changed about them, so this
is safe to re-run. Categories that nobody has put in an order get the usual
one, with the main parts first instead of the alphabet. It also folds in the plural categories (``cpus``, ...) that
older versions of ``seed_catalog`` created beside the real ones.
"""
from __future__ import annotations

from django.core.management.base import BaseCommand
from django.db import transaction

from apps.categories.management.commands.seed_catalog import (
    CATEGORY_TREE,
    merge_legacy_categories,
)
from apps.categories.models import Category


class Command(BaseCommand):
    help = "Add missing spec fields to the categories from the seed catalog."

    @transaction.atomic
    def handle(self, *args, **options) -> None:
        merge_legacy_categories(self.stdout.write)
        added = 0
        for entry in CATEGORY_TREE:
            category = Category.objects.filter(slug=entry["slug"]).first()
            if category is None:
                self.stdout.write(self.style.WARNING("No category %s" % entry["slug"]))
                continue
            template = category.spec_template or []
            known = {field["key"] for field in template}
            missing = [field for field in entry["spec_template"] if field["key"] not in known]
            if missing:
                category.spec_template = template + missing
                category.save(update_fields=["spec_template", "updated_at"])
                added += len(missing)
        self.stdout.write(self.style.SUCCESS("Added %d spec field(s)." % added))

        if not Category.objects.exclude(display_order=0).exists():
            positions = {entry["slug"]: i for i, entry in enumerate(CATEGORY_TREE)}
            for category in Category.objects.filter(slug__in=positions):
                category.display_order = positions[category.slug]
                category.save(update_fields=["display_order", "updated_at"])
            self.stdout.write(self.style.SUCCESS("Put the categories in order."))
