from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from http.client import HTTPException

from django.core import signing
from django.core.cache import cache
from django.db import transaction
from django.utils import timezone
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import JSONParser
from rest_framework.response import Response

from fpl.fetch import fetch_observation
from fpl.identity import POSITION_COUNTS, by_id, club_names
from fpl.lineups import (
    CHIPS, chip_window, default_lineup, gameweek_results, gameweek_window, lineup_points, pick_context, validate_lineup,
)
from fpl.scouting import integer, schedule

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


def season_fixtures(catalog, bootstrap, events):
    # Only a complete season can distinguish a blank from a missing match.
    rows = official(catalog.season, "fixtures/", 60)
    coverage = PlayerCatalog.objects.values_list("scouting__coverage", flat=True).get(pk=catalog.pk)
    by_week, _ = schedule(rows, events, club_names(bootstrap["teams"]), coverage or {})
    return by_week


def current_catalog(season, *, lock=False):
    query = PlayerCatalog.objects.defer("scouting", "market_prices").order_by("-season")
    if lock:
        query = query.select_for_update()
    catalog = query.first()
    return catalog if catalog and catalog.season == season else None


def lineup_record(squad, gw):
    return GameweekLineup.objects.filter(squad=squad, gameweek=gw).first()


def other_chips(season, gw):
    # Include the upcoming lineup when checking a correction to an earlier week.
    weeks = GameweekLineup.objects.filter(squad_id=season, gameweek__range=chip_window(gw))
    return dict(weeks.exclude(gameweek=gw).exclude(chip="").values_list("chip", "gameweek"))


def duplicate_chip(used, chip):
    return Response({"detail": f"Chip already used in GW{used[chip]}. Remove it there first.",
                     "used_chips": used}, status=409)


def same_squad(picks, ids):
    return picks and set(picks["starters"] + picks["bench"]) == set(ids)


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
        chip = data.get("chip", record.chip if record else "")
        if chip not in CHIPS:
            return Response({"detail": "Unknown gameweek chip."}, status=400)
        used = other_chips(season, event["id"])
        if chip in used:
            return duplicate_chip(used, chip)
        if record:
            record.picks = picks
            record.pick_team_picks = picks
            record.chip = chip
            record.revision += 1
            record.save(update_fields=["picks", "pick_team_picks", "chip", "revision"])
        else:
            record = GameweekLineup.objects.create(
                squad=squad, gameweek=event["id"], picks=picks, pick_team_picks=picks, chip=chip,
            )
        return Response({"lineup": record.picks, "revision": record.revision, "chip": chip, "used_chips": used})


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
        previous = None
        if not record:
            previous = (squad.lineups.filter(gameweek__lt=gw, pick_team_picks__isnull=False)
                        .order_by("-gameweek").values_list("pick_team_picks", flat=True).first())
        positions = {player["id"]: player["position"] for player in catalog.players}
        saved = bool(record and same_squad(record.picks, owned))
        if saved:
            picks = record.picks
        elif same_squad(previous, owned):
            picks = previous
        else:
            picks = default_lineup(owned, positions)
        return Response({
            **response, "lineup": picks, "saved": saved, "squad_changed": bool(record and not saved),
            "chip": record.chip if record else "", "used_chips": other_chips(season, gw),
            "revision": record.revision if record else 0, "squad_revision": squad.revision,
            **pick_context(owned, season_fixtures(catalog, bootstrap, events)[gw], bootstrap),
        })
    except (OSError, HTTPException, KeyError, TypeError, ValueError, AttributeError):
        return Response({"detail": "Couldn’t verify the FPL deadline or fixtures. Try again."}, status=502)


@transaction.atomic
def save_transfer_hit(data, season, events, gameweek):
    if not isinstance(data, dict) or any(type(data.get(key)) is not int
                                         for key in ("gameweek", "previous_hit", "transfer_hit")):
        return Response({"detail": "Refresh points before adjusting transfer hits."}, status=400)
    previous, hit = data["previous_hit"], data["transfer_hit"]
    if (not 0 <= previous <= 2_147_483_647 or not 0 <= hit <= 2_147_483_647
            or hit % 4 or (hit != 0 and abs(hit - previous) != 4)):
        return Response({"detail": "Adjust hits by four points or clear them."}, status=400)

    catalog = current_catalog(season, lock=True)
    _, event = gameweek_window(events, timezone.now())
    if gameweek is None and event:
        gameweek = event["id"]
    if not catalog or not event or gameweek > event["id"] or gameweek != data["gameweek"]:
        return Response({"detail": "The active gameweek changed. Refresh points."}, status=409)
    # A hit belongs to the locked lineup, independent of later squad revisions and estimates.
    updated = GameweekLineup.objects.filter(
        squad_id=catalog.pk, gameweek=gameweek, transfer_hit=previous,
    ).update(transfer_hit=hit)
    if not updated:
        return Response({"detail": "The lineup or transfer hit changed. Refresh points."}, status=409)
    return Response({"gameweek": gameweek, "transfer_hit": hit})


