import { clubCounts, reviewAmounts } from "./scouting.js";
import { priceLabel } from "./prices.js";
import { clubName } from "./clubs.js";

// Keys are outgoing season player IDs. A null replacement means the slot is open.
export function restorePlan(raw, squad, players) {
  if (!raw || !squad) return {};
  const { revision, moves } = JSON.parse(raw);
  if (revision !== squad.revision || !moves || Array.isArray(moves) || typeof moves !== "object") return {};
  const taken = new Set(squad.picks.map(pick => String(pick.player_id)));
  for (const [out, incoming] of Object.entries(moves)) {
    if (!squad.picks.some(pick => String(pick.player_id) === out)) return {};
    if (incoming === null) continue;
    if (typeof incoming !== "string" || taken.has(incoming) || !players.has(incoming) ||
        players.get(incoming).position !== players.get(out)?.position) return {};
    taken.add(incoming);
  }
  return moves;
}

export function planBalance(amount) {
  return amount < 0 ? priceLabel(-amount) + " over" : priceLabel(amount);
}

export function transferImpact(before, count, week) {
  if (week === 1) return { after: before, hit: 0 };
  if (before == null) return { after: null, hit: null };
  return { after: Math.max(0, before - count), hit: Math.max(0, count - before) * 4 };
}

export function actualPlan(lines, edits, bank) {
  let balance = bank;
  const moves = lines.map(({ out, replacement, selling, cost }) => {
    const amounts = reviewAmounts({
      bank: 0, sellingPrice: selling, marketPrice: cost, ...edits[out.id],
    });
    balance = balance == null || amounts.after == null ? null : balance + amounts.after;
    return {
      outgoing: out.id, incoming: replacement.id,
      selling_price: amounts.sale, purchase_price: amounts.cost,
    };
  });
  return { moves, balance };
}

// Old single transfers have no batch revision. Never infer groups from dates.
export function historyBatches(history) {
  const batches = new Map();
  for (const move of history) {
    const key = move.batch_revision ?? "single-" + move.id;
    if (!batches.has(key)) batches.set(key, { ...move, moves: [] });
    batches.get(key).moves.push(move);
  }
  return Array.from(batches.values());
}

// Rebuild the projection from the saved squad each time, including after a price refresh.
export function projectPlan(moves, rows, players, prices, bank, active = null) {
  const lines = [];
  const retained = [];
  const incoming = [];
  let sales = 0, costs = 0;
  for (const { index, player, selling } of rows) {
    const out = players.get(player);
    if (!Object.hasOwn(moves, player)) {
      retained.push(out);
      continue;
    }
    const replacement = players.get(moves[player]);
    const cost = replacement ? prices[replacement.id] ?? null : 0;
    lines.push({ index, out, selling, replacement, cost });
    sales = selling == null || sales == null ? null : sales + selling;
    costs = cost == null || costs == null ? null : costs + cost;
    if (replacement) incoming.push(replacement);
  }
  const available = bank == null || sales == null || costs == null ? null : bank + sales - costs;
  const projected = [...retained, ...incoming];
  const counts = clubCounts(projected);
  const excess = [...new Set(projected
    .filter(p => counts.get(p.clubId) > 3).map(p => clubName(p.club)))];
  // When changing a replacement, release its price and club slot first.
  const others = lines.filter(line => line.index !== active && line.replacement);
  const budget = sales == null || bank == null || others.some(line => line.cost == null)
    ? null : bank + sales - others.reduce((sum, line) => sum + line.cost, 0);
  return { lines, sales, costs, available, budget, excess, incoming,
    remaining: [...retained, ...others.map(line => line.replacement)] };
}
