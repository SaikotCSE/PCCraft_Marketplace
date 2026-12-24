from django.db import migrations, models

import apps.accounts.models
import apps.common.storage
import apps.common.validators
from apps.common.storage import move_to_private


def move_files(apps, schema_editor):
    """Whoever had the address of a document could open it. Not any more."""
    move_to_private(apps.get_model("accounts", "VendorProfile"), "trade_license_doc", "nid_doc")


class Migration(migrations.Migration):

    dependencies = [
        ('accounts', '0005_reactivate_unverified_customers'),
    ]

    operations = [
        migrations.AlterField(
            model_name='vendorprofile',
            name='nid_doc',
            field=models.FileField(storage=apps.common.storage.private_storage, upload_to=apps.accounts.models._nid_path, validators=[apps.common.validators.FileMimeTypeValidator(allowed_mime=['image/', 'application/pdf'], max_size_mb=5)], verbose_name='NID document'),
        ),
        migrations.AlterField(
            model_name='vendorprofile',
            name='trade_license_doc',
            field=models.FileField(storage=apps.common.storage.private_storage, upload_to=apps.accounts.models._trade_license_path, validators=[apps.common.validators.FileMimeTypeValidator(allowed_mime=['image/', 'application/pdf'], max_size_mb=5)], verbose_name='trade license document'),
        ),
        migrations.RunPython(move_files, migrations.RunPython.noop),
    ]
