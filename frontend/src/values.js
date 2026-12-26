import { toTenths, valuation } from "./prices.js";

export function squadValues(picks, prices, bank) {
  const { sales } = valuation(picks, prices, bank);
  const rows = playerValues(picks, prices, sales);
  return { rows, size: picks.length, current: squadValue(rows, picks.length) };
}

// Valuation rows omit empty slots, so match the original pitch index.
export function replacementBudget(rows, index, bank) {
  const sellingPrice = rows.find(row => row.index === index)?.selling ?? null;
  return { sellingPrice, budget: sellingPrice == null || bank == null ? null : sellingPrice + bank };
}

export function playerValues(picks, market, sales) {
  return picks.flatMap(({ player, price }, index) => {
    if (!player) return [];
    const purchase = toTenths(price);
    const current = market[player] ?? null;
    return [
      {
        player,
        index,
        purchase,
        current,
        selling: sales[index],
        change: current == null ? null : current - purchase,
      },
    ];
  });
}

export function sortedValues(rows, key, ascending, players) {
  if (!key) return rows;
  const value = (row) => (key === "player" ? players.get(row.player)?.name : row[key]);
  return [...rows].sort((a, b) => {
    const x = value(a),
      y = value(b);
    if (x == null || y == null) return Number(x == null) - Number(y == null);
    const diff = typeof x === "string" ? x.localeCompare(y, "en") : x - y;
    return ascending ? diff : -diff;
  });
}

export function squadValue(rows, size) {
  if (rows.length !== size || rows.some((row) => row.current == null)) return null;
  return rows.reduce((sum, row) => sum + row.current, 0);
}

// Manual corrections never move cash. Only a transfer or an explicit bank edit can do that.
export function correctPick(squad, index, changes) {
  return {
    ...squad,
    picks: squad.picks.map((pick, i) => (i === index ? { ...pick, ...changes } : pick)),
  };
}
