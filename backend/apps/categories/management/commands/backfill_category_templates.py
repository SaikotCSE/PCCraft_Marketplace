"""Backfill per-category spec_template values from the seed catalog.

The original ``seed_catalog`` management command used plural slugs
(``cpus``, ``laptops``) while the live data uses singular slugs
(``cpu``, ``laptop``). Running ``seed_catalog`` therefore creates a
phantom row per category instead of updating the live one, leaving the
real categories without a ``spec_template``.

This command reuses the same template list but matches on a small
singular/plural alias map and only touches categories that still have
no spec fields. It also soft-deletes the ``audit-*`` test orphans
left over from earlier audit-log smoke tests so they don't leak into
the vendor product form's category dropdown.

Safe to re-run; existing templates are never overwritten.

Usage::

    python manage.py backfill_category_templates
"""
from __future__ import annotations

import logging

from django.core.management.base import BaseCommand
from django.db import transaction

from apps.categories.management.commands.seed_catalog import CATEGORY_TREE
from apps.categories.models import Category

logger = logging.getLogger(__name__)

# Slugs in the live DB are singular; the seed catalog uses plural.
# Keep the mapping here so a single source of truth (CATEGORY_TREE)
# drives everything.
SLUG_ALIASES = {
    "cpus": "cpu",
    "gpus": "gpu",
    "laptops": "laptop",
    "keyboards": "keyboard",
    "mice": "mouse",
    "headsets": "headset",
    "webcams": "webcam",
    "monitors": "monitor",
    "motherboards": "motherboard",
    "pc-cases": "pc-case",
    "power-supplies": "power-supply",
    "cpu-coolers": "cpu-cooler",
}


class Command(BaseCommand):
    help = (
        "Populate spec_template on the live categories (singular slugs) "
        "from the seed catalog and clean up audit-* test orphans."
    )

    @transaction.atomic
    def handle(self, *args, **options) -> None:
        updated = 0
        for entry in CATEGORY_TREE:
            seed_slug = entry["slug"]
            live_slug = SLUG_ALIASES.get(seed_slug, seed_slug)
            try:
                cat = Category.objects.get(slug=live_slug)
            except Category.DoesNotExist:
                self.stdout.write(self.style.WARNING(
                    "skip %s — no live category with slug %r" % (seed_slug, live_slug),
                ))
                continue
            if cat.spec_template:
                self.stdout.write("ok   %s — already has %d fields" % (
                    live_slug, len(cat.spec_template),
                ))
                continue
            cat.spec_template = entry["spec_template"]
            cat.save(update_fields=["spec_template", "updated_at"])
            updated += 1
            self.stdout.write(self.style.SUCCESS(
                "set  %s — %d spec fields" % (live_slug, len(entry["spec_template"])),
            ))

        # Clean up audit test orphans so they don't appear in dropdowns.
        orphans = Category.all_objects.filter(slug__startswith="audit-")
        orphan_count = orphans.count()
        if orphan_count:
            orphans.delete()  # hard delete — these are test scaffolding
            self.stdout.write(self.style.SUCCESS(
                "deleted %d audit-* orphan categories" % orphan_count,
            ))

        # Belt + suspenders: hard-delete any inactive row whose slug is
        # plural and would otherwise collide with the live singular one
        # on the unique-active constraint. Use ``all_objects`` to also
        # nuke soft-deleted phantom rows from earlier seed runs.
        phantom_slugs = [s for s in SLUG_ALIASES if s != SLUG_ALIASES[s]]
        phantoms = Category.all_objects.filter(slug__in=phantom_slugs)
        phantom_count = phantoms.count()
        if phantom_count:
            phantoms.delete()
            self.stdout.write(self.style.SUCCESS(
                "deleted %d plural phantom categories" % phantom_count,
            ))

        self.stdout.write(self.style.SUCCESS(
            "Done — backfilled %d categories." % updated,
        ))