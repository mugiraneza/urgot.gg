from django.core.cache import cache
from django.test import TestCase
from django.urls import reverse
from rest_framework.test import APIClient

from .models import Item, Match, Participant
from .services import player_stats
from .services.player_stats import _skill_max_order, aggregate, champion_analysis, player_profile
from .tests import participant_defaults

BASE_TS = 1_760_000_000_000


def _match(index, queue_id=420, duration=1800):
    return Match.objects.create(
        match_id=f"EUW1_{index}",
        game_creation=BASE_TS + index * 3_600_000,
        game_end_ts=BASE_TS + index * 3_600_000 + duration * 1000,
        game_duration=duration,
        game_mode="CLASSIC",
        game_type="MATCHED_GAME",
        game_version="15.1",
        map_id=11,
        queue_id=queue_id,
    )


class PlayerStatsTests(TestCase):
    """Base : un joueur sous deux PUUID (deux cles API) et des adversaires sur Urgot / Garen."""

    def setUp(self):
        cache.clear()
        player_stats._ITEM_CACHE.clear()
        self.client = APIClient()
        self.cleaver = Item.objects.create(
            item_id="3071", name="Black Cleaver", description="", image_full="3071.png", image_sprite="",
            image_group="item", image_x=0, image_y=0, image_w=48, image_h=48, gold_total=3000, tags=["Damage"],
        )
        self.potion = Item.objects.create(
            item_id="2003", name="Health Potion", description="", image_full="2003.png", image_sprite="",
            image_group="item", image_x=0, image_y=0, image_w=48, image_h=48, gold_total=50, tags=["Consumable"],
        )
        # 4 parties pour "moi" (2 PUUID), contre Garen ; 1 partie Urgot d'un autre joueur
        for index in range(4):
            match = _match(index)
            Participant.objects.create(
                match=match, participant_id=1,
                **participant_defaults(
                    puuid="me-key-a" if index < 2 else "me-key-b", riot_name="Moi#EUW", team_id=100,
                    win=index != 3, kills=10, deaths=2, assists=4, item0=self.cleaver, item1=self.potion,
                    primary_rune_selections=[8010, 1, 2, 3], primary_rune_style=8000, secondary_rune_style=8400,
                    skill_order=[3, 1, 2, 2, 2, 4, 2, 1, 2, 1, 4, 1, 1, 3, 3, 4, 3, 3],
                    laning_phase_gold_exp_advantage=1, kill_participation=0.5,
                ),
            )
            Participant.objects.create(
                match=match, participant_id=2,
                **participant_defaults(
                    puuid="ally-key-a" if index < 2 else "ally-key-b", riot_name="Ally#EUW", team_id=100,
                    champion_name="Ahri", team_position="MIDDLE", win=index != 3,
                ),
            )
            Participant.objects.create(
                match=match, participant_id=6,
                **participant_defaults(
                    puuid="garen-player", riot_name="Garen#EUW", team_id=200, champion_name="Garen",
                    win=index == 3, kills=2, deaths=10,
                ),
            )
        other = _match(10)
        Participant.objects.create(
            match=other, participant_id=1,
            **participant_defaults(puuid="rival", riot_name="Rival#EUW", team_id=100, win=False, kills=0, deaths=5),
        )
        Participant.objects.create(
            match=other, participant_id=6,
            **participant_defaults(puuid="garen-player", riot_name="Garen#EUW", team_id=200, champion_name="Garen", win=True),
        )

    def test_aggregate_ratios(self):
        rows = [
            {**participant_defaults(kills=4, deaths=0, assists=2, win=True), "match__game_duration": 1800},
            {**participant_defaults(kills=2, deaths=2, assists=0, win=False), "match__game_duration": 1800},
        ]
        summary = aggregate(rows)
        self.assertEqual(summary["games"], 2)
        self.assertEqual(summary["winrate"], 50.0)
        self.assertEqual(summary["metrics"]["kda"], 4.0)  # (4+2+2+0) / 2 morts
        self.assertEqual(summary["metrics"]["cs_per_min"], round(200 / 60, 3))

    def test_records_ignore_arena_and_swarm(self):
        swarm = _match(20, queue_id=1830)
        Participant.objects.create(
            match=swarm, participant_id=1,
            **participant_defaults(puuid="me-key-a", riot_name="Moi#EUW", total_minions_killed=9000, kills=90),
        )
        profile = player_profile({"puuid__in": ["me-key-a", "me-key-b"]})
        kills_record = next(record for record in profile["records"] if record["label"] == "Plus de kills")
        self.assertEqual(kills_record["value"], 10)

    def test_skill_max_order(self):
        self.assertEqual(_skill_max_order([3, 1, 2, 2, 2, 4, 2, 1, 2, 1, 4, 1, 1, 3, 3, 4, 3, 3]), "W > Q > E")
        self.assertIsNone(_skill_max_order([1, 2]))

    def test_champion_analysis_compares_player_to_population(self):
        result = champion_analysis("urgot", {"puuid__in": ["me-key-a", "me-key-b"]}, queue="sr", rival="rival#euw")

        self.assertEqual(result["position"], "TOP")
        self.assertEqual(result["player"]["games"], 4)
        self.assertEqual(result["player"]["winrate"], 75.0)
        self.assertEqual(result["population"]["games"], 1)
        self.assertEqual(result["rival"]["games"], 1)
        self.assertEqual(result["rival"]["riot_name"], "Rival#EUW")

        garen = next(row for row in result["matchups"] if row["opponent"] == "Garen")
        self.assertEqual((garen["games"], garen["wins"], garen["pop_games"]), (4, 3, 1))

        self.assertEqual([row["key"] for row in result["items"]], ["3071"])  # la potion n'est pas un objet complet
        self.assertEqual(result["keystones"][0]["key"], 8010)
        self.assertEqual(result["skill_orders"][0]["key"], "W > Q > E")
        self.assertEqual(len(result["history"]), 4)
        self.assertEqual(result["history"][0]["opponent"], "Garen")

    def test_player_profile(self):
        profile = player_profile({"puuid__in": ["me-key-a", "me-key-b"]})

        self.assertEqual(profile["summary"]["games"], 4)
        self.assertEqual(profile["summary"]["streak"], {"type": "loss", "length": 1})
        self.assertEqual(profile["roles"][0]["position"], "TOP")
        self.assertEqual(profile["champions"][0]["champion"], "Urgot")
        self.assertEqual(profile["champions"][0]["population"]["games"], 5)
        # l'allie apparait sous deux PUUID (deux cles API) : un seul duo de 4 parties
        self.assertEqual(len(profile["duos"]), 1)
        self.assertEqual((profile["duos"][0]["riot_name"], profile["duos"][0]["games"]), ("Ally#EUW", 4))
        self.assertEqual(sum(day["games"] for day in profile["activity"]["days"]), 4)

    def test_endpoints_merge_every_puuid_of_a_riot_id(self):
        response = self.client.get(reverse("front-profile"), {"riot_name": "moi#euw"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["summary"]["games"], 4)

        response = self.client.get(reverse("front-matches"), {"riot_name": "moi#euw"})
        self.assertEqual(response.data["count"], 4)

        response = self.client.get(reverse("front-champion", args=["Urgot"]), {"riot_name": "moi#euw"})
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["player"]["games"], 4)
        self.assertTrue(response.data["items"][0]["image_url"].endswith("/items/items/3071.png"))

    def test_champion_endpoint_without_player(self):
        response = self.client.get(reverse("front-champion", args=["Garen"]))
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.data["player"]["games"], 0)
        self.assertEqual(response.data["population"]["games"], 5)
