import { correctPick, playerValues, replacementBudget, sortedValues, squadValue, squadValues } from "../src/values.js";
import { chartScale, pointDifference, weekLabel } from "../src/comparison.js";
import test from "node:test";
import assert from "node:assert/strict";
import {
  availabilityInfo, emptyReason, candidates, clubRestriction, currentPlayers, lineupMissingPlayer,
  shortlist, shortlistWindow, reviewAmounts, transferPreview, sameRevision,
} from "../src/scouting.js";
import { amountError, toMillions, toTenths, valuation } from "../src/prices.js";
import { actualPlan, historyBatches, planBalance, projectPlan, restorePlan, transferImpact } from "../src/plan.js";
import { lineupProgress, pointsLabel, reviseSelection, seasonSummary, selectedPoints } from "../src/points.js";

test("season counts saved chips within lineup totals, deducts hits once and replaces provisional scores", () => {
  const weeks = [
    { gameweek: 1, status: "final", chip: "bb", score: { total: 76, chip_gain: 22 }, transfer_hit: 4, average_entry_score: 49 },
    { gameweek: 2, status: "missing", average_entry_score: 50 },
    { gameweek: 3, status: "final", score: { total: 45, incomplete: true }, transfer_hit: 8, average_entry_score: 47 },
    { gameweek: 4, status: "provisional", chip: "tc", score: { total: 39, chip_gain: 6 }, transfer_hit: 0, average_entry_score: 42 },
  ];
  const season = seasonSummary(weeks);
  assert.deepEqual(season.rows.map(row => row.net), [72, null, null, 39]);
  assert.deepEqual(season.rows.map(row => row.diff), [23, null, null, -3]);
  assert.deepEqual(season.rows.map(row => row.state), ["Final", "Missing lineup", "Incomplete", "Provisional"]);
  assert.deepEqual([season.total, season.confirmed, season.gain, season.hits, season.difference], [111, 72, 28, 4, 20]);
  weeks[3].status = "final";
  weeks[3].score.total = 44;
  const updated = seasonSummary(weeks);
  assert.equal(updated.total, 116);
  assert.equal(updated.confirmed, 116);
  assert.equal(updated.provisional.length, 0);
});

test("season distinguishes zero, negative points, unavailable averages and weeks without a score", () => {
  const waiting = [
    { gameweek: 1, status: "unavailable", transfer_hit: 4 },
    { gameweek: 2, status: "awaiting", score: { total: null, incomplete: true }, transfer_hit: 0 },
  ];
  const empty = seasonSummary(waiting);
  assert.deepEqual(empty.rows.map(row => row.state), ["Unavailable", "Awaiting kickoff"]);
  assert.deepEqual([empty.total, empty.hits, empty.gain, empty.difference], [null, null, null, null]);
  const season = seasonSummary([...waiting,
    { gameweek: 3, status: "final", score: { total: 4 }, transfer_hit: 4, average_entry_score: 0 },
    { gameweek: 4, status: "final", score: { total: -1 }, transfer_hit: 4, average_entry_score: null },
  ]);
  assert.deepEqual(season.rows.map(row => row.net), [null, null, 0, -5]);
  assert.deepEqual([season.total, season.difference, season.paired.length], [-5, 0, 1]);
});

test("historical editing shows the original XI without autosubs or vice fallback", () => {
  const lineup = { starters: [1, 2, 3], bench: [4], captain: 1, vice: 2 };
  const results = {
    1: { points: 0, minutes: 0, participated: false },
    2: { points: 6, minutes: 90, participated: true },
    3: { points: null, minutes: null, participated: null },
    4: { points: -1, minutes: 30, participated: true },
  };
  assert.deepEqual(selectedPoints(lineup, results), {
    ...lineup, captain: null, total: 6, bench_total: -1, incomplete: true, chip_gain: null,
  });
  assert.equal(selectedPoints({ ...lineup, captain: 2 }, results).total, 12);
  assert.equal(selectedPoints({ ...lineup, bench: [3] }, results).bench_total, null);
  assert.equal(selectedPoints(lineup, results, "tc").total, 6);
  assert.equal(selectedPoints(lineup, results, "bb").chip_gain, null);
  results[3] = { points: 0, minutes: 90, participated: true };
  const boost = selectedPoints(lineup, results, "bb");
  assert.deepEqual([boost.total, boost.chip_gain], [5, -1]);
  const triple = selectedPoints({ ...lineup, captain: 2 }, results, "tc");
  assert.deepEqual([triple.total, triple.chip_gain], [18, 6]);
});

