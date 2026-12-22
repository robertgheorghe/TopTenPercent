from unittest import TestCase

from fpl.scouting import collect_scouting, compare_player, player_week, season_stats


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

    def test_collection_uses_completed_weeks_and_keeps_schedule_identity(self):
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
                                  "minutes": 30 * 8, "total_points": 2 * 8}],
                    "teams": [{"id": i, "short_name": club}
                              for i, club in enumerate(["ARS", "CHE", "LIV"], start=1)],
                },
            },
            "fixtures/": {"payload": [
                *(fixture(i, i) for i in range(1, 9)),
                fixture(90, 9, home=2, away=1, finished=False),
                {**fixture(91, 9, away=3, finished=False), "provisional_start_time": True},
                fixture(100, 10, home=2, away=3, finished=False),
                {**fixture(101, 11, finished=False), "event": None},
            ]},
            **{
                f"event/{i}/live/": {"payload": {
                    "elements": [live(34, 30, 2, [explanation(i, 30, 2)])],
                }}
                for i in range(1, 9)
            },
        }
        _, prices, snapshot = collect_scouting(lambda path, timeout: rows[path], 2026, {34})
        self.assertEqual(prices, {"34": 54})
        self.assertEqual(snapshot["recent"], [2, 3, 4, 5, 6, 7])
        self.assertEqual(snapshot["upcoming"], [9, 10, 11])
        self.assertTrue(snapshot["provisional"])
        comparison = compare_player(snapshot, 34, snapshot["recent"][-3:])
        self.assertEqual(comparison["total"], 6)
        self.assertEqual(comparison["breakdown"]["minutes"], 3)
        self.assertEqual(comparison["recent"][0]["matches"][0]["id"], 5)
        double, blank, unscheduled = comparison["upcoming"]
        self.assertEqual([(f["id"], f["opponent"], f["home"]) for f in double],
                         [(90, "CHE", False), (91, "LIV", True)])
        self.assertTrue(double[1]["provisional"])
        self.assertEqual((blank, unscheduled), ([], []))
        missing = compare_player(snapshot, 99, snapshot["recent"])
        self.assertIsNone(missing["total"])
        self.assertIsNone(missing["breakdown"])
        self.assertEqual(missing["upcoming"], [None, None, None])
