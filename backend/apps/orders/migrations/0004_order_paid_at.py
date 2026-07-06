# Generated for the "Mark as paid" affordance on COD orders.
#
# Adds a nullable ``paid_at`` DateTimeField to ``orders.Order`` so the
# customer timeline can show when the courier collected the cash (or an
# admin reconciled an online payment). Field is intentionally nullable —
# legacy rows and gateway-pending rows stay NULL.

from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('orders', '0003_returnsequence'),
    ]

    operations = [
        migrations.AddField(
            model_name='order',
            name='paid_at',
            field=models.DateTimeField(blank=True, null=True),
        ),
    ]
