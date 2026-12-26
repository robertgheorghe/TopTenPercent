"""Build and compare season-scoped scouting data from official FPL observations."""

from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime
from itertools import batched
from math import isfinite
from time import monotonic

from .identity import by_id, catalog_player, club_names
from .scoring import CATEGORIES
from .transfers import MAX_AMOUNT


class SeasonMismatch(ValueError):
    pass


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


class IncompleteRefresh(ValueError):
    """Safe reason to show when a new revision would discard reliable data."""


def require_coverage(count, expected, label, *, fraction=0.95):
    # A single unavailable price is legitimate. A mostly empty market is not.
    if not count or (count < expected - 1 and count < expected * fraction):
        raise IncompleteRefresh(f"Incomplete {label} from FPL ({count} of {expected}).")


def schedule(rows, events, clubs, previous):
    fixtures = by_id(rows)
    by_week = {gw: {} for gw in events}
    pairs = {}
    for fixture_id, fixture in fixtures.items():
        gw = fixture["event"]
        home, away = fixture["team_h"], fixture["team_a"]
        if (any(type(side) is not int or side not in clubs for side in (home, away))
                or home == away):
            raise IncompleteRefresh("Invalid fixture clubs from FPL.")
        pairs[str(fixture_id)] = [home, away]
        if gw is not None:
            if type(gw) is not int or gw not in events:
                raise IncompleteRefresh("Unknown fixture gameweek from FPL.")
            by_week[gw][fixture_id] = fixture
    # Classic league schedule, one home and one away game against each opponent.
    # A postponed match still exists, even when its event is null.
    expected = {(home, away) for home in clubs for away in clubs if home != away}
    if (len(fixtures) != len(expected) or set(map(tuple, pairs.values())) != expected
            or any(pairs.get(fid) != sides for fid, sides in previous.get("fixtures", {}).items())):
        raise IncompleteRefresh("Incomplete or inconsistent season fixture list from FPL.")
    return by_week, pairs


