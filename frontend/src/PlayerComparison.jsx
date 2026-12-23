import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { priceLabel } from "./prices.js";
import { sameRevision } from "./scouting.js";
import { requestJSON } from "./api.js";

const awardLabels = {
  minutes: "Appearance",
  goals_scored: "Goals",
  assists: "Assists",
  clean_sheets: "Clean sheets",
  saves: "Saves",
  penalties_saved: "Penalties saved",
  penalties_missed: "Penalties missed",
  goals_conceded: "Goals conceded",
  own_goals: "Own goals",
  yellow_cards: "Yellow cards",
  red_cards: "Red cards",
  bonus: "Bonus",
  defensive_contribution: "Defensive contribution",
};
const unavailable = "Unavailable";

function gameweekPoints(week) {
  const incomplete = !week.state || week.state === "missing";
  const played = week.matches?.filter(match => match.minutes > 0).length;
  const count = week.scheduled ?? week.matches?.length;
  return (
    <>
      {week.points ?? unavailable}
      {incomplete && <small>Fixture details incomplete</small>}
      {week.state === "blank" && <small>Blank</small>}
      {week.state === "no_appearance" && <small>Did not play</small>}
      {week.state === "played" && <small>{week.matches.reduce((sum, match) => sum + match.minutes, 0)} min</small>}
      {count > 1 && <small>Double{played != null ? ` · played ${played}` : ""}</small>}
    </>
  );
}

function fixtureList(fixtures) {
  if (!fixtures) return unavailable;
  if (!fixtures.length) return "Blank";
  return (
    <>
      {fixtures.map(fixture => (
        <span className="squad-comparison-fixture" key={fixture.id}>
          {fixture.opponent} ({fixture.home ? "H" : "A"})
          {fixture.provisional && <small>Provisional kickoff</small>}
        </span>
      ))}
      {fixtures.length > 1 && <small>Double</small>}
    </>
  );
}

