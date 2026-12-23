// Use a common zero line so negative returns extend below the other bars.
export function chartScale(players) {
  const scores = players.flatMap((player) => player.recent.map((week) => week.points)).filter(Number.isFinite);
  const low = Math.min(0, ...scores);
  const high = Math.max(0, ...scores);
  const range = high - low || 1;
  return { zero: (Math.abs(low) / range) * 100, unit: 100 / range };
}

export function weekLabel(week) {
  if (week.state === "blank") return "BL";
  if (week.state === "no_appearance") return "DNP";
  if (week.points == null) return "—";
  return String(week.points) + (week.state === "played" ? "" : "*");
}

export function pointDifference(keep, buy) {
  if (keep == null || buy == null) return null;
  const difference = buy - keep;
  return difference > 0 ? "+" + difference : String(difference);
}
