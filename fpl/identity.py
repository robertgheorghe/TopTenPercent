"""Validate official identifiers before building lookups."""

POSITION_COUNTS = {1: 2, 2: 5, 3: 5, 4: 3}


def by_id(rows):
    result = {}
    for row in rows:
        identifier = row["id"]
        if type(identifier) is not int or identifier < 1 or identifier in result:
            raise ValueError("Invalid or repeated official ID")
        result[identifier] = row
    return result


def text_field(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError("Expected nonempty official text")
    return value


def club_names(teams):
    clubs = {key: text_field(row["short_name"]) for key, row in by_id(teams).items()}
    if not clubs or len(set(clubs.values())) != len(clubs):
        raise ValueError("Missing or repeated club code")
    return clubs


def catalog_player(element, clubs):
    position = element["element_type"]
    if type(position) is not int or position not in POSITION_COUNTS:
        raise ValueError("invalid player position")
    if type(element["team"]) is not int or element["team"] not in clubs:
        raise ValueError("invalid player club")
    first = text_field(element["first_name"])
    last = text_field(element["second_name"])
    return {
        "id": element["id"],
        "name": text_field(element["web_name"]),
        "full_name": f"{first} {last}",
        "position": position,
        "club": clubs[element["team"]],
    }
