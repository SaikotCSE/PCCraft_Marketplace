from django.db import migrations, models

import apps.products.models


class Migration(migrations.Migration):

    dependencies = [
        ('products', '0005_convert_specs'),
    ]

    operations = [
        migrations.AddField(
            model_name='productimage',
            name='thumbnail',
            field=models.ImageField(blank=True, editable=False, upload_to=apps.products.models._product_image_path, verbose_name='thumbnail'),
        ),
    ]
