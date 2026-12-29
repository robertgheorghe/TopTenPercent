from django.conf import settings
from django.db import OperationalError, connection
from django.urls import path
from django.views.static import serve
from rest_framework.decorators import api_view
from rest_framework.response import Response

from .market import player_comparison, player_details, refresh_prices
from .lineups import lineup, points, season_points
from .squads import completed_transfer, squad_setup
from .transfers import transfer_budget


@api_view(["GET"])
def health(request):
    try:
        with connection.cursor() as cursor:
            cursor.execute("SELECT 1")
    except OperationalError:
        return Response({"database": "unavailable"}, status=503)

    return Response({"database": "ok"})


urlpatterns = [
    path("api/health/", health),
    path("api/transfer-budget/", transfer_budget),
    path("api/squad/", squad_setup),
    path("api/squad/prices/", refresh_prices),
    path("api/squad/transfers/", completed_transfer),
    path("api/squad/comparison/<int:season>/<int:current>/<int:candidate>/", player_comparison),
    path("api/squad/player/<int:season>/<int:player_id>/", player_details),
    path("api/squad/lineup/<int:season>/", lineup),
    path("api/squad/lineup/<int:season>/season/", season_points),
    path("api/squad/lineup/<int:season>/points/", points),
    path("api/squad/lineup/<int:season>/points/<int:gameweek>/", points),
    # Local-only app: serve the Vite build without introducing another server.
    path("", serve, {"path": "index.html", "document_root": settings.FRONTEND_DIST}),
    path(
        "assets/<path:path>",
        serve,
        {"document_root": settings.FRONTEND_DIST / "assets"},
    ),
]