def collect_scouting(fetch, season, catalog_ids, *, previous=None, positions=None):
    previous = previous or {}
    started = monotonic()

    def read(path, timeout=8):
        remaining = 60 - (monotonic() - started)
        if remaining <= 0:
            raise TimeoutError
        return fetch(path, timeout=min(remaining, timeout))

    observation = read("bootstrap-static/")
    bootstrap = observation["payload"]
    events = by_id(bootstrap["events"])
    clubs = club_names(bootstrap["teams"])
    deadlines = {
        gw: datetime.fromisoformat(event["deadline_time"]) for gw, event in events.items()
    }
    if 1 not in deadlines:
        raise IncompleteRefresh("Missing first FPL gameweek.")
    if deadlines[1].year != season:
        raise SeasonMismatch
    checked_at = datetime.fromisoformat(observation["fetched_at"])
    if checked_at.utcoffset() is None or any(d.utcoffset() is None for d in deadlines.values()):
        raise ValueError("Official deadlines and observation must have time zones")
    if (set(events) != set(range(1, 2 * len(clubs) - 1))
            or not set(previous.get("events", ())).issubset(events)
            or not set(previous.get("clubs", ())).issubset(clubs)):
        raise IncompleteRefresh("Incomplete gameweek or club list from FPL.")

    elements = by_id(bootstrap["elements"])
    if not catalog_ids <= elements.keys() or not set(previous.get("elements", ())).issubset(elements):
        raise IncompleteRefresh("Missing players in the FPL catalog.")
    new_ids = elements.keys() - catalog_ids
    additions = [catalog_player(elements[pid], clubs) for pid in sorted(new_ids)]
    imported_count = previous.get("imported_count", len(catalog_ids))
    catalog_ids = set(elements)
    prices, teams = {}, {}
    for player_id in sorted(catalog_ids):
        element = elements[player_id]
        if (positions is not None and player_id not in new_ids
                and integer(element["element_type"]) != positions[player_id]):
            raise IncompleteRefresh("FPL player positions disagree with this catalog.")
        club = integer(element.get("team"), 1)
        if club not in clubs:
            raise IncompleteRefresh("Missing or invalid FPL player club.")
        teams[str(player_id)] = {"id": club, "name": clubs[club]}
        price = element.get("now_cost")
        if price is not None and (integer(price, 1) is None or price > MAX_AMOUNT):
            raise ValueError("Invalid market price")
        if price is not None:
            prices[str(player_id)] = price
    require_coverage(len(prices), len(catalog_ids), "market prices")
    for field in ("total_points", "minutes", "selected_by_percent"):
        count = sum((percent(elements[pid].get(field)) if field == "selected_by_percent"
                     else integer(elements[pid].get(field), 0 if field == "minutes" else None))
                    is not None for pid in catalog_ids)
        require_coverage(count, len(catalog_ids), field.replace("_", " "))

    by_week, pairs = schedule(read("fixtures/")["payload"], events, clubs, previous)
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
    if not set(previous.get("completed", ())).issubset(completed):
        raise IncompleteRefresh("Previously completed gameweeks are missing from FPL.")
    upcoming = [gw for gw in sorted(events) if deadlines[gw] > checked_at][:3]
    previous_live = previous.get("live_missing", {})
    if not set(previous_live).issubset(map(str, played)):
        raise IncompleteRefresh("Previously played gameweeks are missing from FPL.")

    def fetch_week(gw):
        rows = by_id(read(f"event/{gw}/live/")["payload"]["elements"])
        # Players added later need not have an early-season row. Once seen,
        # a valid row must not silently disappear on a subsequent refresh.
        usable = {pid for pid in catalog_ids & rows.keys()
                  if integer(rows[pid].get("stats", {}).get("minutes"), 0) is not None
                  and integer(rows[pid].get("stats", {}).get("total_points")) is not None}
        require_coverage(len(usable), len(catalog_ids), f"GW{gw} results", fraction=0.75)
        missing = catalog_ids - usable
        if str(gw) in previous_live and missing.difference(previous_live[str(gw)], new_ids):
            raise IncompleteRefresh(f"Previously available GW{gw} results are missing from FPL.")
        weeks = {
            pid: player_week(rows.get(pid), by_week[gw], elements[pid]["team"])
            for pid in catalog_ids
        }
        if gw in completed:
            detailed = sum(weeks[pid]["matches"] is not None for pid in usable)
            require_coverage(detailed, len(usable), f"GW{gw} fixture explanations")
        return gw, sorted(missing), weeks

    # Reduce each live payload in the worker. Bound outstanding requests and
    # discard older breakdowns once they have been checked.
    histories = {pid: {} for pid in catalog_ids}
    live_missing = {}
    with ThreadPoolExecutor(max_workers=6) as pool:
        for batch in batched(played, 6):
            for gw, missing, weeks in pool.map(fetch_week, batch):
                live_missing[str(gw)] = missing
                for pid, week in weeks.items():
                    if gw not in recent and week["breakdown"] is not None:
                        week["breakdown"] = {}
                    histories[pid][gw] = week

    stats, comparisons = {}, {}
    for player_id, weeks in histories.items():
        key = str(player_id)
        element = elements[player_id]
        club = element["team"]
        stats[key] = season_stats(element, weeks)
        comparisons[key] = {
            "recent": {str(gw): weeks[gw] for gw in recent},
            "upcoming": {str(gw): opponents(by_week[gw], club, clubs) for gw in upcoming},
        }

    if monotonic() - started > 60:
        raise TimeoutError
    return checked_at, prices, {
        "coverage": {
            "imported_count": imported_count,
            "events": sorted(events), "clubs": sorted(clubs), "fixtures": pairs,
            "elements": sorted(elements), "live_missing": live_missing, "completed": completed,
        },
        "teams": teams, "stats": stats, "recent": recent, "upcoming": upcoming,
        "provisional": bool(set(played).difference(completed)),
        "players": comparisons,
    }, additions


