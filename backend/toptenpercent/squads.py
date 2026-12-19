from collections import Counter

from rest_framework.decorators import api_view, parser_classes
from rest_framework.parsers import JSONParser
from rest_framework.response import Response

from .models import PlayerCatalog, Squad


POSITION_COUNTS = {1: 2, 2: 5, 3: 5, 4: 3}
MAX_AMOUNT = 2_147_483_647


def valid_amount(value, minimum):
    return type(value) is int and minimum <= value <= MAX_AMOUNT


def squad_payload(squad):
    return {"bank": squad.bank, "picks": squad.picks} if squad else None


@api_view(["GET", "PUT"])
@parser_classes([JSONParser])
def squad_setup(request):
    catalog = PlayerCatalog.objects.select_related("squad").order_by("-season").first()
    if request.method == "GET":
        if catalog is None:
            return Response({"catalog": None, "squad": None})
        return Response({
            "catalog": {
                "season": catalog.season,
                "captured_at": catalog.captured_at.isoformat(),
                "players": catalog.players,
            },
            "squad": squad_payload(getattr(catalog, "squad", None)),
        })

    data = request.data
    if not isinstance(data, dict):
        return Response({"detail": "Send a JSON object."}, status=400)
    season = data.get("season")
    if type(season) is not int:
        return Response({"detail": "Select a season from the catalog."}, status=400)
    if catalog is None or catalog.season != season:
        return Response({"detail": "The active season changed. Reload the page."}, status=409)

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
    squad, _ = Squad.objects.update_or_create(
        catalog=catalog, defaults={"bank": bank, "picks": cleaned},
    )
    return Response(squad_payload(squad))
