import django.db.models.deletion
from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("toptenpercent", "0005_completedtransfer")]

    operations = [
        migrations.CreateModel(
            name="GameweekLineup",
            fields=[
                ("id", models.AutoField(auto_created=True, primary_key=True, serialize=False, verbose_name="ID")),
                ("gameweek", models.PositiveSmallIntegerField()),
                ("picks", models.JSONField()),
                ("revision", models.PositiveIntegerField(default=1)),
                ("squad", models.ForeignKey(
                    on_delete=django.db.models.deletion.CASCADE, related_name="lineups", to="toptenpercent.squad",
                )),
            ],
            options={
                "constraints": [
                    models.UniqueConstraint(fields=("squad", "gameweek"), name="unique_squad_gameweek_lineup"),
                ],
            },
        ),
    ]
