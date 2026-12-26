import { Activity, useEffect, useRef, useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { ArrowLeftRight, CalendarDays, Pencil, RefreshCw, Shirt as ShirtIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { requestJSON } from "./api.js";
import { PitchMarkings } from "./Pitch.jsx";
import { availabilityInfo, lineupMissingPlayer } from "./scouting.js";
import { lineupProgress, matchState, opponentLabel, pointsLabel } from "./points.js";
import Shirt from "./Shirt.jsx";
import "./lineup.css";

const positionNames = ["Goalkeepers", "Defenders", "Midfielders", "Forwards"];
const benchLabels = ["Reserve goalkeeper", "First substitute", "Second substitute", "Third substitute"];
const cards = ["GK", "1", "2", "3"];
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZoneName: "short",
});

function useGameweek(url, revision, refreshInterval) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const refresh = () => setAttempt((value) => value + 1);

  useEffect(() => {
    const controller = new AbortController();
    setLoading(true);
    setError("");
    requestJSON(url, { signal: controller.signal, timeout: 15000 })
      .then((payload) => {
        if (!controller.signal.aborted) setData({ ...payload, receivedAt: Date.now() });
      })
      .catch((failure) => {
        if (!controller.signal.aborted) setError(failure.detail || "Couldn’t load gameweek data.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setLoading(false);
      });
    return () => controller.abort();
  }, [url, revision, attempt]);

  useEffect(() => {
    if (!refreshInterval) return;
    const timer = setInterval(() => setAttempt((value) => value + 1), refreshInterval);
    return () => clearInterval(timer);
  }, [refreshInterval]);

  return { data, setData, error, loading, refresh };
}

function positionsFor(starters, players) {
  return positionNames.map((_, index) => starters.filter((id) => players.get(String(id)).position === index + 1).length);
}

function swap(lineup, first, second, players) {
  const bothStarting = lineup.starters.includes(first) && lineup.starters.includes(second);
  if (bothStarting) return { error: "Choose a substitute to bring on." };
  if (lineup.bench.includes(first) && lineup.bench.includes(second) && [first, second].includes(lineup.bench[0])) {
    return { error: "The reserve goalkeeper has a fixed bench spot." };
  }
  const exchange = (id) => id === first ? second : id === second ? first : id;
  const starters = lineup.starters.map(exchange);
  const [keepers, defenders, midfielders, forwards] = positionsFor(starters, players);
  if (keepers !== 1) return { error: "Start exactly one goalkeeper." };
  if (defenders < 3) return { error: "Start at least three defenders." };
  if (midfielders < 2) return { error: "Start at least two midfielders." };
  if (!forwards) return { error: "Start at least one forward." };
  return {
    starters, bench: lineup.bench.map(exchange),
    captain: starters.includes(lineup.captain) ? lineup.captain : null,
    vice: starters.includes(lineup.vice) ? lineup.vice : null,
  };
}

