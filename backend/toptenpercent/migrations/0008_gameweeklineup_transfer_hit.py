from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("toptenpercent", "0007_transfer_tracking")]

    operations = [
        migrations.AddField("gameweeklineup", "transfer_hit", models.PositiveIntegerField(default=0)),
    ]
