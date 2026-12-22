from django.db import models


class PlayerCatalog(models.Model):
    season = models.PositiveSmallIntegerField(primary_key=True)
    first_deadline = models.DateTimeField()
    captured_at = models.DateTimeField()
    players = models.JSONField()
    market_prices = models.JSONField(default=dict)
    prices_checked_at = models.DateTimeField(null=True)
    scouting = models.JSONField(default=dict)


class Squad(models.Model):
    catalog = models.OneToOneField(
        PlayerCatalog, primary_key=True, on_delete=models.PROTECT, related_name="squad",
    )
    bank = models.PositiveIntegerField()
    picks = models.JSONField()
    revision = models.PositiveIntegerField(default=1)