function useLineupDrag(onDrop) {
  const gesture = useRef(null);
  const frame = useRef(0);
  const ignoreClick = useRef(false);
  const [drag, setDrag] = useState(null);

  useEffect(() => () => cancelAnimationFrame(frame.current), []);

  function targetAt({ board, player, x, y }) {
    const tile = document.elementFromPoint(x, y)?.closest("[data-lineup-player]");
    if (!tile || !board.contains(tile)) return null;
    const id = Number(tile.dataset.lineupPlayer);
    return id === player ? null : id;
  }

  function show(active) {
    const { player, x, y, grip } = active;
    setDrag({ player, x, y, grip, target: targetAt(active) });
  }

  function scrollIfNearEdge() {
    frame.current = 0;
    const active = gesture.current;
    if (!active?.dragging) return;
    const edge = 64;
    const speed = active.y < edge ? -Math.ceil((edge - active.y) / 4)
      : active.y > window.innerHeight - edge ? Math.ceil((active.y - window.innerHeight + edge) / 4) : 0;
    if (!speed) return;
    const before = window.scrollY;
    window.scrollBy({ top: speed, behavior: "instant" });
    if (window.scrollY === before) return;
    show(active);
    frame.current = requestAnimationFrame(scrollIfNearEdge);
  }

  function start(event) {
    if (!onDrop || !event.isPrimary || event.button !== 0 || gesture.current) return;
    ignoreClick.current = false;
    const button = event.target.closest("button");
    const tile = button?.closest("[data-lineup-player]");
    if (!tile || (event.pointerType !== "mouse" && !button.matches(".lineup-swap"))) return;
    let grip = null;
    if (event.pointerType === "mouse") {
      const shirt = tile.querySelector(".shirt").getBoundingClientRect();
      grip = event.target.closest(".shirt")
        ? { x: event.clientX - shirt.left - shirt.width / 2, y: event.clientY - shirt.top }
        : { x: 0, y: shirt.height / 2 };
    }
    gesture.current = {
      board: event.currentTarget, player: Number(tile.dataset.lineupPlayer), pointer: event.pointerId,
      startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, grip, dragging: false,
    };
    button.setPointerCapture(event.pointerId);
  }

  function move(event) {
    const active = gesture.current;
    if (!active || active.pointer !== event.pointerId) return;
    active.x = event.clientX;
    active.y = event.clientY;
    if (!active.dragging && Math.hypot(active.x - active.startX, active.y - active.startY) < 7) return;
    active.dragging = true;
    show(active);
    if (!frame.current) frame.current = requestAnimationFrame(scrollIfNearEdge);
  }

  function end(event) {
    const active = gesture.current;
    if (!active || active.pointer !== event.pointerId) return;
    gesture.current = null;
    cancelAnimationFrame(frame.current);
    frame.current = 0;
    if (!active.dragging) return;
    ignoreClick.current = true;
    setDrag(null);
    if (event.type !== "pointerup") return;
    const target = targetAt({ ...active, x: event.clientX, y: event.clientY });
    if (target != null) onDrop?.(active.player, target);
  }

  function click(event) {
    if (!ignoreClick.current || event.detail === 0) return;
    ignoreClick.current = false;
    event.preventDefault();
    event.stopPropagation();
  }

  return { drag, start, move, end, click };
}

