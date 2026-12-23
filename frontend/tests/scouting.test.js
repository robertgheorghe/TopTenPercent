import test from "node:test";
import assert from "node:assert/strict";
import { emptyReason, candidates, currentPlayers, shortlist, reviewAmounts, sameRevision } from "../src/scouting.js";
import { amountError, toMillions, toTenths, valuation } from "../src/prices.js";

const players = currentPlayers(["ARS", "ARS", "ARS", "EVE", "ARS", "FUL", "MCI", "BOU", "LIV"]
  .map((club, index) => ({
    id: index + 1, name: index === 5 ? "Ødegaard" : "Player " + index,
    full_name: index === 4 ? "René" : "Sample player", club, position: index === 8 ? 2 : 3,
  })));
const owned = players.slice(0, 4);
const ids = list => list.map(player => player.id);
const market = {
  prices: { 5: 55, 6: 57, 7: 56 },
  stats: {
    5: { total_points: 1, points_per_game: 3, form: 0, ownership: 12 },
    6: { total_points: 4, points_per_game: 2, form: 5, ownership: 0 },
    7: { total_points: 2, points_per_game: 1, form: 2, ownership: 23 },
  },
};
const pool = candidates(players, owned, 3, 1);
const search = options => ids(shortlist(pool, market, {
  query: "", affordableOnly: false, budget: 56,
  stat: "total_points", sort: { column: "stat", ascending: false }, ...options,
}));

test("release the outgoing club slot and enforce every resulting club count", () => {
  assert.deepEqual(ids(pool), [5, 6, 7, 8]);
  assert.deepEqual(ids(candidates(players, owned, 3, 4)), [6, 7, 8]);
  const four = players.slice(0, 5);
  assert.deepEqual(candidates(players, four, 3, 4), []);
  assert.deepEqual(ids(candidates(players, four, 3, 5)), [6, 7, 8]);
});

test("use refreshed club identity and reject unknown eligibility", () => {
  const refreshed = currentPlayers(players, { 1: { id: 10, name: "CHE" } });
  assert.equal(refreshed[0].clubId, 10);
  assert.equal(refreshed[0].club, "CHE");
  assert.equal(players[0].club, "ARS");
  assert.deepEqual(candidates(refreshed, refreshed.slice(0, 3), 3, 1), []);
});

test("include exact budget and missing prices only in Show all", () => {
  assert.deepEqual(search({ affordableOnly: true }), [7, 5]);
  assert.deepEqual(search({ affordableOnly: true, budget: null }), []);
  assert.deepEqual(search(), [6, 7, 5, 8]);
  assert.deepEqual(search({ query: "odegaard" }), [6]);
  assert.deepEqual(search({ query: "rene" }), [5]);
  assert.deepEqual(search({ query: "mci" }), [7]);
});

test("both directions keep unavailable values last and zeroes sortable", () => {
  for (const [stat, order] of Object.entries({
    total_points: [6, 7, 5], points_per_game: [5, 6, 7], form: [6, 7, 5],
    ownership: [7, 5, 6], price: [6, 7, 5],
  })) {
    const column = stat === "price" ? "price" : "stat";
    assert.deepEqual(search({ stat, sort: { column, ascending: false } }), [...order, 8]);
    assert.deepEqual(search({ stat, sort: { column, ascending: true } }), [...order.reverse(), 8]);
  }
});

test("automatic price follows refresh and an explicit draft override survives it", () => {
  const initial = { bank: 4, sellingPrice: 52, marketPrice: 55 };
  assert.equal(reviewAmounts(initial).after, 1);
  assert.equal(reviewAmounts({ ...initial, marketPrice: 57 }).after, -1);
  assert.equal(reviewAmounts({ ...initial, marketPrice: 57, costEdit: "5.4" }).after, 2);
  assert.equal(reviewAmounts({ ...initial, marketPrice: null }).after, null);
  assert.equal(reviewAmounts({ ...initial, costEdit: "" }).after, null);
  assert.equal(reviewAmounts({ ...initial, costEdit: "5.6" }).after, 0);
  assert.equal(reviewAmounts({ ...initial, bank: null }).after, null);
  assert.equal(amountError("0", 0), "");
  assert.ok(amountError("0", 1));
  for (let value = 0; value <= 10000; value++) assert.equal(toTenths(toMillions(value)), value);
});

test("market revisions preserve precision across UTC formats", () => {
  const stamp = "2026-12-21T00:00:00.123456";
  assert.ok(sameRevision(stamp + "Z", stamp + "+00:00"));
  assert.ok(!sameRevision(stamp + "Z", "2026-12-21T00:00:00.123457Z"));
  assert.ok(!sameRevision(stamp + "Z", null));
});

test("manual correction permits any unowned player in the position without a bank", () => {
  assert.deepEqual(ids(candidates(players, owned, 3, 4, true)), [5, 6, 7, 8]);
});

test("squad valuation rounds gains down, takes losses and avoids partial totals", () => {
  const picks = [{ player: "1", price: "5.0" }, { player: "2", price: "5.3" }, { player: "3", price: "5.0" }];
  const prices = { 1: 55, 2: 54, 3: 47 };
  assert.deepEqual(valuation(picks, prices, 4), { sales: [52, 53, 47], total: 152, combined: 156 });
  assert.equal(valuation(picks, prices, null).combined, null);
  assert.deepEqual(valuation(picks, { 1: 55 }, 0), { sales: [52, null, null], total: null, combined: null });
});

test("completed move allows both actual prices even without a market", () => {
  assert.deepEqual(reviewAmounts({ bank: 4, saleEdit: "5.2", costEdit: "5.4" }),
    { sale: 52, cost: 54, after: 2 });
  assert.equal(reviewAmounts({ bank: 4, saleEdit: "5.22", costEdit: "5.4" }).after, null);
});

test("club names and codes search the refreshed club, with eligibility unchanged", () => {
  assert.deepEqual(search({ query: "Manchester City" }), [7]);
  assert.deepEqual(search({ query: "Arsenal" }), [5]);
  assert.deepEqual(search({ query: "Fulham", affordableOnly: true }), []);
});

test("explain no matches without treating a missing price as zero", () => {
  const explain = query => emptyReason(players, pool, owned, 3, query, market.prices, 56);
  assert.deepEqual(explain("Fulham"), { reason: "budget", over: 1 });
  assert.deepEqual(explain("BOU"), { reason: "budget", over: null });
  assert.equal(explain("LIV").reason, "position");
  assert.equal(explain("EVE").reason, "owned");
  assert.equal(explain("zzzz").reason, "missing");
  assert.equal(emptyReason(players, candidates(players, owned, 3, 4), owned, 3, "ARS", market.prices, 56).reason, "club");
});
