"""Build and compare season-scoped scouting data from official FPL observations."""

from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from math import isfinite

from .scoring import CATEGORIES


class SeasonMismatch(ValueError):
    pass


def by_id(rows):
    result = {}
    for row in rows:
        identifier = row["id"]
        if type(identifier) is not int or identifier < 1 or identifier in result:
            raise ValueError("Invalid or repeated official ID")
        result[identifier] = row
    return result


def integer(value, minimum=None):
    if type(value) is int and (minimum is None or value >= minimum):
        return value
    return None


def percent(value):
    if type(value) not in (int, float, str):
        return None
    try:
        number = float(value)
    except ValueError:
        return None
    return number if isfinite(number) and 0 <= number <= 100 else None


def collect_scouting(fetch, season, catalog_ids):
    observation = fetch("bootstrap-static/", timeout=8)
    bootstrap = observation["payload"]
    events = by_id(bootstrap["events"])
    deadlines = {
        gw: datetime.fromisoformat(event["deadline_time"]) for gw, event in events.items()
    }
    if deadlines[1].year != season:
        raise SeasonMismatch
    checked_at = datetime.fromisoformat(observation["fetched_at"])
    if checked_at.utcoffset() is None or any(d.utcoffset() is None for d in deadlines.values()):
        raise ValueError("Official deadlines and observation must have time zones")

    elements = by_id(bootstrap["elements"])
    prices = {}
    for player_id, element in elements.items():
        price = element.get("now_cost")
        if price is not None and (integer(price, 1) is None or price > 2_147_483_647):
            raise ValueError("Invalid market price")
        if player_id in catalog_ids and price is not None:
            prices[str(player_id)] = price
    if not prices:
        raise ValueError("No market prices for this catalog")

    fixtures = by_id(fetch("fixtures/", timeout=8)["payload"])
    clubs = {club_id: club["short_name"] for club_id, club in by_id(bootstrap["teams"]).items()}
    if not fixtures or not clubs:
        raise ValueError("Official fixture or club list is empty")
    by_week = {gw: {} for gw in events}
    for fixture_id, fixture in fixtures.items():
        gw = fixture["event"]
        if any(fixture[side] not in clubs for side in ("team_h", "team_a")):
            raise ValueError("Unknown fixture team")
        if gw is not None:
            by_week[gw][fixture_id] = fixture

    completed = [
        gw for gw in sorted(events)
        if events[gw].get("finished") is True and events[gw].get("data_checked") is True
        and all(fixture.get("finished") is True for fixture in by_week[gw].values())
    ]
    recent = completed[-6:]
    played = [
        gw for gw in sorted(events)
        if events[gw].get("finished") is True
        or any(fixture.get("started") is True or fixture.get("finished") is True
               for fixture in by_week[gw].values())
    ]
    upcoming = [gw for gw in sorted(events) if deadlines[gw] > checked_at][:3]

    def fetch_week(gw):
        rows = by_id(fetch(f"event/{gw}/live/", timeout=8)["payload"]["elements"])
        if not rows:
            raise ValueError(f"Official GW{gw} data is empty")
        return gw, rows

    # Read each gameweek once for all players, including corrections to older weeks.
    with ThreadPoolExecutor(max_workers=6) as pool:
        live = dict(pool.map(fetch_week, played))

    stats, comparisons = {}, {}
    for player_id in sorted(catalog_ids & elements.keys()):
        key = str(player_id)
        element = elements[player_id]
        club = element.get("team")
        weeks = {
            gw: player_week(rows.get(player_id), by_week[gw], club)
            for gw, rows in live.items()
        }
        stats[key] = season_stats(element, weeks)
        comparisons[key] = {
            "recent": {str(gw): weeks[gw] for gw in recent},
            "upcoming": {str(gw): opponents(by_week[gw], club, clubs) for gw in upcoming},
        }

    return checked_at, prices, {
        "stats": stats,
        "recent": recent,
        "upcoming": upcoming,
        "provisional": bool(set(played).difference(completed)),
        "players": comparisons,
    }


