"""
Endpoints front "statistiques" : profil joueur et analyse champion (toi vs les autres joueurs).
"""

import hashlib

from django.core.cache import cache
from django.db.models import Max
from drf_yasg import openapi
from drf_yasg.utils import swagger_auto_schema
from rest_framework import views
from rest_framework.response import Response

from .models import Participant
from .services.player_stats import champion_analysis, player_profile
from .views import DATA_GENERATION_CACHE_KEY, _build_asset_url, _get_player_filters

STATS_CACHE_TTL = 60 * 30
# A incrementer quand les calculs changent, pour ne pas servir d'anciens resultats en cache.
STATS_VERSION = 3

PLAYER_PARAMS = [
    openapi.Parameter("puuid", openapi.IN_QUERY, type=openapi.TYPE_STRING, description="PUUID du joueur"),
    openapi.Parameter("riot_name", openapi.IN_QUERY, type=openapi.TYPE_STRING, description="Riot ID du joueur"),
    openapi.Parameter(
        "queue",
        openapi.IN_QUERY,
        type=openapi.TYPE_STRING,
        description="Groupe de files : all, sr, ranked, solo, flex, normal, aram, ou un id de file",
    ),
]


def _stats_cache_key(prefix, *parts):
    """
    Cle versionnee par le dernier participant importe : tout nouvel import invalide le cache,
    sans invalidation explicite (meme principe que le dashboard).
    """
    latest_id = Participant.objects.aggregate(latest=Max("id"))["latest"]
    generation = cache.get(DATA_GENERATION_CACHE_KEY, 0)
    raw = "|".join(str(part) for part in (STATS_VERSION, *parts, latest_id, generation))
    return f"{prefix}:" + hashlib.sha1(raw.encode("utf-8")).hexdigest()


def _decorate_champion_images(request, rows, key="champion"):
    for row in rows:
        row["champion_image_url"] = _build_asset_url(request, "champions", row.get(key))
    return rows


class FrontPlayerProfileView(views.APIView):
    """Profil statistique complet d'un joueur (facon leagueofgraphs / rewind.lol)."""

    @swagger_auto_schema(
        operation_description="Resume, postes, champions vs moyenne de la base, activite, records, duos.",
        manual_parameters=PLAYER_PARAMS,
    )
    def get(self, request):
        filters, error_response = _get_player_filters(request)
        if error_response:
            return error_response
        queue = request.GET.get("queue") or "all"

        cache_key = _stats_cache_key("profile", request.get_host(), sorted(filters.items()), queue)
        payload = cache.get(cache_key)
        if payload is None:
            payload = player_profile(filters, queue=queue)
            cache.set(cache_key, payload, STATS_CACHE_TTL)

        _decorate_champion_images(request, payload.get("champions", []))
        _decorate_champion_images(request, payload.get("records", []))
        _decorate_champion_images(request, payload.get("duos", []), key="top_champion")
        return Response(payload, status=200)


class FrontChampionAnalysisView(views.APIView):
    """Toi vs tous les autres joueurs de la base sur un champion (facon lolalytics)."""

    @swagger_auto_schema(
        operation_description=(
            "Compare les statistiques du joueur sur un champion a celles des autres joueurs de la base : "
            "moyennes, percentiles, matchups, objets, runes, ordre des sorts, classement."
        ),
        manual_parameters=PLAYER_PARAMS
        + [
            openapi.Parameter("position", openapi.IN_QUERY, type=openapi.TYPE_STRING, description="TOP, JUNGLE, MIDDLE, BOTTOM, UTILITY ou ALL"),
            openapi.Parameter("rival", openapi.IN_QUERY, type=openapi.TYPE_STRING, description="Riot ID ou PUUID d'un joueur a comparer"),
            openapi.Parameter("min_games", openapi.IN_QUERY, type=openapi.TYPE_INTEGER, description="Parties minimum pour figurer dans les percentiles"),
        ],
    )
    def get(self, request, champion):
        filters = {}
        if request.GET.get("puuid") or request.GET.get("riot_name"):
            filters, error_response = _get_player_filters(request)
            if error_response:
                return error_response

        position = request.GET.get("position") or ""
        queue = request.GET.get("queue") or "sr"
        rival = (request.GET.get("rival") or "").strip()
        try:
            min_games = max(1, min(50, int(request.GET.get("min_games") or 5)))
        except ValueError:
            min_games = 5

        cache_key = _stats_cache_key(
            "champion", champion.lower(), sorted(filters.items()), position, queue, rival.lower(), min_games
        )
        payload = cache.get(cache_key)
        if payload is None:
            payload = champion_analysis(
                champion, filters, position=position, queue=queue, rival=rival or None, min_games=min_games
            )
            cache.set(cache_key, payload, STATS_CACHE_TTL)

        champion_id = payload["champion"]["id"]
        payload["champion"]["image_url"] = _build_asset_url(request, "champions", champion_id)
        for spell in payload["champion"].get("spells", []):
            spell["image_url"] = _build_asset_url(request, "spells", spell["image"])
        _decorate_champion_images(request, payload["matchups"], key="opponent")
        for row in payload["items"] + payload["boots"]:
            row["image_url"] = _build_asset_url(request, "items", row["key"])
        return Response(payload, status=200)
