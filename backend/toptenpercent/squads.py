from collections import Counter

from django.db import transaction
from django.db.models import F
from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import JSONParser
from rest_framework.response import Response

from fpl.transfers import MAX_AMOUNT

from .market import market_price_payload, market_revision
from .models import CompletedTransfer, PlayerCatalog, Squad


POSITION_COUNTS = {1: 2, 2: 5, 3: 5, 4: 3}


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


@api_view(["GET", "PUT"])
@parser_classes([JSONParser])
@transaction.atomic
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
    catalog, squad, conflict = locked_squad(data)
    if conflict is not None:
        return conflict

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


@api_view(["POST"])
@parser_classes([JSONParser])
@transaction.atomic
def completed_transfer(request):
    data = request.data
    catalog, squad, conflict = locked_squad(data)
    if conflict is not None:
        return conflict
    if squad is None:
        return Response({"detail": "Save the starting squad first."}, status=409)
    outgoing, incoming = data.get("outgoing"), data.get("incoming")
    sale, cost = data.get("selling_price"), data.get("purchase_price")
    if not valid_amount(sale, 1) or not valid_amount(cost, 1):
        return Response({"detail": "Enter both actual prices in positive £0.1m units."}, status=400)
    positions = {p["id"]: p["position"] for p in catalog.players}
    owned = [pick["player_id"] for pick in squad.picks]
    if (type(outgoing) is not int or type(incoming) is not int or outgoing not in owned
            or incoming in owned or positions.get(incoming) != positions[outgoing]):
        return Response({"detail": "Choose an owned player and a new player in the same position."}, status=400)
    index = owned.index(outgoing)
    owned[index] = incoming
    if over_limit(catalog, owned):
        return Response({"detail": "The resulting squad exceeds three players from one club."}, status=400)
    bank_after = squad.bank + sale - cost
    if not valid_amount(bank_after, 0):
        return Response({"detail": "The transfer would leave an invalid bank balance."}, status=400)

    CompletedTransfer.objects.create(
        squad=squad, outgoing=outgoing, incoming=incoming, selling_price=sale,
        purchase_price=cost, bank_before=squad.bank, bank_after=bank_after,
    )
    squad.picks[index] = {"player_id": incoming, "purchase_price": cost}
    squad.bank = bank_after
    squad.revision += 1
    squad.save(update_fields=["bank", "picks", "revision"])
    return Response(squad_payload(squad), status=201)
