"""Compatibility engine behind the PC Builder.

No DRF or HTTP imports, so commands and tasks can use it too.

* :meth:`CompatibilityService.check_build` runs every active rule against a
  build and returns one :class:`CompatibilityResult` per rule.
* :meth:`CompatibilityService.get_compatible_products` lists the products
  that fit a slot, given the parts already chosen.
* :meth:`CompatibilityService.compute_wattage_summary` compares the
  estimated load with the power supply.

A build is a ``{slot: Product | None}`` map keyed by ``PCBuildSlot``.
"""
from __future__ import annotations

import re
from collections.abc import Iterable
from dataclasses import dataclass
from decimal import Decimal
from itertools import product as pairs
from typing import Any

from django.db.models import Q, QuerySet

from apps.compatibility.models import (
    CompatibilityAttribute,
    CompatibilityRule,
    PCBuildSlot,
    RuleSeverity,
    RuleType,
)
from apps.products.models import Product

STATUS_OK = "OK"
STATUS_WARNING = "WARNING"
STATUS_ERROR = "ERROR"
STATUS_INFO = "INFO"
_SEVERITY_ORDER = (STATUS_OK, STATUS_INFO, STATUS_WARNING, STATUS_ERROR)

# The ``Category.slug`` each slot draws its products from.
SLOT_CATEGORY_SLUGS: dict[str, str] = {
    PCBuildSlot.CPU: "cpu",
    PCBuildSlot.MOBO: "motherboard",
    PCBuildSlot.RAM_1: "ram",
    PCBuildSlot.RAM_2: "ram",
    PCBuildSlot.GPU: "gpu",
    PCBuildSlot.PSU: "power-supply",
    PCBuildSlot.CASE: "pc-case",
    PCBuildSlot.COOLER: "cpu-cooler",
    PCBuildSlot.SSD_1: "ssd",
    PCBuildSlot.SSD_2: "ssd",
    PCBuildSlot.HDD: "hdd",
}

# A build is COMPLETE once these are filled. Mirrors ``required`` in the
# frontend's ``utils/pcSlots.js``.
REQUIRED_SLOTS = (
    PCBuildSlot.CPU,
    PCBuildSlot.MOBO,
    PCBuildSlot.RAM_1,
    PCBuildSlot.PSU,
    PCBuildSlot.CASE,
)

# Other ways vendors write a board size.
_ALIASES = {"microatx": "matx", "uatx": "matx", "miniitx": "itx", "extendedatx": "eatx"}

SlotMap = dict[str, Product | None]


@dataclass
class CompatibilityResult:
    """Outcome of one rule.

    ``INFO`` means the rule couldn't be decided: a part hasn't been chosen
    yet, or a product doesn't list the spec. ``ERROR`` blocks a build and
    ``WARNING`` is advice.
    """

    rule_name: str
    status: str
    message: str
    category_a: str = ""
    category_b: str = ""

    def as_dict(self) -> dict:
        return {
            "rule_name": self.rule_name,
            "status": self.status,
            "message": self.message,
            "category_a": self.category_a,
            "category_b": self.category_b,
        }


# ====================================================================
# Reading specs
# ====================================================================
def _spec_by_name(product: Product, *names: str) -> Any:
    """First of ``names`` that the product's specs hold.

    Vendors vary in style, so case, spaces and underscores don't count.
    """
    specs = {_flat(key): value for key, value in (product.specs or {}).items()}
    for name in names:
        value = specs.get(_flat(name))
        if value not in (None, "", []):
            return value
    return None


def _flat(value: Any) -> str:
    return re.sub(r"[\s_-]+", "", str(value)).lower()


def _spec_value(product: Product, attribute: CompatibilityAttribute) -> Any:
    return _spec_by_name(product, attribute.name)


def _number(value: Any) -> Decimal | None:
    """Read ``650``, ``"650 W"`` or ``"DDR5-6000"`` as a number."""
    if value is None or isinstance(value, bool):
        return None
    match = re.search(r"(?<![A-Za-z\d.])\d+(?:\.\d+)?", str(value).replace(",", ""))
    return Decimal(match.group()) if match else None