test("manual squad revisions preserve unaffected bench order and clear removed captains", () => {
  const players = new Map([1, 2, 3, 4, 1, 2, 3, 4].map((position, i) => [String(i + 1), { position }]));
  const lineup = { starters: [1, 2, 3], bench: [4], captain: 3, vice: 2 };
  assert.deepEqual(reviseSelection(lineup, [8, 2, 7, 1], players),
    { starters: [1, 2, 7], bench: [8], captain: null, vice: 2 });
  assert.deepEqual(lineup.bench, [4]);
});

test("XI progress counts each starter once by fixture, independent of points and minutes", () => {
  const ft = { finished: true }, live = { started: true }, next = { started: false };
  const results = {
    1: { matches: [ft, next] },
    2: { matches: [live, next], minutes: 0 },
    3: { matches: [ft, { started: true, finished_provisional: true }], participated: false },
    4: { matches: [next, next], points: null },
    5: { matches: [], blank: true },
    6: { matches: [], blank: false },
    7: { matches: [live] },
  };
  assert.deepEqual(lineupProgress([1, 2, 3, 4, 5, 6], results),
    { finished: 1, live: 1, upcoming: 2, blank: 1, unknown: 1 });
  assert.deepEqual(lineupProgress([3, 7], results),
    { finished: 1, live: 1, upcoming: 0, blank: 0, unknown: 0 });
});

test("Points uses match status independently of minutes and doubles only known scores", () => {
  const match = { opponent: "ARS", started: false, finished: false };
  const result = { matches: [match], points: 0, participated: false };
  assert.equal(pointsLabel(result).text, "vs ARS");
  match.started = true;
  assert.equal(pointsLabel(result).text, "LIVE · 0");
  assert.equal(pointsLabel({ ...result, points: null }, 3).text, "LIVE · —");
  match.finished_provisional = true;
  assert.equal(pointsLabel(result).text, "FT · DNP");
  assert.equal(pointsLabel({ ...result, participated: true }).text, "FT · 0");
  assert.equal(pointsLabel({ ...result, participated: true, points: 3 }, 2).text, "FT · 6");
  assert.equal(pointsLabel({ matches: [], blank: true }).text, "Blank");
  assert.equal(pointsLabel({ matches: [], points: null }).text, "No data");
});

test("Points keeps the next opponent and the gameweek total in a double", () => {
  const first = { opponent: "CHE", started: false };
  const second = { opponent: "EVE", started: false };
  const result = { matches: [first, second], participated: true, points: 3 };
  assert.deepEqual(pointsLabel(result), { state: "upcoming", text: "vs CHE", next: "vs EVE" });
  first.started = true;
  assert.equal(pointsLabel(result).text, "LIVE · 3");
  first.finished = true;
  assert.equal(pointsLabel(result).text, "FT · 3");
  assert.equal(pointsLabel(result).next, "vs EVE");
  second.started = true;
  assert.equal(pointsLabel(result).text, "LIVE · 3");
  assert.equal(pointsLabel(result).next, undefined);
  second.finished = true;
  assert.equal(pointsLabel(result, 2).text, "FT · 6");
  assert.equal(pointsLabel(result, 3).text, "FT · 9");
});

const players = currentPlayers(["ARS", "ARS", "ARS", "EVE", "ARS", "FUL", "MCI", "BOU", "LIV"]
  .map((club, index) => ({
    id: index + 1, name: index === 5 ? "Ødegaard" : "Player " + index,
    full_name: index === 4 ? "René" : "Sample player", club, position: index === 8 ? 2 : 3,
  })));
