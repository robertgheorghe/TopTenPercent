from copy import deepcopy
from unittest import TestCase

from fpl.player_details import player_matches
from fpl.scouting import IncompleteRefresh, availability, collect_scouting, compare_player, opponents, player_week, season_stats


def fixture(identifier, gw, *, home=1, away=2, day=None, finished=True):
    return {
        "id": identifier, "event": gw, "team_h": home, "team_a": away,
        "kickoff_time": f"2026-08-{day or gw + 1:02}T15:00:00Z",
        "started": finished, "finished": finished,
    }


def explanation(identifier, minutes, points):
    appearance = 2 if minutes >= 60 else int(minutes > 0)
    return {"fixture": identifier, "stats": [
        {"identifier": "minutes", "value": minutes, "points": appearance},
        {"identifier": "bonus" if points >= appearance else "yellow_cards",
         "points": points - appearance},
    ]}


def live(identifier, minutes, points, explanations):
    return {
        "id": identifier, "stats": {"minutes": minutes, "total_points": points},
        "explain": explanations,
    }


class ScoutingTests(TestCase):
    def test_player_details_join_double_by_fixture_without_inventing_a_historical_club(self):
        fixtures = {20: fixture(20, 2, home=1, away=2), 21: fixture(21, 2, home=3, away=1, day=5)}
        played = player_week(live(9, 60, 5, [explanation(20, 60, 5), explanation(21, 0, 0)]), fixtures, 1)
        snapshot = {
            "recent": [1, 2, 3],
            "teams": {"9": {"id": 2, "name": "CHE"}, "8": {"id": 1, "name": "ARS"},
                      "7": {"id": 3, "name": "EVE"}},
            "players": {"9": {"recent": {"1": {"state": "blank", "points": 0}, "2": played}}},
        }
        rows = [
            {"element": 9, "fixture": 20, "round": 2, "was_home": True, "opponent_team": 2,
             "kickoff_time": fixtures[20]["kickoff_time"], "minutes": 60, "total_points": 5,
             "goals_scored": 0, "assists": 1, "bonus": 0, "clean_sheets": 0},
            {"element": 9, "fixture": 21, "round": 2, "was_home": False, "opponent_team": 3,
             "kickoff_time": fixtures[21]["kickoff_time"], "minutes": 0, "total_points": 0},
        ]
        matches = player_matches(snapshot, 9, rows)
        self.assertEqual([(row["gw"], row["id"], row["state"]) for row in matches], [
            (1, None, "blank"), (2, 20, "played"), (2, 21, "no_appearance"), (3, None, "missing"),
        ])
        self.assertEqual((matches[1]["opponent"], matches[1]["goals"], matches[1]["assists"]), ("CHE", 0, 1))
        self.assertEqual(matches[2]["points"], 0)
        self.assertIsNone(matches[2]["bonus"])

        for change in ({"total_points": 6}, {"opponent_team": 1}, {"element": 8}, {"round": 3},
                       {"kickoff_time": "2025-08-03T15:00:00Z"}):
            with self.subTest(change=change):
                rejected = player_matches(snapshot, 9, [{**rows[0], **change}])[1]
                self.assertNotIn("opponent", rejected)
                self.assertEqual(rejected["points"], 5)
        self.assertNotIn("opponent", player_matches(snapshot, 9, [rows[0], rows[0]])[1])

    def test_zero_points_no_appearance_blank_and_missing_have_separate_states(self):
        fixtures = {20: fixture(20, 2)}
        blank = live(1, 0, 0, [])
        no_appearance = live(1, 0, 0, [explanation(20, 0, 0)])
        zero = live(1, 2, 0, [explanation(20, 2, 0)])
        for source, club, state, points in (
            (None, 3, "missing", None),
            (blank, 3, "blank", 0),
            (blank, 1, "missing", 0),
            (no_appearance, 1, "no_appearance", 0),
            (zero, 1, "played", 0),
        ):
            with self.subTest(state=state, points=points):
                week = player_week(source, fixtures, club)
                self.assertEqual((week["state"], week["points"]), (state, points))

    def test_form_counts_actual_matches_by_kickoff_even_across_doubles(self):
        fixtures = {i: fixture(i, 2, day=i + 2) for i in range(1, 8)}
        forms = [9, 0, 1, 4, 5, 6, 0]
        appearances = [explanation(i, 30 if i < 7 else 0, points)
                       for i, points in enumerate(forms, start=1)]
        player = live(1, 180, sum(forms), appearances[::-1])
        element = {"minutes": 180, "total_points": sum(forms), "selected_by_percent": "0.0"}
        week = player_week(player, fixtures, 1)
        stats = season_stats(element, {2: week})
        self.assertEqual(stats["form"], 3.2)
        self.assertEqual(stats["points_per_game"], sum(forms) / 6)
        self.assertEqual(stats["ownership"], 0)

        missing_minutes = season_stats({**element, "minutes": 181}, {2: week})
        self.assertIsNone(missing_minutes["form"])
        self.assertIsNone(missing_minutes["points_per_game"])
        self.assertEqual(missing_minutes["total_points"], sum(forms))

    def test_genuinely_short_history_and_an_unreconciled_fixture_breakdown(self):
        fixtures = {1: fixture(1, 1), 2: fixture(2, 1)}
        player = live(1, 60, 5, [explanation(1, 30, 2), explanation(2, 30, 3)])
        element = {"minutes": 60, "total_points": 5}
        week = player_week(player, fixtures, 1)
        self.assertEqual(week["breakdown"], {"minutes": 2, "bonus": 3})
        self.assertEqual(season_stats(element, {1: week})["form"], 2.5)

        corrected_total = player_week(live(1, 60, 6, player["explain"]), fixtures, 1)
        self.assertEqual(corrected_total["points"], 6)
        self.assertIsNone(corrected_total["breakdown"])
        self.assertIsNone(season_stats({**element, "total_points": 6}, {1: corrected_total})["form"])

    def season(self):
        events = [
            {"id": i, "deadline_time": f"2026-08-{i + 1:02}T12:00:00Z",
             "finished": i < 8, "data_checked": i < 8}
            for i in range(1, 13)
        ]
        rows = {
            "bootstrap-static/": {
                "fetched_at": "2026-08-09T17:00:00Z",
                "payload": {
                    "events": events,
                    "elements": [{"id": 34, "team": 1, "now_cost": 54,
                                  "selected_by_percent": "8.2", "minutes": 30 * 8, "total_points": 2 * 8}],
                    "teams": [{"id": i, "short_name": club}
                              for i, club in enumerate(["ARS", "CHE", "LIV", "FUL", "MCI", "EVE", "BOU"], start=1)],
                },
            },
            "fixtures/": {"payload": [
                *(fixture(i, i, home=home, away=away) for i, (home, away) in enumerate(
                    [(1, 2), (3, 1), (1, 4), (4, 1), (1, 5), (5, 1), (1, 6), (6, 1)], 1
                )),
                {**fixture(90, 9, home=2, away=1, finished=False),
                 "team_h_difficulty": 2, "team_a_difficulty": 5},
                {**fixture(91, 9, away=3, finished=False), "provisional_start_time": True,
                 "team_h_difficulty": 1, "team_a_difficulty": 4},
                fixture(100, 10, home=2, away=3, finished=False),

            ]},
            **{
                f"event/{i}/live/": {"payload": {
                    "elements": [live(34, 30, 2, [explanation(i, 30, 2)])],
                }}
                for i in range(1, 9)
            },
        }
        fixtures = rows["fixtures/"]["payload"]
        pairs = {(f["team_h"], f["team_a"]) for f in fixtures}
        for home in range(1, 8):
            for away in range(1, 8):
                if home != away and (home, away) not in pairs:
                    fixtures.append({**fixture(200 + len(fixtures), 12, home=home,
                                               away=away, finished=False), "event": None})
        return rows

    def test_availability_uses_only_official_next_round_chance(self):
        for chance in (0, 25, 50, 75, 100):
            with self.subTest(chance=chance):
                self.assertEqual(availability({
                    "status": "d", "news": "  Fitness test  ",
                    "chance_of_playing_this_round": 50, "chance_of_playing_next_round": chance,
                }), {"status": "d", "news": "Fitness test", "chance": chance})
        for chance in (None, -1, 101, True, "0", 0.5):
            with self.subTest(chance=chance):
                self.assertIsNone(availability({"status": "i", "chance_of_playing_next_round": chance})["chance"])
        self.assertEqual(availability({"news": False, "status": "other", "chance_of_playing_this_round": 0}),
                         {"status": None, "chance": None, "news": ""})

    def test_collection_uses_completed_weeks_and_keeps_schedule_identity(self):
        rows = self.season()
        rows["bootstrap-static/"]["payload"]["elements"][0].update(status="u", news="Left club")
        _, prices, snapshot, additions = collect_scouting(lambda path, timeout: rows[path], 2026, {34})
        self.assertEqual(snapshot["stats"]["34"]["availability"], {"status": "u", "news": "Left club", "chance": None})
        self.assertEqual(additions, [])
        self.assertEqual(prices, {"34": 54})
        self.assertEqual(snapshot["recent"], [2, 3, 4, 5, 6, 7])
        self.assertEqual(snapshot["upcoming"], [9, 10, 11])
        self.assertTrue(snapshot["provisional"])
        comparison = compare_player(snapshot, 34, snapshot["recent"][-3:])
        self.assertEqual(comparison["total"], 6)
        self.assertEqual(comparison["breakdown"]["minutes"], 3)
        self.assertEqual(comparison["recent"][0]["matches"][0]["id"], 5)
        double, blank, unscheduled = comparison["upcoming"]
        self.assertEqual([(f["id"], f["opponent"], f["home"], f["difficulty"]) for f in double],
                         [(90, "CHE", False, 5), (91, "LIV", True, 1)])
        self.assertTrue(double[1]["provisional"])
        self.assertEqual((blank, unscheduled), ([], []))
        missing = compare_player(snapshot, 99, snapshot["recent"])
        self.assertIsNone(missing["total"])
        self.assertIsNone(missing["breakdown"])
        self.assertEqual(missing["upcoming"], [None, None, None])
        self.assertEqual((comparison["appearances"], comparison["minutes"]), (3, 90))

    def test_missing_or_invalid_difficulty_keeps_fixture_and_other_side_rating(self):
        clubs = {1: "ARS", 2: "CHE"}
        match = {**fixture(1, 9, finished=False), "team_a_difficulty": 3}
        for value in (None, 0, 6, True, 2.5, "2"):
            with self.subTest(value=value):
                if value is not None:
                    match["team_h_difficulty"] = value
                home, = opponents({1: match}, 1, clubs)
                away, = opponents({1: match}, 2, clubs)
                self.assertEqual((home["opponent"], home["difficulty"]), ("CHE", None))
                self.assertEqual(away["difficulty"], 3)

    def test_coverage_regressions_and_unavailable_individual_price(self):
        rows = self.season()
        bootstrap = rows["bootstrap-static/"]["payload"]
        for pid in (35, 36, 37, 38):
            bootstrap["elements"].append({**bootstrap["elements"][0], "id": pid})
            for gw in range(1, 9):
                rows[f"event/{gw}/live/"]["payload"]["elements"].append(
                    live(pid, 30, 2, [explanation(gw, 30, 2)])
                )
        ids = {34, 35, 36, 37, 38}
        def collect(source, previous=None):
            return collect_scouting(lambda path, timeout: source[path], 2026, ids, previous=previous)

        previous = collect(rows)[2]["coverage"]
        bootstrap["elements"][0]["now_cost"] = None
        self.assertNotIn("34", collect(rows, previous)[1])
        for key in ("events", "teams", "elements", "fixtures", "live", "prices", "identity", "explain"):
            with self.subTest(key=key):
                copy = deepcopy(rows)
                payload = copy["bootstrap-static/"]["payload"]
                if key == "fixtures":
                    copy["fixtures/"]["payload"].pop(8)
                elif key == "live":
                    copy["event/1/live/"]["payload"]["elements"].pop()
                elif key == "explain":
                    for row in copy["event/1/live/"]["payload"]["elements"]:
                        row["explain"] = []
                elif key == "prices":
                    for row in payload["elements"][1:-1]:
                        row["now_cost"] = None
                elif key == "identity":
                    copy["fixtures/"]["payload"][0]["id"] = 999
                else:
                    payload[key].pop()
                with self.assertRaises(IncompleteRefresh):
                    collect(copy, previous)

    def test_empty_and_end_of_season_windows(self):
        for at, expected in (("2026-08-01", [1, 2, 3]), ("2026-08-11", [11, 12]),
                             ("2026-08-13", [])):
            rows = self.season()
            rows["bootstrap-static/"]["fetched_at"] = at + "T19:00:00Z"
            if expected == [1, 2, 3]:
                for event in rows["bootstrap-static/"]["payload"]["events"]:
                    event.update(finished=False, data_checked=False)
                for match in rows["fixtures/"]["payload"]:
                    match.update(started=False, finished=False)
                rows["bootstrap-static/"]["payload"]["elements"][0].update(minutes=0, total_points=0)
            snapshot = collect_scouting(lambda path, timeout: rows[path], 2026, {34})[2]
            self.assertEqual(snapshot["upcoming"], expected)
            if expected == [1, 2, 3]:
                self.assertEqual(snapshot["recent"], [])
                self.assertIsNone(snapshot["stats"]["34"]["form"])

    def test_unknown_club_and_partial_double_are_not_complete(self):
        fixtures = {1: fixture(1, 1), 2: fixture(2, 1, away=3)}
        self.assertEqual(player_week(live(1, 0, 0, []), fixtures, None)["state"], "missing")
        row = live(1, 60, 2, [explanation(1, 60, 2)])
        partial = player_week(row, fixtures, 1)
        self.assertEqual((partial["state"], partial["scheduled"], partial["points"]), ("missing", 2, 2))
        self.assertIsNone(partial["breakdown"])
        former = player_week(row, fixtures, 3)
        self.assertEqual(former["matches"][0]["team_a"], 2)
        self.assertIsNone(former["scheduled"])
        row["explain"].append(explanation(2, 0, 0))
        complete = player_week(row, fixtures, 1)
        self.assertEqual(complete["scheduled"], 2)
        self.assertEqual(season_stats({"minutes": 60, "total_points": 2}, {1: complete})["appearances"], 1)
        mismatch = season_stats({"minutes": 60, "total_points": 9}, {1: complete})
        self.assertEqual(mismatch["total_points"], 9)
        self.assertTrue(mismatch["unreconciled"])
        self.assertIsNone(mismatch["form"])
        self.assertIsNone(mismatch["points_per_game"])

    def test_corrections_replace_prior_totals_and_replay_consistently(self):
        rows = self.season()
        def collect(previous=None):
            return collect_scouting(lambda path, timeout: rows[path], 2026, {34}, previous=previous)[2]

        first = collect()
        rows["event/7/live/"]["payload"]["elements"] = [live(34, 30, 6, [explanation(7, 30, 6)])]
        self.assertTrue(collect(first["coverage"])["stats"]["34"]["unreconciled"])
        rows["bootstrap-static/"]["payload"]["elements"][0]["total_points"] = 20
        fixed = collect(first["coverage"])
        self.assertEqual(fixed["stats"]["34"]["form"], 2.8)
        self.assertEqual(fixed, collect(fixed["coverage"]))
