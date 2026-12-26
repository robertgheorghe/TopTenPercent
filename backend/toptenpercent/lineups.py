from datetime import datetime
from http.client import HTTPException

from django.core.cache import cache
from django.db import transaction
from django.utils import timezone
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import JSONParser
from rest_framework.response import Response

from fpl.fetch import fetch_observation
from fpl.identity import by_id, club_names
from fpl.lineups import (
    default_lineup, gameweek_results, gameweek_window, lineup_points, pick_context, validate_lineup,
)
from fpl.scouting import schedule

from .models import GameweekLineup, PlayerCatalog, Squad


def official(season, path, ttl):
    key = f"lineup-fpl:{season}:{path}"
    payload = cache.get(key)
    if payload is None:
        payload = fetch_observation(path, timeout=5)["payload"]
        cache.set(key, payload, timeout=ttl)
    return payload


def calendar(season):
    bootstrap = official(season, "bootstrap-static/", 60)
    events = by_id(bootstrap["events"])
    if set(events) != set(range(1, 2 * len(bootstrap["teams"]) - 1)):
        raise ValueError("Incomplete calendar")
    deadlines = [datetime.fromisoformat(events[gw]["deadline_time"]) for gw in sorted(events)]
    if any(deadline.utcoffset() is None for deadline in deadlines):
        raise ValueError("Deadline without time zone")
    if any(a >= b for a, b in zip(deadlines, deadlines[1:])):
        raise ValueError("Gameweek deadlines out of order")
    if datetime.fromisoformat(events[1]["deadline_time"]).year != season:
        raise ValueError("Different FPL season")
    return bootstrap, events


def fixture_list(catalog, bootstrap, events, gw):
    # Only a complete season can distinguish a blank from a missing match.
    rows = official(catalog.season, "fixtures/", 60)
    coverage = PlayerCatalog.objects.values_list("scouting__coverage", flat=True).get(pk=catalog.pk)
    by_week, _ = schedule(rows, events, club_names(bootstrap["teams"]), coverage or {})
    return by_week[gw]


def current_catalog(season, *, lock=False):
    query = PlayerCatalog.objects.defer("scouting", "market_prices").order_by("-season")
    if lock:
        query = query.select_for_update()
    catalog = query.first()
    return catalog if catalog and catalog.season == season else None


def lineup_record(squad, gw):
    return GameweekLineup.objects.filter(squad=squad, gameweek=gw).first()


def same_squad(record, ids):
    return record and set(record.picks["starters"] + record.picks["bench"]) == set(ids)


def save_lineup(request, season, events):
    data = request.data
    if not isinstance(data, dict) or any(type(data.get(field)) is not int
                                         for field in ("gameweek", "squad_revision", "revision")):
        return Response({"detail": "Reload the lineup before saving."}, status=400)

    # Share the squad-save lock. Check the official deadline after acquiring it.
    with transaction.atomic():
        catalog = current_catalog(season, lock=True)
        if catalog is None:
            return Response({"detail": "The active season changed. Reload the page."}, status=409)
        event, _ = gameweek_window(events, timezone.now())
        if event is None or event["id"] != data["gameweek"]:
            return Response({"detail": "This gameweek is locked. Reload to pick the next gameweek."}, status=409)
        squad = Squad.objects.filter(catalog=catalog).first()
        if squad is None or squad.revision != data["squad_revision"]:
            return Response({"detail": "The saved squad changed. Reload before saving your lineup."}, status=409)
        owned = [pick["player_id"] for pick in squad.picks]
        positions = {player["id"]: player["position"] for player in catalog.players}
        try:
            picks = validate_lineup(data, owned, positions)
        except ValueError as error:
            return Response({"detail": str(error)}, status=400)
        record = lineup_record(squad, event["id"])
        if data["revision"] != (record.revision if record else 0):
            return Response({"detail": "The lineup changed in another tab. Reload before saving."}, status=409)
        if record:
            record.picks = picks
            record.revision += 1
            record.save(update_fields=["picks", "revision"])
        else:
            record = GameweekLineup.objects.create(squad=squad, gameweek=event["id"], picks=picks)
        return Response({"lineup": record.picks, "revision": record.revision})


