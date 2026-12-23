"""Join official match history to the current verified scouting revision."""

from datetime import datetime

from .scouting import integer


def player_matches(snapshot, player_id, history):
    player = snapshot.get("players", {}).get(str(player_id), {})
    clubs = {team["id"]: team["name"] for team in snapshot.get("teams", {}).values()}
    observed = {}
    for row in history:
        if not isinstance(row, dict) or integer(row.get("element")) != player_id:
            continue
        fixture = integer(row.get("fixture"), 1)
        if fixture is not None:
            observed[fixture] = None if fixture in observed else row

    records = []
    for gw in snapshot.get("recent", []):
        week = player.get("recent", {}).get(str(gw), {})
        matches = week.get("matches")
        if not matches:
            state = "blank" if week.get("state") == "blank" else "missing"
            records.append({"gw": gw, "id": None, "state": state, "points": week.get("points")})
            continue
        for match in sorted(matches, key=lambda match: (match.get("kickoff") or "", match["id"])):
            record = {
                "gw": gw, "id": match["id"], "points": match["points"], "minutes": match["minutes"],
                "state": "played" if match["minutes"] else "no_appearance",
            }
            row = observed.get(match["id"])
            if row and matches_revision(row, gw, match):
                record.update(
                    opponent=clubs.get(row["opponent_team"]),
                    home=row["was_home"],
                    goals=integer(row.get("goals_scored"), 0),
                    assists=integer(row.get("assists"), 0),
                    bonus=integer(row.get("bonus"), 0),
                    clean_sheets=integer(row.get("clean_sheets"), 0),
                )
            records.append(record)
    return records


def matches_revision(row, gw, match):
    home = row.get("was_home")
    if (type(home) is not bool or integer(row.get("round")) != gw
            or integer(row.get("opponent_team")) != match["team_a" if home else "team_h"]
            or integer(row.get("minutes")) != match["minutes"]
            or integer(row.get("total_points")) != match["points"]):
        return False
    if match.get("kickoff"):
        try:
            return datetime.fromisoformat(row["kickoff_time"]) == datetime.fromisoformat(match["kickoff"])
        except (KeyError, TypeError, ValueError):
            return False
    return True