def manual_squad(ids, positions, catalog):
    if (not isinstance(ids, list) or len(ids) != 15
            or any(type(pid) is not int or pid not in positions for pid in ids)
            or len(set(ids)) != 15):
        raise ValueError("Select 15 different players from this season.")
    if Counter(positions[pid] for pid in ids) != POSITION_COUNTS:
        raise ValueError("Choose two goalkeepers, five defenders, five midfielders and three forwards.")
    teams = PlayerCatalog.objects.values_list("scouting__teams", flat=True).get(pk=catalog.pk)
    clubs = {p["id"]: teams[str(p["id"])]["id"] if teams else p["club"] for p in catalog.players}
    if max(Counter(clubs[pid] for pid in ids).values()) > 3:
        raise ValueError("Choose at most three players per club.")
    return ids


def historical_picks(data, record, positions, catalog):
    if "players" in data and record is None:
        return default_lineup(manual_squad(data["players"], positions, catalog), positions)
    if record:
        owned = record.picks["starters"] + record.picks["bench"]
    else:
        if not isinstance(data.get("starters"), list) or not isinstance(data.get("bench"), list):
            raise ValueError("Choose 11 starters and four substitutes.")
        owned = manual_squad(data["starters"] + data["bench"], positions, catalog)
    return validate_lineup(data, owned, positions)


def scored_week(catalog, bootstrap, events, gw, picks, positions, chip, *, fixtures=None):
    if fixtures is None:
        fixtures = season_fixtures(catalog, bootstrap, events)[gw]
    started = any(f.get("started") is True or f.get("finished") is True for f in fixtures.values())
    event = events[gw]
    final = event.get("data_checked") is True and event.get("finished") is True and all(
        fixture.get("finished") is True for fixture in fixtures.values()
    )
    live = official(catalog.season, f"event/{gw}/live/", 45) if started or final else {"elements": []}
    results = gameweek_results(picks["starters"] + picks["bench"], fixtures, bootstrap, live)
    return {
        "lineup": picks, "results": results,
        "status": "final" if final else "provisional" if started else "awaiting",
        "score": lineup_points(picks, positions, results, final, chip) if picks["captain"] else None,
    }


@api_view(["GET"])
def season_points(request, season):
    catalog = current_catalog(season)
    if catalog is None:
        return Response({"detail": "The active season changed. Reload the page."}, status=409)
    try:
        bootstrap, events = calendar(season)
        _, latest = gameweek_window(events, timezone.now())
        if not latest:
            return Response({"weeks": []})
        records = {r.gameweek: r for r in GameweekLineup.objects.filter(
            squad_id=season, gameweek__lte=latest["id"],
        )}
        fixtures = season_fixtures(catalog, bootstrap, events) if records else {}
        positions = {player["id"]: player["position"] for player in catalog.players}
    except (OSError, HTTPException, KeyError, TypeError, ValueError, AttributeError):
        return Response({"detail": "Couldn’t verify the FPL calendar or fixtures. Try again."}, status=502)

    def summary(gw):
        row = {"gameweek": gw, "average_entry_score": integer(events[gw].get("average_entry_score"), 0)}
        record = records.get(gw)
        if not record:
            return {**row, "status": "missing"}
        row.update(chip=record.chip, transfer_hit=record.transfer_hit)
        try:
            week = scored_week(catalog, bootstrap, events, gw, record.picks, positions, record.chip,
                               fixtures=fixtures[gw])
            score = week["score"]
            return {**row, "status": week["status"],
                    "score": {key: score[key] for key in ("total", "incomplete", "chip_gain")}}
        except (OSError, HTTPException, KeyError, TypeError, ValueError, AttributeError):
            # One failed event feed must not erase the other weeks or imply zero points.
            return {**row, "status": "unavailable"}

    # All database reads and schedule validation happen once, before the event requests.
    with ThreadPoolExecutor(max_workers=6) as pool:
        return Response({"weeks": list(pool.map(summary, range(1, latest["id"] + 1)))})


def conflict():
    return Response({"detail": "This lineup changed. Refresh points and review it again."}, status=409)


