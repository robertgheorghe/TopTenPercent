from datetime import datetime
from io import StringIO
import json
from unittest.mock import patch

from django.core.cache import cache
from django.core.management import call_command, CommandError
from django.db import IntegrityError, transaction
from rest_framework.test import APITestCase

from fpl.fetch import BASE
from .models import CompletedTransfer, GameweekLineup, PlayerCatalog, Squad


def official_snapshot():
    positions = [1] * 2 + [2] * 5 + [3] * 5 + [4] * 4
    return {
        "season": "2026/27",
        "observations": {"bootstrap-static/": {
            "url": BASE + "bootstrap-static/",
            "fetched_at": "2026-11-07T17:18:49+00:00",
            "payload": {
                "events": [{"id": gw, "deadline_time": f"2026-08-{gw + 20:02}T17:30:00Z",
                            "finished": False, "data_checked": False} for gw in range(1, 11)],
                "teams": [{"id": i, "short_name": code} for i, code in
                          enumerate(("ARS", "CHE", "EVE", "FUL", "BOU", "MCI"), 1)],
                "elements": [
                    {
                        "id": index, "web_name": f"Player {index}", "first_name": "Test",
                        "second_name": f"Player {index}", "element_type": position,
                        "team": (index - 1) % 6 + 1, "now_cost": 80, "minutes": 0,
                        "total_points": 0, "selected_by_percent": "0.0",
                    }
                    for index, position in enumerate(positions, start=1)
                ],
            },
        }},
    }


def official_refresh(observation):
    def fetch(path, *, timeout):
        if path == "bootstrap-static/":
            return observation
        if path == "fixtures/":
            return {"payload": [{
                "id": 10, "event": 1, "team_h": 1, "team_a": 2,
                "started": True, "finished": True, "kickoff_time": "2026-08-21T19:00:00Z",
            }, *[
                {"id": 100 + home * 10 + away, "event": 2, "team_h": home, "team_a": away,
                 "team_h_difficulty": 2, "team_a_difficulty": 4,
                 "started": False, "finished": False}
                for home in range(1, 7) for away in range(1, 7)
                if home != away and (home, away) != (1, 2)
            ]]}
        if path == "event/1/live/":
            return {"payload": {"elements": [{
                "id": 1, "stats": {"minutes": 60, "total_points": 6},
                "explain": [{"fixture": 10, "stats": [
                    {"identifier": "minutes", "value": 60, "points": 2},
                    {"identifier": "clean_sheets", "value": 1, "points": 4},
                ]}],
            }, *[
                {"id": pid, "stats": {"minutes": 0, "total_points": 0},
                 "explain": [{"fixture": 10, "stats": [
                     {"identifier": "minutes", "value": 0, "points": 0},
                 ]}] if pid in (7, 8, 13, 14) else []}
                for pid in range(3, 17)
            ]]}}
        raise AssertionError(f"Unexpected official endpoint {path}")
    observation["payload"]["events"][0].update(finished=True, data_checked=True)
    observation["payload"]["elements"][0].update(minutes=60, total_points=6)
    return fetch


