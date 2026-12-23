import { toTenths, toMillions, amountError } from "./prices.js";
import { clubName } from "./clubs.js";

export function currentPlayers(players, teams) {
  const refreshed = teams && Object.keys(teams).length > 0;
  return players.map(player => {
    const team = teams?.[player.id];
    if (!refreshed) return { ...player, clubId: player.club };
    return { ...player, club: team?.name ?? "Unknown", clubId: team?.id };
  });
}

export function clubCounts(players) {
  const counts = new Map();
  for (const player of players) {
    counts.set(player.clubId, (counts.get(player.clubId) ?? 0) + 1);
  }
  return counts;
}

export function candidates(players, owned, position, outgoing, manual) {
  const ids = new Set(owned.map(player => player.id));
  const counts = clubCounts(owned.filter(player => player.id !== outgoing));
  const blocked = counts.has(undefined) || [...counts.values()].some(count => count > 3);
  return players.filter(player =>
    player.position === position && !ids.has(player.id) &&
    (manual || (!blocked && player.clubId != null && (counts.get(player.clubId) ?? 0) < 3)),
  );
}

function searchText(value) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase().replaceAll("ø", "o");
}

function matches(player, term) {
  return !term || [player.name, player.full_name, player.club, clubName(player.club)]
    .some(value => value && searchText(value).includes(term));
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

export function emptyReason(players, pool, owned, position, query, prices, budget) {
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
  const unowned = samePosition.filter(player => !owned.some(pick => pick.id === player.id));
  if (!unowned.length) return { reason: "owned" };
  return { reason: "club" };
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
