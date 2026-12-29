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
    free_transfers = models.PositiveSmallIntegerField(null=True)
    allowance_gameweek = models.PositiveSmallIntegerField(null=True)


class CompletedTransfer(models.Model):
    squad = models.ForeignKey(Squad, on_delete=models.PROTECT, related_name="transfers")
    recorded_at = models.DateTimeField(auto_now_add=True)
    outgoing = models.PositiveIntegerField()
    incoming = models.PositiveIntegerField()
    selling_price = models.PositiveIntegerField()
    purchase_price = models.PositiveIntegerField()
    bank_before = models.PositiveIntegerField()
    bank_after = models.PositiveIntegerField()
    # One squad revision per confirmation. Older records have no known gameweek.
    batch_revision = models.PositiveIntegerField(null=True)
    gameweek = models.PositiveSmallIntegerField(null=True)
    free_before = models.PositiveSmallIntegerField(null=True)
    free_after = models.PositiveSmallIntegerField(null=True)
    estimated_hit = models.PositiveSmallIntegerField(null=True)


class GameweekLineup(models.Model):
    squad = models.ForeignKey(Squad, on_delete=models.CASCADE, related_name="lineups")
    gameweek = models.PositiveSmallIntegerField()
    picks = models.JSONField()
    # Only pre-deadline selections can seed a future Pick Team draft.
    pick_team_picks = models.JSONField(null=True)
    revision = models.PositiveIntegerField(default=1)
    transfer_hit = models.PositiveIntegerField(default=0)
    chip = models.CharField(max_length=2, blank=True, default="")

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["squad", "gameweek"], name="unique_squad_gameweek_lineup"),
            models.CheckConstraint(condition=models.Q(chip__in=["", "bb", "tc"]), name="valid_lineup_chip"),
            models.UniqueConstraint(fields=["squad", "chip"], condition=models.Q(gameweek__lte=19) & ~models.Q(chip=""),
                                    name="unique_first_half_chip"),
            models.UniqueConstraint(fields=["squad", "chip"], condition=models.Q(gameweek__gte=20) & ~models.Q(chip=""),
                                    name="unique_second_half_chip"),
        ]