class SquadSetupTests(APITestCase):
    url = "/api/squad/"

    def import_catalog(self, snapshot):
        with patch("sys.stdin", StringIO(json.dumps(snapshot))):
            call_command("import_player_catalog", stdout=StringIO())

    def valid_squad(self):
        return {
            "season": 2026,
            "bank": 0, "revision": 0,
            "picks": [{"player_id": index, "purchase_price": 51} for index in range(1, 16)],
        }

    @patch("toptenpercent.lineups.official")
    @patch("toptenpercent.lineups.timezone.now")
    def test_lineup_save_revision_rollover_and_scoring_use_the_locked_squad(self, now, official):
        snapshot = official_snapshot()
        self.import_catalog(snapshot)
        before = datetime.fromisoformat("2026-08-21T17:29:59Z")
        after = datetime.fromisoformat("2026-08-21T17:30:00Z")
        now.return_value = before
        squad = self.client.put(self.url, self.valid_squad(), format="json").json()
        bootstrap = snapshot["observations"]["bootstrap-static/"]["payload"]
        events = bootstrap["events"]
        fetch = official_refresh(official_snapshot()["observations"]["bootstrap-static/"])
        fixtures = fetch("fixtures/", timeout=8)["payload"]
        live = {"elements": [
            {"id": pid, "stats": {"total_points": 0 if pid in (3, 13) else 4,
                                 "minutes": 0 if pid in (3, 13) else 90,
                                 "yellow_cards": 0, "red_cards": 0}}
            for pid in range(1, 17)
        ]}
        payloads = {"bootstrap-static/": bootstrap, "event/1/live/": live, "fixtures/": fixtures}
        official.side_effect = lambda season, path, ttl: payloads[path]
        url = f"{self.url}lineup/2026/"
        bootstrap["elements"][12].update(status="i", chance_of_playing_next_round=0, news="Knee injury")
        initial = self.client.get(url).json()
        self.assertEqual(initial["availability"]["13"], {"status": "i", "chance": 0, "news": "Knee injury"})
        self.assertNotIn("16", initial["availability"])
        self.assertEqual(initial["gameweek"]["id"], 1)
        self.assertIsNone(self.client.get(url + "points/").json()["lineup"])
        save_data = {**initial["lineup"], "captain": 13, "vice": 8, "gameweek": 1, "chip": "tc",
                     "squad_revision": squad["revision"], "revision": 0}
        self.assertEqual(self.client.put(url, {**save_data, "vice": 13}, format="json").status_code, 400)
        saved = self.client.put(url, save_data, format="json")
        self.assertEqual(saved.status_code, 200, saved.json())
        bootstrap["elements"][12].update(status="a", chance_of_playing_next_round=None, news="")
        refreshed = self.client.get(url).json()
        self.assertEqual(refreshed["availability"]["13"], {"status": "a", "chance": None, "news": ""})
        self.assertEqual(refreshed["lineup"]["captain"], 13)
        self.assertEqual(self.client.put(url, save_data, format="json").status_code, 409)

        now.return_value = after
        self.assertEqual(self.client.put(url, {**save_data, "revision": 1}, format="json").status_code, 409)
        upcoming = self.client.get(url).json()
        self.assertEqual(upcoming["gameweek"]["id"], 2)
        self.assertEqual(upcoming["chip"], "")
        self.assertEqual(upcoming["used_chips"], {"tc": 1})
        provisional = self.client.get(url + "points/").json()
        self.assertEqual(provisional["status"], "provisional")
        self.assertEqual(provisional["chip"], "tc")
        self.assertIsNone(provisional["score"]["captain"])
        self.assertEqual(provisional["score"]["substitutions"], [])

        self.assertEqual(self.client.put(url, {**save_data, "gameweek": 2, "chip": "bb"}, format="json").status_code, 200)
        move = {"season": 2026, "revision": squad["revision"], "outgoing": 15, "incoming": 16,
                "gameweek": 2, "upcoming": 2, "free_transfers": None,
                "selling_price": 51, "purchase_price": 51}
        self.assertEqual(self.client.post(self.url + "transfers/", move, format="json").status_code, 201)
        review = self.client.get(url).json()
        self.assertTrue(review["squad_changed"])
        self.assertEqual(review["chip"], "bb")
        self.assertFalse(review["saved"])
        self.assertEqual(review["gameweek"]["id"], 2)
        self.assertIn(16, review["lineup"]["starters"])
        resave = {**review["lineup"], "captain": 13, "vice": 8, "gameweek": 2,
                  "squad_revision": review["squad_revision"], "revision": review["revision"]}
        self.assertEqual(self.client.put(url, resave, format="json").status_code, 200)
        self.assertFalse(self.client.get(url).json()["squad_changed"])
        self.assertEqual(self.client.get(url).json()["chip"], "bb")
        events[0].update(finished=True, data_checked=True)
        for incomplete in ([], fixtures[1:], fixtures[:-1]):
            with self.subTest(fixture_count=len(incomplete)), patch.dict(payloads, {"fixtures/": incomplete}):
                self.assertEqual(self.client.get(url + "points/").status_code, 502)
                self.assertEqual(self.client.get(url).status_code, 502)
        points = self.client.get(url + "points/").json()
        self.assertEqual(points["status"], "final")
        self.assertTrue(points["results"]["3"]["blank"])
        self.assertFalse(points["results"]["13"]["blank"])
        self.assertIn(15, points["lineup"]["starters"])
        self.assertEqual(points["score"]["substitutions"], [{"out": 3, "in": 6}, {"out": 13, "in": 7}])
        self.assertEqual(points["score"]["captain"], 8)
        self.assertEqual(points["score"]["chip_gain"], 4)

    @patch("toptenpercent.lineups.timezone.now")
    @patch("toptenpercent.lineups.official")
    def test_manual_hits_are_scoped_to_latest_locked_lineup(self, official, now):
        snapshot = official_snapshot()
        self.import_catalog(snapshot)
        saved = self.client.put(self.url, self.valid_squad(), format="json").json()
        bootstrap = snapshot["observations"]["bootstrap-static/"]["payload"]
        fetch = official_refresh(official_snapshot()["observations"]["bootstrap-static/"])
        official.side_effect = lambda season, path, ttl: (
            bootstrap if path == "bootstrap-static/" else fetch(path, timeout=5)["payload"]
        )
        now.return_value = datetime.fromisoformat("2026-08-21T17:30:00Z")
        url = self.url + "lineup/2026/points/"

        def change(previous, hit, gw=1):
            return self.client.patch(url, {"gameweek": gw, "previous_hit": previous, "transfer_hit": hit},
                                     format="json")

        self.assertEqual(change(0, 4).status_code, 409)
        picks = {"starters": [1, 3, 4, 5, 8, 9, 10, 11, 13, 14, 15],
                 "bench": [2, 6, 7, 12], "captain": 1, "vice": 8}
        first, second = [GameweekLineup.objects.create(squad_id=2026, gameweek=gw, picks=picks)
                         for gw in (1, 2)]
        initial = self.client.get(url).json()
        self.assertEqual(initial["transfer_hit"], 0)
        for invalid in (-4, 1, 8, None, False, "4", 4.0, 2**31):
            with self.subTest(invalid=invalid):
                self.assertEqual(change(0, invalid).status_code, 400)
        self.assertEqual(change(False, 4).status_code, 400)
        self.assertEqual(change(0, 4, True).status_code, 400)
        self.assertEqual(change(0, 4, 2).status_code, 409)
        self.assertEqual(change(0, 4).status_code, 200)
        self.assertEqual(change(0, 4).status_code, 409)
        self.assertEqual(change(4, 8).json()["transfer_hit"], 8)
        self.assertEqual(self.client.get(url).json(), {**initial, "transfer_hit": 8})
        self.assertEqual(change(8, 4).status_code, 200)
        self.assertEqual(change(4, 8).status_code, 200)
        self.assertEqual(change(8, 0).status_code, 200)
        self.assertEqual(self.client.get(url).json(), initial)
        bootstrap["events"][0].update(finished=True, data_checked=True)
        self.assertEqual(change(0, 4).status_code, 200)
        self.assertEqual(self.client.get(url).json()["transfer_hit"], 4)
        self.assertEqual(self.client.get(self.url).json()["squad"], saved)
        now.return_value = datetime.fromisoformat("2026-08-22T17:30:00Z")
        self.assertEqual(change(4, 0).status_code, 409)
        self.assertEqual(self.client.get(url).json()["transfer_hit"], 0)
        self.assertEqual(change(0, 4, 2).status_code, 200)
        first.refresh_from_db()
        second.refresh_from_db()
        self.assertEqual((first.transfer_hit, first.picks, first.revision), (4, picks, 1))
        self.assertEqual((second.transfer_hit, second.picks), (4, picks))

    def historical_setup(self):
        snapshot = official_snapshot()
        self.import_catalog(snapshot)
        observation = snapshot["observations"]["bootstrap-static/"]
        fixtures = official_refresh(observation)("fixtures/", timeout=5)["payload"]
        bootstrap = observation["payload"]
        bootstrap["events"][1].update(finished=True, data_checked=True)
        self.events = bootstrap["events"]
        for fixture in fixtures:
            pair = fixture["team_h"], fixture["team_a"]
            gw = 1 if pair in ((1, 2), (3, 4), (5, 6)) else 2 if pair in ((1, 3), (2, 5), (4, 6)) else 5
            fixture.update(event=gw, started=gw <= 2, finished=gw <= 2)
        live = {"elements": [
            {"id": pid, "stats": {"minutes": 0 if pid == 13 else 90,
                                  "total_points": 0 if pid == 13 else pid,
                                  "yellow_cards": 0, "red_cards": 0}}
            for pid in range(1, 17)
        ]}
        payloads = {"bootstrap-static/": bootstrap, "fixtures/": fixtures,
                    "event/1/live/": live, "event/2/live/": live, "event/3/live/": live}
        self.payloads = payloads
        self.enterContext(patch("toptenpercent.lineups.official", side_effect=lambda season, path, ttl: payloads[path]))
        self.enterContext(patch("toptenpercent.lineups.timezone.now",
                                return_value=datetime.fromisoformat("2026-08-23T17:30:00Z")))
        self.client.put(self.url, self.valid_squad(), format="json")
        self.picks = {"starters": [1, 3, 4, 5, 8, 9, 10, 11, 13, 14, 15],
                      "bench": [2, 6, 7, 12], "captain": 8, "vice": 10}
        self.first = GameweekLineup.objects.create(squad_id=2026, gameweek=1, picks=self.picks,
                                                  pick_team_picks=self.picks, transfer_hit=4)
        self.points = self.url + "lineup/2026/points/"
        return live

    def test_season_reads_locked_weeks_only_and_matches_points_without_writes(self):
        self.historical_setup()
        self.first.chip = "bb"
        self.first.save()
        GameweekLineup.objects.create(squad_id=2026, gameweek=2, picks=self.picks, chip="tc", transfer_hit=8)
        GameweekLineup.objects.create(squad_id=2026, gameweek=4, picks=self.picks)
        self.events[0]["average_entry_score"] = 0
        self.events[1]["data_checked"] = False
        self.events[2]["average_entry_score"] = 45
        url = self.url + "lineup/2026/season/"
        before = list(GameweekLineup.objects.order_by("pk").values())
        with self.assertNumQueries(3):
            weeks = self.client.get(url).json()["weeks"]
        self.assertEqual([w["gameweek"] for w in weeks], [1, 2, 3])
        self.assertEqual([w["status"] for w in weeks], ["final", "provisional", "missing"])
        self.assertEqual([w["average_entry_score"] for w in weeks], [0, None, 45])
        self.assertNotIn("score", weeks[2])
        for row in weeks[:2]:
            week = self.client.get(self.points + str(row["gameweek"]) + "/").json()
            for key in ("chip", "status", "transfer_hit"):
                self.assertEqual(row[key], week[key])
            self.assertEqual(row["score"], {key: week["score"][key] for key in ("total", "incomplete", "chip_gain")})
        self.assertEqual(self.client.put(url, {}, format="json").status_code, 405)
        self.assertEqual(list(GameweekLineup.objects.order_by("pk").values()), before)
        self.assertEqual(self.client.get(self.url + "lineup/2025/season/").status_code, 409)

    def test_season_distinguishes_incomplete_awaiting_and_unavailable_and_recovers(self):
        live = self.historical_setup()
        for gw in (2, 3):
            GameweekLineup.objects.create(squad_id=2026, gameweek=gw, picks=self.picks)
        url = self.url + "lineup/2026/season/"
        missing = live["elements"].pop(0)
        del self.payloads["event/2/live/"]
        first, second, third = self.client.get(url).json()["weeks"]
        self.assertTrue(first["score"]["incomplete"])
        self.assertEqual(second["status"], "unavailable")
        self.assertEqual(third["status"], "awaiting")
        live["elements"].append(missing)
        self.payloads["event/2/live/"] = live
        refreshed = self.client.get(url).json()["weeks"]
        self.assertFalse(refreshed[0]["score"]["incomplete"])
        self.assertEqual(refreshed[1]["status"], "final")
        with patch("toptenpercent.lineups.timezone.now", return_value=datetime.fromisoformat("2026-08-20T00:00:00Z")):
            self.assertEqual(self.client.get(url).json(), {"weeks": []})
        with patch("toptenpercent.lineups.season_fixtures", side_effect=ValueError):
            self.assertEqual(self.client.get(url).status_code, 502)

    def test_database_enforces_each_chip_once_per_half(self):
        self.historical_setup()
        for gw, chip in [(18, "bb"), (19, "tc"), (20, "tc"), (21, "bb")]:
            GameweekLineup.objects.create(squad_id=2026, picks=self.picks, gameweek=gw, chip=chip)
        for gw, chip in [(2, "tc"), (17, "bb"), (22, "tc"), (38, "bb"), (10, "xx")]:
            with self.subTest(gw=gw, chip=chip), self.assertRaises(IntegrityError), transaction.atomic():
                GameweekLineup.objects.create(squad_id=2026, picks=self.picks, gameweek=gw, chip=chip)

    def test_chip_is_week_specific_and_verified_again_under_the_squad_lock(self):
        self.historical_setup()
        url = self.url + "lineup/2026/"
        upcoming = self.client.get(url).json()
        self.assertEqual(upcoming["chip"], "")
        body = {**upcoming["lineup"], "revision": 0, "squad_revision": upcoming["squad_revision"],
                "gameweek": upcoming["gameweek"]["id"], "chip": "tc"}
        past = self.points + "1/"
        change = {**self.picks, "revision": 1, "chip": "tc"}
        for invalid in (None, False, "wildcard", ["bb", "tc"]):
            self.assertEqual(self.client.put(url, {**body, "chip": invalid}, format="json").status_code, 400)
            self.assertEqual(self.client.post(past, {**change, "chip": invalid}, format="json").status_code, 400)
        preview = self.client.post(past, change, format="json").json()
        self.assertEqual(preview["score"]["total"], preview["before"]["total"] + 8)
        confirm = {**change, "preview": preview["preview"]}
        self.assertEqual(self.client.put(past, {**confirm, "chip": ""}, format="json").status_code, 409)
        self.assertEqual(self.client.put(url, body, format="json").json()["chip"], "tc")
        self.assertEqual(self.client.get(url).json()["chip"], "tc")
        self.assertEqual(self.client.put(past, confirm, format="json").status_code, 409)
        repeat = self.client.post(past, change, format="json").json()
        self.assertEqual(repeat["used_chips"], {"tc": body["gameweek"]})
        self.assertEqual(repeat["score"], preview["score"])
        self.assertEqual(self.client.put(url, {**body, "revision": 1, "chip": ""}, format="json").status_code, 200)
        saved = self.client.put(past, confirm, format="json").json()
        self.assertEqual((saved["chip"], saved["transfer_hit"]), ("tc", 4))
        self.assertEqual(self.client.get(past).json()["score"], preview["score"])
        self.assertEqual(self.client.put(url, {**body, "revision": 2}, format="json").status_code, 409)
        self.assertEqual(self.client.get(url).json()["used_chips"], {"tc": 1})
        self.assertEqual(self.client.get(url).json()["chip"], "")

    def test_points_report_the_selected_weeks_fpl_average_independently_of_lineups(self):
        self.historical_setup()
        self.events[0]["average_entry_score"] = 58
        self.events[1]["average_entry_score"] = 41
        self.events[2]["average_entry_score"] = 0
        self.assertEqual(self.client.get(self.points).json()["average_entry_score"], 0)
        self.assertEqual(self.client.get(self.points + "2/").json()["average_entry_score"], 41)
        url = self.points + "1/"
        saved = self.client.get(url).json()
        self.assertEqual(saved["average_entry_score"], 58)
        preview = self.client.post(url, {**self.picks, "revision": 1, "captain": 9}, format="json").json()
        self.assertEqual(preview["average_entry_score"], 58)
        self.assertNotEqual(preview["score"]["total"], saved["score"]["total"])

        del self.events[0]["average_entry_score"]
        self.assertEqual(self.client.get(url).json(), {**saved, "average_entry_score": None})
        for value in (None, False, "58", -1, 3.5):
            with self.subTest(value=value):
                self.events[0]["average_entry_score"] = value
                self.assertEqual(self.client.get(url).json(), {**saved, "average_entry_score": None})

    def test_historical_preview_and_save_isolate_other_weeks_squad_and_pick_team_defaults(self):
        live = self.historical_setup()
        Squad.objects.update(bank=25, free_transfers=3, allowance_gameweek=4)
        CompletedTransfer.objects.create(squad_id=2026, outgoing=16, incoming=15, gameweek=2,
                                         selling_price=45, purchase_price=51, bank_before=31, bank_after=25)
        other = GameweekLineup.objects.create(squad_id=2026, gameweek=3, picks=self.picks, transfer_hit=8)

        def unaffected():
            return (list(Squad.objects.values()), list(CompletedTransfer.objects.values()),
                    GameweekLineup.objects.values().get(pk=other.pk),
                    self.client.get(self.url + "lineup/2026/").json()["lineup"])

        original = unaffected()
        url = self.points + "1/"
        before = self.client.get(url).json()
        self.assertEqual(before["gameweek"], 1)
        self.assertEqual([w["id"] for w in before["weeks"]], [3, 2, 1])
        self.assertEqual(self.client.get(self.points).json()["gameweek"], 3)
        change = {**self.picks, "revision": 1, "bench": [2, 12, 6, 7], "captain": 13, "chip": "tc"}
        preview = self.client.post(url, change, format="json").json()
        self.assertEqual(preview["before"], before["score"])
        self.assertEqual(preview["score"]["captain"], 10)
        self.assertEqual(preview["score"]["substitutions"], [{"out": 13, "in": 12}])
        self.assertEqual(self.client.get(url).json(), before)
        self.assertEqual(self.client.put(url, change, format="json").status_code, 409)
        confirm = {**change, "preview": preview["preview"]}
        self.assertEqual(self.client.put(url, {**confirm, "vice": 8}, format="json").status_code, 409)
        live["elements"][0]["stats"]["total_points"] += 1
        self.assertEqual(self.client.put(url, confirm, format="json").status_code, 409)
        live["elements"][0]["stats"]["total_points"] -= 1
        hit = {"gameweek": 1, "previous_hit": 4, "transfer_hit": 8}
        self.assertEqual(self.client.patch(self.points + "2/", hit, format="json").status_code, 409)
        self.assertEqual(self.client.patch(url, hit, format="json").status_code, 200)
        saved = self.client.put(url, confirm, format="json")
        self.assertEqual(saved.status_code, 200, saved.json())
        self.assertEqual(saved.json()["transfer_hit"], 8)
        self.assertEqual(saved.json()["revision"], 2)
        self.assertEqual(self.client.put(url, confirm, format="json").status_code, 409)
        self.first.refresh_from_db()
        self.assertEqual(self.first.picks, preview["lineup"])
        self.assertEqual(self.first.pick_team_picks, self.picks)
        self.assertEqual(self.first.chip, "tc")
        self.assertEqual(unaffected(), original)

    def test_manual_history_is_validated_and_never_seeds_pick_team(self):
        self.historical_setup()
        url = self.points + "2/"
        pick_url = self.url + "lineup/2026/"
        self.assertIsNone(self.client.get(url).json()["lineup"])
        original = self.client.get(pick_url).json()["lineup"]
        ids = list(range(1, 16))
        for invalid in [ids[:-1], ids + [16], ids[:-1] + [14], [True] + ids[1:],
                        ids[:-1] + [999], ids[1:] + [16]]:
            with self.subTest(ids=invalid):
                self.assertEqual(self.client.post(url, {"players": invalid, "revision": 0},
                                                  format="json").status_code, 400)
        response = self.client.post(url, {"players": ids, "revision": 0}, format="json").json()
        self.assertIsNone(response["lineup"]["captain"])
        self.assertIsNone(response["score"])
        change = {**response["lineup"], "captain": 9, "vice": 10, "revision": 0, "chip": "bb"}
        self.assertEqual(self.client.post(url, {**change, "vice": 9}, format="json").status_code, 400)
        preview = self.client.post(url, change, format="json").json()
        self.assertFalse(GameweekLineup.objects.filter(gameweek=2).exists())
        confirm = {**change, "preview": preview["preview"]}
        self.assertEqual(self.client.put(url, confirm, format="json").status_code, 200)
        self.assertEqual(self.client.put(url, confirm, format="json").status_code, 409)
        self.assertEqual(self.client.get(url).json()["lineup"], preview["lineup"])
        self.assertEqual(self.client.get(pick_url).json()["lineup"], original)
        self.assertIsNone(GameweekLineup.objects.get(gameweek=2).pick_team_picks)
        self.assertEqual(self.client.get(url).json()["chip"], "bb")
        self.assertEqual(self.client.get(pick_url).json()["chip"], "")
        different = {**change, "revision": 1, "starters": change["starters"][:-1] + [16]}
        self.assertEqual(self.client.post(url, different, format="json").status_code, 400)

    def test_manual_club_limit_uses_catalog_but_does_not_invalidate_saved_fifteen(self):
        self.historical_setup()
        catalog = PlayerCatalog.objects.get(pk=2026)
        teams = {str(p["id"]): {"id": (p["id"] - 1) % 6 + 1} for p in catalog.players}
        teams["2"]["id"] = 1
        catalog.scouting = {"teams": teams}
        catalog.save(update_fields=["scouting"])
        body = {"players": list(range(1, 16)), "revision": 0}
        error = self.client.post(self.points + "2/", body, format="json")
        self.assertEqual(error.status_code, 400)
        self.assertIn("three players", error.json()["detail"])
        direct = self.client.post(self.points + "2/", {**self.picks, "revision": 0}, format="json")
        self.assertEqual(direct.status_code, 400)
        existing = self.client.post(self.points + "1/", {**self.picks, "revision": 1}, format="json")
        self.assertEqual(existing.status_code, 200)

    def test_history_accepts_a_different_fifteen_and_keeps_missing_scores_provisional(self):
        live = self.historical_setup()
        live["elements"].pop()
        url = self.points + "2/"
        ids = [*range(1, 15), 16]
        response = self.client.post(url, {"players": ids, "revision": 0}, format="json").json()
        change = {**response["lineup"], "captain": 13, "vice": 10, "revision": 0}
        preview = self.client.post(url, change, format="json").json()
        self.assertIsNone(preview["results"]["16"]["points"])
        self.assertTrue(preview["score"]["incomplete"])
        self.assertFalse(preview["score"]["settled"])
        self.assertIsNone(preview["score"]["captain"])
        self.assertEqual(preview["score"]["substitutions"], [])
        saved = self.client.put(url, {**change, "preview": preview["preview"]}, format="json")
        self.assertEqual(saved.status_code, 200)
        self.assertIn(16, saved.json()["lineup"]["starters"])
        self.assertTrue(next(w for w in saved.json()["weeks"] if w["id"] == 2)["saved"])
        self.assertEqual(Squad.objects.get().picks, self.valid_squad()["picks"])

    def test_history_rejects_unfinished_future_and_unscoped_writes(self):
        self.historical_setup()
        for suffix in ["", "0/", "3/", "4/", "50/"]:
            with self.subTest(suffix=suffix):
                for method in (self.client.post, self.client.put):
                    self.assertEqual(method(self.points + suffix, {**self.picks, "revision": 0},
                                            format="json").status_code, 409)
        self.assertEqual(self.client.get(self.points + "4/").status_code, 409)
        self.assertEqual(GameweekLineup.objects.count(), 1)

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
        self.assertEqual(saved.json(), {"bank": 0, "picks": initial["picks"], "revision": 1, "history": []})
        self.assertEqual(self.client.get(self.url).json()["squad"], saved.json())

        initial["revision"] = 1
        initial["bank"] = 4
        initial["picks"][0]["purchase_price"] = 1
        initial["picks"][-1] = {"player_id": 16, "purchase_price": 49}
        edited = self.client.put(self.url, initial, format="json")
        self.assertEqual(edited.status_code, 200, edited.json())
        self.import_catalog(snapshot)
        self.assertEqual(self.client.get(self.url).json()["squad"], {"bank": 4, "picks": initial["picks"], "revision": 2, "history": []})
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
                response = self.client.put(self.url, {**self.valid_squad(), "revision": 1, **changes}, format="json")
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

    @patch("toptenpercent.market.fetch_observation")
    def test_price_refresh_updates_catalog_prices_and_preserves_saved_squad(self, fetch):
        snapshot = official_snapshot()
        self.import_catalog(snapshot)
        saved = self.client.put(self.url, self.valid_squad(), format="json").json()
        self.assertEqual(self.client.get(self.url).json()["catalog"]["market_prices"], {
            "prices": {}, "checked_at": None, "stats": {}, "provisional": False,
            "teams": {}, "verified": False,
        })
        observation = snapshot["observations"]["bootstrap-static/"]
        elements = observation["payload"]["elements"]
        elements[0].update(now_cost=54, selected_by_percent="12.7", status="d",
                           news="Fitness test", chance_of_playing_next_round=75)
        elements[1]["now_cost"] = None
        fetch.side_effect = official_refresh(observation)
        url = f"{self.url}prices/"
        response = self.client.post(url, {"season": 2026}, format="json")
        self.assertEqual([call.args[0] for call in fetch.call_args_list], [
            "bootstrap-static/", "fixtures/", "event/1/live/",
        ])
        self.assertEqual(response.status_code, 200, response.json())
        last_success = response.json()
        self.assertEqual(last_success["prices"]["1"], 54)
        self.assertEqual(len(last_success["prices"]), 15)
        self.assertNotIn("2", last_success["prices"])
        self.assertEqual(last_success["checked_at"], observation["fetched_at"])
        self.assertEqual(last_success["stats"]["1"], {
            "total_points": 6, "points_per_game": 6, "form": 6, "ownership": 12.7,
            "appearances": 1, "unreconciled": False,
            "availability": {"status": "d", "news": "Fitness test", "chance": 75},
        })

        # A concurrent request that fetched earlier cannot overwrite this observation.
        observation["fetched_at"] = "2026-11-06T17:18:49+00:00"
        observation["payload"]["elements"][0]["now_cost"] = 59
        self.assertEqual(self.client.post(url, {"season": 2026}, format="json").json(), last_success)
        data = self.client.get(self.url).json()
        self.assertEqual(last_success.pop("players"), data["catalog"]["players"])
        self.assertEqual(data["catalog"]["market_prices"], last_success)
        self.assertEqual(data["squad"], saved)

        result = self.client.get(f"{self.url}comparison/2026/1/2/").json()
        self.assertEqual(result["season"], 2026)
        self.assertEqual(result["recent"], [1])
        current, candidate = result["players"]
        self.assertEqual(current["total"], 6)
        self.assertEqual(current["breakdown"]["clean_sheets"], 4)
        self.assertEqual(current["recent"][0]["matches"][0]["id"], 10)
        self.assertIsNone(candidate["total"])

    @patch("toptenpercent.market.fetch_observation")
    def test_refresh_appends_valid_signings_without_replacing_the_import_or_saved_picks(self, fetch):
        move = self.save_start()
        observation = official_snapshot()["observations"]["bootstrap-static/"]
        fetch.side_effect = official_refresh(observation)
        url = self.url + "prices/"
        self.assertEqual(self.client.post(url, {"season": 2026}, format="json").status_code, 200)
        before = self.client.get(self.url).json()
        elements = observation["payload"]["elements"]
        observation["fetched_at"] = "2026-11-08T17:18:49+00:00"
        signing = {**elements[-1], "id": 99, "web_name": "New", "first_name": "New",
                   "second_name": "Forward", "team": 4, "now_cost": 54}
        for invalid in ({"id": 99, "now_cost": 50}, {**signing, "web_name": " "},
                        {**signing, "element_type": True}, {**signing, "team": 77},
                        {**signing, "now_cost": -1}, {**signing, "id": 1}):
            with self.subTest(invalid=invalid):
                elements.append(invalid)
                self.assertEqual(self.client.post(url, {"season": 2026}, format="json").status_code, 502)
                elements.pop()
                self.assertEqual(self.client.get(self.url).json(), before)

        elements.append(signing)
        response = self.client.post(url, {"season": 2026}, format="json")
        self.assertEqual(response.status_code, 200, response.json())
        market = response.json()
        expected = before["catalog"]["players"] + [
            {"id": 99, "name": "New", "full_name": "New Forward", "position": 4, "club": "FUL"}
        ]
        self.assertEqual(market["players"], expected)
        self.assertEqual(market["prices"]["99"], 54)
        self.assertEqual(market["teams"]["99"]["id"], 4)
        self.assertEqual(market["stats"]["99"]["total_points"], 0)
        comparison = self.client.get(self.url + "comparison/2026/15/99/").json()
        self.assertIsNone(comparison["players"][1]["total"])

        observation["fetched_at"] = "2026-11-09T17:18:49+00:00"
        repeat = self.client.post(url, {"season": 2026}, format="json").json()
        self.assertEqual(repeat["players"], expected)
        self.import_catalog(official_snapshot())
        after = self.client.get(self.url).json()
        self.assertEqual(after["catalog"]["players"], expected)
        self.assertEqual(after["squad"], before["squad"])
        move.update(incoming=99, checked_at=repeat["checked_at"])
        result = self.client.post(self.url + "transfers/", move, format="json")
        self.assertEqual(result.status_code, 201, result.json())
        self.assertEqual(result.json()["picks"][-1], {"player_id": 99, "purchase_price": 54})

    @patch("toptenpercent.market.fetch_observation")
    def test_player_details_use_verified_fixtures_and_cache_matched_official_history(self, fetch):
        snapshot = official_snapshot()
        self.import_catalog(snapshot)
        observation = snapshot["observations"]["bootstrap-static/"]
        observation["fetched_at"] = "2026-08-21T23:10:00+00:00"
        player_url = f"{self.url}player/2026/1/"
        self.assertFalse(self.client.get(player_url).json()["verified"])
        self.assertEqual(self.client.get(f"{self.url}player/2025/1/").status_code, 409)
        self.assertEqual(self.client.get(f"{self.url}player/2026/999/").status_code, 404)
        fetch.assert_not_called()

        fetch.side_effect = official_refresh(observation)
        revision = self.client.post(f"{self.url}prices/", {"season": 2026}, format="json").json()["checked_at"]
        cache_key = f"player-history:2026:1:{revision}"
        self.addCleanup(cache.delete, cache_key)
        fetch.reset_mock()
        fetch.side_effect = TimeoutError
        fallback = self.client.get(player_url).json()
        self.assertTrue(fallback["history_unavailable"])
        self.assertEqual(fallback["recent"][0]["points"], 6)
        self.assertNotIn("opponent", fallback["recent"][0])
        matches = fallback["upcoming"][0]["matches"]
        self.assertEqual({f["difficulty"] for f in matches}, {2, 4})
        comparison = self.client.get(f"{self.url}comparison/2026/1/2/").json()
        self.assertEqual(comparison["players"][0]["upcoming"][0], matches)

        fetch.reset_mock()
        fetch.side_effect = None
        fetch.return_value = {"payload": {"history": [{
            "element": 1, "round": 1, "fixture": 10, "was_home": True, "opponent_team": 2,
            "kickoff_time": "2026-08-21T19:00:00+00:00", "minutes": 60, "total_points": 6,
            "goals_scored": 0, "assists": 0, "bonus": 0, "clean_sheets": 1,
        }]}}
        response = self.client.get(player_url)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["checked_at"], revision)
        self.assertEqual(response.json()["recent"][0]["opponent"], "CHE")
        self.assertEqual(response.json()["recent"][0]["clean_sheets"], 1)
        self.assertEqual(response.json()["recent"][0]["bonus"], 0)
        self.assertEqual(self.client.get(player_url).json(), response.json())
        fetch.assert_called_once_with("element-summary/1/", timeout=6)

    @patch("toptenpercent.market.fetch_observation")
    def test_price_refresh_failure_retains_the_last_snapshot(self, fetch):
        snapshot = official_snapshot()
        self.import_catalog(snapshot)
        observation = snapshot["observations"]["bootstrap-static/"]
        fetch_data = official_refresh(observation)
        fetch.side_effect = fetch_data
        url = f"{self.url}prices/"
        season = {"season": 2026}
        response = self.client.post(url, season, format="json")
        self.assertEqual(response.status_code, 200, response.json())
        last_success = response.json()

        def fixture_failure(path, *, timeout):
            if path == "fixtures/":
                raise TimeoutError
            return fetch_data(path, timeout=timeout)

        missing = observation["payload"]["elements"].pop()
        incomplete = self.client.post(url, season, format="json")
        self.assertEqual(incomplete.status_code, 502)
        self.assertIn("Missing players", incomplete.json()["detail"])
        observation["payload"]["elements"].append(missing)
        observation["payload"]["elements"][0]["now_cost"] = 55
        fetch.side_effect = fixture_failure
        self.assertEqual(self.client.post(url, season, format="json").status_code, 502)
        fetch.side_effect = fetch_data
        observation["payload"]["elements"][0]["now_cost"] = 0
        self.assertEqual(self.client.post(url, season, format="json").status_code, 502)
        observation["payload"]["events"][0]["deadline_time"] = "2027-08-21T17:30:00Z"
        self.assertEqual(self.client.post(url, season, format="json").status_code, 409)
        catalog = self.client.get(self.url).json()["catalog"]
        self.assertEqual(last_success.pop("players"), catalog["players"])
        self.assertEqual(catalog["market_prices"], last_success)

    def test_import_rejects_invalid_clubs_and_names(self):
        for change in ({"team": True}, {"team": 45}, {"web_name": None}, {"second_name": " "}):
            snapshot = official_snapshot()
            snapshot["observations"]["bootstrap-static/"]["payload"]["elements"][0].update(change)
            with self.subTest(change=change), self.assertRaises(CommandError):
                self.import_catalog(snapshot)
        self.assertFalse(PlayerCatalog.objects.exists())

    def save_start(self):
        self.import_catalog(official_snapshot())
        self.start_calendar()
        first = {**self.valid_squad(), "bank": 4}
        self.assertEqual(self.client.put(self.url, first, format="json").status_code, 200)
        return {"season": 2026, "revision": 1, "outgoing": 15, "incoming": 16,
                "gameweek": 2, "upcoming": 2, "free_transfers": None,
                "selling_price": 52, "purchase_price": 54}

    def start_calendar(self):
        self.bootstrap = official_snapshot()["observations"]["bootstrap-static/"]["payload"]
        self.enterContext(patch("toptenpercent.lineups.official", return_value=self.bootstrap))
        self.now = self.enterContext(patch("toptenpercent.squads.timezone.now"))
        self.now.return_value = datetime.fromisoformat("2026-08-21T17:30:00Z")

    def test_allowance_deadline_rollover_override_and_calendar_failure(self):
        data = self.save_start()
        url = self.url + "transfers/"
        self.assertIsNone(self.client.get(url).json()["free_transfers"])
        for invalid in (-1, 6, True, 2.0, "0", None):
            self.assertEqual(self.client.patch(self.url, {**data, "override": invalid}, format="json").status_code, 400)
        result = self.client.patch(self.url, {**data, "override": 0}, format="json").json()
        self.assertEqual((result["revision"], result["free_transfers"]), (1, 0))
        self.assertEqual(self.client.post(url, data, format="json").status_code, 409)
        self.now.return_value = datetime.fromisoformat("2026-08-22T17:29:59Z")
        self.assertEqual(self.client.get(url).json()["free_transfers"], 0)
        self.now.return_value = datetime.fromisoformat("2026-08-22T17:30:00Z")
        for _ in range(2):
            self.assertEqual(self.client.get(url).json()["free_transfers"], 1)
        self.assertEqual(self.client.post(url, {**data, "free_transfers": 0}, format="json").status_code, 409)
        self.now.return_value = datetime.fromisoformat("2026-08-29T17:30:00Z")
        self.assertEqual(self.client.get(url).json()["free_transfers"], 5)
        self.bootstrap["events"].pop()
        self.assertEqual(self.client.get(url).status_code, 502)
        self.assertEqual(self.client.post(url, data, format="json").status_code, 502)
        self.assertFalse(CompletedTransfer.objects.exists())

    def plan_data(self):
        data = self.save_start()
        catalog = PlayerCatalog.objects.get()
        # First move alone exceeds both bank and club limit. Second frees both.
        forward = next(player for player in catalog.players if player["id"] == 14)
        catalog.players.append({**forward, "id": 17, "club": "ARS"})
        catalog.save()
        moves = [{"outgoing": 14, "incoming": 17, "selling_price": 50, "purchase_price": 70},
                 {"outgoing": 13, "incoming": 16, "selling_price": 66, "purchase_price": 50}]
        return {key: data[key] for key in ("season", "revision", "gameweek", "upcoming", "free_transfers")} | {
            "moves": moves, "override": 1,
        }

    def test_plan_pools_funds_groups_history_and_counts_later_confirmations(self):
        data = self.plan_data()
        url = self.url + "transfers/"
        result = self.client.post(url, data, format="json")
        self.assertEqual(result.status_code, 201, result.json())
        saved = result.json()
        self.assertEqual((saved["bank"], saved["revision"]), (0, 2))
        self.assertEqual(saved["picks"][12:14], [{"player_id": 16, "purchase_price": 50},
                                              {"player_id": 17, "purchase_price": 70}])
        self.assertEqual(len(saved["history"]), 2)
        for record in saved["history"]:
            self.assertEqual((record["batch_revision"], record["gameweek"], record["bank_before"],
                              record["bank_after"]), (2, 2, 4, 0))
            self.assertEqual((record["free_before"], record["free_after"], record["estimated_hit"]), (1, 0, 4))
        self.assertEqual(self.client.post(url, data, format="json").status_code, 409)
        single = {"season": 2026, "revision": 2, "gameweek": 2, "upcoming": 2, "free_transfers": 0,
                  "outgoing": 16, "incoming": 14, "selling_price": 50, "purchase_price": 50}
        history = self.client.post(url, single, format="json").json()["history"]
        self.assertEqual((history[0]["batch_revision"], history[0]["estimated_hit"]), (3, 4))
        edit = {**self.valid_squad(), "revision": 3, "upcoming": 2, "free_transfers": 0, "override": 3}
        self.assertEqual(self.client.put(self.url, edit, format="json").json()["history"], history)
        self.assertEqual(self.client.get(url).json()["free_transfers"], 3)

    def test_invalid_or_failed_batch_cannot_partially_save(self):
        data = self.plan_data()
        url = self.url + "transfers/"
        first, second = data["moves"]
        baseline = self.client.get(self.url).json()
        changes = [{"moves": []}, {"moves": [None]}, {"gameweek": 3}, {"gameweek": False},
                   {"moves": [{**first, "purchase_price": 50}]}]
        for key, value in (("outgoing", 14), ("incoming", 17), ("incoming", 14),
                           ("selling_price", 65), ("selling_price", True), ("purchase_price", 0)):
            changes.append({"moves": [first, {**second, key: value}]})
        for change in changes:
            with self.subTest(change=change):
                self.assertEqual(self.client.post(url, {**data, **change}, format="json").status_code, 400)
        with patch.object(Squad, "save", side_effect=RuntimeError), self.assertRaises(RuntimeError):
            self.client.post(url, data, format="json")
        self.assertEqual(self.client.get(self.url).json(), baseline)
        self.assertIsNone(self.client.get(url).json()["free_transfers"])

    def test_late_record_does_not_rewrite_allowance_or_infer_past_moves(self):
        data = self.save_start()
        url = self.url + "transfers/"
        self.client.patch(self.url, {**data, "override": 1}, format="json")
        self.now.return_value = datetime.fromisoformat("2026-08-23T17:30:00Z")
        late = {**data, "upcoming": 4, "free_transfers": 3}
        entry = self.client.post(url, late, format="json").json()["history"][0]
        self.assertEqual(entry["gameweek"], 2)
        self.assertIsNone(entry["estimated_hit"])
        self.assertEqual(self.client.get(url).json()["free_transfers"], 3)
        self.assertEqual(Squad.objects.get().allowance_gameweek, 2)

    def test_deadline_after_last_week_only_allows_late_entries(self):
        data = self.save_start()
        url = self.url + "transfers/"
        self.now.return_value = datetime.fromisoformat("2026-08-30T17:30:00Z")
        window = self.client.get(url).json()
        self.assertIsNone(window["upcoming"])
        self.assertEqual(window["last"], 10)
        late = {**data, "upcoming": None, "gameweek": 10, "override": 0}
        self.assertEqual(self.client.patch(self.url, late, format="json").status_code, 400)
        self.assertEqual(self.client.post(url, {**late, "gameweek": 11}, format="json").status_code, 400)
        entry = self.client.post(url, late, format="json").json()["history"][0]
        self.assertEqual((entry["gameweek"], entry["estimated_hit"]), (10, 4))
        self.assertIsNone(Squad.objects.get().free_transfers)

    def test_transfer_prices_bank_reopen_and_stale_tab(self):
        transfer = self.save_start()
        url = self.url + "transfers/"
        result = self.client.post(url, {**transfer, "bank": 400}, format="json")
        self.assertEqual(result.status_code, 201, result.json())
        saved = result.json()
        self.assertEqual(saved["bank"], 2)
        self.assertEqual(saved["revision"], 2)
        self.assertEqual(saved["picks"][-1], {"player_id": 16, "purchase_price": 54})
        self.assertEqual(len(saved["history"]), 1)
        entry = saved["history"][0]
        for key in ("outgoing", "incoming", "selling_price", "purchase_price"):
            self.assertEqual(entry[key], transfer[key])
        self.assertEqual((entry["bank_before"], entry["bank_after"]), (4, 2))
        self.assertEqual(self.client.post(url, transfer, format="json").status_code, 409)
        for revision in (0, 1, True):
            self.assertEqual(self.client.put(self.url, {**self.valid_squad(), "revision": revision},
                                             format="json").status_code, 409)
        self.assertEqual(self.client.get(self.url).json()["squad"], saved)
        with patch("toptenpercent.market.fetch_observation",
                   side_effect=official_refresh(official_snapshot()["observations"]["bootstrap-static/"])):
            response = self.client.post(self.url + "prices/", {"season": 2026}, format="json")
            self.assertEqual(response.status_code, 200)
        self.assertEqual(self.client.get(self.url).json()["squad"], saved)
        self.assertEqual(self.client.put(self.url, {**self.valid_squad(), "revision": 2},
                                         format="json").status_code, 409)

    def test_invalid_transfers_and_database_failure_leave_no_history(self):
        transfer = self.save_start()
        before = self.client.get(self.url).json()["squad"]
        for change in ({"incoming": 14}, {"incoming": 99}, {"outgoing": True},
                       {"outgoing": 1}, {"selling_price": 0}, {"purchase_price": 57},
                       {"purchase_price": "54"}, {"selling_price": 52.0}, {"selling_price": 2**31}):
            with self.subTest(change=change):
                result = self.client.post(self.url + "transfers/", {**transfer, **change}, format="json")
                self.assertEqual(result.status_code, 400)
        with patch.object(Squad, "save", side_effect=RuntimeError), self.assertRaises(RuntimeError):
            self.client.post(self.url + "transfers/", transfer, format="json")
        self.assertFalse(CompletedTransfer.objects.exists())
        self.assertEqual(self.client.get(self.url).json()["squad"], before)

    @patch("toptenpercent.market.fetch_observation")
    def test_new_club_must_be_resolved_even_for_unrelated_swap(self, fetch):
        transfer = self.save_start()
        observation = official_snapshot()["observations"]["bootstrap-static/"]
        # The fourth player at ARS was originally at CHE.
        observation["payload"]["elements"][1]["team"] = 1
        fetch.side_effect = official_refresh(observation)
        prices = self.client.post(self.url + "prices/", {"season": 2026}, format="json").json()
        self.assertEqual(prices["teams"]["2"], {"id": 1, "name": "ARS"})
        transfer["checked_at"] = prices["checked_at"]
        self.assertEqual(self.client.post(self.url + "transfers/", transfer, format="json").status_code, 400)
        manual = {**self.valid_squad(), "revision": 1, "checked_at": prices["checked_at"]}
        self.assertEqual(self.client.put(self.url, manual, format="json").status_code, 400)
        manual["confirm_existing_excess"] = True
        self.assertEqual(self.client.put(self.url, manual, format="json").status_code, 200)
        transfer.update(outgoing=13, revision=2, purchase_price=52)
        saved = self.client.post(self.url + "transfers/", transfer, format="json")
        self.assertEqual(saved.status_code, 201, saved.json())
        self.assertEqual(saved.json()["bank"], 0)
        self.assertEqual(saved.json()["picks"][12]["player_id"], 16)

    def test_refresh_lock_rejects_overlapping_work(self):
        from .market import refresh_lock
        self.import_catalog(official_snapshot())
        with refresh_lock, patch("toptenpercent.market.fetch_observation") as fetch:
            result = self.client.post(self.url + "prices/", {"season": 2026}, format="json")
            self.assertEqual(result.status_code, 409)
            fetch.assert_not_called()

    def test_comparison_validates_season_position_and_range_before_refresh(self):
        self.import_catalog(official_snapshot())
        path = f"{self.url}comparison"
        empty = self.client.get(f"{path}/2026/1/2/?weeks=3")
        self.assertEqual(empty.status_code, 200)
        self.assertIsNone(empty.json()["checked_at"])
        self.assertEqual(empty.json()["recent"], [])
        for suffix, status in (
            ("2025/1/2/", 409), ("2026/1/3/", 400), ("2026/1/1/", 400),
            ("2026/1/999/", 400), ("2026/1/2/?weeks=5", 400),
        ):
            with self.subTest(suffix=suffix):
                self.assertEqual(self.client.get(f"{path}/{suffix}").status_code, status)
