from datetime import datetime
from unittest import TestCase

from fpl.lineups import chip_window, default_lineup, gameweek_results, gameweek_window, lineup_points, pick_context, validate_lineup


OWNED = list(range(1, 16))
POSITIONS = dict(zip(OWNED, [1] * 2 + [2] * 5 + [3] * 5 + [4] * 3))
LINEUP = {**default_lineup(OWNED, POSITIONS), "captain": 13, "vice": 8}


def result(points=3, minutes=90, participated=True):
    return {"points": points, "minutes": minutes, "participated": participated}


class LineupTests(TestCase):
    def test_chip_windows_are_separate_at_gameweek_twenty(self):
        for gw in (1, 19, 20, 38):
            self.assertEqual(chip_window(gw), (1, 19) if gw <= 19 else (20, 38))

    def test_boost_preserves_the_bench_and_compares_against_autosubs(self):
        results = {p: result() for p in OWNED}
        results.update({13: result(0, 0, False), 6: result(9), 7: result(-2), 8: result(7)})
        boost = lineup_points(LINEUP, POSITIONS, results, True, "bb")
        self.assertEqual(boost["captain"], 8)
        self.assertEqual(boost["total"], sum(r["points"] for r in results.values()) + 7)
        self.assertEqual((boost["bench_total"], boost["chip_gain"]), (13, 4))
        self.assertEqual((boost["starters"], boost["bench"], boost["substitutions"]),
                         (LINEUP["starters"], LINEUP["bench"], []))

    def test_triple_captain_uses_gameweek_total_and_only_a_confirmed_fallback(self):
        results = {p: result() for p in OWNED}
        for points in (12, 0, -2):
            results[13] = result(points, 180)
            score = lineup_points(LINEUP, POSITIONS, results, True, "tc")
            self.assertEqual((score["total"], score["chip_gain"]), (30 + 3 * points, points))
        results[13] = result(0, 0, False)
        self.assertIsNone(lineup_points(LINEUP, POSITIONS, results, False, "tc")["captain"])
        score = lineup_points(LINEUP, POSITIONS, results, True, "tc")
        self.assertEqual((score["captain"], score["total"], score["chip_gain"]), (8, 39, 3))
        results[8] = result(0, 0, False)
        score = lineup_points(LINEUP, POSITIONS, results, True, "tc")
        self.assertEqual((score["captain"], score["chip_gain"]), (None, 0))

    def test_incomplete_chips_never_infer_missing_scores_or_gains(self):
        results = {p: result(None, None, None) for p in OWNED}
        for chip in ("bb", "tc"):
            self.assertIsNone(lineup_points(LINEUP, POSITIONS, results, True, chip)["total"])
        results[2] = result(-1)
        boost = lineup_points(LINEUP, POSITIONS, results, True, "bb")
        self.assertEqual((boost["total"], boost["chip_gain"]), (-1, None))
        self.assertFalse(boost["settled"])

    def test_availability_is_independent_of_blanks_and_missing_players(self):
        bootstrap = {
            "teams": [{"id": 1, "short_name": "ARS"}],
            "elements": [{"id": 4, "team": 1, "status": "a"}, {"id": 9, "team": 1, "status": "s"}],
        }
        data = pick_context([9, 3], {}, bootstrap)
        self.assertEqual(data["fixtures"], {9: [], 3: None})
        self.assertEqual(data["availability"], {
            9: {"status": "s", "chance": None, "news": ""},
            3: {"status": None, "chance": None, "news": ""},
        })

    def test_deadline_rolls_over_at_the_exact_official_instant(self):
        events = {
            17: {"id": 17, "deadline_time": "2026-12-26T11:00:00Z"},
            18: {"id": 18, "deadline_time": "2027-01-02T13:30:00Z"},
        }
        self.assertEqual(gameweek_window(events, datetime.fromisoformat("2026-12-26T10:59:59Z")),
                         (events[17], None))
        self.assertEqual(gameweek_window(events, datetime.fromisoformat("2026-12-26T11:00:00Z")),
                         (events[18], events[17]))
        self.assertEqual(gameweek_window(events, datetime.fromisoformat("2027-01-02T13:30:00Z")),
                         (None, events[18]))

    def test_only_legal_unique_squad_and_distinct_starting_captains_can_be_saved(self):
        self.assertEqual(validate_lineup(LINEUP, OWNED, POSITIONS), LINEUP)
        cases = [
            {**LINEUP, "starters": [1, 2, 4, 5, 8, 9, 10, 11, 13, 14, 15], "bench": [3, 6, 7, 12]},
            {**LINEUP, "starters": [1, 4, 5, 8, 9, 10, 11, 12, 13, 14, 15], "bench": [2, 3, 6, 7]},
            {**LINEUP, "vice": 13}, {**LINEUP, "captain": 6},
            {**LINEUP, "bench": [2, 6, 7, 7]},
        ]
        for invalid in cases:
            with self.subTest(invalid=invalid), self.assertRaises(ValueError):
                validate_lineup(invalid, OWNED, POSITIONS)

    def test_only_final_results_apply_formation_safe_autosubs_and_vice_fallback(self):
        lineup = {**LINEUP, "bench": [2, 12, 7, 6]}
        results = {player: result() for player in OWNED}
        results.update({1: result(0, 0, False), 3: result(0, 0, False), 13: result(0, 0, False)})
        results[8] = result(7)
        provisional = lineup_points(lineup, POSITIONS, results, False)
        self.assertEqual(provisional["substitutions"], [])
        self.assertIsNone(provisional["captain"])
        final = lineup_points(lineup, POSITIONS, results, True)
        self.assertTrue(final["settled"])
        self.assertEqual(final["captain"], 8)
        self.assertEqual(final["substitutions"], [
            {"out": 1, "in": 2}, {"out": 13, "in": 12}, {"out": 3, "in": 7},
        ])
        self.assertEqual(final["total"] - provisional["total"], 16)
        self.assertEqual(final["bench"], [1, 13, 3, 6])

    def test_zero_minute_card_counts_for_substitution_but_not_captaincy(self):
        results = {player: result() for player in OWNED}
        results[13] = result(-1, 0, True)
        final = lineup_points(LINEUP, POSITIONS, results, True)
        self.assertEqual(final["substitutions"], [])
        self.assertEqual(final["captain"], 8)
        self.assertIn(13, final["starters"])
        results[2] = result(None, None, None)
        self.assertFalse(lineup_points(LINEUP, POSITIONS, results, True)["settled"])

    def test_points_opponents_and_provisional_full_time_without_finalising(self):
        bootstrap = {
            "teams": [{"id": 1, "short_name": "ARS"}, {"id": 2, "short_name": "CHE"}],
            "elements": [{"id": 4, "team": 1}, {"id": 5, "team": 2}],
        }
        fixture = {"team_h": 1, "team_a": 2, "started": False, "finished": False}
        results = gameweek_results([4, 5], {8: fixture}, bootstrap, {"elements": []})
        self.assertEqual(results[4]["matches"][0]["opponent"], "CHE")
        self.assertEqual(results[5]["matches"][0]["opponent"], "ARS")
        self.assertIsNone(results[5]["points"])
        fixture.update(started=True, finished_provisional=True)
        match = gameweek_results([4], {8: fixture}, bootstrap, {"elements": []})[4]["matches"][0]
        self.assertTrue(match["finished_provisional"])
        self.assertFalse(match["finished"])

    def test_official_fixture_scores_preserve_double_blank_and_missing(self):
        fixtures = {
            21: {"team_h": 1, "team_a": 2, "started": True, "finished": True, "kickoff_time": "2026-08-20"},
            22: {"team_h": 2, "team_a": 1, "started": True, "finished": True, "kickoff_time": "2026-08-24"},
        }
        bootstrap = {
            "teams": [{"id": 1, "short_name": "ARS"}, {"id": 2, "short_name": "CHE"}, {"id": 3, "short_name": "EVE"}],
            "elements": [{"id": 1, "team": 1}, {"id": 2, "team": 3}, {"id": 3, "team": 2}],
        }
        live = {"elements": [
            {"id": 1, "stats": {"total_points": 7, "minutes": 180}, "explain": [
                {"fixture": 21, "stats": [{"identifier": "minutes", "points": 2}]},
                {"fixture": 22, "stats": [{"identifier": "assists", "points": 3}, {"identifier": "minutes", "points": 2}]},
            ]},
            {"id": 2, "stats": {"total_points": 0, "minutes": 0, "yellow_cards": 0, "red_cards": 0}, "explain": []},
        ]}
        scores = gameweek_results([1, 2, 3], fixtures, bootstrap, live)
        self.assertEqual([(match["id"], match["points"]) for match in scores[1]["matches"]], [(21, 2), (22, 5)])
        self.assertFalse(scores[1]["fixture_mismatch"])
        self.assertTrue(scores[2]["blank"])
        self.assertIsNone(scores[3]["participated"])
        self.assertIsNone(scores[3]["points"])
        live["elements"][0]["stats"]["total_points"] = 8
        self.assertTrue(gameweek_results([1], fixtures, bootstrap, live)[1]["fixture_mismatch"])
        fixtures[23] = {"team_h": 3, "team_a": 2, "started": True, "finished": True}
        live["elements"][0]["explain"] = [
            {"fixture": 23, "stats": [{"identifier": "minutes", "points": 2}]},
        ]
        old = gameweek_results([1], fixtures, bootstrap, live)[1]["matches"]
        self.assertEqual([match["id"] for match in old], [23])
        self.assertIsNone(old[0]["opponent"])