const owned = players.slice(0, 4);
const catalog = new Map(players.map(p => [String(p.id), p]));
const planRows = [1, 2, 3, 4, 9].map((id, index) => ({
  index, player: String(id), selling: id === 9 ? 60 : 65,
}));
const planPrices = { 5: 85, 6: 85, 7: 86, 10: 42 };
const planPlayers = new Map(catalog).set("10", { ...players[8], id: 10 });

test("review pools edited prices and validates missing amounts without changing the draft", () => {
  const { lines } = projectPlan({ 4: "6", 9: "10" }, planRows, planPlayers, { 10: 42 }, 2);
  assert.equal(actualPlan(lines, {}, 2).balance, null);
  assert.equal(actualPlan(lines, { 4: { costEdit: "8.51" } }, 2).balance, null);
  const result = actualPlan(lines, { 4: { costEdit: "8.6" }, 9: { saleEdit: "6.1" } }, 2);
  assert.equal(result.balance, 0);
  assert.deepEqual(result.moves, [
    { outgoing: 4, incoming: 6, selling_price: 65, purchase_price: 86 },
    { outgoing: 9, incoming: 10, selling_price: 61, purchase_price: 42 },
  ]);
  assert.equal(lines[0].cost, null);
});

test("estimated points use remaining free transfers, including zero and unknown", () => {
  assert.deepEqual(transferImpact(3, 2, 18), { after: 1, hit: 0 });
  assert.deepEqual(transferImpact(1, 3, 18), { after: 0, hit: 8 });
  assert.deepEqual(transferImpact(0, 1, 18), { after: 0, hit: 4 });
  assert.deepEqual(transferImpact(null, 1, 18), { after: null, hit: null });
  assert.deepEqual(transferImpact(null, 3, 1), { after: null, hit: 0 });
});

test("history groups each confirmation once without merging legacy moves", () => {
  const history = [5, 4, 3, 2, 1].map(id => ({
    id, batch_revision: id > 3 ? 5 : id === 3 ? 4 : null,
  }));
  assert.deepEqual(historyBatches(history).map(batch => batch.moves.map(line => line.id)),
    [[5, 4], [3], [2], [1]]);
});

test("pooled sales fund either position first, with no minimum reserve", () => {
  const draft = { 4: null, 9: null };
  const project = moves => projectPlan(moves, planRows, planPlayers, planPrices, 2);
  assert.equal(project(draft).budget, 127);
  assert.equal(project({ ...draft, 4: "6" }).available, 42);
  assert.equal(project({ ...draft, 9: "10" }).available, 85);
  assert.equal(project({ 4: "6", 9: "10" }).available, 0);
  assert.equal(planBalance(project({ 4: "7", 9: "10" }).available), "£0.1m over");
  assert.equal(project({ 4: "6" }).available, -18);
  assert.deepEqual(draft, { 4: null, 9: null });
});

test("editing releases the previous buy and checks clubs after all sales", () => {
  const plan = projectPlan({ 4: "5", 9: "10" }, planRows, planPlayers, planPrices, 2, 3);
  assert.equal(plan.budget, 85);
  assert.deepEqual(plan.excess, ["Arsenal"]);
  assert.deepEqual(plan.remaining.map(player => player.id), [1, 2, 3, 10]);
  const reduced = projectPlan({ 1: null, 4: "5", 9: "10" }, planRows, planPlayers, planPrices, 2);
  assert.deepEqual(reduced.excess, []);
  assert.deepEqual(candidates(players, [...owned, ...reduced.incoming], 3).map(p => p.id), [6, 7, 8]);
});

test("reprice the draft and keep missing prices distinct from zero", () => {
  const moves = { 4: "6", 9: "10" };
  assert.equal(projectPlan(moves, planRows, planPlayers, { ...planPrices, 6: 84 }, 2).available, 1);
  const missing = projectPlan(moves, planRows, planPlayers, { 10: 42 }, 2, 3);
  assert.equal(missing.available, null);
  assert.equal(missing.budget, 85);
  assert.equal(projectPlan({ 4: null }, [{ player: "4", selling: null }], planPlayers, {}, 0).budget, null);
});

