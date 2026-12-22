import { useEffect, useLayoutEffect, useRef, useState } from "react";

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
  if (week.points == null) return unavailable;
  let detail;
  if (week.state === "blank") detail = "Blank";
  else if (week.state === "no_appearance") detail = "Did not play";
  else if (week.state === "missing") detail = "Fixture details unavailable";
  return (
    <>
      {week.points}
      {detail && <small>{detail}</small>}
      {week.matches?.length > 1 && <small>Double</small>}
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
              {player.name}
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
  season, current, candidate, weeks, setWeeks, checkedAt, onBack, onChoose,
}) {
  const heading = useRef(null);
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState(null);
  const url = `/api/squad/comparison/${season}/${current.id}/${candidate.id}/?weeks=${weeks}`;
  const data = result?.url === url && result.checkedAt === checkedAt && result.attempt === attempt
    ? result.data : undefined;

  useLayoutEffect(() => { heading.current?.focus({ preventScroll: true }); }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch(url, {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        if (!response.ok) throw new Error("Comparison load failed");
        const payload = await response.json();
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
      <h4 ref={heading} tabIndex={-1}>{current.name} and {candidate.name}</h4>
      <div className="squad-price-actions">
        <button type="button" onClick={onBack}>Back to replacements</button>
        <button className="squad-primary" type="button" onClick={onChoose}>Review replacement</button>
      </div>
      <div className="squad-comparison-period">
        <label htmlFor="comparison-weeks">Completed gameweeks</label>
        <select id="comparison-weeks" value={weeks} onChange={event => setWeeks(Number(event.target.value))}>
          <option value={6}>Last 6</option>
          <option value={3}>Last 3</option>
        </select>
      </div>
      {data === undefined && <p role="status">Loading comparison…</p>}
      {data === null && (
        <div>
          <p className="error" role="alert">Couldn’t load the comparison.</p>
          <button type="button" onClick={() => setAttempt(attempt + 1)}>Retry comparison</button>
        </div>
      )}
      {data && !data.checked_at && <p>Use Refresh prices &amp; stats from the pitch to load comparisons.</p>}
      {data?.checked_at && (
        <>
          <p>FPL data checked <time dateTime={data.checked_at}>
            {new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" })
              .format(new Date(data.checked_at))}
          </time></p>
          {data.recent.length > 0 ? (
            <>
              <ComparisonTable label="FPL points" players={players} rows={[
                ...data.recent.map((gw, index) => [
                  `GW${gw}`, ...data.players.map(player => gameweekPoints(player.recent[index])),
                ]),
                ["Total", ...data.players.map(player => player.total ?? unavailable)],
              ]} />
              <ComparisonTable label="Scoring breakdown" players={players} rows={awardRows.length
                ? awardRows
                : [["Points by source", ...data.players.map(player => player.breakdown ? "0 points" : unavailable)]]} />
              {data.players.some(player => !player.breakdown) &&
                <p>A breakdown needs a complete set of official fixture points for the period.</p>}
            </>
          ) : <p>No completed gameweeks yet.</p>}
          {data.upcoming.length > 0 ? (
            <ComparisonTable label="Upcoming fixtures" players={players}
              rows={data.upcoming.map((gw, index) => [
                `GW${gw}`, ...data.players.map(player => fixtureList(player.upcoming[index])),
              ])} />
          ) : <p>No upcoming gameweeks.</p>}
        </>
      )}
    </div>
  );
}
