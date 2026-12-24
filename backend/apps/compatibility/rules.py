"""The standard rule set, shared by the seed commands.

Attribute names are the keys products store in ``Product.specs``; a rule that
names a key no product has can never be decided.

A ``RANGE_MAX`` rule reads "attribute A must not exceed attribute B".
"""
from __future__ import annotations

from apps.categories.models import Category
from apps.compatibility.models import (
    AttributeDataType,
    CompatibilityAttribute,
    CompatibilityRule,
    RuleSeverity,
    RuleType,
)

_STRING = AttributeDataType.STRING
_INTEGER = AttributeDataType.INTEGER
_LIST = AttributeDataType.JSON_ARRAY

# (name, data type, description)
ATTRIBUTES = (
    ("socket", _STRING, "CPU socket identifier (AM5, LGA1700, ...)."),
    ("socket_support", _LIST, "CPU sockets the cooler supports."),
    ("type", _STRING, "Memory type of a RAM kit (DDR4, DDR5)."),
    ("supported_memory_type", _LIST, "Memory types the CPU supports."),
    ("ram_type", _LIST, "Memory types the motherboard supports."),
    ("speed_mhz", _INTEGER, "RAM speed in MHz."),
    ("max_ram_speed_mhz", _INTEGER, "Fastest RAM the motherboard supports, in MHz."),
    ("capacity_gb", _INTEGER, "Memory or storage capacity in GB."),
    ("max_ram_gb", _INTEGER, "Most RAM the motherboard supports, in GB."),
    ("form_factor", _STRING, "Board form factor (ATX, mATX, ITX)."),
    ("form_factors_supported", _LIST, "Board form factors the case accepts."),
    ("length_mm", _INTEGER, "Graphics card length in millimetres."),
    ("max_gpu_length_mm", _INTEGER, "Longest graphics card the case accepts."),
    ("height_mm", _INTEGER, "CPU cooler height in millimetres."),
    ("max_cooler_height_mm", _INTEGER, "Tallest CPU cooler the case accepts."),
    ("tdp_w", _INTEGER, "Heat output (TDP) in watts."),
    ("tdp_rating_w", _INTEGER, "Heat the cooler can handle, in watts."),
    ("wattage", _INTEGER, "Rated power supply output in watts."),
)

# (rule name, category A, attribute A, category B, attribute B, type, severity, description)
RULES = (
    ("CPU_MOBO_SOCKET_MATCH", "cpu", "socket", "motherboard", "socket",
     RuleType.MATCH, RuleSeverity.ERROR,
     "CPU socket must match motherboard socket."),
    ("RAM_MOBO_GENERATION", "ram", "type", "motherboard", "ram_type",
     RuleType.MEMBER_OF, RuleSeverity.ERROR,
     "RAM type must be listed in the motherboard's supported memory types."),
    ("RAM_CPU_GENERATION", "ram", "type", "cpu", "supported_memory_type",
     RuleType.MEMBER_OF, RuleSeverity.ERROR,
     "RAM type must be listed in the CPU's supported memory types."),
    ("RAM_SPEED_MOBO_MAX", "ram", "speed_mhz", "motherboard", "max_ram_speed_mhz",
     RuleType.RANGE_MAX, RuleSeverity.WARNING,
     "RAM speed should be within the motherboard's supported maximum."),
    ("RAM_TOTAL_MOBO_MAX", "ram", "capacity_gb", "motherboard", "max_ram_gb",
     RuleType.RANGE_MAX, RuleSeverity.WARNING,
     "Total RAM capacity should not exceed the motherboard's maximum."),
    ("MOBO_CASE_FORM_FACTOR", "motherboard", "form_factor", "pc-case", "form_factors_supported",
     RuleType.MEMBER_OF, RuleSeverity.ERROR,
     "Motherboard form factor must be supported by the case."),
    ("GPU_CASE_LENGTH", "gpu", "length_mm", "pc-case", "max_gpu_length_mm",
     RuleType.RANGE_MAX, RuleSeverity.ERROR,
     "GPU length must fit inside the case's maximum GPU length."),
    ("COOLER_CASE_HEIGHT", "cpu-cooler", "height_mm", "pc-case", "max_cooler_height_mm",
     RuleType.RANGE_MAX, RuleSeverity.ERROR,
     "CPU cooler height must fit inside the case's maximum cooler height."),
    ("COOLER_CPU_SOCKET", "cpu-cooler", "socket_support", "cpu", "socket",
     RuleType.MEMBER_OF, RuleSeverity.ERROR,
     "Cooler must support the chosen CPU's socket."),
    ("CPU_TDP_COOLER_RATING", "cpu", "tdp_w", "cpu-cooler", "tdp_rating_w",
     RuleType.RANGE_MAX, RuleSeverity.WARNING,
     "CPU TDP should be within the cooler's rated TDP."),
    ("PSU_POWER_CHECK", "power-supply", "wattage", "cpu", "tdp_w",
     RuleType.POWER_CHECK, RuleSeverity.ERROR,
     "PSU wattage must cover the CPU and GPU TDP plus headroom."),
)


def seed_standard_rules(log=lambda message: None) -> None:
    """Create the standard attributes and rules that don't exist yet.

    Rows an admin has edited or switched off are left as they are.
    """
    attributes = {}
    for name, data_type, description in ATTRIBUTES:
        attributes[name], created = CompatibilityAttribute.all_objects.get_or_create(
            name=name, defaults={"data_type": data_type, "description": description},
        )
        log("%s attribute: %s" % ("Created" if created else "Found", name))

    categories = {c.slug: c for c in Category.objects.all()}
    for name, slug_a, attr_a, slug_b, attr_b, rule_type, severity, description in RULES:
        missing = [slug for slug in (slug_a, slug_b) if slug not in categories]
        if missing:
            log("Skipped rule %s: no category %s" % (name, ", ".join(missing)))
            continue
        _rule, created = CompatibilityRule.all_objects.get_or_create(
            rule_name=name,
            defaults={
                "category_a": categories[slug_a],
                "attribute_a": attributes[attr_a],
                "category_b": categories[slug_b],
                "attribute_b": attributes[attr_b],
                "rule_type": rule_type,
                "severity": severity,
                "description": description,
            },
        )
        log("%s rule: %s" % ("Created" if created else "Found", name))
