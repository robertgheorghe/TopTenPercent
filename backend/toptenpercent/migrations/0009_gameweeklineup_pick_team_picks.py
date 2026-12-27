from django.db import migrations, models


def preserve_selections(apps, schema_editor):
    lineup = apps.get_model("toptenpercent", "GameweekLineup")
    lineup.objects.using(schema_editor.connection.alias).update(pick_team_picks=models.F("picks"))


class Migration(migrations.Migration):
    dependencies = [("toptenpercent", "0008_gameweeklineup_transfer_hit")]

    operations = [
        migrations.AddField("gameweeklineup", "pick_team_picks", models.JSONField(null=True)),
        migrations.RunPython(preserve_selections, migrations.RunPython.noop),
    ]
