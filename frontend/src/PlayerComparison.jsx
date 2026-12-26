import { useLayoutEffect, useRef, useState } from "react";

import { ArrowLeft, ArrowRight, X, List, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import Segment from "./Segment.jsx";
import Shirt from "./Shirt.jsx";
import { FixtureDifficulty } from "./FixtureDifficulty.jsx";
import { chartScale, weekLabel, pointDifference } from "./comparison.js";
import "./comparison.css";
import { priceLabel } from "./prices.js";
import { availabilityInfo, sameRevision } from "./scouting.js";
import useSnapshot from "./useSnapshot.js";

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
  const played = week.matches?.filter((match) => match.minutes > 0).length;
  const count = week.scheduled ?? week.matches?.length;
  return (
    <>
      {week.points ?? unavailable}
      {incomplete && <small>Fixture details incomplete</small>}
      {week.state === "blank" && <small>Blank</small>}
      {week.state === "no_appearance" && <small>Did not play</small>}
      {week.state === "played" && (
        <small>{week.matches.reduce((sum, match) => sum + match.minutes, 0)} min</small>
      )}
      {count > 1 && <small>Double{played != null ? ` · played ${played}` : ""}</small>}
    </>
  );
}

function fixtureList(fixtures) {
  if (!fixtures) return unavailable;
  if (!fixtures.length) return "Blank";
  return (
    <>
      {fixtures.map((fixture) => (
        <span className="squad-comparison-fixture" key={fixture.id}>
          {fixture.opponent} ({fixture.home ? "H" : "A"}){" "}
          <FixtureDifficulty value={fixture.difficulty} />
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
            {values.map((value, index) => (
              <td key={players[index].id}>{value}</td>
            ))}
          </tr>
        ))}
      </tbody>
    </table>
  );
}

