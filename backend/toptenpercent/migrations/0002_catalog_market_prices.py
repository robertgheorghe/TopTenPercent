from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("toptenpercent", "0001_initial")]

    operations = [
        migrations.AddField(
            model_name="playercatalog",
            name="market_prices",
            field=models.JSONField(default=dict),
        ),
        migrations.AddField(
            model_name="playercatalog",
            name="prices_checked_at",
            field=models.DateTimeField(null=True),
        ),
    ]