def player_week(player, fixtures, club):
    """Keep official GW points even when fixture attribution is incomplete."""
    result = {"state": "missing", "points": None, "matches": None, "breakdown": None}
    if player is None:
        return result
    stats = player.get("stats", {})
    points = integer(stats.get("total_points"))
    minutes = integer(stats.get("minutes"), 0)
    explanations = player.get("explain")
    result["points"] = points
    if points is None or minutes is None or not isinstance(explanations, list):
        return result

    matches, seen = [], set()
    breakdown = Counter()
    for explanation in explanations:
        fixture_id = explanation["fixture"]
        if type(fixture_id) is not int or fixture_id in seen or fixture_id not in fixtures:
            return result
        seen.add(fixture_id)
        components = explanation.get("stats")
        if not isinstance(components, list) or not components:
            return result
        awards = {}
        for component in components:
            name = component.get("identifier")
            points_awarded = integer(component.get("points"))
            if not isinstance(name, str) or not name or name in awards or points_awarded is None:
                return result
            awards[name] = points_awarded
        played_minutes = next(
            (integer(component.get("value"), 0) for component in components
             if component["identifier"] == "minutes"), None,
        )
        if played_minutes is None:
            return result
        fixture = fixtures[fixture_id]
        pending = fixture.get("started") is not True and fixture.get("finished") is not True
        if pending and played_minutes == 0 and not any(awards.values()):
            continue  # Official live explanations may include a pending match.
        matches.append({
            "id": fixture_id, "points": sum(awards.values()), "minutes": played_minutes,
            "kickoff": fixture.get("kickoff_time"),
        })
        breakdown.update(awards)

    if sum(match["minutes"] for match in matches) != minutes:
        return result
    # An explicit empty explanation with zero minutes can confirm a blank only
    # with corroborating fixture coverage. An absent player row is still unknown.
    if not matches and (points != 0 or any(
        club in (fixture["team_h"], fixture["team_a"]) for fixture in fixtures.values()
    )):
        return result
    state = "played" if minutes else "no_appearance" if matches else "blank"
    return {
        "state": state, "points": points, "matches": matches,
        "breakdown": dict(breakdown) if sum(breakdown.values()) == points else None,
    }


def season_stats(element, weeks):
    points = integer(element.get("total_points"))
    matches = [match for week in weeks.values() for match in (week["matches"] or [])]
    appearances = [match for match in matches if match["minutes"] > 0]
    # Bootstrap counts playing minutes independently of the fixture explanations.
    # A mismatch means the denominator and recency of the available matches are uncertain.
    complete_minutes = (
        len({match["id"] for match in matches}) == len(matches)
        and sum(match["minutes"] for match in matches) == integer(element.get("minutes"), 0)
    )
    per_game = points / len(appearances) if complete_minutes and appearances and points is not None else None
    form = None
    if complete_minutes and appearances and all(match["kickoff"] for match in appearances):
        last_five = sorted(appearances, key=lambda match: (
            datetime.fromisoformat(match["kickoff"]), match["id"],
        ))[-5:]
        recent_ids = {match["id"] for match in last_five}
        if all(week["breakdown"] is not None for week in weeks.values()
               if any(match["id"] in recent_ids for match in week["matches"] or [])):
            form = sum(match["points"] for match in last_five) / len(last_five)
    return {
        "total_points": points, "points_per_game": per_game, "form": form,
        "ownership": percent(element.get("selected_by_percent")),
    }


def opponents(fixtures, club, clubs):
    if club not in clubs:
        return None
    matches = []
    for fixture_id, fixture in fixtures.items():
        home = fixture["team_h"] == club
        if not home and fixture["team_a"] != club:
            continue
        matches.append({
            "id": fixture_id, "opponent": clubs[fixture["team_a"] if home else fixture["team_h"]],
            "home": home, "kickoff": fixture.get("kickoff_time"),
            "provisional": fixture.get("provisional_start_time") is True or not fixture.get("kickoff_time"),
        })
    return sorted(matches, key=lambda match: (match["kickoff"] or "", match["id"]))


def compare_player(snapshot, player_id, recent):
    player = snapshot.get("players", {}).get(str(player_id), {})
    weeks = [player.get("recent", {}).get(str(gw), {}) for gw in recent]
    upcoming = player.get("upcoming", {})
    points = [week.get("points") for week in weeks]
    components = Counter()
    complete = bool(weeks) and all(week.get("breakdown") is not None for week in weeks)
    if complete:
        for week in weeks:
            components.update(week["breakdown"])
    return {
        "id": player_id,
        "total": sum(points) if points and None not in points else None,
        "breakdown": {key: components[key] for key in dict.fromkeys((*CATEGORIES, *components))}
        if complete else None,
        "recent": weeks,
        "upcoming": [upcoming.get(str(gw)) for gw in snapshot.get("upcoming", [])],
    }