def player_week(player, fixtures, club):
    """Keep official GW points even when fixture attribution is incomplete."""
    result = {"state": "missing", "points": None, "matches": None, "breakdown": None}
    scheduled = {fid for fid, fixture in fixtures.items()
                 if club in (fixture["team_h"], fixture["team_a"])}
    result["scheduled"] = len(scheduled) if club is not None else None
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
        if pending:
            if played_minutes or any(awards.values()):
                return result
            continue  # Official live explanations may include a pending match.
        matches.append({
            "id": fixture_id, "points": sum(awards.values()), "minutes": played_minutes,
            "kickoff": fixture.get("kickoff_time"),
            "team_h": fixture["team_h"], "team_a": fixture["team_a"],
        })
        breakdown.update(awards)

    if sum(match["minutes"] for match in matches) != minutes:
        return result
    # A historical explanation may be for a former club. Retain the actual
    # sides and fixture ID without assigning the player to today's club.
    if seen - scheduled:
        result["scheduled"] = None
    elif scheduled - seen:
        return result
    if not matches and (club is None or points != 0 or scheduled):
        return result
    state = "played" if minutes else "no_appearance" if matches else "blank"
    return {
        "state": state, "points": points, "matches": matches, "scheduled": result["scheduled"],
        "breakdown": dict(breakdown) if sum(breakdown.values()) == points else None,
    }


def availability(element):
    """Keep next-gameweek chance independent of status, fixtures and past minutes."""
    status = element.get("status")
    news = element.get("news")
    chance = integer(element.get("chance_of_playing_next_round"), 0)
    return {
        "status": status if status in ("a", "d", "i", "s", "u") else None,
        "chance": chance if chance is not None and chance <= 100 else None,
        "news": news.strip() if isinstance(news, str) else "",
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
    complete = (
        complete_minutes and points is not None
        and sum(week["points"] for week in weeks.values() if week["points"] is not None) == points
        and all(week["breakdown"] is not None or week["points"] is None
                for week in weeks.values())
    )
    per_game = points / len(appearances) if complete and appearances else None
    form = None
    if complete and appearances and all(match["kickoff"] for match in appearances):
        last_five = sorted(appearances, key=lambda match: (
            datetime.fromisoformat(match["kickoff"]), match["id"],
        ))[-5:]
        form = sum(match["points"] for match in last_five) / len(last_five)
    return {
        "total_points": points, "points_per_game": per_game, "form": form,
        "ownership": percent(element.get("selected_by_percent")),
        "availability": availability(element),
        "appearances": len(appearances) if complete else None,
        "unreconciled": not complete,
    }


def opponents(fixtures, club, clubs):
    if club not in clubs:
        return None
    matches = []
    for fixture_id, fixture in fixtures.items():
        home = fixture["team_h"] == club
        if not home and fixture["team_a"] != club:
            continue
        difficulty = integer(fixture.get("team_h_difficulty" if home else "team_a_difficulty"), 1)
        matches.append({
            "id": fixture_id, "opponent": clubs[fixture["team_a"] if home else fixture["team_h"]],
            "difficulty": difficulty if difficulty is not None and difficulty <= 5 else None,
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
    known = bool(weeks) and all(week.get("matches") is not None for week in weeks)
    matches = [match for week in weeks for match in (week.get("matches") or [])]
    return {
        "id": player_id,
        "minutes": sum(match["minutes"] for match in matches) if known else None,
        "appearances": sum(match["minutes"] > 0 for match in matches) if known else None,
        "total": sum(points) if points and None not in points else None,
        "breakdown": {key: components[key] for key in dict.fromkeys((*CATEGORIES, *components))}
        if complete else None,
        "recent": weeks,
        "upcoming": [upcoming.get(str(gw)) for gw in snapshot.get("upcoming", [])],
    }
