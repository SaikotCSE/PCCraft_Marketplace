"""Correct the rules that earlier versions of the seed commands created.

* ``RAM_MOBO_GENERATION`` read ``ram_type`` from RAM kits, which store ``type``.
* The rules in ``RETIRED`` repeat a rule in ``apps/compatibility/rules.py``, or
  read specs that no product has. They are switched off, not deleted.
"""
from django.db import migrations

RETIRED = (
    "CASE_COOLER_HEIGHT",
    "CASE_GPU_LENGTH",
    "CASE_MOBO_FORM_FACTOR",
    "MOBO_CPU_COOLER_SOCKET",
    "MOBO_RAM_GENERATION_MATCH",
    "PSU_TDP_HEADROOM",
    "PSU_WATTAGE_RECOMMENDED",
    "STORAGE_MOBO_INTERFACE",
)


def forwards(apps, schema_editor):
    Rule = apps.get_model("compatibility", "CompatibilityRule")
    Attribute = apps.get_model("compatibility", "CompatibilityAttribute")
    Rule.objects.filter(rule_name__in=RETIRED).update(is_active=False)

    rule = Rule.objects.filter(rule_name="RAM_MOBO_GENERATION").first()
    if rule is None:
        return
    memory_type, _ = Attribute.objects.get_or_create(
        name="type",
        defaults={
            "data_type": "STRING",
            "description": "Memory type of a RAM kit (DDR4, DDR5).",
        },
    )
    supported, _ = Attribute.objects.get_or_create(
        name="ram_type",
        defaults={
            "data_type": "JSON_ARRAY",
            "description": "Memory types the motherboard supports.",
        },
    )
    rule.attribute_a = memory_type
    rule.attribute_b = supported
    rule.rule_type = "MEMBER_OF"
    rule.save(update_fields=["attribute_a", "attribute_b", "rule_type"])


class Migration(migrations.Migration):

    dependencies = [
        ("compatibility", "0001_initial"),
    ]

    operations = [
        migrations.RunPython(forwards, migrations.RunPython.noop),
    ]
