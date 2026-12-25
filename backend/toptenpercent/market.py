from http.client import HTTPException
from threading import Lock
from urllib.error import HTTPError

from django.core.cache import cache
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import JSONParser
from rest_framework.response import Response

from fpl.fetch import fetch_observation
from fpl.player_details import player_matches
from fpl.scouting import IncompleteRefresh, SeasonMismatch, collect_scouting, compare_player

from .models import PlayerCatalog

# One active season in the local Django process. Never hold a DB transaction
# while reading FPL. A conditional update also protects against other writers.
refresh_lock = Lock()


def market_revision(catalog):
    return catalog.prices_checked_at.isoformat() if catalog.prices_checked_at else None


def market_price_payload(catalog):
    scouting = catalog.scouting
    verified = "coverage" in scouting
    return {
        "prices": catalog.market_prices,
        "checked_at": market_revision(catalog),
        "teams": scouting.get("teams", {}),
        "stats": scouting.get("stats", {}) if verified else {},
        "provisional": scouting.get("provisional", False),
        "verified": verified,
    }


@api_view(["POST"])
@parser_classes([JSONParser])
def refresh_prices(request):
    data = request.data
    if not isinstance(data, dict) or type(data.get("season")) is not int:
        return Response({"detail": "Select a season from the catalog."}, status=400)
    if not refresh_lock.acquire(blocking=False):
        return Response({"detail": "An FPL refresh is already running. Try again shortly."}, status=409)
    try:
        catalog = PlayerCatalog.objects.order_by("-season").first()
        if catalog is None or catalog.season != data["season"]:
            return Response({"detail": "The active season changed. Reload the page."}, status=409)
        positions = {player["id"]: player["position"] for player in catalog.players}
        try:
            checked_at, prices, scouting, additions = collect_scouting(
                fetch_observation, catalog.season, set(positions), positions=positions,
                previous=catalog.scouting.get("coverage"),
            )
        except SeasonMismatch:
            return Response({"detail": "Official FPL data is for a different season."}, status=409)
        except IncompleteRefresh as error:
            return Response({"detail": str(error)}, status=502)
        except HTTPError as error:
            if error.code == 429:
                return Response({"detail": "FPL is limiting requests. Wait before refreshing again."}, status=429)
            return Response({"detail": "FPL could not supply the data. Try again later."}, status=502)
        except (OSError, HTTPException, KeyError, TypeError, ValueError, AttributeError, OverflowError):
            return Response({"detail": "Couldn’t verify the FPL data. Try again later."}, status=502)

        if catalog.prices_checked_at is None or checked_at > catalog.prices_checked_at:
            PlayerCatalog.objects.filter(
                pk=catalog.pk, prices_checked_at=catalog.prices_checked_at,
            ).update(players=catalog.players + additions, market_prices=prices,
                     prices_checked_at=checked_at, scouting=scouting)
        catalog.refresh_from_db(fields=["players", "market_prices", "prices_checked_at", "scouting"])
        return Response({**market_price_payload(catalog), "players": catalog.players})
    finally:
        refresh_lock.release()


@api_view(["GET"])
def player_comparison(request, season, current, candidate):
    weeks = request.query_params.get("weeks", "6")
    if weeks not in ("3", "6"):
        return Response({"detail": "Choose the last 3 or 6 completed gameweeks."}, status=400)
    catalog = PlayerCatalog.objects.order_by("-season").first()
    if catalog is None or catalog.season != season:
        return Response({"detail": "The active season changed. Reload the page."}, status=409)
    positions = {player["id"]: player["position"] for player in catalog.players}
    if current == candidate or current not in positions or positions[current] != positions.get(candidate):
        return Response({"detail": "Choose two different players in the same position."}, status=400)

    snapshot = catalog.scouting if "coverage" in catalog.scouting else {}
    recent = snapshot.get("recent", [])[-int(weeks):]
    return Response({
        "season": season,
        "checked_at": market_revision(catalog),
        "verified": bool(snapshot),
        "recent": recent,
        "upcoming": snapshot.get("upcoming", []),
        "players": [compare_player(snapshot, player_id, recent) for player_id in (current, candidate)],
    })


@api_view(["GET"])
def player_details(request, season, player_id):
    catalog = PlayerCatalog.objects.order_by("-season").first()
    if catalog is None or catalog.season != season:
        return Response({"detail": "The active season changed. Reload the page."}, status=409)
    if not any(player["id"] == player_id for player in catalog.players):
        return Response({"detail": "This player is unavailable in the active catalog."}, status=404)

    snapshot = catalog.scouting if "coverage" in catalog.scouting else {}
    revision = market_revision(catalog)
    profile = compare_player(snapshot, player_id, [])
    cache_key = f"player-history:{season}:{player_id}:{revision}"
    history = cache.get(cache_key)
    failed = False
    if history is None:
        history = []
        recent = snapshot.get("players", {}).get(str(player_id), {}).get("recent", {})
        if any(week.get("matches") for week in recent.values()):
            try:
                history = fetch_observation(f"element-summary/{player_id}/", timeout=6)["payload"]["history"]
                if not isinstance(history, list):
                    raise ValueError("Player history must contain match rows.")
                cache.set(cache_key, history, timeout=300)
            except (OSError, HTTPException, KeyError, TypeError, ValueError):
                history = []
                failed = True

    records = player_matches(snapshot, player_id, history)
    return Response({
        "season": season,
        "id": player_id,
        "checked_at": revision,
        "verified": bool(snapshot),
        "recent": records,
        "history_unavailable": failed,
        "upcoming": [
            {"gw": gw, "matches": matches}
            for gw, matches in zip(snapshot.get("upcoming", []), profile["upcoming"])
        ],
    })
