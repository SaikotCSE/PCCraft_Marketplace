"""Shop filters made from a category's spec fields: socket, wattage, VRAM...

An admin marks a field of a category's ``spec_template`` with
``"filter": true``. When the shop shows that category, it offers the field's
values, and the product list understands these parameters:

* ``spec__socket=AM5&spec__socket=AM4``  any of the values
* ``spec__length_mm__gte=250``, ``spec__length_mm__lte=330``  a range of numbers

Fields that aren't marked are ignored, just like parameters nobody knows.
"""
from __future__ import annotations

import json
import math
import re
from collections import Counter
from dataclasses import dataclass, field
from typing import Any

from django.db.models import Count, Max, Min, Q, QuerySet, TextField
from django.db.models.fields.json import KeyTextTransform, KeyTransform
from django.db.models.functions import Cast
from django.http import QueryDict
from rest_framework.exceptions import ValidationError

from apps.categories.models import Category

PREFIX = "spec__"
#: Numbers with more different values than this are offered as a range.
MAX_CHOICES = 10


def _is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _tidy(value: Any) -> Any:
    """27.0 and 27 are the same choice."""
    return int(value) if isinstance(value, float) and value.is_integer() else value


def _natural(value: Any) -> tuple:
    """Sort key that puts "8 GB" before "16 GB"."""
    if _is_number(value) or isinstance(value, bool):
        return (0, value)
    parts = re.split(r"(\d+)", str(value).casefold())
    return (1, [(0, int(p)) if p.isdigit() else (1, p) for p in parts if p])


@dataclass
class SpecFilter:
    """One filterable spec field and what the shopper chose for it."""

    key: str
    label: str
    type: str
    values: list = field(default_factory=list)
    gte: float | None = None
    lte: float | None = None

    @property
    def is_active(self) -> bool:
        return bool(self.values) or self.gte is not None or self.lte is not None

    # -- reading the query string --------------------------------------
    @classmethod
    def from_params(cls, entry: dict, params: QueryDict) -> SpecFilter:
        key = entry["key"]
        kind = entry.get("type") or "str"
        name = PREFIX + key
        found = cls(key=key, label=entry.get("label") or key, type=kind)
        found.values = [cls._parse(kind, raw, name) for raw in params.getlist(name) if raw]
        if kind in ("int", "float"):
            for bound in ("gte", "lte"):
                raw = params.get(f"{name}__{bound}")
                if raw:
                    setattr(found, bound, cls._parse(kind, raw, f"{name}__{bound}"))
        return found

    @staticmethod
    def _parse(kind: str, raw: str, name: str) -> Any:
        if kind in ("int", "float"):
            try:
                number = float(raw)
            except ValueError:
                number = math.nan
            if not math.isfinite(number):  # also "nan" and "inf", which JSON doesn't know
                raise ValidationError({name: ["Enter a number."]})
            return _tidy(number)
        if kind == "bool":
            if raw.lower() not in ("true", "false"):
                raise ValidationError({name: ["Use true or false."]})
            return raw.lower() == "true"
        return raw

    # -- the same test, once in Python and once in SQL -----------------
    def options_of(self, specs: dict) -> list:
        """The values a product has for this field."""
        value = (specs or {}).get(self.key)
        if value is None or value == "" or isinstance(value, dict):
            return []
        return [_tidy(v) for v in (value if isinstance(value, list) else [value])]

    def matches(self, specs: dict) -> bool:
        options = self.options_of(specs)
        if self.values and not any(option in self.values for option in options):
            return False
        if self.gte is None and self.lte is None:
            return True
        return any(
            _is_number(option)
            and (self.gte is None or option >= self.gte)
            and (self.lte is None or option <= self.lte)
            for option in options
        )

    def apply(self, queryset: QuerySet) -> QuerySet:
        alias = "_spec_" + re.sub(r"\W", "_", self.key)
        if self.type.startswith("list"):
            if not self.values:
                return queryset
            # Compared as text, which every database can do. Older products
            # may hold a single value instead of a list.
            chosen = Q(**{f"{alias}__in": self.values})
            for value in self.values:
                chosen |= Q(**{f"{alias}__contains": json.dumps(value, ensure_ascii=False)})
            text = Cast(KeyTextTransform(self.key, "specs"), TextField())
            return queryset.alias(**{alias: text}).filter(chosen)
        wanted = {}
        if self.values:
            wanted[f"{alias}__in"] = self.values
        if self.gte is not None:
            wanted[f"{alias}__gte"] = self.gte
        elif self.lte is not None:
            # PostgreSQL sorts text before every number, so "65 W" would pass.
            wanted[f"{alias}__gte"] = -1e300
        if self.lte is not None:
            wanted[f"{alias}__lte"] = self.lte
        if not wanted:
            return queryset
        return queryset.alias(**{alias: KeyTransform(self.key, "specs")}).filter(**wanted)


