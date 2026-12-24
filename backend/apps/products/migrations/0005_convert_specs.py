"""Store specs in the types their category declares.

Specs used to be saved as they came, for example ``"DDR5"`` where the
category declares a list. Filters compare values, so the type matters.
Values that can't be converted stay as they are.
"""
import math

from django.db import migrations

NO = {"", "no", "none", "false", "-", "—", "n/a"}


def convert(kind, value):
    if kind in ("int", "float") and isinstance(value, str):
        try:
            number = float(value)
        except ValueError:
            return value
        if not math.isfinite(number):  # "nan" and "inf" aren't JSON
            return value
        return int(number) if number.is_integer() else number
    if kind == "bool" and isinstance(value, str):
        # "Intel UHD Graphics 770" answers "Integrated GPU?" with yes.
        return value.strip().lower() not in NO
    if kind == "list[str]" and isinstance(value, str):
        return [part.strip() for part in value.split(",") if part.strip()]
    if kind == "str" and isinstance(value, (int, float)) and not isinstance(value, bool):
        return str(value)
    return value


def forwards(apps, schema_editor):
    Product = apps.get_model("products", "Product")
    products = Product._base_manager.select_related("category").only("specs", "category")
    changed = []
    for product in products.iterator(chunk_size=500):
        kinds = {
            entry["key"]: entry.get("type") or "str"
            for entry in product.category.spec_template or []
            if isinstance(entry, dict) and "key" in entry
        }
        old = product.specs
        if not isinstance(old, dict):
            continue
        new = {key: convert(kinds.get(key), value) for key, value in old.items()}
        if new != old:
            product.specs = new
            changed.append(product)
        if len(changed) >= 500:
            Product._base_manager.bulk_update(changed, ["specs"])
            changed = []
    Product._base_manager.bulk_update(changed, ["specs"])


class Migration(migrations.Migration):

    dependencies = [
        ("products", "0004_alter_product_search_vector"),
        ("categories", "0007_mark_spec_filters"),
    ]

    operations = [migrations.RunPython(forwards, migrations.RunPython.noop)]
