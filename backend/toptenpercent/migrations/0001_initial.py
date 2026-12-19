from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    initial = True
    dependencies = []
    operations = [
        migrations.CreateModel(
            name="PlayerCatalog",
            fields=[
                ("season", models.PositiveSmallIntegerField(primary_key=True, serialize=False)),
                ("first_deadline", models.DateTimeField()),
                ("captured_at", models.DateTimeField()),
                ("players", models.JSONField()),
            ],
        ),
        migrations.CreateModel(
            name="Squad",
            fields=[
                ("catalog", models.OneToOneField(
                    on_delete=django.db.models.deletion.PROTECT, primary_key=True,
                    related_name="squad", serialize=False, to="toptenpercent.playercatalog",
                )),
                ("bank", models.PositiveIntegerField()),
                ("picks", models.JSONField()),
            ],
        ),
    ]
