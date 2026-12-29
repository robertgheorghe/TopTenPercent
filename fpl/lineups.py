"""Classic FPL lineups and scoring from one gameweek of official results."""

from collections import Counter
from datetime import datetime

from .identity import by_id, club_names
from .scouting import availability, integer, opponents


CHIPS = ("", "bb", "tc")


def chip_window(gameweek):
    return (1, 19) if gameweek <= 19 else (20, 38)


def gameweek_window(events, now):
    timed = sorted(
        (datetime.fromisoformat(event["deadline_time"]), identifier, event)
        for identifier, event in events.items()
    )
    editable = next((event for deadline, _, event in timed if now < deadline), None)
    locked = next((event for deadline, _, event in reversed(timed) if now >= deadline), None)
    return editable, locked


def formation_valid(starters, positions):
    counts = Counter(positions[player] for player in starters)
    return (len(starters) == 11 and counts[1] == 1 and 3 <= counts[2] <= 5
            and 2 <= counts[3] <= 5 and 1 <= counts[4] <= 3)


def validate_lineup(lineup, owned, positions):
    starters, bench = lineup.get("starters"), lineup.get("bench")
    if not isinstance(starters, list) or not isinstance(bench, list) or len(starters) != 11 or len(bench) != 4:
        raise ValueError("Choose 11 starters and four substitutes.")
    picks = starters + bench
    if any(type(player) is not int or player not in positions for player in picks) or set(picks) != set(owned):
        raise ValueError("Choose each player from your saved squad exactly once.")
    if not formation_valid(starters, positions) or positions[bench[0]] != 1:
        raise ValueError("Start one goalkeeper, at least three defenders, two midfielders and one forward.")
    captain, vice = lineup.get("captain"), lineup.get("vice")
    if type(captain) is not int or type(vice) is not int or captain == vice or captain not in starters or vice not in starters:
        raise ValueError("Choose two different starters as captain and vice-captain.")
    return {"starters": starters, "bench": bench, "captain": captain, "vice": vice}


def default_lineup(owned, positions):
    groups = {position: [player for player in owned if positions[player] == position] for position in range(1, 5)}
    starters = groups[1][:1] + groups[2][:3] + groups[3][:4] + groups[4][:3]
    bench = groups[1][1:] + [player for player in owned if positions[player] != 1 and player not in starters]
    return {"starters": starters, "bench": bench, "captain": None, "vice": None}


def pick_context(identifiers, fixtures, bootstrap):
    elements = by_id(bootstrap["elements"])
    clubs = club_names(bootstrap["teams"])
    by_club = {club: opponents(fixtures, club, clubs) for club in clubs}
    return {
        "fixtures": {pid: by_club.get(elements.get(pid, {}).get("team")) for pid in identifiers},
        "availability": {pid: availability(elements.get(pid, {})) for pid in identifiers},
    }


def match_points(components):
    if not isinstance(components, list) or not components:
        return None
    awards = {}
    for component in components:
        name = component.get("identifier")
        points = integer(component.get("points"))
        if not isinstance(name, str) or not name or name in awards or points is None:
            return None
        awards[name] = points
    return sum(awards.values())


def gameweek_results(identifiers, fixtures, bootstrap, live):
    elements = by_id(bootstrap["elements"])
    clubs = club_names(bootstrap["teams"])
    observed = by_id(live["elements"])
    results = {}
    for player in identifiers:
        row = observed.get(player, {})
        stats = row.get("stats", {})
        club = elements.get(player, {}).get("team")
        scheduled = {fid for fid, fixture in fixtures.items() if club in (fixture["team_h"], fixture["team_a"])}
        points = integer(stats.get("total_points"))
        minutes = integer(stats.get("minutes"), 0)
        cards = [integer(stats.get(card), 0) for card in ("yellow_cards", "red_cards")]
        participated = True if minutes or any(cards) else None if minutes is None or None in cards else False
        explanations = {
            entry["fixture"]: entry.get("stats") for entry in (row.get("explain") or [])
            if entry["fixture"] in fixtures
        }
        # Official explanations may refer to an old club. Its fixtures take
        # precedence over an inferred schedule based on today's roster.
        if explanations.keys() - scheduled:
            scheduled = set(explanations)
        matches = []
        for fid in sorted(scheduled | explanations.keys(), key=lambda fid: (fixtures[fid].get("kickoff_time") or "", fid)):
            fixture = fixtures[fid]
            started = fixture.get("started") is True or fixture.get("finished") is True
            home, away = fixture["team_h"], fixture["team_a"]
            matches.append({
                "id": fid, "home": clubs[home], "away": clubs[away],
                "opponent": clubs[away] if club == home else clubs[home] if club == away else None,
                "points": match_points(explanations.get(fid)) if started else None,
                "started": started, "finished": fixture.get("finished") is True,
                "finished_provisional": fixture.get("finished_provisional") is True,
            })
        scores = [match["points"] for match in matches if match["started"]]
        results[player] = {
            "points": points, "minutes": minutes, "participated": participated,
            "blank": club in clubs and not matches and points == 0 and participated is False,
            "fixture_mismatch": bool(scores and points is not None and None not in scores and sum(scores) != points),
            "matches": matches,
        }
    return results


def automatic_substitutions(lineup, positions, results):
    starters, bench = lineup["starters"], lineup["bench"]
    missing = [player for player in starters if results[player]["participated"] is False]
    available = [player for player in bench if results[player]["participated"] is True]

    def choose(xi, absent, remaining):
        if not remaining:
            return (), []
        incoming, *rest = remaining
        priority, moves = choose(xi, absent, rest)
        best = (False, *priority), moves
        for outgoing in absent:
            swapped = [incoming if player == outgoing else player for player in xi]
            if formation_valid(swapped, positions):
                tail, swaps = choose(swapped, [player for player in absent if player != outgoing], rest)
                score = (True, *tail)
                if score > best[0]:
                    best = score, [{"out": outgoing, "in": incoming}, *swaps]
        return best

    return choose(starters, missing, available)[1]


def lineup_points(lineup, positions, results, final, chip=""):
    if chip not in CHIPS:
        raise ValueError("Unknown gameweek chip.")
    starters, bench = lineup["starters"], lineup["bench"]
    complete = all(
        results[player]["points"] is not None and results[player]["minutes"] is not None
        and results[player]["participated"] is not None for player in starters + bench
    )
    settled = final and complete
    moves = automatic_substitutions(lineup, positions, results) if settled else []
    into_xi = {move["out"]: move["in"] for move in moves}
    onto_bench = {move["in"]: move["out"] for move in moves}
    scoring_xi = [into_xi.get(player, player) for player in starters]
    captain = lineup["captain"]
    if settled and results[captain]["minutes"] == 0:
        captain = lineup["vice"]
    if not results[captain]["minutes"]:
        captain = None

    def total(identifiers, multiplier=1):
        values = [results[player]["points"] * (multiplier if player == captain else 1)
                  for player in identifiers if results[player]["points"] is not None]
        return sum(values) if values else None

    # The no-chip comparison already includes any automatic substitutes.
    ordinary = total(scoring_xi, 2)
    if chip == "bb":
        scoring_xi, moves = starters, []
        points = total(starters + bench, 2)
    else:
        bench = [onto_bench.get(player, player) for player in bench]
        points = total(scoring_xi, 3) if chip == "tc" else ordinary

    return {
        "starters": scoring_xi, "bench": bench, "captain": captain,
        "substitutions": moves, "settled": settled, "incomplete": not complete,
        "total": points, "bench_total": total(bench),
        "chip_gain": points - ordinary if complete and chip else None,
    }
