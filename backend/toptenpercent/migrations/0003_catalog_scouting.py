from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("toptenpercent", "0002_catalog_market_prices")]

    operations = [
        migrations.AddField(
            model_name="playercatalog",
            name="scouting",
            field=models.JSONField(default=dict),
        ),
    ]
