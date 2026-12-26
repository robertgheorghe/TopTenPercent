from django.db import migrations, models


class Migration(migrations.Migration):
    dependencies = [("toptenpercent", "0006_gameweeklineup")]

    operations = [
        migrations.AddField("squad", "free_transfers", models.PositiveSmallIntegerField(null=True)),
        migrations.AddField("squad", "allowance_gameweek", models.PositiveSmallIntegerField(null=True)),
        migrations.AddField("completedtransfer", "batch_revision", models.PositiveIntegerField(null=True)),
        migrations.AddField("completedtransfer", "gameweek", models.PositiveSmallIntegerField(null=True)),
        migrations.AddField("completedtransfer", "free_before", models.PositiveSmallIntegerField(null=True)),
        migrations.AddField("completedtransfer", "free_after", models.PositiveSmallIntegerField(null=True)),
        migrations.AddField("completedtransfer", "estimated_hit", models.PositiveSmallIntegerField(null=True)),
    ]