function ComparisonTable({ label, players, rows }) {
  return (
    <table>
      <caption>{label}</caption>
      <thead>
        <tr>
          <td />
          {players.map((player, index) => (
            <th key={player.id} scope="col">
              <small>{index === 0 ? "Keep" : "Replace with"}</small>
              {player.name} · {player.club}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {rows.map(([name, ...values]) => (
          <tr key={name}>
            <th scope="row">{name}</th>
            {values.map((value, index) => <td key={players[index].id}>{value}</td>)}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function PlayerComparison({
  season, current, candidate, weeks, setWeeks, marketData, onBack, onChoose,
  bank, budget, sellingPrice, eligible, busy, onLog,
}) {
  const { checked_at: checkedAt, prices, stats } = marketData;
  const heading = useRef(null);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const url = `/api/squad/comparison/${season}/${current.id}/${candidate.id}/?weeks=${weeks}`;
  const response = result?.url === url && result.checkedAt === checkedAt && result.attempt === attempt
    ? result.data : undefined;
  const mismatch = response && (!sameRevision(response.checked_at, checkedAt) ||
    response.season !== season || response.players[0]?.id !== current.id || response.players[1]?.id !== candidate.id);
  const data = mismatch ? undefined : response;
  const after = budget != null && prices[candidate.id] != null ? budget - prices[candidate.id] : null;

  useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const payload = await requestJSON(url, { signal: controller.signal });
        if (!controller.signal.aborted) setResult({ url, checkedAt, attempt, data: payload });
      } catch {
        if (!controller.signal.aborted) setResult({ url, checkedAt, attempt, data: null });
      }
    }
    load();
    return () => controller.abort();
  }, [url, checkedAt, attempt]);

  const players = [current, candidate];
  const awards = new Set(data?.players.flatMap(player => Object.keys(player.breakdown ?? {})));
  const awardRows = [...new Set([...Object.keys(awardLabels), ...awards])]
    .filter(key => data?.players.some(player => player.breakdown?.[key]))
    .map(key => [
      awardLabels[key] ?? key.replaceAll("_", " "),
      ...data.players.map(player => player.breakdown ? player.breakdown[key] ?? 0 : unavailable),
    ]);
  return (
    <div className="squad-comparison">
      <h4 ref={heading} tabIndex={-1}>{current.name} · {current.club} or {candidate.name} · {candidate.club}</h4>
      <div className="squad-price-actions">
        <button type="button" onClick={onBack}>Back to replacements</button>
        <button className="squad-primary" type="button" onClick={onChoose}
          disabled={busy || !eligible || !data || budget == null}>Review replacement</button>
        {onLog && <button type="button" onClick={onLog} disabled={busy || !eligible || !data}>
          Log completed transfer
        </button>}
      </div>
      {!eligible && <p className="error" role="alert">This move would exceed the club limit.</p>}
      {mismatch && <p className="error" role="alert">The shortlist and comparison are out of sync. Refresh prices and stats from the pitch.</p>}
      <div className="squad-replacement-budget">
        <dl>
          <div><dt>Selling price</dt><dd>{priceLabel(sellingPrice)}</dd></div>
          <div><dt>In the bank</dt><dd>{priceLabel(bank)}</dd></div>
          <div><dt>Max price</dt><dd><strong>{priceLabel(budget)}</strong></dd></div>
        </dl>
        <p>{after < 0 ? `Over budget by ${priceLabel(-after)}` : `Bank after transfer · ${priceLabel(after)}`}</p>
      </div>
      <div className="squad-comparison-period">
        <label htmlFor="comparison-weeks">Completed gameweeks</label>
        <select id="comparison-weeks" value={weeks} onChange={event => setWeeks(Number(event.target.value))}>
          <option value={6}>Last 6</option>
          <option value={3}>Last 3</option>
        </select>
      </div>
      {!mismatch && data === undefined && <p role="status">Loading comparison…</p>}
      {data === null && (
        <div>
          <p className="error" role="alert">Couldn’t load the comparison.</p>
          <button type="button" onClick={() => setAttempt(attempt + 1)}>Retry comparison</button>
        </div>
      )}
      {data && !data.verified && <p>Use Refresh prices &amp; stats from the pitch to load comparisons.</p>}
      {data?.verified && (
        <>
          <p>FPL data checked <time dateTime={data.checked_at}>
            {new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" })
              .format(new Date(data.checked_at))}
          </time></p>
          {marketData.provisional && <p>Season stats include provisional results.</p>}
          <ComparisonTable label="At a glance" players={players} rows={[
            ["Current price", ...players.map(player => priceLabel(prices[player.id]))],
            ...(data.recent.length ? [
              [`${data.recent.length} GW points`, ...data.players.map(player => player.total ?? unavailable)],
              ["Minutes", ...data.players.map(player => player.minutes ?? unavailable)],
              ["Appearances", ...data.players.map(player => player.appearances ?? unavailable)],
            ] : []),
            ["Last 5 apps", ...players.map(player => {
              const stat = stats[player.id];
              return stat?.form == null ? unavailable : `${stat.form.toFixed(1)} (${Math.min(5, stat.appearances)} apps)`;
            })],
          ]} />
          {players.some(player => stats[player.id]?.unreconciled) &&
            <p>Some season points or minutes do not reconcile. Affected averages are unavailable.</p>}
          {data.upcoming.length > 0 ? (
            <ComparisonTable label="Upcoming fixtures" players={players}
              rows={data.upcoming.map((gw, index) => [
                `GW${gw}`, ...data.players.map(player => fixtureList(player.upcoming[index])),
              ])} />
          ) : <p>No upcoming gameweeks.</p>}
          {data.recent.length > 0 ? (
            <>
              <ComparisonTable label="FPL points" players={players} rows={data.recent.map((gw, index) => [
                `GW${gw}`, ...data.players.map(player => gameweekPoints(player.recent[index])),
              ])} />
              <details>
                <summary>Scoring breakdown</summary>
                <ComparisonTable label="Official points by source" players={players} rows={awardRows.length
                  ? awardRows
                  : [["Points by source", ...data.players.map(player => player.breakdown ? "0 points" : unavailable)]]} />
                {data.players.some(player => !player.breakdown) &&
                  <p>A breakdown needs complete, reconciled fixture points for the period.</p>}
              </details>
            </>
          ) : <p>No completed gameweeks yet.</p>}
        </>
      )}
    </div>
  );
}