test("restore only valid moves for the saved squad revision", () => {
  const squad = { revision: 3, picks: owned.map(p => ({ player_id: p.id })) };
  const restore = (moves, revision = 3) => restorePlan(JSON.stringify({ revision, moves }), squad, catalog);
  assert.deepEqual(restore({ 1: null, 2: "5" }), { 1: null, 2: "5" });
  assert.deepEqual(restore({ 1: null }, 2), {});
  for (const invalid of [{ 5: null }, { 2: "1" }, { 1: "5", 2: "5" }, { 1: "9" }, { 1: "99" }]) {
    assert.deepEqual(restore(invalid), {});
  }
});
const ids = list => list.map(player => player.id);
const market = {
  prices: { 5: 55, 6: 57, 7: 56 },
  stats: {
    5: { total_points: 1, points_per_game: 3, form: 0, ownership: 12 },
    6: { total_points: 4, points_per_game: 2, form: 5, ownership: 0 },
    7: { total_points: 2, points_per_game: 1, form: 2, ownership: 23 },
  },
};
const pool = candidates(players, owned, 3);
const search = options => ids(shortlist(pool, market, {
  query: "", affordableOnly: false, budget: 56,
  stat: "total_points", sort: { column: "stat", ascending: false }, ...options,
}));

test("shortlist keeps the first player separate and covers every page and its keyboard neighbours", () => {
  const count = 298;
  assert.deepEqual(shortlistWindow(count, null), { first: 1, after: 11 });
  for (let start = 0; start <= count - 10; start++) {
    const end = start + 10;
    const { first, after } = shortlistWindow(count, { start, end });
    assert.ok(first >= 1 && first <= Math.max(1, start - 4));
    assert.ok(after <= count && after >= Math.min(count, end + 4));
    assert.ok(after - first < 25);
  }
});

test("shortlist handles empty, single and filtered results after a deep scroll", () => {
  const page = { start: 215, end: 225 };
  assert.deepEqual(shortlistWindow(0, page), { first: 0, after: 0 });
  assert.deepEqual(shortlistWindow(1, page), { first: 1, after: 1 });
  assert.deepEqual(shortlistWindow(8, page), { first: 1, after: 8 });
});

test("availability preserves unknowns, explicit zero and advisory warnings", () => {
  assert.deepEqual(availabilityInfo(), { status: "Availability unknown", label: "Availability unknown", tone: null, warning: "" });
  assert.equal(availabilityInfo({ status: "a", chance: null }).label, "Available");
  assert.equal(availabilityInfo({ status: "a", chance: 100 }).warning, "");
  assert.equal(availabilityInfo({ status: "d", chance: 75 }).warning, "Doubtful 75%");
  assert.equal(availabilityInfo({ status: "d", chance: null }).warning, "Doubtful");
  assert.equal(availabilityInfo({ status: "i", chance: 0 }).warning, "Injured 0%");
  assert.equal(availabilityInfo({ status: "s" }).warning, "Suspended");
  assert.equal(availabilityInfo({ status: "u" }).warning, "Unavailable");
  assert.equal(availabilityInfo({ status: null, chance: 0 }).label, "Availability unknown 0%");
});

test("triangle colour follows next-gameweek chance, with grey reserved for missing flagged chances", () => {
  for (const [chance, tone] of [[0, "red"], [25, "dark-orange"], [50, "orange"], [75, "yellow"], [100, null], [null, "grey"]]) {
    const info = availabilityInfo({ status: "d", chance });
    assert.equal(info.tone, tone);
    assert.equal(Boolean(info.warning), tone !== null);
  }
  assert.equal(availabilityInfo({ status: "i", chance: 0 }).tone, "red");
  assert.equal(availabilityInfo({ status: "s" }).tone, "grey");
  assert.equal(availabilityInfo({ status: "a", chance: null }).tone, null);
  assert.equal(availabilityInfo({ status: "a", chance: 100 }).tone, null);
});

