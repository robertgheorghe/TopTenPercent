export function matchState(match) {
  if (match.finished || match.finished_provisional) return "finished";
  return match.started ? "live" : "upcoming";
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
export function pointsLabel(result, doubled) {
  if (result.blank) return { text: "Blank" };
  const points = result.points == null ? null : result.points * (doubled ? 2 : 1);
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