@transaction.atomic
def save_history(catalog, payload):
    # No FPL requests inside the transaction. The same lock also serializes first saves.
    active = current_catalog(catalog.season, lock=True)
    if not active or active.prices_checked_at != catalog.prices_checked_at:
        return Response({"detail": "The catalog changed. Reload and review the lineup."}, status=409)
    gw = payload["gameweek"]
    record = GameweekLineup.objects.filter(squad_id=active.pk, gameweek=gw).first()
    if payload["revision"] != (record.revision if record else 0):
        return conflict()
    chip = payload["chip"]
    # Another week can claim this chip between preview and confirmation.
    payload["used_chips"] = other_chips(active.pk, gw)
    if chip in payload["used_chips"]:
        return duplicate_chip(payload["used_chips"], chip)
    if record:
        record.picks = payload["lineup"]
        record.chip = chip
        record.revision += 1
        record.save(update_fields=["picks", "chip", "revision"])
    else:
        record = GameweekLineup.objects.create(squad_id=active.pk, gameweek=gw, picks=payload["lineup"], chip=chip)
        for week in payload["weeks"]:
            if week["id"] == gw:
                week["saved"] = True
    return Response({**payload, "revision": record.revision, "transfer_hit": record.transfer_hit})


@api_view(["GET", "PATCH", "POST", "PUT"])
@parser_classes([JSONParser])
def points(request, season, gameweek=None):
    catalog = current_catalog(season)
    if catalog is None:
        return Response({"detail": "The active season changed. Reload the page."}, status=409)
    try:
        bootstrap, events = calendar(season)
        _, latest = gameweek_window(events, timezone.now())
        if not latest and gameweek is None and request.method == "GET":
            return Response({"gameweek": None, "lineup": None})
        if not latest or (gameweek is not None and not 1 <= gameweek <= latest["id"]):
            return Response({"detail": "Choose a locked gameweek."}, status=409)
        gw = gameweek if gameweek is not None else latest["id"]
        if request.method == "PATCH":
            return save_transfer_hit(request.data, season, events, gameweek)

        squad_exists = Squad.objects.filter(catalog=catalog).exists()
        records = GameweekLineup.objects.filter(squad_id=season, gameweek__lte=latest["id"])
        record = records.filter(gameweek=gw).first()
        saved_weeks = set(records.values_list("gameweek", flat=True))
        revision = record.revision if record else 0
        editable = squad_exists and events[gw].get("finished") is True
        payload = {
            "gameweek": gw, "editable": editable, "revision": revision,
            "chip": record.chip if record else "", "used_chips": other_chips(season, gw),
            "average_entry_score": integer(events[gw].get("average_entry_score"), 0),
            "transfer_hit": record.transfer_hit if record else 0,
            "weeks": [{"id": n, "saved": n in saved_weeks, "finished": events[n].get("finished") is True}
                      for n in range(latest["id"], 0, -1)],
        }
        positions = {player["id"]: player["position"] for player in catalog.players}
        if request.method == "GET":
            if not record:
                return Response({**payload, "lineup": None})
            return Response({**payload, **scored_week(catalog, bootstrap, events, gw, record.picks, positions, record.chip)})

        if not editable or gameweek is None:
            return Response({"detail": "Choose a finished gameweek with a saved season squad."}, status=409)
        data = request.data
        if (not isinstance(data, dict) or type(data.get("revision")) is not int
                or type(data.get("gameweek", gw)) is not int or data.get("gameweek", gw) != gw):
            return Response({"detail": "Refresh points before editing."}, status=400)
        if data["revision"] != revision:
            return conflict()
        try:
            picks = historical_picks(data, record, positions, catalog)
        except ValueError as error:
            return Response({"detail": str(error)}, status=400)
        chip = data.get("chip", payload["chip"])
        if chip not in CHIPS:
            return Response({"detail": "Unknown gameweek chip."}, status=400)
        payload["chip"] = chip
        payload.update(scored_week(catalog, bootstrap, events, gw, picks, positions, chip))
        if not payload["score"]:
            if request.method == "POST":
                return Response(payload)  # Manual squad ready for captain selection.
            return Response({"detail": "Choose captain and vice, then preview."}, status=400)

        # Bind confirmation to the previewed week, exact picks and scoring outcome.
        review = [season, gw, revision, picks, chip, payload["score"]]
        if request.method == "POST":
            if record:
                payload["before"] = lineup_points(
                    record.picks, positions, payload["results"], payload["status"] == "final", record.chip,
                )
            return Response({**payload, "preview": signing.dumps(review, salt="points-preview")})
        try:
            token = data.get("preview")
            if not isinstance(token, str) or signing.loads(token, salt="points-preview") != review:
                raise signing.BadSignature
        except signing.BadSignature:
            return Response({"detail": "Preview the latest result before saving."}, status=409)
        return save_history(catalog, payload)
    except (OSError, HTTPException, KeyError, TypeError, ValueError, AttributeError):
        return Response({"detail": "Couldn’t load official gameweek points. Try again."}, status=502)
