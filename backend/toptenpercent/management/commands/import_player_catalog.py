from datetime import datetime
import json
import sys

from django.core.management.base import BaseCommand, CommandError

from fpl.fetch import BASE
from fpl.identity import by_id, club_names, text_field
from toptenpercent.models import PlayerCatalog
from toptenpercent.squads import POSITION_COUNTS


class Command(BaseCommand):
    help = "Import the official bootstrap player catalog from a TopTenPercent snapshot on stdin."

    def handle(self, *args, **options):
        try:
            snapshot = json.load(sys.stdin)
            observation = snapshot["observations"]["bootstrap-static/"]
            if observation["url"] != BASE + "bootstrap-static/":
                raise ValueError("expected official FPL bootstrap data")
            captured_at = datetime.fromisoformat(observation["fetched_at"])
            bootstrap = observation["payload"]
            first_deadline = datetime.fromisoformat(
                by_id(bootstrap["events"])[1]["deadline_time"]
            )
            season = first_deadline.year
            if (
                captured_at.utcoffset() is None or first_deadline.utcoffset() is None
                or snapshot["season"] != f"{season}/{(season + 1) % 100:02d}"
            ):
                raise ValueError("expected dated data with a matching season")

            clubs = club_names(bootstrap["teams"])
            players = {}
            for player_id, element in by_id(bootstrap["elements"]).items():
                position = element["element_type"]
                if type(position) is not int or position not in POSITION_COUNTS:
                    raise ValueError("invalid player position")
                if type(element["team"]) is not int or element["team"] not in clubs:
                    raise ValueError("invalid player club")
                first = text_field(element["first_name"])
                last = text_field(element["second_name"])
                players[player_id] = {
                    "id": player_id,
                    "name": text_field(element["web_name"]),
                    "full_name": f"{first} {last}",
                    "position": position,
                    "club": clubs[element["team"]],
                }
            for position, minimum in POSITION_COUNTS.items():
                if sum(player["position"] == position for player in players.values()) < minimum:
                    raise ValueError("catalog cannot fill a 15-player squad")
        except (KeyError, TypeError, ValueError, AttributeError) as error:
            raise CommandError(f"Invalid official snapshot: {error}") from error

        ordered = sorted(players.values(), key=lambda player: (player["name"].casefold(), player["id"]))
        catalog, created = PlayerCatalog.objects.get_or_create(season=season, defaults={
            "first_deadline": first_deadline,
            "captured_at": captured_at,
            "players": ordered,
        })
        if not created and (catalog.captured_at != captured_at or catalog.players != ordered):
            raise CommandError(f"Season {season} already has a fixed catalog.")
        self.stdout.write(f"{'Imported' if created else 'Already imported'} {len(ordered)} players for {season}.")