function LineupPitch({ lineup, players, onPlayer, subtitle, availability, selected, onSwap, onDrop, captain, vice }) {
  const { drag, start, move, end, click } = useLineupDrag(onDrop);
  const draggedPlayer = drag && players.get(String(drag.player));

  function tile(id, benchIndex) {
    const player = players.get(String(id));
    const benchLabel = benchLabels[benchIndex];
    const role = id === captain ? "Captain" : id === vice ? "Vice-captain" : "";
    const { text, state, next, description } = subtitle(id);
    const { warning, tone } = availabilityInfo(availability?.[id]);
    const accessibleValue = [description ?? text, next].filter(Boolean).join(", ");
    return (
      <div
        className="lineup-tile"
        key={id}
        data-lineup-player={id}
        data-selected={id === selected || undefined}
        data-drag-source={id === drag?.player || undefined}
        data-drop-target={id === drag?.target || undefined}
      >
        {benchLabel && <span className="lineup-bench-order" title={benchLabel}>{cards[benchIndex]}</span>}
        <div className="lineup-player">
          <button
            type="button"
            className="lineup-details-button"
            aria-label={[player.full_name, role, accessibleValue, warning, benchLabel].filter(Boolean).join(", ")}
            aria-haspopup="dialog"
            title={warning || undefined}
            onClick={() => onPlayer({ id, availability: availability?.[id] })}
          >
            <Shirt player={player} warningTone={tone} />
            {role && <span className="lineup-role" aria-hidden="true">{id === captain ? "C" : "V"}</span>}
            <span className="lineup-plate" data-match={state}>
              <strong title={player.full_name}>{player.name}</strong>
              <small title={accessibleValue}>{text}</small>
              {next && <small>{next}</small>}
            </span>
          </button>
          {onSwap && (
            <button
              type="button"
              className="lineup-swap"
              aria-label={`Swap ${player.full_name}`}
              aria-pressed={id === selected}
              onClick={() => onSwap(id)}
            >
              <ArrowLeftRight aria-hidden="true" />
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div
      className="lineup-board"
      data-editable={Boolean(onSwap) || undefined}
      data-dragging={Boolean(drag) || undefined}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onClickCapture={click}
      onDragStart={onSwap ? (event) => event.preventDefault() : undefined}
    >
      <div className="pitch lineup-pitch" aria-label="Starting XI">
        <PitchMarkings />
        {positionNames.map((name, index) => (
          <div className="line lineup-row" role="group" aria-label={name} key={name}>
            {lineup.starters.filter((id) => players.get(String(id)).position === index + 1).map((id) => tile(id))}
          </div>
        ))}
      </div>
      <section className="lineup-bench" aria-label="Bench">
        <h3>Bench</h3>
        <div className="line lineup-row">{lineup.bench.map((id, index) => tile(id, index))}</div>
      </section>
      {draggedPlayer && (
        <div
          className="lineup-drag-preview"
          style={{ "--drag-x": `${drag.x - (drag.grip?.x ?? 0)}px`, top: drag.y - (drag.grip?.y ?? 0) }}
          data-gripped={Boolean(drag.grip) || undefined}
          data-below={!drag.grip && drag.y < 90 || undefined}
          aria-hidden="true"
        >
          <Shirt player={draggedPlayer} />
          <strong>{draggedPlayer.name}</strong>
        </div>
      )}
    </div>
  );
}

function fixtureLabel(matches) {
  if (!matches) return "Unavailable";
  if (!matches.length) return "Blank";
  return matches.map((match) => `${match.opponent} (${match.home ? "H" : "A"})`).join(", ");
}

function LineupEditor({ data, players, onPlayer, onSave, url, expired }) {
  const [lineup, setLineup] = useState(data.lineup);
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const dirty = JSON.stringify(lineup) !== JSON.stringify(data.lineup);
  const formation = positionsFor(lineup.starters, players).slice(1).join("–");

  function exchange(first, second) {
    setError("");
    const next = swap(lineup, first, second, players);
    if (next.error) setError(next.error);
    else {
      setLineup(next);
      setSelected(null);
    }
  }

  function choose(id) {
    if (selected == null || selected === id) {
      setError("");
      setSelected(selected === id ? null : id);
      return;
    }
    exchange(selected, id);
  }

  async function save(event) {
    event.preventDefault();
    if (saving || expired) return;
    setError("");
    if (!lineup.captain || !lineup.vice || lineup.captain === lineup.vice) {
      setError("Choose two different starters as captain and vice-captain.");
      return;
    }
    setSaving(true);
    try {
      const saved = await requestJSON(url, { method: "PUT", timeout: 15000, body: {
        ...lineup, gameweek: data.gameweek.id, revision: data.revision, squad_revision: data.squad_revision,
      } });
      onSave(saved);
    } catch (failure) {
      setError(failure.detail || "Couldn’t save your lineup. Try again.");
    } finally {
      setSaving(false);
    }
  }

  function assign(role, value) {
    setError("");
    const id = value ? Number(value) : null;
    const other = role === "captain" ? "vice" : "captain";
    setLineup({ ...lineup, [role]: id, [other]: lineup[other] === id ? null : lineup[other] });
  }

  return (
    <form onSubmit={save} className="lineup-editor">
      <div className="lineup-feedback">
        {error && <p className="error" role="alert">{error}</p>}
        {data.squad_changed && <p role="status">Your saved squad changed. Review and save your lineup again.</p>}
        {!error && (
          <p role="status">
            {selected ? `Choose a player to swap with ${players.get(String(selected)).name}.`
              : data.saved && !dirty ? `Lineup saved for Gameweek ${data.gameweek.id}.`
                : "Drag players to swap, or use the swap buttons."}
          </p>
        )}
        <span aria-label={`Formation ${formation}`}>{formation}</span>
      </div>
      <LineupPitch
        lineup={lineup} players={players} onPlayer={onPlayer} selected={selected}
        onSwap={saving || expired ? null : choose} onDrop={saving || expired ? null : exchange}
        captain={lineup.captain} vice={lineup.vice}
        availability={data.availability}
        subtitle={(id) => ({ text: fixtureLabel(data.fixtures[id]) })}
      />
      <div className="lineup-controls">
        {[["captain", "Captain"], ["vice", "Vice-captain"]].map(([role, label]) => (
          <label key={role}>
            {label}
            <select value={lineup[role] ?? ""} onChange={(event) => assign(role, event.target.value)} disabled={saving || expired}>
              <option value="">Select player</option>
              {lineup.starters.map((id) => <option key={id} value={id}>{players.get(String(id)).full_name}</option>)}
            </select>
          </label>
        ))}
        <Button
          type="submit"
          disabled={saving || expired || (data.saved && !dirty)}
        >
          {saving ? "Saving…" : "Save lineup"}
        </Button>
      </div>
    </form>
  );
}

function useOpenLineup(url, revision) {
  const { data, setData, error, loading, refresh } = useGameweek(url, revision);
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    if (!data?.gameweek) {
      setExpired(false);
      return;
    }
    const delay = Date.parse(data.gameweek.deadline) - Date.parse(data.server_time) + data.receivedAt - Date.now();
    setExpired(delay <= 0);
    const timer = setTimeout(() => {
      if (delay <= 2_147_000_000) setExpired(true);
      refresh();
    }, Math.min(Math.max(delay, 0), 2_147_000_000));
    return () => clearTimeout(timer);
  }, [data]);

  return { data, setData, error, loading, refresh, expired };
}

export function LineupReminder({ season, revision, onReview }) {
  const { data, error, expired } = useOpenLineup(`/api/squad/lineup/${season}/`, revision);
  if (expired || (!error && (!data?.squad_changed || data.squad_revision !== revision))) return null;
  return (
    <div className="squad-warning" role="status">
      {error ? "Couldn’t check your lineup after the transfer."
        : `Review and save your Gameweek ${data.gameweek.id} lineup again before the deadline.`}{" "}
      <Button variant="outline" onClick={onReview}>Open Pick Team</Button>
    </div>
  );
}

function PickTeam({ url, revision, players, onPlayer, onTransfers, dirty }) {
  const { data, setData, error, loading, refresh, expired } = useOpenLineup(url, revision);
  if (lineupMissingPlayer(data?.lineup, players)) {
    return <p role="alert">New players are available. Reload the page to see your lineup.</p>;
  }

  return (
    <>
      <div className="lineup-context">
        <div>
          <h2>{data?.gameweek ? `Pick Team for Gameweek ${data.gameweek.id}` : "Pick Team"}</h2>
          {data?.gameweek && (
            <p><CalendarDays aria-hidden="true" /> Deadline <time dateTime={data.gameweek.deadline}>{dateFormat.format(new Date(data.gameweek.deadline))}</time></p>
          )}
        </div>
        {data?.lineup && <Button variant="outline" onClick={refresh} disabled={loading}><RefreshCw aria-hidden="true" /> Refresh</Button>}
      </div>
      {error && <p className="error" role="alert">{error} <Button onClick={refresh} variant="outline">Retry</Button></p>}
      {!data && loading && <p role="status">Loading gameweek…</p>}
      {expired && !error && <p role="status">Checking the next deadline…</p>}
      {data && !data.gameweek && <p>There are no more deadlines this season.</p>}
      {data?.gameweek && (!data.lineup || dirty) && (
        <p>Save your squad in Transfers before editing the lineup. <Button variant="outline" onClick={onTransfers}>Open Transfers</Button></p>
      )}
      {data?.lineup && (
        <Activity mode={dirty ? "hidden" : "visible"}>
          <LineupEditor
            key={`${data.gameweek.id}-${data.squad_revision}-${data.revision}`}
            data={data} players={players} onPlayer={onPlayer} url={url} expired={expired || loading}
            onSave={(saved) => setData({ ...data, ...saved, saved: true, squad_changed: false })}
          />
        </Activity>
      )}
    </>
  );
}

function fixturePoints(match) {
  const state = matchState(match);
  if (state === "upcoming") return opponentLabel(match);
  return `${match.home} v ${match.away} · ${state === "live" ? "LIVE" : "FT"} · ${match.points ?? "—"}`;
}

function HitEditor({ hit, onHit, busy }) {
  const label = hit ? "−" + hit : "0";
  return (
    <Popover.Root>
      <Popover.Trigger render={<Button variant="outline" />} data-charged={hit > 0 || undefined}
        title="Edit transfer hits">
        Hits <b>{label}</b><Pencil aria-hidden="true" />
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="points-positioner" align="end" sideOffset={6}>
          <Popover.Popup className="points-editor">
            <Popover.Title>Transfer hits</Popover.Title>
            <div className="points-steps">
              <button type="button" aria-label="Deduct four points" disabled={busy}
                onClick={() => onHit(hit + 4)}>−4</button>
              <output aria-label="Total hit">{label}</output>
              <button type="button" aria-label="Undo a four-point hit" disabled={busy || hit === 0}
                onClick={() => onHit(hit - 4)}>+4</button>
            </div>
            <div className="points-editor-actions">
              <Button variant="ghost" disabled={busy || hit === 0} onClick={() => onHit(0)}>Clear hits</Button>
              <Popover.Close render={<Button variant="ghost" />}>Done</Popover.Close>
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

const progressLabels = { finished: "FT", live: "live", upcoming: "to play", blank: "blank", unknown: "unknown" };

function Scoreboard({ score, results }) {
  const counts = lineupProgress(score.starters, results);
  return (
    <section className="points-scoreboard" aria-label="Gameweek totals">
      <div className="points-xi">Lineup points<strong>{score.total ?? "—"}</strong></div>
      <div className="points-bench">Bench points<strong>{score.bench_total ?? "—"}</strong></div>
      <div className="points-progress" role="group" aria-label="Starting XI match progress">
        <div className="points-shirts" aria-hidden="true">
          {Object.entries(counts).map(([state, count]) => Array.from({ length: count }, (_, i) =>
            <ShirtIcon key={state + i} data-state={state} fill="currentColor" />
          ))}
        </div>
        <div className="points-counts">
          {Object.entries(counts).map(([state, count]) =>
            (count || !["blank", "unknown"].includes(state)) ? (
              <span key={state} data-state={state}>{count} {progressLabels[state]}</span>
            ) : null
          )}
        </div>
      </div>
    </section>
  );
}

function GameweekPoints({ url, players, onPlayer }) {
  const [pending, setPending] = useState(null);
  const [hitError, setHitError] = useState("");
  const saving = pending !== null;
  const { data, setData, error, loading, refresh } = useGameweek(url, null, saving ? null : 60_000);
  if (lineupMissingPlayer(data?.lineup, players)) {
    return <p role="alert">New players are available. Reload the page to see your points.</p>;
  }
  const score = data?.score;
  const hit = saving && pending.gameweek === data?.gameweek ? pending.transfer_hit : data?.transfer_hit;
  const busy = saving || loading;
  async function saveHit(next) {
    if (busy) return;
    const change = { gameweek: data.gameweek, previous_hit: hit, transfer_hit: next };
    setPending(change);
    setHitError("");
    try {
      const saved = await requestJSON(url, { method: "PATCH", body: change });
      setData(current => current?.gameweek === saved.gameweek
        ? { ...current, transfer_hit: saved.transfer_hit } : current);
    } catch (failure) {
      setHitError(failure.detail || "Couldn’t confirm the transfer hit. Refresh points before retrying.");
    } finally {
      setPending(null);
    }
  }
  const live = data?.results && Object.values(data.results).some(result =>
    result.matches.some(match => matchState(match) === "live"));
  const status = data?.status === "awaiting" ? "Awaiting kickoff"
    : data?.status === "provisional" ? (live ? "Live, provisional" : "Provisional")
    : score?.settled ? "Final" : "Incomplete results";
  const doubles = data?.results && Object.entries(data.results).filter(([, result]) => result.matches.length > 1);

  return (
    <>
      <div className="lineup-context points-heading">
        <div>
          <h2>{data?.gameweek ? `Gameweek ${data.gameweek} points` : "Gameweek points"}</h2>
          {score && <p role="status" data-live={live || undefined}>{status}{saving && " · Saving…"}</p>}
        </div>
        <div className="points-actions">
          {score && <HitEditor key={data.gameweek} hit={hit} onHit={saveHit} busy={busy} />}
          <Button variant="outline" aria-label="Refresh points" title="Refresh points"
            onClick={() => { setHitError(""); refresh(); }} disabled={busy}>
            <RefreshCw aria-hidden="true" /><span>Refresh points</span>
          </Button>
        </div>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {hitError && <p className="error" role="alert">{hitError}</p>}
      {!data && loading && <p role="status">Loading points…</p>}
      {data && !data.gameweek && <p>No gameweek has locked yet.</p>}
      {data?.gameweek && !data.lineup && <p>No saved lineup for Gameweek {data.gameweek}.</p>}
      {score && (
        <>
          {score.incomplete && data.status !== "awaiting" && (
            <p className="points-incomplete">Totals include only known scores. A dash means no score is available.</p>
          )}
          <Scoreboard score={score} results={data.results} />
          <LineupPitch
            lineup={score} players={players} onPlayer={onPlayer} captain={score.captain ?? data.lineup.captain}
            vice={data.lineup.vice}
            subtitle={(id) => pointsLabel(data.results[id], score.captain === id)}
          />
          {score.substitutions.length > 0 && (
            <ul className="lineup-notes" aria-label="Automatic substitutions">
              {score.substitutions.map(({ in: incoming, out }) => (
                <li key={out}>{players.get(String(incoming)).name} replaced {players.get(String(out)).name}.</li>
              ))}
            </ul>
          )}
          {doubles.length > 0 && (
            <section className="lineup-notes" aria-label="Double gameweek points">
              <h3>Double gameweek points</h3>
              {doubles.some(([, result]) => result.fixture_mismatch) && (
                <p>Some fixture points differ from FPL’s current gameweek totals.</p>
              )}
              <ul>{doubles.map(([id, result]) => (
                <li key={id}>
                  <b>{players.get(id).name}</b>
                  {result.matches.map((match) => (
                    <span key={match.id}>{fixturePoints(match)}</span>
                  ))}
                </li>
              ))}</ul>
            </section>
          )}
          <p className="lineup-notes">Lineup points include captaincy and final automatic substitutions.
            Hits are recorded separately. Chips are excluded.</p>
        </>
      )}
    </>
  );
}

export default function CurrentLineup({ season, revision, players, onPlayer, onTransfers, dirty }) {
  const url = `/api/squad/lineup/${season}/`;
  return (
    <section className="current-lineup" aria-label="Current squad">
      <Tabs defaultValue="pick">
        <TabsList variant="line" aria-label="Current squad views">
          <TabsTrigger value="pick">Pick Team</TabsTrigger>
          <TabsTrigger value="points">Points</TabsTrigger>
        </TabsList>
        <TabsContent value="pick" keepMounted>
          <PickTeam url={url} revision={revision} players={players} onPlayer={onPlayer} onTransfers={onTransfers} dirty={dirty} />
        </TabsContent>
        <TabsContent value="points">
          <GameweekPoints url={url + "points/"} players={players} onPlayer={onPlayer} />
        </TabsContent>
      </Tabs>
    </section>
  );
}