export default function PlayerComparison({
  season,
  current,
  candidate,
  weeks,
  setWeeks,
  marketData,
  onBack,
  onChoose,
  planning,
  budget,
  sellingPrice,
  restriction,
  busy,
  onClose,
  closeButton,
  initialMetric,
}) {
  const { checked_at: checkedAt, prices, stats } = marketData;
  const heading = useRef(null);
  const details = useRef(null);
  const [metric, setMetric] = useState(initialMetric === "points_per_game" ? initialMetric : "ownership");
  const url = `/api/squad/comparison/${season}/${current.id}/${candidate.id}/?weeks=${weeks}`;
  const { data: response, retry } = useSnapshot(url, checkedAt);
  const mismatch =
    response &&
    (!sameRevision(response.checked_at, checkedAt) ||
      response.season !== season ||
      response.players[0]?.id !== current.id ||
      response.players[1]?.id !== candidate.id);
  const data = mismatch ? undefined : response;
  const after = budget != null && prices[candidate.id] != null ? budget - prices[candidate.id] : null;

  useLayoutEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, []);

  const players = [current, candidate];
  const awards = new Set(data?.players.flatMap((player) => Object.keys(player.breakdown ?? {})));
  const awardRows = [...new Set([...Object.keys(awardLabels), ...awards])]
    .filter((key) => data?.players.some((player) => player.breakdown?.[key]))
    .map((key) => [
      awardLabels[key] ?? key.replaceAll("_", " "),
      ...data.players.map((player) => (player.breakdown ? (player.breakdown[key] ?? 0) : unavailable)),
    ]);
  const ready = data?.verified;
  const delta = ready ? pointDifference(data.players[0].total, data.players[1].total) : null;
  const timestamp =
    checkedAt &&
    new Intl.DateTimeFormat("en-GB", { dateStyle: "medium", timeStyle: "short" }).format(new Date(checkedAt));

  function row(key, label, values, highlight = false) {
    return (
      <TableRow key={key} className={highlight ? "fixtures" : undefined}>
        <TableHead scope="row">{label}</TableHead>
        {values.map((value, i) => (
          <TableCell key={players[i].id}>{value ?? "—"}</TableCell>
        ))}
      </TableRow>
    );
  }

  return (
    <>
      <div className="section-head">
        <h1 ref={heading} id="squad-picker-title" tabIndex={-1}>
          Compare
        </h1>
        {ready && (
          <Button size="sm" variant="ghost" onClick={() => details.current.showModal()}>
            <List data-icon="inline-start" />
            Breakdown
          </Button>
        )}
        <Button size="sm" variant="ghost" onClick={onBack}>
          <ArrowLeft data-icon="inline-start" />
          Back to Transfers
        </Button>
        <Button ref={closeButton} variant="ghost" size="icon-sm" onClick={onClose} aria-label="Back to pitch">
          <X />
        </Button>
      </div>
      <div className="versus">
        <div>
          <small>{planning ? "Shared budget" : "Max price"}</small>
          <b>{priceLabel(budget)}</b>
        </div>
        {players.map((player, index) => (
          <div key={player.id} title={player.full_name}>
            <Shirt player={player} />
            <span>
              <b>{player.name}</b>
              <small>
                {index ? "Buy " : "Sell "}
                {priceLabel(index ? prices[player.id] : sellingPrice)}
              </small>
            </span>
          </div>
        ))}
      </div>
      <div className="comparison-body">
        <div className="period">
          <h2>Points by gameweek</h2>
          <Segment
            label="Completed gameweeks"
            value={weeks}
            onChange={setWeeks}
            choices={[
              [3, "Last 3"],
              [6, "Last 6"],
            ]}
          />
        </div>
        {restriction && (
          <p role="alert" className="error">
            {restriction.message}
          </p>
        )}
        {mismatch && (
          <p role="alert" className="error">
            The shortlist and comparison are out of sync. Refresh prices and stats from the pitch.
          </p>
        )}
        {!mismatch && data === undefined && <p role="status">Loading comparison…</p>}
        {data === null && (
          <div>
            <p className="error" role="alert">
              Couldn’t load the comparison.
            </p>
            <Button variant="outline" onClick={retry}>
              Retry comparison
            </Button>
          </div>
        )}
        {data && !ready && <p>Use Refresh from the pitch to load comparisons.</p>}
        {ready && (
          <>
            {data.recent.length ? (
              <PointsChart data={data} players={players} />
            ) : (
              <p>No completed gameweeks yet.</p>
            )}
            <Table aria-label="Player comparison and upcoming fixtures">
              <TableHeader className="sr-only">
                <TableRow>
                  <TableHead scope="col">Statistic</TableHead>
                  {players.map((player) => (
                    <TableHead scope="col" key={player.id}>
                      {player.name}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {data.recent.length > 0 && (
                  <>
                    {row(
                      "points",
                      "Points · GW " +
                        data.recent[0] +
                        (data.recent.length > 1 ? "–" + data.recent.at(-1) : ""),
                      data.players.map((player, index) => (
                        <b>
                          {player.total ?? "—"}
                          {index === 1 && delta != null && <span className="delta"> ({delta})</span>}
                        </b>
                      )),
                    )}
                    {row(
                      "minutes",
                      "Minutes / apps",
                      data.players.map(
                        (player) => (player.minutes ?? "—") + " / " + (player.appearances ?? "—"),
                      ),
                    )}
                  </>
                )}
                {row(
                  "metric",
                  <Segment
                    label="Comparison statistic"
                    value={metric}
                    onChange={setMetric}
                    choices={[
                      ["ownership", "Sel. %"],
                      ["points_per_game", "PPG"],
                    ]}
                  />,
                  players.map((player) => {
                    const value = stats[player.id]?.[metric];
                    return value == null ? null : value.toFixed(1) + (metric === "ownership" ? "%" : "");
                  }),
                )}
                {row(
                  "form",
                  "Form · last 5 apps",
                  players.map((player) => {
                    const stat = stats[player.id];
                    return stat?.form == null
                      ? null
                      : stat.form.toFixed(1) + (stat.appearances < 5 ? " (" + stat.appearances + " apps)" : "");
                  }),
                )}
                {row(
                  "season",
                  "Total points",
                  players.map((player) => stats[player.id]?.total_points),
                )}
                {row(
                  "price",
                  "Current price",
                  players.map((player) => priceLabel(prices[player.id])),
                )}
                {row(
                  "availability",
                  "Availability",
                  players.map((player) => {
                    const { tone, label } = availabilityInfo(stats[player.id]?.availability);
                    return tone ? (
                      <span data-availability={tone}><TriangleAlert aria-hidden="true" />{label}</span>
                    ) : label;
                  }),
                )}
                {row(
                  "clubs",
                  "Next fixtures",
                  players.map((player) => player.club),
                  true,
                )}
                {data.upcoming.map((gw, index) =>
                  row(
                    gw,
                    "GW " + gw,
                    data.players.map((player) => fixtureList(player.upcoming[index])),
                  ),
                )}
              </TableBody>
            </Table>
            {!data.upcoming.length && <p>No upcoming gameweeks.</p>}
            {players.some((player) => stats[player.id]?.unreconciled) && (
              <p>Unverified averages are unavailable.</p>
            )}
            <dialog
              className="help breakdown"
              ref={details}
              aria-labelledby="breakdown-heading"
              onKeyDown={(event) => event.stopPropagation()}
              onCancel={(event) => event.stopPropagation()}
            >
              <h2 id="breakdown-heading">Scoring breakdown</h2>
              <p>
                FPL data checked <time dateTime={checkedAt}>{timestamp}</time>. H means home, A means away. A
                dash means unavailable.
              </p>
              {marketData.provisional && <p>Season stats include provisional results.</p>}
              {data.recent.length ? (
                <>
                  <ComparisonTable
                    label="FPL points"
                    players={players}
                    rows={data.recent.map((gw, index) => [
                      "GW " + gw,
                      ...data.players.map((player) => gameweekPoints(player.recent[index])),
                    ])}
                  />
                  <ComparisonTable
                    label="Official points by source"
                    players={players}
                    rows={
                      awardRows.length
                        ? awardRows
                        : [
                            [
                              "Points",
                              ...data.players.map((player) => (player.breakdown ? "0 points" : unavailable)),
                            ],
                          ]
                    }
                  />
                  {data.players.some((player) => !player.breakdown) && (
                    <p>A breakdown needs complete, reconciled fixture points for the period.</p>
                  )}
                </>
              ) : (
                <p>No completed gameweeks yet.</p>
              )}
              <Button variant="outline" onClick={() => details.current.close()}>
                Close
              </Button>
            </dialog>
          </>
        )}
      </div>
      <div className="settle">
        <div>
          <small>{after < 0 ? "Over budget by" : planning ? "Remaining budget" : "Bank after transfer"}</small>
          <b className={after < 0 ? "debt" : undefined}>{priceLabel(after < 0 ? -after : after)}</b>
        </div>
        {onChoose ? (
          <Button onClick={onChoose} disabled={busy || (!data && !planning)}>
            {planning ? "Add to plan" : "Preview transfer"} <ArrowRight data-icon="inline-end" />
          </Button>
        ) : (
          <>
            <span>Save or discard squad changes before transferring.</span>
            <Button variant="outline" onClick={onClose}>
              Back to squad
            </Button>
          </>
        )}
      </div>
    </>
  );
}

function PointsChart({ data, players }) {
  const { zero, unit } = chartScale(data.players);
  const weeks = data.players.flatMap((player) => player.recent);
  const labels = new Set(weeks.map(weekLabel));
  const notes = [
    weeks.some((week) => (week.scheduled ?? week.matches?.length) > 1) && "D = double gameweek",
    labels.has("BL") && "BL = blank",
    labels.has("DNP") && "DNP = did not play",
    labels.has("—") && "— = unavailable",
    [...labels].some((label) => label.endsWith("*")) && "* Fixture details incomplete",
  ].filter(Boolean);

  return (
    <>
      <div className="gw-chart" style={{ "--zero": zero + "%" }} aria-hidden="true">
        {data.recent.map((gw, index) => (
          <div className="gw" key={gw}>
            {data.players.map((player, i) => {
              const week = player.recent[index];
              const score = week.points ?? 0;
              return (
                <div
                  key={player.id}
                  className="gw-series"
                  title={players[i].name + " · GW " + gw + " · " + weekLabel(week)}
                >
                  <span
                    style={{
                      bottom: zero + Math.min(0, score) * unit + "%",
                      height: Math.abs(score) * unit + "%",
                    }}
                  />
                  <b style={{ bottom: zero + Math.max(0, score) * unit + "%" }}>{weekLabel(week)}</b>
                </div>
              );
            })}
            <small>
              GW {gw}
              {data.players.some(
                ({ recent }) => (recent[index].scheduled ?? recent[index].matches?.length) > 1,
              ) && " D"}
            </small>
          </div>
        ))}
      </div>
      <div className="sr-only">
        <ComparisonTable
          label="Points by gameweek"
          players={players}
          rows={data.recent.map((gw, index) => [
            "GW " + gw,
            ...data.players.map((player) => gameweekPoints(player.recent[index])),
          ])}
        />
      </div>
      {notes.length > 0 && <small>{notes.join(" · ")}</small>}
    </>
  );
}
