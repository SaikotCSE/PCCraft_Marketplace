# Generated for vendor-facing category creation (Module 10/My Store grid).
from django.db import migrations, models


class Migration(migrations.Migration):

    dependencies = [
        ('categories', '0002_alter_category_slug_and_more'),
    ]

    operations = [
        migrations.AddField(
            model_name='category',
            name='created_by_vendor',
            field=models.BooleanField(
                default=False,
                db_index=True,
                verbose_name='created by vendor',
            ),
        ),
    ]
