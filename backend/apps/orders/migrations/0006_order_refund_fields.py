# Phase A of the redesigned order/payment flow -- adds the two refund
# columns that ``apps.orders.tasks.process_refund_after_cancel``
# populates when a paid online-method order is cancelled.
#
# Both fields are nullable / blank so the migration is purely
# additive -- no existing row needs a default value and no constraint
# has to be rebuilt. The fields are intentionally NOT indexed here
# because the only read path that touches them is the customer order
# detail page (lookup by primary key) and the refund task (lookup by
# pk + payment_status which already has its own index).
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ("orders", "0005_order_payment_gateway_fields"),
    ]

    operations = [
        migrations.AddField(
            model_name="order",
            name="refunded_at",
            field=models.DateTimeField(blank=True, null=True),
        ),
        migrations.AddField(
            model_name="order",
            name="refund_reference",
            field=models.CharField(blank=True, default="", max_length=64),
        ),
    ]