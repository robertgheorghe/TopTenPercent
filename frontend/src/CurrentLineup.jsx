import { Activity, useEffect, useRef, useState } from "react";
import { Popover } from "@base-ui/react/popover";
import { ArrowLeftRight, ArrowRight, CalendarDays, Check, Crown, Pencil, RefreshCw, Shirt as ShirtIcon, Undo2, UsersRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { requestJSON } from "./api.js";
import { PitchMarkings } from "./Pitch.jsx";
import { availabilityInfo, lineupMissingPlayer } from "./scouting.js";
import { lineupProgress, matchState, netPoints, opponentLabel, pointsLabel, reviseSelection, selectedPoints } from "./points.js";
import SeasonPoints from "./SeasonPoints.jsx";
import {
  AutomaticChanges, Changes, EmptyWeek, ManualSquad, roles, SavedSelections, ScoreChange, WeekDialog, WeekSelector,
} from "./HistoricalLineup.jsx";
import Shirt from "./Shirt.jsx";
import "./lineup.css";

const positionNames = ["Goalkeepers", "Defenders", "Midfielders", "Forwards"];
const benchLabels = ["Reserve goalkeeper", "First substitute", "Second substitute", "Third substitute"];
const cards = ["GK", "1", "2", "3"];
const dateFormat = new Intl.DateTimeFormat("en-GB", {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZoneName: "short",
});

function useGameweek(url, revision, refreshInterval, paused = false, timeout = 15000) {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  const refresh = () => setAttempt((value) => value + 1);

  useEffect(() => {
    if (paused) return;
    const controller = new AbortController();
    setLoading(true);
    setError("");
    requestJSON(url, { signal: controller.signal, timeout })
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
  }, [url, revision, attempt, paused, timeout]);

  useEffect(() => {
    if (!refreshInterval || paused) return;
    const timer = setInterval(() => setAttempt((value) => value + 1), refreshInterval);
    return () => clearInterval(timer);
  }, [refreshInterval, paused]);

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

function LineupPitch({ lineup, players, onPlayer, subtitle, availability, selected, onSwap, onDrop, captain, vice, chip }) {
  const { drag, start, move, end, click } = useLineupDrag(onDrop);
  const draggedPlayer = drag && players.get(String(drag.player));
  const triple = chip === "tc";

  function tile(id, benchIndex) {
    const player = players.get(String(id));
    const benchLabel = benchLabels[benchIndex];
    const role = id === captain ? (triple ? "Triple captain" : "Captain") : id === vice ? "Vice-captain" : "";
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
            {role && <span className="lineup-role" data-triple={triple && id === captain || undefined}
              aria-hidden="true">{id === captain ? (triple ? "3×" : "C") : "V"}</span>}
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
      <section className="lineup-bench" aria-label="Bench" data-boost={chip === "bb" || undefined}>
        <h3>Bench {chip === "bb" && <span>Bench Boost</span>}</h3>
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

function useSelection(initial, players) {
  const [lineup, setLineup] = useState(initial);
  const [selected, setSelected] = useState(null);
  const [error, setError] = useState("");

  function reset(next) {
    setLineup(next);
    setSelected(null);
    setError("");
  }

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

  function assign(role, value) {
    const id = value ? Number(value) : null;
    const other = role === "captain" ? "vice" : "captain";
    reset({ ...lineup, [role]: id, [other]: lineup[other] === id ? null : lineup[other] });
  }

  return { lineup, selected, error, setError, exchange, choose, assign, reset };
}

function CaptainFields({ lineup, players, assign, disabled }) {
  return roles.map(([role, label]) => (
    <label key={role}>
      {label}
      <select value={lineup[role] ?? ""} onChange={(event) => assign(role, event.target.value)} disabled={disabled}>
        <option value="">Select player</option>
        {lineup.starters.map((id) => <option key={id} value={id}>{players.get(String(id)).full_name}</option>)}
      </select>
    </label>
  ));
}

function ChipButtons({ chip, onChange, disabled }) {
  return (
    <div className="chip-buttons" role="group" aria-label="Gameweek chip">
      {[["bb", "Bench Boost", UsersRound], ["tc", "Triple Captain", Crown]].map(([value, label, Icon]) => (
        <button key={value} type="button" aria-pressed={chip === value} disabled={disabled}
          title={chip === value ? "Turn off " + label : label} onClick={() => onChange(chip === value ? "" : value)}>
          {chip === value ? <Check aria-hidden="true" /> : <Icon aria-hidden="true" />}{label}
        </button>
      ))}
    </div>
  );
}

function ChipConflict({ week, onOpen }) {
  return week ? <div className="chip-conflict" role="status">
    Already used in GW{week}. Remove it there first.
    <button type="button" onClick={() => onOpen(week)}>Open GW{week} <ArrowRight /></button>
  </div> : null;
}

function LineupEditor({ data, players, onPlayer, onSave, onOpen, onConflict, url, expired }) {
  const { lineup, selected, error, setError, exchange, choose, assign } = useSelection(data.lineup, players);
  const [saving, setSaving] = useState(false);
  const [chip, setChip] = useState(data.chip);
  const used = data.used_chips[chip];
  const dirty = chip !== data.chip || JSON.stringify(lineup) !== JSON.stringify(data.lineup);
  const formation = positionsFor(lineup.starters, players).slice(1).join("–");

  async function save(event) {
    event.preventDefault();
    if (saving || expired || used) return;
    setError("");
    if (!lineup.captain || !lineup.vice || lineup.captain === lineup.vice) {
      setError("Choose two different starters as captain and vice-captain.");
      return;
    }
    setSaving(true);
    try {
      const saved = await requestJSON(url, { method: "PUT", timeout: 15000, body: {
        ...lineup, chip, gameweek: data.gameweek.id, revision: data.revision, squad_revision: data.squad_revision,
      } });
      onSave(saved);
    } catch (failure) {
      if (failure.usedChips) onConflict(failure.usedChips);
      else setError(failure.detail || "Couldn’t save your lineup. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <form onSubmit={save} className="lineup-editor">
      <ChipConflict week={used} onOpen={onOpen} />
      <div className="lineup-feedback">
        <ChipButtons chip={chip} onChange={setChip} disabled={saving || expired} />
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
        captain={lineup.captain} vice={lineup.vice} chip={chip}
        availability={data.availability}
        subtitle={(id) => ({ text: fixtureLabel(data.fixtures[id]) })}
      />
      <div className="lineup-controls">
        <CaptainFields lineup={lineup} players={players} assign={assign} disabled={saving || expired} />
        <Button
          type="submit"
          disabled={saving || expired || !!used || (data.saved && !dirty)}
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

function PickTeam({ url, revision, players, onPlayer, onTransfers, dirty, onOpen, historyVersion, onSaved }) {
  const { data, setData, error, loading, refresh, expired } = useOpenLineup(url, revision + "-" + historyVersion);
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
            onOpen={onOpen} onConflict={used => setData({ ...data, used_chips: used })}
            onSave={saved => {
              setData({ ...data, ...saved, saved: true, squad_changed: false });
              onSaved({ gameweek: data.gameweek.id, chip: saved.chip });
            }}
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

function ChipCalculation({ chip, score, results, players }) {
  const { total, bench_total: bench, captain, chip_gain: gain } = score;
  let calculation;
  if (score.incomplete) calculation = "Known points only";
  else if (chip === "bb") calculation = `${total - bench} XI + ${bench} bench = ${total}`;
  else if (captain) {
    const raw = results[captain].points;
    calculation = `${total - raw * 3} + ${players.get(String(captain)).name} (${raw} × 3) = ${total}`;
  } else calculation = score.settled ? "Neither captain played" : "Captain points pending";
  return <div className="chip-calculation" aria-live="polite">
    <span>{calculation}</span>
    {gain != null && <b data-gain={Math.sign(gain)}>{gain > 0 && "+"}{gain} vs no chip</b>}
    {chip === "bb" && gain != null && gain !== bench &&
      <small>Autosubs already cover {bench - gain} of the {bench} bench points.</small>}
  </div>;
}

function Scoreboard({ score, results, average, chip, players }) {
  const counts = lineupProgress(score.starters, results);
  return (
    <section className="points-scoreboard" aria-label="Gameweek totals">
      <div className="points-average" title="Average points across all FPL managers this gameweek">
        FPL average<strong>{average ?? "—"}</strong>
      </div>
      <div className="points-xi">Lineup points<strong>{score.total ?? "—"}</strong></div>
      <div className="points-bench">{chip === "bb" ? "Bench included" : "Bench points"}<strong>{score.bench_total ?? "—"}</strong></div>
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
      {chip && <ChipCalculation chip={chip} score={score} results={results} players={players} />}
    </section>
  );
}

function DoubleFixtures({ results, players }) {
  const doubles = Object.entries(results).filter(([, result]) => result.matches.length > 1);
  if (!doubles.length) return null;
  return (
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
  );
}

function GameweekPoints({ url, players, onPlayer, target, onWeek, onPick, onSeason, onSaved, upcoming, requestedWeek, clearRequest }) {
  const [mode, setMode] = useState("view");
  const [chipDraft, setChipDraft] = useState(null);
  const [ids, setIds] = useState([]);
  const [review, setReview] = useState(null);
  const [pending, setPending] = useState(null);
  const [failure, setFailure] = useState("");
  const [notice, setNotice] = useState("");
  const [dialog, setDialog] = useState(null);
  const view = mode === "view", build = mode === "build", edit = mode === "edit", preview = mode === "preview";
  const selection = useSelection(null, players);
  const { lineup: draft, selected, error: swapError, exchange, choose, assign, reset } = selection;
  const endpoint = target ? url + target + "/" : url;
  const { data, setData, error, loading, refresh } = useGameweek(endpoint, null, pending ? null : 60_000, !view || !!requestedWeek);
  const busy = !!pending || (loading && !requestedWeek);
  const gw = data?.gameweek;
  const saved = data?.lineup;
  const picks = view ? saved : draft;
  const results = review?.results ?? data?.results;
  const comparing = view && saved && !data.editable && chipDraft?.gw === gw &&
    chipDraft.revision === data.revision && chipDraft.chip !== data.chip;
  const chip = view && !comparing ? data?.chip : chipDraft?.chip ?? data?.chip;
  const score = edit || comparing ? selectedPoints(picks, results, chip) : preview ? review.score : data?.score;
  const lineupDirty = saved ? draft && (draft.captain !== saved.captain || draft.vice !== saved.vice ||
    draft.bench.some((id, index) => id !== saved.bench[index])) : ids.length > 0 || !!draft;
  const dirty = lineupDirty || chip !== data?.chip;
  const chipOnly = preview && !lineupDirty;
  const used = data?.used_chips?.[chip];
  const hit = pending?.transfer_hit ?? data?.transfer_hit;
  const net = netPoints(score, hit);
  const valid = draft?.captain && draft?.vice && draft.captain !== draft.vice;

  function transition(next, lineup = null) {
    if (next === "view" || view && next === "edit") setChipDraft(null);
    reset(lineup);
    setFailure("");
    setNotice("");
    setMode(next);
    window.scrollTo(0, 0);
  }

  function leave(next, discard = false) {
    if (busy) return;
    if (!discard && !view && dirty && !chipOnly) {
      setDialog({ next });
      return;
    }
    setIds([]);
    setReview(null);
    transition("view");
    if (next !== gw) onWeek(next);
  }

  // Both Season and Pick Team must respect any unfinished history edit.
  useEffect(() => {
    if (requestedWeek && !busy) {
      clearRequest(null);
      leave(requestedWeek);
    }
  }, [requestedWeek, busy]);

  // A Pick Team save may release a chip while this preview is still open.
  useEffect(() => {
    if (!upcoming || view) return;
    setData(current => {
      if (upcoming.gameweek <= current.weeks[0].id) return current;
      const used = { ...current.used_chips };
      for (const key of Object.keys(used)) {
        if (used[key] === upcoming.gameweek) delete used[key];
      }
      if (upcoming.chip && (current.gameweek <= 19) === (upcoming.gameweek <= 19)) {
        used[upcoming.chip] = upcoming.gameweek;
      }
      return { ...current, used_chips: used };
    });
  }, [upcoming]);

  function changeChip(next) {
    setFailure("");
    setNotice("");
    if (edit || !data.editable) {
      setChipDraft({ chip: next, gw, revision: data.revision });
    } else if (next === data.chip && !lineupDirty) {
      leave(gw, true);
    } else {
      send("preview", { ...picks, chip: next, revision: data.revision });
    }
  }

  async function send(action, body) {
    if (busy) return;
    setPending({ action, transfer_hit: body.transfer_hit });
    setFailure("");
    setNotice("");
    const method = action === "hits" ? "PATCH" : action === "save" ? "PUT" : "POST";
    try {
      const response = await requestJSON(url + gw + "/", { method, body, timeout: 20000 });
      if (action === "hits") {
        setData(current => ({ ...current, transfer_hit: response.transfer_hit }));
        onSaved();
      } else if (action === "save") {
        setData(response);
        onSaved();
        setReview(null);
        setIds([]);
        transition("view");
        setNotice(`Gameweek ${gw} lineup saved.`);
      } else {
        setReview(response);
        setData(current => ({ ...current, used_chips: response.used_chips }));
        if (action === "arrange") {
          transition("edit", draft ? reviseSelection(draft, ids, players) : response.lineup);
        } else {
          setChipDraft({ chip: response.chip, gw, revision: response.revision });
          transition("preview", response.lineup);
        }
      }
    } catch (problem) {
      if (problem.usedChips) {
        setData(current => ({ ...current, used_chips: problem.usedChips }));
        return;
      }
      setFailure(problem.detail || (method === "POST"
        ? "Couldn’t load gameweek results. Try again."
        : "Couldn’t confirm the save. Refresh points before trying again."));
    } finally {
      setPending(null);
    }
  }

  if (lineupMissingPlayer(saved, players)) {
    return <p role="alert">New players are available. Reload the page to see your points.</p>;
  }
  if (!gw) {
    return <div className="lineup-context">
      <p role="status">{error || (loading ? "Loading points…" : "No gameweek has locked yet.")}</p>
      <Button variant="outline" onClick={refresh} disabled={loading}>Refresh points</Button>
      {target && <Button variant="ghost" onClick={() => onWeek(null)}>Latest gameweek</Button>}
    </div>;
  }

  const live = results && Object.values(results).some(result => result.matches.some(match => matchState(match) === "live"));
  const status = build ? `${ids.length} of 15` : edit ? "Before autosubs" : preview ? "Scoring XI"
    : comparing ? "Comparison only"
    : !saved ? "No lineup" : data.status === "awaiting" ? "Awaiting kickoff"
    : data.status === "provisional" ? (live ? "Live, provisional" : "Provisional")
    : score.settled ? "Final" : "Incomplete results";
  const editButton = data.editable && saved && (
    <Button disabled={busy} onClick={() => transition("edit", saved)}><Pencil /> Edit lineup</Button>
  );
  const summary = preview && <ScoreChange before={review.before} after={score} />;
  const saveButton = preview && (
    <Button disabled={busy || !!used}
      onClick={() => send("save", { ...draft, chip, revision: data.revision, preview: review.preview })}>
      {!chipOnly && <Check />} {pending?.action === "save" ? "Saving…" : `Save GW${gw} only`}
    </Button>
  );
  const automatic = !edit && !build && score &&
    <AutomaticChanges lineup={picks} score={score} players={players} />;
  return (
    <div className="week-points">
      <div className="lineup-context points-heading">
        <WeekSelector weeks={data.weeks} gameweek={gw} disabled={busy} onChange={leave} />
        {!build && picks && <ChipButtons chip={chip} onChange={changeChip} disabled={busy} />}
        <div className="points-actions">
          {view ? <>
            {saved && <HitEditor key={gw} hit={hit} busy={busy}
              onHit={next => send("hits", { gameweek: gw, previous_hit: hit, transfer_hit: next })} />}
            <Button variant="outline" aria-label="Refresh points" title="Refresh points" disabled={busy}
              onClick={() => { setFailure(""); setNotice(""); refresh(); }}>
              <RefreshCw aria-hidden="true" /><span>Refresh points</span>
            </Button>
          </> : saved && <small>Hits <b>{hit ? "−" + hit : 0}</b></small>}
        </div>
      </div>
      {!build && picks && <ChipConflict week={used}
        onOpen={week => week > data.weeks[0].id ? onPick() : leave(week)} />}
      <div className="week-status points-heading">
        <h2>{build ? "Choose your 15" : edit ? "Edit lineup" : preview ? "Preview" : "Points"}</h2>
        <p role="status" data-live={live || undefined}>{status}{pending?.action === "hits" && " · Saving…"}</p>
        {!view ? <Button variant="ghost" disabled={busy} onClick={() => leave(gw)}>{preview ? "Discard" : "Cancel"}</Button>
          : saved ? <div className="week-mobile">{editButton}</div>
          : <Button variant="ghost" onClick={onSeason}>Back to season</Button>}
      </div>
      {notice && <p className="week-notice" role="status"><Check /> {notice}</p>}
      {view && (error || failure) && <p className="error" role="alert">{failure || error}</p>}
      {view && !saved ? <EmptyWeek gameweek={gw} average={data.average_entry_score} disabled={busy}
        finished={data.weeks.find(week => week.id === gw).finished}
        onAdd={data.editable ? () => transition("build") : null} /> :
        build ? <ManualSquad players={players} ids={ids} busy={busy} error={failure}
          onChange={next => { setFailure(""); setIds(next); }}
          onContinue={() => send("arrange", { players: ids, revision: data.revision })} /> :
        <div className="week-layout">
          <div>
            <Scoreboard score={score} results={results} average={(review ?? data).average_entry_score}
              chip={chip} players={players} />
            {view && <div className="week-net">
              <span>{net == null ? "Excluded from season points until scores are available." : <>
                {hit ? `Lineup ${score.total} − ${hit} for transfers = ` : ""}
                <b>{net} net points</b>{!hit && " · No hits"}{comparing && " · Preview only"}
              </>}</span>
              <button onClick={onSeason}>Back to season</button>
            </div>}
            {chipOnly && <div className="chip-preview">
              <span>{review.before.total ?? "—"} → {score.total ?? "—"} pts</span>
              <button disabled={busy} onClick={() => transition("edit", draft)}>Edit lineup</button>
              {saveButton}
            </div>}
            {chipOnly && failure && <p role="alert">{failure}</p>}
            {score.incomplete && data.status !== "awaiting" &&
              <p className="points-incomplete">Totals include only known scores. Autosubs and captain fallback wait for complete results.</p>}
            {preview && !score.incomplete && !score.settled &&
              <p className="points-incomplete">Provisional scores. Autosubs and captain fallback wait for final results.</p>}
            {preview && <div className="week-mobile">{!chipOnly && summary}{automatic}</div>}
            {edit && <div className="lineup-feedback">
              {swapError ? <p className="error" role="alert">{swapError}</p> :
                <p role="status">{selected ? `Swap with ${players.get(String(selected)).name}.` : "Drag players to swap, or use the swap buttons."}</p>}
              {selected && <button onClick={() => choose(selected)}>Cancel swap</button>}
              <span>{positionsFor(draft.starters, players).slice(1).join("–")}</span>
            </div>}
            <LineupPitch
              key={mode + gw} lineup={score} players={players} chip={chip}
              onPlayer={view ? onPlayer : ({ id }) => {
                if (busy) return;
                if (selected) choose(id);
                else setDialog({ id });
              }}
              onSwap={edit && !busy ? choose : null} onDrop={edit && !busy ? exchange : null}
              selected={selected} captain={edit ? draft.captain : score.captain ?? picks.captain} vice={picks.vice}
              subtitle={id => pointsLabel(results[id], score.captain === id ? (chip === "tc" ? 3 : 2) : 1)}
            />
            <DoubleFixtures results={results} players={players} />
          </div>
          <aside>
            {(view || chipOnly) && <>
              <div className="week-desktop">
                <div className="week-title"><h2>Saved lineup</h2><b>{positionsFor(saved.starters, players).slice(1).join("–")}</b></div>
                {view && editButton}
                <SavedSelections lineup={saved} players={players} />
              </div>
              {view && automatic}
            </>}
            {edit && <>
              <h2>Captaincy</h2>
              <div className="lineup-controls">
                <CaptainFields lineup={draft} players={players} assign={assign} disabled={busy} />
              </div>
              {!valid && <p className="error" role="status">Choose two different starters for captain and vice.</p>}
              <p>Swap bench players to change their order. The reserve goalkeeper stays first.</p>
            </>}
            {preview && !chipOnly && <>
              <div className="week-title"><h2>GW{gw} result</h2><b>{positionsFor(score.starters, players).slice(1).join("–")}</b></div>
              <div className="week-desktop">{summary}</div>
              {!saved && <p>Captain <b>{players.get(String(draft.captain)).name}</b> · Vice <b>{players.get(String(draft.vice)).name}</b></p>}
            </>}
            {!view && saved && lineupDirty && <Changes before={saved} after={draft} players={players} />}
            {preview && <div className="week-desktop">{automatic}</div>}
            {!view && !chipOnly && <section>
              <p>{edit ? "Preview shows who scores after autosubs and captain changes."
                : `Only GW${gw} changes. Current picks, balances, transfers and other weeks stay the same.`}</p>
              {failure && <p role="alert">{failure}</p>}
              <div className="week-buttons">
                {edit ? <>
                  <Button disabled={busy || !valid || !dirty} onClick={() => send("preview", { ...draft, chip, revision: data.revision })}>
                    {busy ? "Loading…" : "Preview result"} <ArrowRight />
                  </Button>
                  {!saved && <Button variant="outline" disabled={busy} onClick={() => transition("build", draft)}>Change players</Button>}
                  {saved && dirty && <Button variant="ghost" disabled={busy} onClick={() => { setChipDraft(null); transition("edit", saved); }}><Undo2 /> Reset changes</Button>}
                </> : <>
                  {saveButton}
                  <Button variant="outline" disabled={busy} onClick={() => transition("edit", draft)}>Back to edit</Button>
                </>}
              </div>
            </section>}
          </aside>
        </div>}
      {dialog && (
        <WeekDialog gameweek={gw} player={players.get(String(dialog.id))} result={results?.[dialog.id]}
          lineup={edit ? draft : null} onClose={() => setDialog(null)}
          onDiscard={() => leave(dialog.next, true)} onSwap={choose} onAssign={assign} />
      )}
    </div>
  );
}

export function SeasonPanel({ season, historyVersion, onOpen }) {
  const seasonData = useGameweek(`/api/squad/lineup/${season}/season/`, historyVersion, null, false, 50000);
  return <section className="season-panel" aria-label="Season points">
    <SeasonPoints {...seasonData} onOpen={onOpen} />
  </section>;
}

export default function CurrentLineup({
  season, revision, players, onPlayer, onTransfers, dirty, tab, onTab,
  requestedWeek, clearRequest, onOpen, onSeason, historyVersion, onSaved,
}) {
  const url = `/api/squad/lineup/${season}/`;
  const [target, setTarget] = useState(null);
  const [upcoming, setUpcoming] = useState(null);
  return (
    <section className="current-lineup" aria-label="Current squad" data-points={tab === "points" || undefined}>
      <Tabs value={tab} onValueChange={onTab}>
        <TabsList variant="line" aria-label="Current squad views">
          <TabsTrigger value="pick">Pick Team</TabsTrigger>
          <TabsTrigger value="points">Points</TabsTrigger>
        </TabsList>
        <TabsContent value="pick" keepMounted>
          <PickTeam key={revision} url={url} revision={revision} players={players} onPlayer={onPlayer} onTransfers={onTransfers}
            dirty={dirty} historyVersion={historyVersion} onSaved={setUpcoming}
            onOpen={onOpen} />
        </TabsContent>
        <TabsContent value="points" keepMounted>
          <Activity mode={tab === "points" ? "visible" : "hidden"}>
            <GameweekPoints key={target} target={target} onWeek={setTarget}
              onPick={() => onTab("pick")} onSeason={onSeason} onSaved={onSaved}
              requestedWeek={requestedWeek} clearRequest={clearRequest} upcoming={upcoming}
              url={url + "points/"} players={players} onPlayer={onPlayer} />
          </Activity>
        </TabsContent>
      </Tabs>
    </section>
  );
}
