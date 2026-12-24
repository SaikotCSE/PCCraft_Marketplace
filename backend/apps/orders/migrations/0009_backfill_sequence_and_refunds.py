import re
from datetime import datetime

from django.db import migrations
from django.db.models import F

NUMBER = re.compile(r"^PCM-(\d{8})-(\d+)$")


def backfill(apps, schema_editor):
    """Start the new counters where the existing data left off."""
    Order = apps.get_model("orders", "Order")
    OrderSequence = apps.get_model("orders", "OrderSequence")
    orders = Order._base_manager

    highest = {}
    for number in orders.values_list("order_number", flat=True).iterator():
        match = NUMBER.match(number)
        if match:
            day, value = match.groups()
            highest[day] = max(highest.get(day, 0), int(value))
    for day, value in highest.items():
        OrderSequence.objects.update_or_create(
            day=datetime.strptime(day, "%Y%m%d").date(), defaults={"last_value": value},
        )

    # Until now a refund always covered the whole order.
    orders.filter(payment_status="REFUNDED").update(refunded_amount=F("total"))


class Migration(migrations.Migration):

    dependencies = [("orders", "0008_order_sequence_and_refund_amounts")]

    operations = [migrations.RunPython(backfill, migrations.RunPython.noop)]
