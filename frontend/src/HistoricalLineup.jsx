import { useEffect, useRef, useState } from "react";
import { ArrowRight, Check, ChevronDown, ChevronLeft, ChevronRight, Plus, Search, UsersRound, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import Shirt from "./Shirt.jsx";
import { clubRestriction, searchPlayers } from "./scouting.js";
import "./historical-lineup.css";

export const roles = [["captain", "Captain"], ["vice", "Vice-captain"]];

export function WeekDialog({ gameweek, player, result, lineup, onClose, onDiscard, onSwap, onAssign }) {
  const ref = useRef(null);
  useEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className="week-dialog" aria-labelledby="week-dialog-title" onCancel={onClose}>
      {player ? <>
        <div className="week-title">
          <Shirt player={player} /><h2 id="week-dialog-title">{player.full_name}</h2>
          <Button variant="ghost" aria-label="Close" onClick={onClose}><X /></Button>
        </div>
        <p>GW{gameweek} · {player.club} · {result.blank ? "Blank gameweek" :
          result.points == null ? "Points unavailable" :
          `${result.minutes ?? "—"} minutes · ${result.points} points before captaincy`}</p>
        {lineup && <div className="week-buttons">
          <Button variant="outline" onClick={() => { onClose(); onSwap(player.id); }}>Swap player</Button>
          {lineup.starters.includes(player.id) && roles.map(([key, label]) => (
            <Button key={key} variant="outline" disabled={lineup[key] === player.id}
              onClick={() => { onClose(); onAssign(key, player.id); }}>Make {label.toLowerCase()}</Button>
          ))}
        </div>}
      </> : <>
        <h2 id="week-dialog-title">Discard GW{gameweek} changes?</h2>
        <p>Your unsaved changes to this week will be lost.</p>
        <div className="week-buttons">
          <Button variant="outline" onClick={onClose}>Keep editing</Button>
          <Button onClick={() => { onClose(); onDiscard(); }}>Discard changes</Button>
        </div>
      </>}
    </dialog>
  );
}

export function WeekSelector({ weeks, gameweek, onChange, disabled }) {
  return (
    <div className="week-selector">
      <button aria-label="Previous gameweek" disabled={disabled || gameweek === 1}
        onClick={() => onChange(gameweek - 1)}><ChevronLeft /></button>
      <label>
        Gameweek {gameweek} <ChevronDown />
        <select aria-label="Choose gameweek" value={gameweek} disabled={disabled}
          onChange={event => onChange(Number(event.target.value))}>
          {weeks.map(week => (
            <option key={week.id} value={week.id}>
              Gameweek {week.id} · {!week.saved ? "No lineup" : week.finished ? "Finished" : "In progress"}
            </option>
          ))}
        </select>
      </label>
      <button aria-label="Next gameweek" disabled={disabled || gameweek === weeks[0].id}
        onClick={() => onChange(gameweek + 1)}><ChevronRight /></button>
    </div>
  );
}

export function EmptyWeek({ gameweek, average, onAdd, disabled, finished }) {
  return (
    <section className="empty-week">
      <UsersRound />
      <h2>No lineup for Gameweek {gameweek}</h2>
      <p>FPL average <b>{average ?? "—"}</b></p>
      {onAdd ? <>
        <p>Choose the 15 players you owned at that deadline. You’ll start with an empty squad.</p>
        <Button disabled={disabled} onClick={onAdd}><Plus /> Add lineup</Button>
      </> : <p>{finished ? "Save your season squad in Transfers first." : "You can add a lineup once the gameweek finishes."}</p>}
    </section>
  );
}

const groups = ["Goalkeepers", "Defenders", "Midfielders", "Forwards"];
const quotas = [2, 5, 5, 3];

function PositionGroup({ title, selected, options, onToggle, quota, disabled }) {
  const [limit, setLimit] = useState(12);
  // Keep selected players visible when a search changes.
  const rows = [...selected, ...options.filter(player => !selected.includes(player))];
  return (
    <section>
      <h3>{title} <span>{selected.length} / {quota}</span></h3>
      <div className="manual-options">
        {rows.slice(0, limit).map(player => {
          const picked = selected.includes(player);
          return (
            <button key={player.id} aria-pressed={picked} disabled={disabled}
              title={player.full_name} onClick={() => onToggle(player)}>
              <Shirt player={player} />
              <span><b>{player.name}</b><small>{player.club}</small></span>
              {picked ? <Check /> : <Plus />}
            </button>
          );
        })}
        {!rows.length && <small>No matches</small>}
      </div>
      {rows.length > limit && <Button variant="ghost" onClick={() => setLimit(limit + 24)}>
        Show more {title.toLowerCase()} ({rows.length - limit} left)
      </Button>}
    </section>
  );
}