test("an older catalog detects an unknown starter or substitute but allows an unsaved week", () => {
  const catalog = new Map(players.map(player => [String(player.id), player]));
  assert.equal(lineupMissingPlayer(null, catalog), false);
  assert.equal(lineupMissingPlayer({ starters: [1], bench: [2] }, catalog), false);
  assert.equal(lineupMissingPlayer({ starters: [99], bench: [2] }, catalog), true);
  assert.equal(lineupMissingPlayer({ starters: [1], bench: [99] }, catalog), true);
});

test("show over-limit candidates and release the outgoing player's club slot", () => {
  assert.deepEqual(ids(pool), [5, 6, 7, 8]);
  const arsenal = players[4];
  const afterSellingEverton = owned.filter(player => player.id !== 4);
  assert.deepEqual(clubRestriction(arsenal, afterSellingEverton), {
    label: "Club limit",
    message: "This move would leave 4 players from Arsenal. The limit is three per club.",
  });
  assert.deepEqual(ids(shortlist(pool, market, {
    query: "Arsenal", affordableOnly: true, budget: 56, sort: { column: "price", ascending: false },
  })), [5]);
  assert.equal(clubRestriction(arsenal, owned.filter(player => player.id !== 1)), null);
  const four = players.slice(0, 5);
  assert.equal(clubRestriction(players[5], four).label, "Club limit");
  assert.equal(clubRestriction(players[5], four.filter(player => player.id !== 5)), null);
});

test("use refreshed club identity and reject unknown eligibility", () => {
  const refreshed = currentPlayers(players, { 1: { id: 10, name: "CHE" } });
  assert.equal(refreshed[0].clubId, 10);
  assert.equal(refreshed[0].club, "CHE");
  assert.equal(players[0].club, "ARS");
  assert.deepEqual(ids(candidates(refreshed, refreshed.slice(0, 3), 3)), [4, 5, 6, 7, 8]);
  assert.equal(clubRestriction(refreshed[4], [refreshed[0]]).label, "Club unverified");
  assert.equal(clubRestriction(refreshed[0], [refreshed[1]]).label, "Club unverified");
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
  assert.deepEqual(ids(candidates(players, owned, 3)), [5, 6, 7, 8]);
});

test("squad valuation rounds gains down, takes losses and avoids partial totals", () => {
  const picks = [{ player: "1", price: "5.0" }, { player: "2", price: "5.3" }, { player: "3", price: "5.0" }];
  const prices = { 1: 55, 2: 54, 3: 47 };
  assert.deepEqual(valuation(picks, prices, 4), { sales: [52, 53, 47], total: 152, combined: 156 });
  assert.equal(valuation(picks, prices, null).combined, null);
  assert.deepEqual(valuation(picks, { 1: 55 }, 0), { sales: [52, null, null], total: null, combined: null });
});

test("replacement budgets reuse the selected slot's valuation after edits and refreshes", () => {
  const picks = [{ player: "", price: "" }, { player: "1", price: "5.0" }, { player: "2", price: "5.4" }];
  const { rows } = squadValues(picks, { 1: 55, 2: 47 }, 4);
  assert.deepEqual(replacementBudget(rows, 0, 4), { sellingPrice: null, budget: null });
  assert.deepEqual(replacementBudget(rows, 1, 4), { sellingPrice: 52, budget: 56 });
  assert.deepEqual(replacementBudget(rows, 2, 0), { sellingPrice: 47, budget: 47 });
  assert.deepEqual(replacementBudget(rows, 1, null), { sellingPrice: 52, budget: null });
  const refreshed = squadValues(picks, { 1: 56 }, 4);
  assert.deepEqual(replacementBudget(refreshed.rows, 1, 4), { sellingPrice: 53, budget: 57 });
  assert.deepEqual(replacementBudget(refreshed.rows, 2, 4), { sellingPrice: null, budget: null });
  const edited = correctPick({ picks }, 1, { price: "5.4" });
  assert.deepEqual(replacementBudget(squadValues(edited.picks, { 1: 56 }, 4).rows, 1, 4),
    { sellingPrice: 55, budget: 59 });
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
  const explain = query => emptyReason(players, pool, 3, query, market.prices, 56);
  assert.deepEqual(explain("Fulham"), { reason: "budget", over: 1 });
  assert.deepEqual(explain("BOU"), { reason: "budget", over: null });
  assert.equal(explain("LIV").reason, "position");
  assert.equal(explain("EVE").reason, "owned");
  assert.equal(explain("zzzz").reason, "missing");
});

