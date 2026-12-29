from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("toptenpercent", "0009_gameweeklineup_pick_team_picks")]

    operations = [
        migrations.AddField("gameweeklineup", "chip", models.CharField(blank=True, default="", max_length=2)),
        migrations.AddConstraint("gameweeklineup", models.CheckConstraint(
            condition=models.Q(chip__in=["", "bb", "tc"]), name="valid_lineup_chip",
        )),
        migrations.AddConstraint("gameweeklineup", models.UniqueConstraint(
            fields=["squad", "chip"], condition=models.Q(gameweek__lte=19) & ~models.Q(chip=""),
            name="unique_first_half_chip",
        )),
        migrations.AddConstraint("gameweeklineup", models.UniqueConstraint(
            fields=["squad", "chip"], condition=models.Q(gameweek__gte=20) & ~models.Q(chip=""),
            name="unique_second_half_chip",
        )),
    ]
