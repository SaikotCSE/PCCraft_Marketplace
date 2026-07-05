"""``seed_fbt_demo`` -- populate the FrequentlyBoughtTogetherRule table.

Idempotent: re-running on a populated DB updates weights / reactivates
existing rows instead of duplicating them. Designed to make the
"FBT" carousel non-empty on a fresh database (where the order-history
signal is too sparse to drive co-occurrence).

The seed is intentionally light: one or two curated pairings per
popular seed product in the demo catalog, biased toward components
buyers actually pair in real life (CPU ↔ Mobo ↔ RAM, GPU ↔ PSU,
Case ↔ Cooler). Run with::

    python manage.py seed_fbt_demo
    python manage.py seed_fbt_demo --reset   # wipe existing demo rules first

Pairing logic per seed:

* For each ``cpu`` product, suggest matching ``motherboard`` (same brand
  tier, all of them) and one ``ram`` kit.
* For each ``gpu`` product, suggest a ``power-supply``.
* For each ``pc-case`` product, suggest a ``cpu-cooler``.
* For each ``monitor`` product, suggest a ``webcam`` and an ``accessories``
  pick.

This is enough to make the carousel visibly populate on the demo
catalog without flooding the rule table. Production rules should be
added via the admin UI or vendor tools.
"""
from __future__ import annotations

from django.core.management.base import BaseCommand
from django.db import transaction
from django.utils.text import slugify

from apps.categories.models import Category
from apps.products.models import Product, ProductStatus
from apps.recommendations.cache import invalidate
from apps.recommendations.models import FrequentlyBoughtTogetherRule


def _active_products_by_category_slug(slug: str):
    return list(
        Product.objects
        .filter(
            is_active=True,
            status=ProductStatus.ACTIVE,
            category__slug=slug,
        )
        .order_by("id")
    )


def _all_active_products_by_category():
    """Return ``{category_slug: [Product, ...]}`` for the demo catalog."""
    out = {}
    for cat in Category.objects.filter(is_active=True):
        out[cat.slug] = _active_products_by_category_slug(cat.slug)
    return out


def _upsert_rule(primary, related, weight: int, label: str = "") -> str:
    """Create or refresh an FBT rule. Returns the action taken."""
    obj, created = FrequentlyBoughtTogetherRule.objects.update_or_create(
        primary=primary,
        related=related,
        defaults={
            "weight": weight,
            "label": label,
            "is_active": True,
        },
    )
    return "created" if created else "updated"


class Command(BaseCommand):
    help = (
        "Seed curated FrequentlyBoughtTogetherRule rows so the FBT "
        "carousel is non-empty on a fresh database."
    )

    def add_arguments(self, parser):
        parser.add_argument(
            "--reset",
            action="store_true",
            help=(
                "Delete every existing FBT rule whose label starts with "
                "'demo:' before seeding. Manually-added rules are preserved."
            ),
        )

    @transaction.atomic
    def handle(self, *args, **options):
        reset = options.get("reset", False)
        if reset:
            deleted, _ = FrequentlyBoughtTogetherRule.objects.filter(
                label__startswith="demo:",
            ).delete()
            self.stdout.write(self.style.WARNING(
                f"--reset: removed {deleted} demo-tagged rules."
            ))

        buckets = _all_active_products_by_category()
        cpus = buckets.get("cpu", [])
        mobos = buckets.get("motherboard", [])
        rams = buckets.get("ram", [])
        psus = buckets.get("power-supply", [])
        cases = buckets.get("pc-case", [])
        coolers = buckets.get("cpu-cooler", [])
        monitors = buckets.get("monitor", [])
        webcams = buckets.get("webcam", [])
        accessories = buckets.get("accessories", [])

        if not (cpus and mobos and rams):
            self.stdout.write(self.style.ERROR(
                "Demo catalog missing one of cpu/motherboard/ram; "
                "skipping FBT seed."
            ))
            return

        ops: list[tuple[Product, Product, int, str]] = []

        # CPU ↔ Mobo (all five CPUs suggest all five Mobo products so the
        # carousel always has something regardless of brand preference).
        for cpu in cpus:
            for i, mobo in enumerate(mobos[:3]):
                ops.append((cpu, mobo, 100 - i * 5, "demo: cpu → mobo"))
        # CPU ↔ RAM (one RAM suggestion per CPU).
        for i, cpu in enumerate(cpus):
            ram = rams[i % len(rams)]
            ops.append((cpu, ram, 90, "demo: cpu → ram"))
        # Mobo ↔ RAM (RAM suggestions per motherboard).
        for i, mobo in enumerate(mobos):
            ram = rams[i % len(rams)]
            ops.append((mobo, ram, 80, "demo: mobo → ram"))

        # Case ↔ Cooler.
        if coolers:
            for i, case in enumerate(cases):
                cooler = coolers[i % len(coolers)]
                ops.append((case, cooler, 95, "demo: case → cooler"))

        # GPU ↔ PSU.
        gpus = buckets.get("gpu", [])
        if psus:
            for i, gpu in enumerate(gpus):
                psu = psus[i % len(psus)]
                ops.append((gpu, psu, 95, "demo: gpu → psu"))

        # Monitor ↔ Webcam / Accessories.
        if webcams:
            for i, mon in enumerate(monitors):
                cam = webcams[i % len(webcams)]
                ops.append((mon, cam, 70, "demo: monitor → webcam"))
        if accessories:
            for i, mon in enumerate(monitors):
                acc = accessories[i % len(accessories)]
                ops.append((mon, acc, 60, "demo: monitor → accessories"))

        # Hard cap to keep the demo table reasonable; real pairings should
        # be curated via the admin UI.
        ops = ops[:200]

        created = updated = skipped = 0
        for primary, related, weight, label in ops:
            if primary.id == related.id:
                skipped += 1
                continue
            try:
                action = _upsert_rule(primary, related, weight, label)
            except Exception as exc:  # noqa: BLE001
                self.stdout.write(self.style.WARNING(
                    f"  ! skipped {primary.slug} → {related.slug}: {exc}"
                ))
                skipped += 1
                continue
            if action == "created":
                created += 1
            else:
                updated += 1

        # Invalidate every cached FBT list so the new rules take effect
        # immediately on the next request.
        invalidated = 0
        for pid in Product.objects.filter(
            is_active=True, status=ProductStatus.ACTIVE,
        ).values_list("id", flat=True):
            invalidate(f"rec:co_occur:{pid}")
            invalidated += 1

        self.stdout.write(self.style.SUCCESS(
            f"FBT demo seed complete: {created} created, {updated} updated, "
            f"{skipped} skipped, {invalidated} cache keys invalidated."
        ))