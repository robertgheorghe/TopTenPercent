import { useId, useLayoutEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, BarChart3, CalendarDays, TriangleAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import useSnapshot from "./useSnapshot.js";
import { clubName } from "./clubs.js";
import { priceLabel } from "./prices.js";
import { availabilityInfo, sameRevision } from "./scouting.js";
import Shirt from "./Shirt.jsx";
import { FixtureDifficulty } from "./FixtureDifficulty.jsx";
import "./player-details.css";

const positions = ["Goalkeeper", "Defender", "Midfielder", "Forward"];
const matchStats = [
  ["goals", "Goals", "G"],
  ["assists", "Assists", "A"],
  ["bonus", "Bonus points", "BP"],
  ["clean_sheets", "Clean sheets", "CS"],
];

function FixtureStrip({ weeks }) {
  const count = weeks.reduce((total, week) => total + (week.matches?.length || 1), 0);
  return (
    <section aria-label="Next fixtures">
      <h3><CalendarDays aria-hidden="true" /> Next fixtures</h3>
      {weeks.length === 0 ? <p>No upcoming gameweeks in this snapshot.</p> : (
        <ul className="player-fixture-strip" aria-label="Upcoming matches" tabIndex={count > 4 ? 0 : undefined}>
          {weeks.map(({ gw, matches }) => matches?.length ? matches.map((match) => (
            <li key={match.id}>
              <div className="player-fixture-match">
                <span>GW{gw}</span>{" "}
                <abbr title={clubName(match.opponent)} aria-label={clubName(match.opponent)}>{match.opponent}</abbr>
              </div>
              <small>{match.home ? "Home" : "Away"} <FixtureDifficulty value={match.difficulty} /></small>
              {match.provisional && <small>Provisional</small>}
            </li>
          )) : (
            <li key={"week-" + gw}>
              <div className="player-fixture-match"><span>GW{gw}</span></div>
              <small>{matches == null ? "Unavailable" : "Blank"}</small>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function MatchRows({ matches, position, full }) {
  const label = full ? "Match history" : "Recent form";
  const stats = matchStats.filter(([key]) => key !== "clean_sheets" || position <= 2);
  return (
    <section aria-label={label}>
      <h3><BarChart3 aria-hidden="true" /> {label}</h3>
      {matches.length === 0 ? <p>No completed gameweeks in this snapshot.</p> : (
        <Table className="player-form-table" aria-label={label + " by match"}>
          <TableHeader>
            <TableRow>
              <TableHead scope="col"><abbr title="Gameweek">GW</abbr></TableHead>
              <TableHead scope="col">Team</TableHead>
              <TableHead scope="col"><abbr title="Points">Pts</abbr></TableHead>
              {stats.map(([key, name, short]) => (
                <TableHead key={key} scope="col"><abbr title={name} aria-label={name}>{short}</abbr></TableHead>
              ))}
            </TableRow>
          </TableHeader>
          <TableBody>
            {matches.map((match) => (
              <TableRow key={match.id ?? "week-" + match.gw}>
                <TableHead scope="row">{match.gw}</TableHead>
                <TableCell>
                  {match.opponent
                    ? <abbr title={clubName(match.opponent)} aria-label={clubName(match.opponent)}>{match.opponent}</abbr>
                    : <span aria-label="Opponent unavailable">—</span>}
                </TableCell>
                <TableCell className="player-form-points">{match.points ?? "—"}</TableCell>
                {match.state === "played" ? stats.map(([key]) => (
                  <TableCell key={key}>{match[key] ?? "—"}</TableCell>
                )) : (
                  <TableCell className="player-form-state" colSpan={stats.length}>
                    {{ blank: "Blank", no_appearance: "Did not play", missing: "Unavailable" }[match.state]}
                  </TableCell>
                )}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}
    </section>
  );
}

export default function PlayerDetails({ player, season, market, availability: lineupAvailability, onClose, action, onAction }) {
  const dialog = useRef(null);
  const title = useRef(null);
  const profileButton = useRef(null);
  const changedView = useRef(false);
  const titleId = useId();
  const [full, setFull] = useState(false);
  const checkedAt = market.checked_at;
  const stats = market.stats[player.id];
  const availability = lineupAvailability ?? stats?.availability;
  const { status, tone } = availabilityInfo(availability);
  const url = `/api/squad/player/${season}/${player.id}/`;
  const { data, retry } = useSnapshot(url, checkedAt);
  const revisionMismatch = Boolean(data && (
    data.season !== season || data.id !== player.id || !sameRevision(checkedAt, data.checked_at)
  ));
  const verified = data?.verified && !revisionMismatch;
  const recentWeeks = verified ? [...new Set(data.recent.map((match) => match.gw))].slice(-3) : [];

  useLayoutEffect(() => {
    const panel = dialog.current;
    panel.showModal();
    title.current.focus({ preventScroll: true });
    return () => panel.close();
  }, []);

  useLayoutEffect(() => {
    if (!changedView.current) return;
    changedView.current = false;
    dialog.current.scrollTop = 0;
    (full ? title : profileButton).current?.focus({ preventScroll: true });
  }, [full]);

  function close(next) {
    dialog.current.close();
    onClose();
    next?.();
  }

  function showFull(next) {
    changedView.current = true;
    setFull(next);
  }

  return (
    <dialog
      ref={dialog}
      className="player-details"
      aria-labelledby={titleId}
      onCancel={(event) => {
        event.preventDefault();
        event.stopPropagation();
        close();
      }}
      onKeyDown={(event) => { if (event.key === "Escape") event.stopPropagation(); }}
      onClick={(event) => {
        if (event.target !== event.currentTarget) return;
        const bounds = event.currentTarget.getBoundingClientRect();
        if (event.clientX < bounds.left || event.clientX > bounds.right
            || event.clientY < bounds.top || event.clientY > bounds.bottom) close();
      }}
    >
      <div className="player-details-identity">
        <Shirt player={player} />
        <div>
          <h2 id={titleId} ref={title} tabIndex={-1}>
            {player.full_name}{full && <span className="sr-only"> match history</span>}
          </h2>
          <p>{clubName(player.club)} / {positions[player.position - 1]}</p>
        </div>
        <Button aria-label="Close player details" variant="ghost" size="icon-lg" onClick={() => close()}>
          <X aria-hidden="true" />
        </Button>
      </div>
      <dl className="player-details-stats">
        <div><dt>Price</dt><dd>{priceLabel(market.prices[player.id])}</dd></div>
        <div><dt>Season points</dt><dd>{stats?.total_points ?? "—"}</dd></div>
        <div><dt>Selected by</dt><dd>{stats?.ownership == null ? "—" : stats.ownership.toFixed(1) + "%"}</dd></div>
      </dl>
      <div className="player-details-content">
        <section aria-label="FPL availability" className="player-availability">
          <strong data-availability={tone}>
            {tone && <TriangleAlert aria-hidden="true" />}{status}
          </strong>
          {" · "}
          {availability?.chance == null ? "Chance not provided for next gameweek" : `${availability.chance}% chance of playing next gameweek`}
          {availability?.news && <p>{availability.news}</p>}
        </section>
        {data === undefined && <p role="status">Loading player details…</p>}
        {data === null && <p role="alert">Couldn’t load player details.</p>}
        {revisionMismatch && <p role="alert">Refresh prices and stats to sync player details.</p>}
        {data && !data.verified && !revisionMismatch && (
          <p>Use Refresh to load verified results and fixtures.</p>
        )}
        {verified && (
          <>
            {!full && <FixtureStrip weeks={data.upcoming} />}
            <MatchRows
              matches={full ? data.recent : data.recent.filter((match) => recentWeeks.includes(match.gw))}
              position={player.position}
              full={full}
            />
            {full && <FixtureStrip weeks={data.upcoming} />}
            {data.history_unavailable && (
              <p role="status">FPL match details are unavailable. Points and fixtures are from the last refresh.</p>
            )}
          </>
        )}
        {(data === null || (verified && data.history_unavailable)) && (
          <Button variant="outline" onClick={retry}>Retry player details</Button>
        )}
      </div>
      <div className="player-details-actions">
        {verified && data.recent.length > 0 && (full ? (
          <Button variant="outline" onClick={() => showFull(false)}>
            <ArrowLeft aria-hidden="true" data-icon="inline-start" /> Quick view
          </Button>
        ) : (
          <Button variant="outline" ref={profileButton} onClick={() => showFull(true)}>Full profile</Button>
        ))}
        {action && (
          <Button onClick={() => close(onAction)}>
            {action} <ArrowRight aria-hidden="true" data-icon="inline-end" />
          </Button>
        )}
      </div>
    </dialog>
  );
}