def _options(value: Any) -> dict[str, str]:
    """``{normalised: as written}`` for a spec that lists one or more values."""
    if isinstance(value, str):
        value = re.split(r"[,/;|]", value)
    elif not isinstance(value, (list, tuple, set)):
        value = [value]
    written = (str(v).strip() for v in value)
    return {_ALIASES.get(_flat(v), _flat(v)): v for v in written if v}


# ====================================================================
# Service
# ====================================================================
class CompatibilityService:

    # ----------------------------------------------------------------
    # Wattage
    # ----------------------------------------------------------------
    @staticmethod
    def system_overhead(slot_map: SlotMap) -> Decimal:
        """50 W, plus 5 W per RAM or SSD slot in use and 10 W for a hard disk."""
        small = (PCBuildSlot.RAM_1, PCBuildSlot.RAM_2, PCBuildSlot.SSD_1, PCBuildSlot.SSD_2)
        overhead = 50 + 5 * sum(slot_map.get(slot) is not None for slot in small)
        if slot_map.get(PCBuildSlot.HDD) is not None:
            overhead += 10
        return Decimal(overhead)

    @classmethod
    def compute_estimated_tdp(cls, slot_map: SlotMap) -> Decimal:
        """CPU and GPU TDP plus :meth:`system_overhead`."""
        total = cls.system_overhead(slot_map)
        for slot in (PCBuildSlot.CPU, PCBuildSlot.GPU):
            part = slot_map.get(slot)
            if part is not None:
                total += _number(_spec_by_name(part, "tdp_w", "tdp")) or 0
        return total

    @classmethod
    def compute_wattage_summary(cls, slot_map: SlotMap) -> dict:
        """Load against the power supply, as the builder page shows it.

        ``psu_headroom`` (also sent as ``psu_max_load``) is 80 % of the PSU's
        rating. ``status`` is the colour band: ok, warning, error or none.
        """
        load = cls.compute_estimated_tdp(slot_map)
        psu = slot_map.get(PCBuildSlot.PSU)
        rating = _number(_spec_by_name(psu, "wattage")) if psu is not None else None
        if rating is None:
            hint = (
                "Select a PSU to check headroom" if psu is None
                else "This PSU doesn't list its wattage"
            )
            return {
                "estimated_tdp": str(load),
                "psu_wattage": None,
                "psu_headroom": None,
                "psu_max_load": None,
                "status": "none",
                "message": "Estimated Load: %s W  (%s)" % (load, hint),
            }

        headroom = (rating * Decimal("0.80")).quantize(Decimal("0.01"))
        if load <= headroom * Decimal("0.70"):
            band, verdict = "ok", "✓ Good headroom"
        elif load <= headroom:
            band, verdict = "warning", "⚠ Near limit"
        else:
            band, verdict = "error", "✗ Underpowered"
        return {
            "estimated_tdp": str(load),
            "psu_wattage": str(rating),
            "psu_headroom": str(headroom),
            "psu_max_load": str(headroom),
            "status": band,
            "message": "Estimated Load: %s W / %s W  %s" % (load, rating, verdict),
        }

    # ----------------------------------------------------------------
    # Rules
    # ----------------------------------------------------------------
    @staticmethod
    def active_rules() -> list[CompatibilityRule]:
        return list(
            CompatibilityRule.objects.select_related(
                "category_a", "category_b", "attribute_a", "attribute_b",
            )
        )

    @classmethod
    def check_build(
        cls,
        slot_map: SlotMap,
        rules: list[CompatibilityRule] | None = None,
    ) -> list[CompatibilityResult]:
        """Run every active rule and return one result for each.

        When two slots draw on the same category (RAM, SSD), each filled
        slot is checked and the rule reports the worst outcome. Pass
        ``rules`` to reuse a loaded rule set across builds.
        """
        results = []
        for rule in cls.active_rules() if rules is None else rules:
            parts_a = cls._parts(slot_map, rule.category_a.slug)
            parts_b = cls._parts(slot_map, rule.category_b.slug)
            if parts_a and parts_b:
                outcomes = [
                    cls._evaluate(rule, a, b, slot_map) for a, b in pairs(parts_a, parts_b)
                ]
                status, message = max(outcomes, key=lambda o: _SEVERITY_ORDER.index(o[0]))
            else:
                status = STATUS_INFO
                message = "Select %s and %s to check this rule." % (
                    rule.category_a.name, rule.category_b.name,
                )
            results.append(CompatibilityResult(
                rule_name=rule.rule_name,
                status=status,
                message=message,
                category_a=rule.category_a.name,
                category_b=rule.category_b.name,
            ))
        return results

    @staticmethod
    def _parts(slot_map: SlotMap, category_slug: str) -> list[Product]:
        return [
            slot_map[slot]
            for slot, slug in SLOT_CATEGORY_SLUGS.items()
            if slug == category_slug and slot_map.get(slot) is not None
        ]

    @classmethod
    def _evaluate(cls, rule, part_a: Product, part_b: Product, slot_map: SlotMap):
        """Return ``(status, message)`` for one pair of parts."""
        if rule.rule_type == RuleType.POWER_CHECK:
            return cls._power_check(rule, slot_map)

        value_a = _spec_value(part_a, rule.attribute_a)
        value_b = _spec_value(part_b, rule.attribute_b)
        if rule.rule_type == RuleType.RANGE_MAX:
            value_a, value_b = _number(value_a), _number(value_b)
            if value_a is not None and cls._is_ram_capacity(rule):
                value_a = sum(
                    _number(_spec_value(ram, rule.attribute_a)) or 0
                    for ram in cls._parts(slot_map, rule.category_a.slug)
                )
        for part, attribute, value in (
            (part_a, rule.attribute_a, value_a),
            (part_b, rule.attribute_b, value_b),
        ):
            if value is None:
                return STATUS_INFO, "%s Can't be checked: %s doesn't list its %s." % (
                    rule.description, part.name, attribute.name.replace("_", " "),
                )

        if rule.rule_type == RuleType.RANGE_MAX:
            passed = value_a <= value_b
            detail = "%s is within the limit of %s." if passed else "%s exceeds the limit of %s."
            detail %= (value_a, value_b)
        else:
            # MATCH and MEMBER_OF both ask whether the two sides share a
            # value; either side may be a list.
            options_a, options_b = _options(value_a), _options(value_b)
            passed = bool(options_a.keys() & options_b.keys())
            detail = "%s works with %s." if passed else "%s doesn't work with %s."
            detail %= (", ".join(options_a.values()), ", ".join(options_b.values()))
        return cls._verdict(rule, passed), "%s %s" % (rule.description, detail)

    @staticmethod
    def _is_ram_capacity(rule: CompatibilityRule) -> bool:
        """Both RAM slots count towards the motherboard's limit."""
        return rule.category_a.slug == "ram" and rule.attribute_a.name == "capacity_gb"

    @classmethod
    def _power_check(cls, rule: CompatibilityRule, slot_map: SlotMap):
        summary = cls.compute_wattage_summary(slot_map)
        if summary["status"] == "none":
            return STATUS_INFO, "%s %s." % (rule.description, summary["message"])
        passed = summary["status"] != "error"
        return cls._verdict(rule, passed), (
            "%s Estimated load %s W %s the %s W this %s W PSU should carry." % (
                rule.description,
                summary["estimated_tdp"],
                "is within" if passed else "exceeds",
                summary["psu_headroom"],
                summary["psu_wattage"],
            )
        )

    @staticmethod
    def _verdict(rule: CompatibilityRule, passed: bool) -> str:
        if passed:
            return STATUS_OK
        return STATUS_ERROR if rule.severity == RuleSeverity.ERROR else STATUS_WARNING

    # ----------------------------------------------------------------
    # Products for a slot
    # ----------------------------------------------------------------
    @staticmethod
    def products_for_slot(slot: str) -> QuerySet[Product]:
        """Products on sale in the slot's category or its children."""
        slug = SLOT_CATEGORY_SLUGS[slot]
        return Product.objects.public().filter(
            Q(category__slug=slug) | Q(category__parent__slug=slug)
        )

    @classmethod
    def get_compatible_products(
        cls,
        slot: str,
        selected: SlotMap,
        search: str | None = None,
    ) -> QuerySet[Product]:
        """Products for ``slot`` that cause no ``ERROR`` with ``selected``."""
        candidates = cls.products_for_slot(slot)
        if search:
            candidates = candidates.filter(
                Q(name__icontains=search) | Q(brand__name__icontains=search)
            )
        rules = cls._rules_about(slot, cls.active_rules())
        others = {key: part for key, part in selected.items() if key != slot and part}
        if rules and others:
            fitting = [
                part.pk for part in candidates.only("id", "name", "specs")
                if all(
                    result.status != STATUS_ERROR
                    for result in cls.check_build({**others, slot: part}, rules)
                )
            ]
            candidates = Product.objects.filter(pk__in=fitting)
        return candidates.for_cards().order_by("name", "pk")

    @staticmethod
    def _rules_about(slot: str, rules: list[CompatibilityRule]) -> list[CompatibilityRule]:
        """The rules a part in ``slot`` can break."""
        slug = SLOT_CATEGORY_SLUGS[slot]
        return [
            rule for rule in rules
            # The power check counts the GPU too, though it names only the CPU.
            if slug in (rule.category_a.slug, rule.category_b.slug)
            or (rule.rule_type == RuleType.POWER_CHECK and slot == PCBuildSlot.GPU)
        ]

    # ----------------------------------------------------------------
    # Shopping with a build in mind
    # ----------------------------------------------------------------
    @staticmethod
    def slots_for(category) -> list[str]:
        """The slots a product of this category (or its parent) can fill."""
        slugs = {category.slug, category.parent.slug if category.parent_id else None}
        return [slot for slot, slug in SLOT_CATEGORY_SLUGS.items() if slug in slugs]

    @classmethod
    def check_fit(
        cls, products: Iterable[Product], selected: SlotMap,
    ) -> dict[Any, CompatibilityResult]:
        """How each product would get on with the parts already chosen.

        A product takes the first free slot of its kind, or replaces the part
        in the first one. Products no rule can judge are left out: other
        kinds of goods, or a build without any part they depend on.
        """
        chosen = {slot: part for slot, part in selected.items() if part}
        rules = cls.active_rules() if chosen else []
        verdicts = {}
        for product in products:
            slots = cls.slots_for(product.category)
            if not slots or not chosen:
                continue
            slot = next((s for s in slots if s not in chosen), slots[0])
            others = {key: part for key, part in chosen.items() if key != slot}
            judged = [
                result
                for result in cls.check_build(
                    {**others, slot: product}, cls._rules_about(slot, rules),
                )
                if result.status != STATUS_INFO
            ]
            if judged:
                verdicts[product.pk] = max(
                    judged, key=lambda result: _SEVERITY_ORDER.index(result.status),
                )
        return verdicts

    @classmethod
    def exclude_misfits(cls, products: QuerySet[Product], part_ids: list) -> QuerySet[Product]:
        """Drop the products that clash with the parts, given by product id."""
        selected: SlotMap = {}
        for part in Product.objects.filter(pk__in=part_ids).select_related("category__parent"):
            free = [slot for slot in cls.slots_for(part.category) if slot not in selected]
            if free:
                selected[free[0]] = part
        parts = set(SLOT_CATEGORY_SLUGS.values())
        candidates = (
            products.filter(Q(category__slug__in=parts) | Q(category__parent__slug__in=parts))
            .select_related("category__parent")
            .order_by()
        )
        misfits = [
            pk for pk, result in cls.check_fit(candidates, selected).items()
            if result.status == STATUS_ERROR
        ] if selected else []
        return products.exclude(pk__in=misfits) if misfits else products

