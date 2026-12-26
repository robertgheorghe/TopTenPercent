from collections import Counter
from http.client import HTTPException

from django.db import transaction
from django.db.models import F
from django.utils import timezone
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import JSONParser
from rest_framework.response import Response

from fpl.identity import POSITION_COUNTS
from fpl.lineups import gameweek_window
from fpl.transfers import MAX_AMOUNT, available_transfers, transfer_impact

from .lineups import calendar
from .market import market_price_payload, market_revision
from .models import CompletedTransfer, PlayerCatalog, Squad


def valid_amount(value, minimum):
    return type(value) is int and minimum <= value <= MAX_AMOUNT


def squad_payload(squad):
    if not squad:
        return None
    return {
        "bank": squad.bank, "picks": squad.picks, "revision": squad.revision,
        "history": list(squad.transfers.order_by("-id").values(
            "id", "recorded_at", "outgoing", "incoming", "selling_price",
            "purchase_price", "bank_before", "bank_after",
            "batch_revision", "gameweek", "free_before", "free_after", "estimated_hit",
        )),
    }


def over_limit(catalog, ids):
    # Older catalogs only have a unique club code. A verified refresh supplies
    # the current numeric club of every catalog player in a single revision.
    teams = catalog.current_teams
    clubs = {p["id"]: teams[str(p["id"])]["id"] if teams else p["club"]
             for p in catalog.players}
    return any(count > 3 for count in Counter(clubs[pid] for pid in ids).values())


def locked_squad(data):
    # Lock the season even on first save, when the squad row doesn't exist yet.
    if not isinstance(data, dict) or type(data.get("season")) is not int:
        return None, None, Response({"detail": "Select a season from the catalog."}, status=400)
    catalog = (PlayerCatalog.objects.select_for_update().defer("scouting", "market_prices")
               .annotate(current_teams=F("scouting__teams")).order_by("-season").first())
    if catalog is None or catalog.season != data["season"]:
        return None, None, Response({"detail": "The active season changed. Reload the page."}, status=409)
    squad = Squad.objects.filter(catalog=catalog).first()
    revision = data.get("revision", 0)
    if type(revision) is not int or revision != (squad.revision if squad else 0):
        return None, None, Response({"detail": "The saved squad changed. Reload before saving."}, status=409)
    if data.get("checked_at") != market_revision(catalog):
        return None, None, Response({"detail": "FPL data changed. Refresh and check the prices again."}, status=409)
    return catalog, squad, None


def transfer_calendar(season):
    try:
        return calendar(season)[1]
    except (OSError, HTTPException, KeyError, TypeError, ValueError, AttributeError, OverflowError):
        return None


def allowance(events, squad):
    now = timezone.now()
    event, _ = gameweek_window(events, now)
    upcoming = event["id"] if event else None
    return {
        "upcoming": upcoming,
        "last": max(events),
        "deadline": event["deadline_time"] if event else None,
        "server_time": now.isoformat(),
        "revision": squad.revision if squad else 0,
        "free_transfers": available_transfers(
            squad.free_transfers, squad.allowance_gameweek, upcoming,
        ) if squad else None,
    }


def check_allowance(data, window):
    # Balance-only corrections do not invalidate the squad revision or draft.
    for key in ("upcoming", "free_transfers"):
        if key not in data or (data[key] is not None and type(data[key]) is not int):
            return Response({"detail": "Check the gameweek and free transfers."}, status=400)
        if data[key] != window[key]:
            return Response({"detail": "The deadline or free transfers changed. Reload and review."}, status=409)
    if "override" in data and (type(data["override"]) is not int or not 0 <= data["override"] <= 5):
        return Response({"detail": "Set free transfers between zero and five."}, status=400)


def calendar_error():
    return Response({"detail": "Couldn’t verify FPL deadlines. Try again shortly."}, status=502)


@api_view(["GET", "PUT", "PATCH"])
@parser_classes([JSONParser])
def squad_setup(request):
    if request.method == "GET":
        catalog = PlayerCatalog.objects.select_related("squad").order_by("-season").first()
        if catalog is None:
            return Response({"catalog": None, "squad": None})
        return Response({
            "catalog": {
                "season": catalog.season,
                "captured_at": catalog.captured_at.isoformat(),
                "players": catalog.players,
                "market_prices": market_price_payload(catalog),
            },
            "squad": squad_payload(getattr(catalog, "squad", None)),
        })

    data = request.data
    events = None
    if request.method == "PATCH" or (isinstance(data, dict) and "override" in data):
        if not isinstance(data, dict) or type(data.get("season")) is not int or "override" not in data:
            return Response({"detail": "Select a season and set free transfers."}, status=400)
        events = transfer_calendar(data["season"])
        if not events:
            return calendar_error()
    return save_squad(data, events, request.method == "PATCH")


