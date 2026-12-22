"""Validate official identifiers before building lookups."""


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