def spec_filters(params: QueryDict) -> list[SpecFilter]:
    """The spec filters of the chosen category; none without a single one."""
    slugs = [slug for slug in (params.get("category") or "").split(",") if slug.strip()]
    if len(slugs) != 1:
        return []
    category = Category.objects.select_related("parent").filter(slug=slugs[0].strip()).first()
    if category is None:
        return []
    template = category.spec_template or (category.parent and category.parent.spec_template) or []
    return [
        SpecFilter.from_params(entry, params)
        for entry in template
        if isinstance(entry, dict) and entry.get("key") and entry.get("filter")
    ]


# ====================================================================
# What the filters can offer
# ====================================================================
def build_facets(params: QueryDict) -> dict:
    """Categories, brands, prices and specs that would still find something.

    Each filter's own choice is left out while counting its options:
    after picking AM5, the shopper still sees how many AM4 parts there are.
    """
    # Imported here because filters.py builds on this module.
    from apps.products.filters import ProductFilter
    from apps.products.models import Product

    def products(ignore) -> QuerySet:
        kept = params.copy()
        for name in list(kept):
            if ignore(name):
                del kept[name]
        filterset = ProductFilter(kept, queryset=Product.objects.public())
        if not filterset.is_valid():
            raise ValidationError(filterset.errors)
        return filterset.qs.order_by()

    in_category = Counter()
    for row in (
        # Specs and parts of a build belong to one category, so they go too.
        products(lambda name: name in ("category", "fits") or name.startswith(PREFIX))
        .values("category_id", "category__parent_id")
        .annotate(count=Count("pk"))
    ):
        for category_id in {row["category_id"], row["category__parent_id"]} - {None}:
            in_category[category_id] += row["count"]
    brands = (
        products(lambda name: name == "brand")
        .values("brand__slug", "brand__name")
        .annotate(count=Count("pk"))
        .order_by("brand__name")
    )
    price = products(lambda name: name in ("min_price", "max_price")).aggregate(
        min=Min("effective_price_db"), max=Max("effective_price_db"),
    )
    filters = spec_filters(params)
    rows = (
        list(products(lambda name: name.startswith(PREFIX)).values_list("specs", flat=True))
        if filters else []
    )
    return {
        "categories": [
            {"slug": category.slug, "name": category.name, "count": in_category[category.pk]}
            for category in Category.objects.filter(pk__in=in_category).only("slug", "name")
        ],
        "brands": [
            {"slug": row["brand__slug"], "name": row["brand__name"], "count": row["count"]}
            for row in brands
        ],
        "price": price,
        "specs": [facet for f in filters if (facet := _facet(f, filters, rows))],
    }


def _facet(current: SpecFilter, filters: list[SpecFilter], rows: list[dict]) -> dict | None:
    others = [f for f in filters if f is not current and f.is_active]
    counts = Counter()
    for specs in rows:
        if all(other.matches(specs) for other in others):
            counts.update(set(current.options_of(specs)))
    known = {option for specs in rows for option in current.options_of(specs)}
    result = {"key": current.key, "label": current.label, "type": current.type}

    numbers = [option for option in counts if _is_number(option)]
    if current.gte is not None or current.lte is not None or (
        not current.values
        and current.type in ("int", "float")
        and len(known) > MAX_CHOICES
    ):
        if not numbers and not current.is_active:
            return None
        return {
            **result,
            "kind": "range",
            "min": min(numbers, default=None),
            "max": max(numbers, default=None),
        }

    # What is ticked stays visible, or nobody could untick it.
    options = set(counts) | set(current.values)
    if len(options) < 2 and not current.values:
        return None
    return {
        **result,
        "kind": "choice",
        "options": [
            {"value": option, "count": counts[option]}
            for option in sorted(options, key=_natural)
        ],
    }
