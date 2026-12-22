from django.db import migrations, models
import django.db.models.deletion


class Migration(migrations.Migration):
    dependencies = [("toptenpercent", "0004_squad_revision")]

    operations = [
        migrations.CreateModel(
            name="CompletedTransfer",
            fields=[
                ("id", models.AutoField(auto_created=True, primary_key=True, serialize=False,
                                        verbose_name="ID")),
                ("recorded_at", models.DateTimeField(auto_now_add=True)),
                ("outgoing", models.PositiveIntegerField()),
                ("incoming", models.PositiveIntegerField()),
                ("selling_price", models.PositiveIntegerField()),
                ("purchase_price", models.PositiveIntegerField()),
                ("bank_before", models.PositiveIntegerField()),
                ("bank_after", models.PositiveIntegerField()),
                ("squad", models.ForeignKey(on_delete=django.db.models.deletion.PROTECT,
                                             related_name="transfers", to="toptenpercent.squad")),
            ],
        ),
    ]
