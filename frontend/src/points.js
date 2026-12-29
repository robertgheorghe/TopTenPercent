// The server has already applied captaincy, chips and any confirmed automatic changes.
export function netPoints(score, hit) {
  return score?.total == null || score.incomplete || hit == null ? null : score.total - hit;
}

export function seasonSummary(weeks) {
  const rows = weeks.map(week => {
    const { gameweek: gw, status, score, transfer_hit: hit, average_entry_score: average, chip } = week;
    const net = ["final", "provisional"].includes(status) ? netPoints(score, hit) : null;
    const state = status === "missing" ? "Missing lineup" : status === "awaiting" ? "Awaiting kickoff"
      : status === "unavailable" ? "Unavailable" : net == null ? "Incomplete"
      : status === "final" ? "Final" : "Provisional";
    const diff = net != null && average != null ? net - average : null;
    return { gw, state, net, average, diff, chip, hit, gain: score?.chip_gain ?? 0 };
  });
  const included = rows.filter(row => row.net != null);
  const excluded = rows.filter(row => row.net == null);
  const confirmed = included.filter(row => row.state === "Final");
  const provisional = included.filter(row => row.state === "Provisional");
  const paired = included.filter(row => row.diff != null);
  const sum = (items, key) => items.length ? items.reduce((total, row) => total + row[key], 0) : null;
  return {
    rows, included, excluded, provisional, paired,
    total: sum(included, "net"), confirmed: sum(confirmed, "net"),
    gain: sum(included, "gain"), hits: sum(included, "hit"), difference: sum(paired, "diff"),
  };
}

export function matchState(match) {
  if (match.finished || match.finished_provisional) return "finished";
  return match.started ? "live" : "upcoming";
}

// Editing shows selections before automatic changes. The server settles the preview.
export function selectedPoints(lineup, results, chip = "") {
  const captain = results[lineup.captain]?.minutes ? lineup.captain : null;
  const all = [...lineup.starters, ...lineup.bench];
  function total(ids, multiplier = 1) {
    const known = ids.filter(id => results[id].points != null);
    return known.length ? known.reduce((sum, id) =>
      sum + results[id].points * (captain === id ? multiplier : 1), 0) : null;
  }
  const incomplete = all.some(id =>
    results[id].points == null || results[id].participated == null || results[id].minutes == null);
  const points = total(chip === "bb" ? all : lineup.starters, chip === "tc" ? 3 : 2);
  return {
    ...lineup, captain, total: points, bench_total: total(lineup.bench), incomplete,
    chip_gain: chip && !incomplete ? points - total(lineup.starters, 2) : null,
  };
}

// Replacing a player during manual entry keeps the other bench slots and roles.
export function reviseSelection(lineup, ids, players) {
  const old = [...lineup.starters, ...lineup.bench];
  const additions = ids.filter(id => !old.includes(id));
  const position = id => players.get(String(id)).position;
  function replace(id) {
    if (ids.includes(id)) return id;
    const index = additions.findIndex(other => position(id) === position(other));
    return additions.splice(index, 1)[0];
  }
  return {
    starters: lineup.starters.map(replace), bench: lineup.bench.map(replace),
    captain: ids.includes(lineup.captain) ? lineup.captain : null,
    vice: ids.includes(lineup.vice) ? lineup.vice : null,
  };
}

export function lineupProgress(starters, results) {
  const counts = { finished: 0, live: 0, upcoming: 0, blank: 0, unknown: 0 };
  for (const id of starters) {
    const result = results[id];
    const states = result?.matches.map(matchState) ?? [];
    // Count a double once. Between matches the player still has a fixture to come.
    if (states.includes("live")) counts.live++;
    else if (states.includes("upcoming")) counts.upcoming++;
    else if (states.length) counts.finished++;
    else if (result?.blank) counts.blank++;
    else counts.unknown++;
  }
  return counts;
}

export function opponentLabel(match) {
  return match.opponent ? "vs " + match.opponent : match.home + " v " + match.away;
}

// Points are the gameweek total, even when a second fixture is still to come.
export function pointsLabel(result, multiplier = 1) {
  if (result.blank) return { text: "Blank" };
  const points = result.points == null ? null : result.points * multiplier;
  if (!result.matches.length) return { text: points == null ? "No data" : points + " pts" };

  const live = result.matches.find(match => matchState(match) === "live");
  const upcoming = result.matches.filter(match => matchState(match) === "upcoming").map(opponentLabel);
  if (upcoming.length === result.matches.length) {
    return { state: "upcoming", text: upcoming[0], next: upcoming[1] };
  }

  const dnp = !live && !upcoming.length && result.participated === false && points === 0;
  const score = dnp ? "DNP" : points ?? "—";
  const description = dnp ? "Did not play" : points == null ? "Points unavailable" : points + " points";
  return {
    state: live ? "live" : "finished",
    text: (live ? "LIVE · " : "FT · ") + score,
    description: (live ? "Match live " + opponentLabel(live) : "Full time") + ", " + description,
    next: upcoming[0],
  };
}
