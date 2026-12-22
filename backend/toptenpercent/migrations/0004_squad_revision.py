from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("toptenpercent", "0003_catalog_scouting")]

    operations = [
        migrations.AddField(
            model_name="squad",
            name="revision",
            field=models.PositiveIntegerField(default=1),
        ),
    ]
