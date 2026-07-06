# Adds the gateway-side payment fields on ``Order`` so the simulated
# bKash / Nagad / Card flow can record the customer-provided trx id and
# a (fake) gateway reference alongside ``payment_status=PAID``.
#
# Both fields are blank+null=false-but-default-empty so existing rows
# validate cleanly without a data migration.  COD orders never touch
# these columns, but the model still defines them so the serializer can
# render a consistent shape.

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('orders', '0004_order_paid_at'),
    ]

    operations = [
        migrations.AddField(
            model_name='order',
            name='payment_trx_id',
            field=models.CharField(blank=True, default='', max_length=64),
        ),
        migrations.AddField(
            model_name='order',
            name='payment_gateway_ref',
            field=models.CharField(blank=True, default='', max_length=128),
        ),
    ]