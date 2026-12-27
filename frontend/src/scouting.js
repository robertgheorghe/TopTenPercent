import { toTenths, toMillions, amountError } from "./prices.js";
import { clubName } from "./clubs.js";

const statuses = { a: "Available", d: "Doubtful", i: "Injured", s: "Suspended", u: "Unavailable" };

function warningTone(status, chance) {
  if (chance == null) return status && status !== "a" ? "grey" : null;
  if (chance === 0) return "red";
  if (chance <= 25) return "dark-orange";
  if (chance <= 50) return "orange";
  return chance < 100 ? "yellow" : null;
}

export function availabilityInfo(value) {
  const status = statuses[value?.status] ?? "Availability unknown";
  const chance = value?.chance;
  const label = chance == null ? status : `${status} ${chance}%`;
  const tone = warningTone(value?.status, chance);
  return { status, label, tone, warning: tone ? label : "" };
}

export function currentPlayers(players, teams) {
  const refreshed = teams && Object.keys(teams).length > 0;
  return players.map(player => {
    const team = teams?.[player.id];
    if (!refreshed) return { ...player, clubId: player.club };
    return { ...player, club: team?.name ?? "Unknown", clubId: team?.id };
  });
}

// A second tab can save a new signing before this tab has refreshed its catalog.
export function lineupMissingPlayer(lineup, players) {
  return !!lineup && [...lineup.starters, ...lineup.bench].some((id) => !players.has(String(id)));
}

export function clubCounts(players) {
  const counts = new Map();
  for (const player of players) {
    counts.set(player.clubId, (counts.get(player.clubId) ?? 0) + 1);
  }
  return counts;
}

export function candidates(players, owned, position) {
  const ids = new Set(owned.map(player => player.id));
  return players.filter(player => player.position === position && !ids.has(player.id));
}

export function clubRestriction(player, remaining) {
  const clubs = clubCounts(remaining);
  const count = (clubs.get(player.clubId) ?? 0) + 1;
  if (player.clubId != null && count > 3) {
    return {
      label: "Club limit",
      message: `This move would leave ${count} players from ${clubName(player.club)}. The limit is three per club.`,
    };
  }
  const excess = remaining.find(pick => pick.clubId != null && clubs.get(pick.clubId) > 3);
  if (excess) {
    return {
      label: "Club limit",
      message: `This move would leave ${clubs.get(excess.clubId)} players from ${clubName(excess.club)}. The limit is three per club.`,
    };
  }
  if (player.clubId == null || clubs.has(undefined) || clubs.has(null)) {
    return { label: "Club unverified", message: "Refresh prices and clubs to verify the club limit before confirming." };
  }
  return null;
}

function searchText(value) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replaceAll("ø", "o");
}

function matches(player, term) {
  return !term || [player.name, player.full_name, player.club, clubName(player.club)]
    .some(value => value && searchText(value).includes(term));
}

export function searchPlayers(players, query) {
  const term = searchText(query.trim());
  return players.filter(player => matches(player, term));
}

export function shortlist(players, { prices, stats }, { query, affordableOnly, budget, sort, stat }) {
  const term = searchText(query.trim());
  const value = player => sort.column === "price" ? prices[player.id] : stats[player.id]?.[stat];
  return players.filter(player => {
    const price = prices[player.id];
    return (!affordableOnly || (budget != null && price != null && price <= budget)) &&
      matches(player, term);
  }).sort((a, b) => {
    const left = value(a), right = value(b);
    if (left == null) return right == null ? 0 : 1;
    if (right == null) return -1;
    return sort.ascending ? left - right : right - left;
  });
}

// Row zero stays mounted as the keyboard target from search. Buffer both
// sides of the visible page so arrow keys and the pager can focus neighbours.
export function shortlistWindow(count, page) {
  // Start with one screen. Add the keyboard buffer once the dialog has a measured height.
  const buffer = 6;
  if (!page || page.start >= count) return { first: Math.min(count, 1), after: Math.min(count, 11) };
  const { start, end } = page;
  return {
    first: Math.min(count, Math.max(1, start - buffer)),
    after: Math.min(count, end + buffer),
  };
}

export function emptyReason(players, pool, position, query, prices, budget) {
  const term = searchText(query.trim());
  const eligible = pool.filter(player => matches(player, term));
  if (eligible.length) {
    const known = eligible.map(player => prices[player.id]).filter(price => price != null);
    return { reason: "budget", over: known.length && budget != null ? Math.min(...known) - budget : null };
  }
  const hits = players.filter(player => matches(player, term));
  if (!hits.length) return { reason: "missing" };
  const samePosition = hits.filter(player => player.position === position);
  if (!samePosition.length) return { reason: "position" };
  return { reason: "owned" };
}

// Keep sub-millisecond precision in the observation timestamp.
export function sameRevision(left, right) {
  return left?.replace(/\+00:00$/, "Z") === right?.replace(/\+00:00$/, "Z");
}

export function reviewAmounts({ bank, sellingPrice, marketPrice, saleEdit, costEdit }) {
  const sale = saleEdit == null ? sellingPrice : toTenths(saleEdit.trim());
  const cost = costEdit == null ? marketPrice : toTenths(costEdit.trim());
  const valid = [sale, cost].every(value =>
    Number.isInteger(value) && !amountError(toMillions(value), 1));
  const after = valid && bank != null ? bank + sale - cost : null;
  return { sale, cost, after };
}

// The squad editor always keeps its original picks. Only the pitch shows this projection.
export function transferPreview(picks, index, bank, preview) {
  const amounts = reviewAmounts({ ...preview, bank });
  const { cost, after } = amounts;
  const validCost = Number.isInteger(cost) && !amountError(toMillions(cost), 1);
  return {
    amounts,
    bank: after != null && after >= 0 && !amountError(toMillions(after), 0) ? after : null,
    picks: picks.map((pick, i) => i === index
      ? { player: String(preview.incoming), price: validCost ? toMillions(cost) : "" }
      : pick),
  };
}
