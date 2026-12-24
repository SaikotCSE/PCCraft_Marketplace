from django.db import migrations, models

import apps.common.storage
import apps.common.validators
import apps.orders.models
from apps.common.storage import move_to_private


def move_files(apps, schema_editor):
    move_to_private(apps.get_model("orders", "ReturnEvidence"), "image")


class Migration(migrations.Migration):

    dependencies = [
        ('orders', '0009_backfill_sequence_and_refunds'),
    ]

    operations = [
        migrations.AlterField(
            model_name='returnevidence',
            name='image',
            field=models.ImageField(storage=apps.common.storage.private_storage, upload_to=apps.orders.models._evidence_image_path, validators=[apps.common.validators.ImageValidator(max_size_mb=5)]),
        ),
        migrations.RunPython(move_files, migrations.RunPython.noop),
    ]
