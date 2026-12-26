import { useEffect, useState } from "react";
import { Minus, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { transferImpact } from "./plan.js";
import useSnapshot from "./useSnapshot.js";

export function useAllowance(season, revision, checkedAt) {
  const snapshot = useSnapshot("/api/squad/transfers/", [season, revision, checkedAt].join("/"));
  const { data, retry } = snapshot;
  useEffect(() => {
    if (!data?.deadline) return;
    const delay = Date.parse(data.deadline) - Date.parse(data.server_time);
    const timer = setTimeout(retry, Math.min(delay + 100, 2_147_483_647));
    return () => clearTimeout(timer);
  }, [data]);
  const stale = data && (season !== data.season || revision !== data.revision);
  return { data: stale ? null : data, retry, stale };
}

export function CalendarStatus({ calendar: { data, retry, stale } }) {
  if (stale) return <span role="alert">Saved squad changed. Reload the page.</span>;
  if (data === null) return (
    <span role="alert">Deadlines unavailable. <Button type="button" size="sm" variant="outline"
      onClick={retry}>Retry</Button></span>
  );
  return <span role="status">Checking FPL deadlines…</span>;
}

export function FreeCounter({ value, onChange, disabled, label = "Free transfers" }) {
  return (
    <div className="free-counter" role="group" aria-label={label}>
      {label}
      <div>
        <Button type="button" size="icon-lg" variant="ghost" disabled={disabled || value === 0}
          aria-label="Decrease free transfers" onClick={() => onChange(value == null ? 0 : value - 1)}>
          <Minus aria-hidden="true" />
        </Button>
        <output aria-label={label}>{value ?? <><span aria-hidden="true">—</span><span className="sr-only">Not set</span></>}</output>
        <Button type="button" size="icon-lg" variant="ghost" disabled={disabled || value === 5}
          aria-label="Increase free transfers" onClick={() => onChange((value ?? 0) + 1)}>
          <Plus aria-hidden="true" />
        </Button>
      </div>
    </div>
  );
}

export function allowanceFields({ upcoming, free_transfers }, override) {
  return { upcoming, free_transfers, ...(override != null && { override }) };
}

export function hitLabel(hit) {
  return hit == null ? "Unknown" : hit === 0 ? "0 pts" : "−" + hit + " pts";
}

export function useTransferTerms(calendar) {
  const { data } = calendar;
  // A review opened before a deadline stays on that week if it rolls over.
  const [selected, setSelected] = useState(() => data && {
    gameweek: data.upcoming ?? data.last, before: data.free_transfers,
  });
  const gameweek = selected?.gameweek ?? data?.upcoming ?? data?.last;
  const late = gameweek !== data?.upcoming;
  const before = selected ? selected.before : late ? null : data?.free_transfers;
  return {
    calendar, gameweek, late, before, setSelected,
    fields: data && { gameweek, ...allowanceFields(data, before) },
  };
}

export function TransferTerms({ terms, count, busy }) {
  const { calendar, gameweek, late, before, setSelected } = terms;
  if (!calendar.data) return <CalendarStatus calendar={calendar} />;
  const { upcoming, last, free_transfers } = calendar.data;
  const { after, hit } = transferImpact(before, count, gameweek);
  const latest = upcoming ?? last;
  return (
    <div className="transfer-terms">
      <label>Gameweek
        <select value={gameweek} disabled={busy} onChange={event => {
          const week = Number(event.target.value);
          setSelected({ gameweek: week, before: week === upcoming ? free_transfers : null });
        }}>
          {Array.from({ length: latest }, (_, i) =>
            <option key={i} value={latest - i}>GW{latest - i}</option>)}
        </select>
      </label>
      {gameweek === 1 ? <span>Unlimited transfers</span> : <>
        <FreeCounter value={before} label="Free before" disabled={busy}
          onChange={value => setSelected({ gameweek, before: value })} />
        <span>Free after<strong>{after ?? "Unknown"}</strong></span>
      </>}
      <span>Estimated hit<strong>{hitLabel(hit)}</strong></span>
      {(late || gameweek !== 1) && <small>
        {late ? "Late entry. Your current allowance stays unchanged. You can correct it in Edit squad."
          : "Use the FPL balance before these moves."}{" "}
        {before == null && !late && "Leave unset to keep tracking off."}
        {before != null && (late || free_transfers == null) &&
          <button type="button" className="text-primary underline" disabled={busy}
            onClick={() => setSelected({ gameweek, before: null })}>Clear balance</button>}
      </small>}
    </div>
  );
}
