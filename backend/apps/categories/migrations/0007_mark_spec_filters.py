"""Mark the spec fields shoppers filter by, in the categories we seed.

Categories where somebody already chose the filters stay as they are.
"""
from django.db import migrations

FILTERS = {
    "cpu": ("socket", "cores", "tdp_w", "igpu"),
    "gpu": ("vram_gb", "memory_type", "tdp_w", "length_mm"),
    "motherboard": ("socket", "chipset", "form_factor", "ram_type"),
    "ram": ("capacity_gb", "speed_mhz", "type"),
    "ssd": ("capacity_gb", "interface", "form_factor"),
    "hdd": ("capacity_gb", "rpm", "interface"),
    "power-supply": ("wattage", "efficiency_rating", "modular"),
    "cpu-cooler": ("socket_support", "tdp_rating_w", "cooler_type", "height_mm"),
    "pc-case": ("form_factors_supported", "max_gpu_length_mm", "max_cooler_height_mm"),
    "monitor": ("size_inch", "resolution", "panel_type", "refresh_rate_hz"),
    "laptop": ("processor_brand", "memory_size", "storage", "screen_size", "gpu_brand"),
    "keyboard": ("layout", "switch_type", "connectivity"),
    "mouse": ("dpi_max", "connectivity"),
    "headset": ("connectivity", "surround_sound"),
    "webcam": ("resolution", "fps", "connectivity"),
    "ups": ("capacity_va", "outlets"),
    "networking": ("type", "speed_mbps", "wifi_standard"),
    "accessories": ("type",),
}


def mark(apps, schema_editor):
    Category = apps.get_model("categories", "Category")
    for category in Category._base_manager.filter(slug__in=FILTERS):
        template = category.spec_template or []
        if not all(isinstance(entry, dict) for entry in template):
            continue
        if any("filter" in entry for entry in template):
            continue
        for entry in template:
            if entry.get("key") in FILTERS[category.slug]:
                entry["filter"] = True
        category.save(update_fields=["spec_template"])


class Migration(migrations.Migration):

    dependencies = [
        ("categories", "0006_alter_category_icon_alter_category_image"),
    ]

    operations = [migrations.RunPython(mark, migrations.RunPython.noop)]