@transaction.atomic
def save_squad(data, events, balance_only):
    catalog, squad, conflict = locked_squad(data)
    if conflict is not None:
        return conflict
    if events:
        window = allowance(events, squad)
        conflict = check_allowance(data, window)
        if conflict is not None:
            return conflict
        if not squad or window["upcoming"] in (None, 1):
            return Response({"detail": "Set a balance for a saved squad from GW2 onwards."}, status=400)
        squad.free_transfers = data["override"]
        squad.allowance_gameweek = window["upcoming"]
        if balance_only:
            squad.save(update_fields=["free_transfers", "allowance_gameweek"])
            return Response(allowance(events, squad))

    bank, picks = data.get("bank"), data.get("picks")
    if not valid_amount(bank, 0):
        return Response({"detail": "Bank must be a non-negative integer in £0.1m units."}, status=400)
    if not isinstance(picks, list) or len(picks) != sum(POSITION_COUNTS.values()):
        return Response({"detail": "Choose exactly 15 players."}, status=400)

    positions = {player["id"]: player["position"] for player in catalog.players}
    seen = set()
    cleaned = []
    for pick in picks:
        if not isinstance(pick, dict):
            return Response({"detail": "Each pick must contain a player and a purchase price."}, status=400)
        player_id, price = pick.get("player_id"), pick.get("purchase_price")
        if type(player_id) is not int or player_id not in positions:
            return Response({"detail": "Choose players from this season’s catalog."}, status=400)
        if player_id in seen:
            return Response({"detail": "Choose each player only once."}, status=400)
        if not valid_amount(price, 1):
            return Response({"detail": "Each purchase price must be a positive integer in £0.1m units."}, status=400)
        seen.add(player_id)
        cleaned.append({"player_id": player_id, "purchase_price": price})
    if Counter(positions[player_id] for player_id in seen) != POSITION_COUNTS:
        return Response({"detail": "Choose 2 goalkeepers, 5 defenders, 5 midfielders and 3 forwards."}, status=400)

    cleaned.sort(key=lambda pick: positions[pick["player_id"]])
    if over_limit(catalog, seen) and data.get("confirm_existing_excess") is not True:
        return Response({"detail": "Confirm the existing squad has more than three players at one club."}, status=400)
    if squad is None:
        squad = Squad(catalog=catalog)
    else:
        squad.revision += 1
    squad.bank, squad.picks = bank, cleaned
    squad.save()
    return Response(squad_payload(squad))


@api_view(["GET", "POST"])
@parser_classes([JSONParser])
def completed_transfer(request):
    if request.method == "GET":
        catalog = PlayerCatalog.objects.only("season").order_by("-season").first()
        if not catalog:
            return Response({"detail": "Select a season from the catalog."}, status=400)
        events = transfer_calendar(catalog.season)
        if not events:
            return calendar_error()
        squad = Squad.objects.filter(catalog=catalog).first()
        return Response({"season": catalog.season, **allowance(events, squad)})

    data = request.data
    if not isinstance(data, dict) or type(data.get("season")) is not int:
        return Response({"detail": "Select a season from the catalog."}, status=400)
    events = transfer_calendar(data["season"])
    if not events:
        return calendar_error()
    return confirm_moves(data, events)


@transaction.atomic
def confirm_moves(data, events):
    catalog, squad, conflict = locked_squad(data)
    if conflict is not None:
        return conflict
    if squad is None:
        return Response({"detail": "Save the starting squad first."}, status=409)
    window = allowance(events, squad)
    conflict = check_allowance(data, window)
    if conflict is not None:
        return conflict
    gw = data.get("gameweek")
    if type(gw) is not int or not 1 <= gw <= (window["upcoming"] or window["last"]):
        return Response({"detail": "Choose the upcoming or an earlier gameweek."}, status=400)
    moves = data.get("moves", [data])
    if not isinstance(moves, list) or not 1 <= len(moves) <= len(squad.picks):
        return Response({"detail": "Choose between 1 and 15 moves."}, status=400)

    positions = {p["id"]: p["position"] for p in catalog.players}
    owned = {pick["player_id"]: i for i, pick in enumerate(squad.picks)}
    sold, bought = set(), set()
    bank_after = squad.bank
    records = []
    for move in moves:
        if not isinstance(move, dict):
            return Response({"detail": "Each move needs two players and prices."}, status=400)
        outgoing, incoming = move.get("outgoing"), move.get("incoming")
        sale, cost = move.get("selling_price"), move.get("purchase_price")
        if not valid_amount(sale, 1) or not valid_amount(cost, 1):
            return Response({"detail": "Enter both actual prices in positive £0.1m units."}, status=400)
        if (type(outgoing) is not int or type(incoming) is not int or outgoing not in owned
                or outgoing in sold or incoming in owned or incoming in bought
                or positions.get(incoming) != positions[outgoing]):
            return Response({"detail": "Choose distinct owned and new players in matching positions."}, status=400)
        sold.add(outgoing)
        bought.add(incoming)
        bank_after += sale - cost
        squad.picks[owned[outgoing]] = {"player_id": incoming, "purchase_price": cost}
        records.append(CompletedTransfer(
            squad=squad, outgoing=outgoing, incoming=incoming, selling_price=sale,
            purchase_price=cost, bank_before=squad.bank, batch_revision=squad.revision + 1, gameweek=gw,
        ))

    if over_limit(catalog, (owned.keys() - sold) | bought):
        return Response({"detail": "The resulting squad exceeds three players from one club."}, status=400)
    if not valid_amount(bank_after, 0):
        return Response({"detail": "The transfer would leave an invalid bank balance."}, status=400)

    current = gw == window["upcoming"]
    before = data.get("override", window["free_transfers"] if current else None) if gw > 1 else None
    after, hit = transfer_impact(before, len(moves), gw)
    if current and after is not None:
        squad.free_transfers, squad.allowance_gameweek = after, gw
    for record in records:
        record.bank_after = bank_after
        record.free_before, record.free_after, record.estimated_hit = before, after, hit
    CompletedTransfer.objects.bulk_create(records)
    squad.bank = bank_after
    squad.revision += 1
    squad.save()
    return Response(squad_payload(squad), status=201)