export function ManualSquad({ players, ids, onChange, onContinue, busy, error }) {
  const [query, setQuery] = useState("");
  const [problem, setProblem] = useState("");
  const chosen = ids.map(id => players.get(String(id)));
  const counts = groups.map((_, i) => chosen.filter(player => player.position === i + 1));
  const pool = searchPlayers([...players.values()], query).sort((a, b) => a.name.localeCompare(b.name));
  function toggle(player) {
    setProblem("");
    if (ids.includes(player.id)) {
      onChange(ids.filter(id => id !== player.id));
      return;
    }
    const i = player.position - 1;
    if (counts[i].length >= quotas[i]) {
      setProblem(`You already have ${quotas[i]} ${groups[i].toLowerCase()}. Remove one first.`);
      return;
    }
    const restriction = clubRestriction(player, chosen);
    if (restriction) setProblem(restriction.message);
    else onChange([...ids, player.id]);
  }
  return (
    <div className="week-layout manual-squad">
      <div>
        <p>Choose up to three players per club. The catalog shows current clubs, which may differ from that week.</p>
        <label className="manual-search">
          <Search /><input type="search" aria-label="Search players" value={query} placeholder="Search by name or club"
            onChange={event => { setQuery(event.target.value); setProblem(""); }} />
        </label>
        {problem && <p className="manual-error" role="alert">{problem}</p>}
        {groups.map((title, i) => (
          <PositionGroup key={title} title={title} quota={quotas[i]} selected={counts[i]}
            options={pool.filter(player => player.position === i + 1)} onToggle={toggle} disabled={busy} />
        ))}
      </div>
      <aside>
        <div className="manual-counts">
          {["GK", "DEF", "MID", "FWD"].map((label, i) => (
            <div key={label}>{label} <b>{counts[i].length}/{quotas[i]}</b></div>
          ))}
        </div>
        <Button disabled={busy || ids.length !== 15} onClick={onContinue}>
          {busy ? "Loading…" : "Pick XI"} <ArrowRight />
        </Button>
        {error && <p role="alert">{error}</p>}
      </aside>
    </div>
  );
}

export function SavedSelections({ lineup, players }) {
  function row(id, label, index) {
    const player = players.get(String(id));
    return (
      <div key={id} className="saved-player">
        {index != null && <span>{index || "GK"}</span>}
        <Shirt player={player} /><b>{player.name}</b><small>{label ?? player.club}</small>
      </div>
    );
  }
  return (
    <>
      <section><h3>Captaincy</h3>{roles.map(([role, label]) => row(lineup[role], label))}</section>
      <section><h3>Bench order</h3>{lineup.bench.map((id, i) => row(id, null, i))}</section>
    </>
  );
}

export function ScoreChange({ before, after }) {
  if (!before) return <p>First lineup for this gameweek.</p>;
  return (
    <table className="score-change">
      <thead><tr><th>Points</th><th>Saved</th><th>Preview</th><th>Change</th></tr></thead>
      <tbody>
        {[["Lineup", "total"], ["Bench", "bench_total"]].map(([label, key]) => {
          const delta = before[key] == null || after[key] == null ? null : after[key] - before[key];
          return <tr key={key}>
            <th>{label}</th><td>{before[key] ?? "—"}</td><td><b>{after[key] ?? "—"}</b></td>
            <td data-delta={delta == null ? undefined : Math.sign(delta)}>{delta > 0 && "+"}{delta ?? "—"}</td>
          </tr>;
        })}
      </tbody>
    </table>
  );
}

export function Changes({ before, after, players }) {
  const name = id => players.get(String(id))?.name ?? "—";
  const incoming = after.starters.filter(id => !before.starters.includes(id));
  const outgoing = before.starters.filter(id => !after.starters.includes(id));
  return (
    <section className="week-changes">
      <h3>Your changes</h3>
      {incoming.length > 0 && <>
        <p>In <b>{incoming.map(name).join(", ")}</b></p>
        <p>Out <b>{outgoing.map(name).join(", ")}</b></p>
      </>}
      {before.bench.some((id, i) => after.bench[i] !== id) &&
        <p>Bench <b>{after.bench.slice(1).map(name).join(" · ")}</b></p>}
      {roles.map(([key, label]) => before[key] !== after[key] &&
        <p key={key}>{label}<b>{name(before[key])} <ArrowRight /> {name(after[key])}</b></p>)}
    </section>
  );
}

export function AutomaticChanges({ lineup, score, players }) {
  if (!score.settled) return null;
  const name = id => players.get(String(id)).name;
  const fallback = score.captain !== lineup.captain;
  if (!fallback && !score.substitutions.length) return null;
  return (
    <section className="auto-changes" aria-label="Automatic substitutions">
      <h3>Automatic changes</h3>
      {score.substitutions.map(({ in: incoming, out }) => (
        <p key={out}><b>{name(incoming)}</b> replaced {name(out)}.</p>
      ))}
      {fallback && <p>{score.captain
        ? <><b>{name(score.captain)}</b> took over as captain from {name(lineup.captain)}.</>
        : "Neither captain nor vice played. No points doubled."}</p>}
    </section>
  );
}