test("chart scale includes zero and compares signed scores on one axis", () => {
  const series = (...points) => ({ recent: points.map(points => ({ points })) });
  assert.deepEqual(chartScale([series(-2, 0), series(8, null)]), { zero: 20, unit: 10 });
  assert.deepEqual(chartScale([series(-4), series(null)]), { zero: 100, unit: 25 });
  assert.equal(chartScale([series(null), series(0)]).unit, 100);
  assert.equal(pointDifference(0, 2), "+2");
  assert.equal(pointDifference(4, -2), "-6");
  assert.equal(pointDifference(0, 0), "0");
  assert.equal(pointDifference(null, 0), null);
});

test("chart labels distinguish a score of zero from missing, blank and no appearance", () => {
  assert.equal(weekLabel({ state: "played", points: 0 }), "0");
  assert.equal(weekLabel({ state: "blank", points: 0 }), "BL");
  assert.equal(weekLabel({ state: "no_appearance", points: 0 }), "DNP");
  assert.equal(weekLabel({}), "—");
  assert.equal(weekLabel({ state: "missing", points: 2 }), "2*");
});

test("preview projects only the selected pick and leaves the original squad intact", () => {
  const picks = [{ player: "3", price: "5.0" }, { player: "4", price: "4.0" }];
  const move = { incoming: 16, sellingPrice: 51, marketPrice: 55 };
  const project = edits => transferPreview(picks, 0, 4, { ...move, ...edits });
  assert.equal(project().bank, 0);
  assert.deepEqual(project().picks, [{ player: "16", price: "5.5" }, picks[1]]);
  assert.equal(project({ saleEdit: "5.3", costEdit: "5.6" }).bank, 1);
  assert.equal(project({ costEdit: "5.6" }).bank, null);
  assert.equal(project({ costEdit: "5.6" }).amounts.after, -1);
  assert.equal(project({ costEdit: "" }).picks[0].price, "");
  assert.equal(project({ sellingPrice: null }).bank, null);
  assert.equal(transferPreview(picks, 0, null, move).bank, null);
  assert.deepEqual(picks[0], { player: "3", price: "5.0" });
});

test("player values distinguish market change from selling profit and preserve slot order", () => {
  const picks = [{ player: "3", price: "5.0" }, { player: "4", price: "6.2" }];
  const { rows, current, size } = squadValues(picks, { 3: 53, 4: 60 }, 4);
  assert.equal(current, 113);
  assert.equal(size, picks.length);
  assert.deepEqual(rows.map(row => row.change), [3, -2]);
  assert.equal(squadValue(rows, 2), 113);
  assert.equal(squadValue(rows, 15), null);
  const sorted = sortedValues(rows, "selling", false);
  assert.deepEqual(sorted.map(row => row.index), [1, 0]);
  assert.equal(rows[0].selling, 51);
});

test("missing prices stay last in both directions and never count as zero", () => {
  const rows = playerValues([
    { player: "", price: "" }, { player: "1", price: "5.0" }, { player: "2", price: "5.0" },
  ], { 2: 50 }, [null, null, 50]);
  assert.equal(squadValue(rows, 2), null);
  for (const direction of [true, false]) {
    const sorted = sortedValues(rows, "change", direction);
    assert.deepEqual(sorted.map(row => row.change), [0, null]);
    assert.equal(sorted[0].index, 2);
  }
});

test("manual purchase price corrections preserve bank, player and other picks", () => {
  for (const bank of ["0.0", "2.3"]) {
    const picks = [{ player: "7", price: "5.0" }, { player: "8", price: "6.5" }];
    for (const price of ["4.1", "8.2"]) {
      const result = correctPick({ picks, bank }, 1, { price });
      assert.deepEqual(result, { bank, picks: [picks[0], { player: "8", price }] });
      assert.equal(picks[1].price, "6.5");
    }
  }
});
