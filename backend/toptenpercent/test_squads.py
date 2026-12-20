from io import StringIO
import json
from unittest.mock import patch

from django.core.management import call_command, CommandError
from rest_framework.test import APITestCase

from fpl.fetch import BASE
from .models import PlayerCatalog, Squad


def official_snapshot():
    positions = [1] * 2 + [2] * 5 + [3] * 5 + [4] * 4
    return {
        "season": "2026/27",
        "observations": {"bootstrap-static/": {
            "url": BASE + "bootstrap-static/",
            "fetched_at": "2026-11-07T17:18:49+00:00",
            "payload": {
                "events": [{"id": 1, "deadline_time": "2026-08-21T17:30:00Z"}],
                "teams": [{"id": 1, "short_name": "ARS"}],
                "elements": [
                    {
                        "id": index, "web_name": f"Player {index}", "first_name": "Test",
                        "second_name": f"Player {index}", "element_type": position,
                        "team": 1, "now_cost": 80,
                    }
                    for index, position in enumerate(positions, start=1)
                ],
            },
        }},
    }


class SquadSetupTests(APITestCase):
    url = "/api/squad/"

    def import_catalog(self, snapshot):
        with patch("sys.stdin", StringIO(json.dumps(snapshot))):
            call_command("import_player_catalog", stdout=StringIO())

    def valid_squad(self):
        return {
            "season": 2026,
            "bank": 0,
            "picks": [{"player_id": index, "purchase_price": 51} for index in range(1, 16)],
        }

    def test_import_save_reopen_edit_and_reimport(self):
        self.assertEqual(self.client.get(self.url).json(), {"catalog": None, "squad": None})
        snapshot = official_snapshot()
        self.import_catalog(snapshot)
        data = self.client.get(self.url).json()
        self.assertEqual(data["catalog"]["season"], 2026)
        self.assertEqual(data["catalog"]["captured_at"], "2026-11-07T17:18:49+00:00")
        self.assertEqual(data["catalog"]["players"][0], {
            "id": 1, "name": "Player 1", "full_name": "Test Player 1", "club": "ARS", "position": 1,
        })
        self.assertIsNone(data["squad"])

        initial = self.valid_squad()
        saved = self.client.put(self.url, initial, format="json")
        self.assertEqual(saved.status_code, 200, saved.json())
        self.assertEqual(saved.json(), {"bank": 0, "picks": initial["picks"]})
        self.assertEqual(self.client.get(self.url).json()["squad"], saved.json())

        initial["bank"] = 4
        initial["picks"][0]["purchase_price"] = 1
        initial["picks"][-1] = {"player_id": 16, "purchase_price": 49}
        edited = self.client.put(self.url, initial, format="json")
        self.assertEqual(edited.status_code, 200, edited.json())
        self.import_catalog(snapshot)
        self.assertEqual(self.client.get(self.url).json()["squad"], {"bank": 4, "picks": initial["picks"]})
        self.assertEqual(Squad.objects.count(), 1)
        self.assertEqual(PlayerCatalog.objects.get().players, data["catalog"]["players"])

    def test_invalid_changes_preserve_the_saved_squad(self):
        self.import_catalog(official_snapshot())
        baseline = self.client.put(self.url, self.valid_squad(), format="json").json()
        cases = [(409, {"season": 2025}), (400, {"season": True})]
        cases.extend((400, {"bank": value}) for value in (None, -1, False, 0.0, "0", 2**31))
        picks = self.valid_squad()["picks"]
        cases.extend([
            (400, {"picks": picks[:-1]}),
            (400, {"picks": picks + [picks[-1]]}),
            (400, {"picks": [picks[1], *picks[1:]]}),
            (400, {"picks": [*picks[1:], {"player_id": 16, "purchase_price": 50}]}),
            (400, {"picks": [None, *picks[1:]]}),
        ])
        for field, values in (
            ("player_id", (True, "1", 999)),
            ("purchase_price", (0, True, 50.0, "50", 2**31)),
        ):
            cases.extend((400, {"picks": [{**picks[0], field: value}, *picks[1:]]}) for value in values)

        for status, changes in cases:
            with self.subTest(changes=changes):
                response = self.client.put(self.url, {**self.valid_squad(), **changes}, format="json")
                self.assertEqual(response.status_code, status, response.json())
                self.assertEqual(self.client.get(self.url).json()["squad"], baseline)

    def test_import_rejects_mislabeled_season_and_catalog_replacement(self):
        snapshot = official_snapshot()
        with self.assertRaisesMessage(CommandError, "matching season"):
            self.import_catalog({**snapshot, "season": "2025/26"})
        self.assertFalse(PlayerCatalog.objects.exists())
        self.import_catalog(snapshot)
        snapshot["observations"]["bootstrap-static/"]["fetched_at"] = "2026-11-08T17:18:49+00:00"
        with self.assertRaisesMessage(CommandError, "already has a fixed catalog"):
            self.import_catalog(snapshot)

    @patch("toptenpercent.squads.fetch_observation")
    def test_price_refresh_updates_catalog_prices_and_preserves_saved_squad(self, fetch):
        snapshot = official_snapshot()
        self.import_catalog(snapshot)
        saved = self.client.put(self.url, self.valid_squad(), format="json").json()
        self.assertEqual(self.client.get(self.url).json()["catalog"]["market_prices"], {
            "prices": {}, "checked_at": None,
        })
        observation = snapshot["observations"]["bootstrap-static/"]
        observation["payload"]["elements"] = [
            {"id": 1, "now_cost": 54},
            {"id": 2, "now_cost": None},
            {"id": 99, "now_cost": 50},
        ]
        fetch.return_value = observation
        url = f"{self.url}prices/"
        response = self.client.post(url, {"season": 2026}, format="json")
        fetch.assert_called_once_with("bootstrap-static/", timeout=8)
        self.assertEqual(response.status_code, 200, response.json())
        last_success = {"prices": {"1": 54}, "checked_at": observation["fetched_at"]}
        self.assertEqual(response.json(), last_success)

        # A concurrent request that fetched earlier cannot overwrite this observation.
        fetch.return_value = {**observation, "fetched_at": "2026-11-06T17:18:49+00:00"}
        self.assertEqual(self.client.post(url, {"season": 2026}, format="json").json(), last_success)
        data = self.client.get(self.url).json()
        self.assertEqual(data["catalog"]["market_prices"], last_success)
        self.assertEqual(data["squad"], saved)

    @patch("toptenpercent.squads.fetch_observation")
    def test_price_refresh_failure_retains_the_last_snapshot(self, fetch):
        snapshot = official_snapshot()
        self.import_catalog(snapshot)
        observation = snapshot["observations"]["bootstrap-static/"]
        fetch.return_value = observation
        url = f"{self.url}prices/"
        season = {"season": 2026}
        last_success = self.client.post(url, season, format="json").json()

        fetch.side_effect = TimeoutError
        self.assertEqual(self.client.post(url, season, format="json").status_code, 502)
        fetch.side_effect = None
        observation["payload"]["elements"][0]["now_cost"] = 0
        self.assertEqual(self.client.post(url, season, format="json").status_code, 502)
        observation["payload"]["events"][0]["deadline_time"] = "2027-08-21T17:30:00Z"
        self.assertEqual(self.client.post(url, season, format="json").status_code, 409)
        self.assertEqual(self.client.get(self.url).json()["catalog"]["market_prices"], last_success)
