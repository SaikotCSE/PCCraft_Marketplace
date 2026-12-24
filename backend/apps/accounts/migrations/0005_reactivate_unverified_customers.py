from django.db import migrations


def reactivate(apps, schema_editor):
    """Give half-finished customer sign-ups back their ``is_active`` flag.

    Re-submitting the sign-up form used to set ``is_active=False`` until the
    email was confirmed. ``is_active`` now only means "not suspended", and
    ``is_verified`` alone blocks the login. Without this, those customers
    would look suspended and could never finish signing up.
    """
    User = apps.get_model("accounts", "CustomUser")
    User._base_manager.filter(
        role="customer", is_verified=False, is_active=False, last_login__isnull=True,
    ).update(is_active=True)


class Migration(migrations.Migration):

    dependencies = [("accounts", "0004_emailverificationcode")]

    operations = [migrations.RunPython(reactivate, migrations.RunPython.noop)]