@api_view(["GET", "PUT"])
@parser_classes([JSONParser])
def lineup(request, season):
    catalog = current_catalog(season)
    if catalog is None:
        return Response({"detail": "The active season changed. Reload the page."}, status=409)
    try:
        bootstrap, events = calendar(season)
        if request.method == "PUT":
            return save_lineup(request, season, events)
        now = timezone.now()
        event, _ = gameweek_window(events, now)
        squad = Squad.objects.filter(catalog=catalog).first()
        response = {"gameweek": None, "lineup": None, "server_time": now.isoformat()}
        if event is None:
            return Response(response)
        gw = event["id"]
        response["gameweek"] = {"id": gw, "deadline": event["deadline_time"]}
        if squad is None:
            return Response(response)
        owned = [pick["player_id"] for pick in squad.picks]
        record = lineup_record(squad, gw)
        previous = squad.lineups.filter(gameweek__lt=gw).order_by("-gameweek").first() if not record else None
        positions = {player["id"]: player["position"] for player in catalog.players}
        saved = bool(same_squad(record, owned))
        if saved:
            picks = record.picks
        elif same_squad(previous, owned):
            picks = previous.picks
        else:
            picks = default_lineup(owned, positions)
        return Response({
            **response, "lineup": picks, "saved": saved, "squad_changed": bool(record and not saved),
            "revision": record.revision if record else 0, "squad_revision": squad.revision,
            **pick_context(owned, fixture_list(catalog, bootstrap, events, gw), bootstrap),
        })
    except (OSError, HTTPException, KeyError, TypeError, ValueError, AttributeError):
        return Response({"detail": "Couldn’t verify the FPL deadline or fixtures. Try again."}, status=502)


@transaction.atomic
def save_transfer_hit(data, season, events):
    if not isinstance(data, dict) or any(type(data.get(key)) is not int
                                         for key in ("gameweek", "previous_hit", "transfer_hit")):
        return Response({"detail": "Refresh points before adjusting transfer hits."}, status=400)
    previous, hit = data["previous_hit"], data["transfer_hit"]
    if (not 0 <= previous <= 2_147_483_647 or not 0 <= hit <= 2_147_483_647
            or hit % 4 or (hit != 0 and abs(hit - previous) != 4)):
        return Response({"detail": "Adjust hits by four points or clear them."}, status=400)

    catalog = current_catalog(season, lock=True)
    _, event = gameweek_window(events, timezone.now())
    if not catalog or not event or event["id"] != data["gameweek"]:
        return Response({"detail": "The active gameweek changed. Refresh points."}, status=409)
    # A hit belongs to the locked lineup, independent of later squad revisions and estimates.
    updated = GameweekLineup.objects.filter(
        squad_id=catalog.pk, gameweek=event["id"], transfer_hit=previous,
    ).update(transfer_hit=hit)
    if not updated:
        return Response({"detail": "The lineup or transfer hit changed. Refresh points."}, status=409)
    return Response({"gameweek": event["id"], "transfer_hit": hit})


@api_view(["GET", "PATCH"])
@parser_classes([JSONParser])
def points(request, season):
    catalog = current_catalog(season)
    if catalog is None:
        return Response({"detail": "The active season changed. Reload the page."}, status=409)
    try:
        bootstrap, events = calendar(season)
        if request.method == "PATCH":
            return save_transfer_hit(request.data, season, events)
        _, event = gameweek_window(events, timezone.now())
        if event is None:
            return Response({"gameweek": None, "lineup": None})
        gw = event["id"]
        squad = Squad.objects.filter(catalog=catalog).first()
        record = lineup_record(squad, gw) if squad else None
        if record is None:
            return Response({"gameweek": gw, "lineup": None})
        fixtures = fixture_list(catalog, bootstrap, events, gw)
        started = any(f.get("started") is True or f.get("finished") is True for f in fixtures.values())
        final = event.get("data_checked") is True and event.get("finished") is True and all(
            fixture.get("finished") is True for fixture in fixtures.values()
        )
        live = official(season, f"event/{gw}/live/", 45) if started or final else {"elements": []}
        ids = record.picks["starters"] + record.picks["bench"]
        results = gameweek_results(ids, fixtures, bootstrap, live)
        positions = {player["id"]: player["position"] for player in catalog.players}
        return Response({
            "gameweek": gw, "lineup": record.picks, "results": results,
            "transfer_hit": record.transfer_hit,
            "status": "final" if final else "provisional" if started else "awaiting",
            "score": lineup_points(record.picks, positions, results, final),
        })
    except (OSError, HTTPException, KeyError, TypeError, ValueError, AttributeError):
        return Response({"detail": "Couldn’t load official gameweek points. Try again."}, status=502)
