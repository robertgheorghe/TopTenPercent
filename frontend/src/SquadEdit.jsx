import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { CalendarStatus, FreeCounter, allowanceFields, hitLabel } from "./TransferTerms.jsx";
import { amountError, toMillions, toTenths } from "./prices.js";
import { clubCounts } from "./scouting.js";
import { transferImpact } from "./plan.js";

export function SquadDialog({ title, children, onClose, busy }) {
  const ref = useRef(null);
  useLayoutEffect(() => {
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return (
    <dialog ref={ref} className="squad-dialog" aria-labelledby="dialog-title"
      onCancel={event => {
        event.preventDefault();
        if (!busy) onClose();
      }}>
      <h2 id="dialog-title">{title}</h2>
      {children}
    </dialog>
  );
}

export function AllowanceBar({ calendar, count, onEdit, onBalance, busy }) {
  const { data } = calendar;
  const [editing, setEditing] = useState(false);
  const [amount, setAmount] = useState(null);
  const [error, setError] = useState("");
  const { upcoming, free_transfers: free } = data ?? {};
  const { hit } = transferImpact(free, count, upcoming);
  return (
    <div className="allowance-bar">
      {!data ? <CalendarStatus calendar={calendar} /> : !upcoming ? <span>Season ended</span> :
        upcoming === 1 ? <span>GW1 · Unlimited transfers</span> : <>
        <b>GW{upcoming}</b>
        {editing ? <>
          <FreeCounter value={amount} onChange={setAmount} disabled={busy} />
          <Button size="sm" disabled={busy || amount == null} onClick={async () => {
            try {
              await onBalance(allowanceFields(data, amount));
              setEditing(false);
            } catch (failure) {
              setError(failure.detail || "Couldn’t save free transfers.");
            }
          }}>Save balance</Button>
          <Button size="sm" variant="ghost" disabled={busy} onClick={() => setEditing(false)}>Cancel</Button>
          <small>Enter your current FPL balance. Each deadline adds one, up to five.</small>
          {error && <span className="error" role="alert">{error}</span>}
        </> : <>
          <Button size="sm" variant="outline" disabled={busy} onClick={() => {
            setAmount(free);
            setError("");
            setEditing(true);
          }}>{free == null ? "Set free transfers" : "Free transfers · " + free}</Button>
          {!!count && <span>Estimated hit <b>{hitLabel(hit)}</b></span>}
        </>}
      </>}
      {!editing && <Button size="sm" variant="ghost" disabled={busy} onClick={onEdit}>Edit squad</Button>}
    </div>
  );
}

export default function SquadEdit({ squad, players, calendar, busy, onClose, onSave, onBalance, hasPlan }) {
  const [bank, setBank] = useState(toMillions(squad.bank));
  const [picks, setPicks] = useState(() => squad.picks.map(pick => ({
    id: pick.player_id, price: toMillions(pick.purchase_price),
  })));
  const [balanceEdit, setBalanceEdit] = useState(null);
  const upcoming = calendar.data?.upcoming;
  const override = balanceEdit?.week === upcoming ? balanceEdit?.amount : null;
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState("");
  const counts = clubCounts(picks.map(pick => players.get(String(pick.id))));
  const excess = [...counts.values()].some(count => count > 3);
  const changed = toTenths(bank.trim()) !== squad.bank || picks.some(({ id, price }, i) =>
    id !== squad.picks[i].player_id || toTenths(price.trim()) !== squad.picks[i].purchase_price);
  // Keep the large option lists stable while typing prices.
  const ids = picks.map(pick => pick.id).join(",");
  const options = useMemo(() => {
    const owned = new Set(ids.split(",").map(Number));
    const sorted = Array.from(players.values()).sort((a, b) => a.name.localeCompare(b.name));
    return Array.from(owned, id => sorted
      .filter(p => p.position === players.get(String(id)).position && (p.id === id || !owned.has(p.id)))
      .map(p => <option key={p.id} value={p.id}>{p.name} · {p.club} · {p.full_name}</option>));
  }, [ids, players]);

  function update(i, changes) {
    setPicks(picks.map((pick, index) => i === index ? { ...pick, ...changes } : pick));
    setConfirm(false);
    setError("");
  }

  async function save(event) {
    event.preventDefault();
    if (busy) return;
    if (amountError(bank, 0) || picks.some(pick => amountError(pick.price, 1))) {
      setError("Enter a non-negative bank and positive prices with up to one decimal place.");
      return;
    }
    try {
      const fields = override == null ? {} : allowanceFields(calendar.data, override);
      if (changed) {
        await onSave({
          ...fields, bank: toTenths(bank.trim()), confirm_existing_excess: confirm,
          picks: picks.map(({ id, price }) => ({ player_id: id, purchase_price: toTenths(price.trim()) })),
        });
      } else if (override != null) await onBalance(fields);
      onClose();
    } catch (failure) {
      setError(failure.detail || "Couldn’t confirm the save. Reload to check your squad.");
    }
  }

  return (
    <SquadDialog title="Edit squad" busy={busy} onClose={onClose}>
      <p>Copy your current FPL squad. This keeps transfer history and locked lineups unchanged.</p>
      <form onSubmit={save} noValidate>
        <div className="edit-balances">
          <label>Bank (£m)<Input inputMode="decimal" value={bank} disabled={busy}
            aria-invalid={!!amountError(bank, 0)} onChange={event => setBank(event.target.value)} /></label>
          {!calendar.data ? <CalendarStatus calendar={calendar} /> : upcoming > 1 &&
            <FreeCounter label={"Free transfers · GW" + upcoming} disabled={busy}
              value={override ?? calendar.data.free_transfers}
              onChange={amount => setBalanceEdit({ week: upcoming, amount })} />}
        </div>
        <div className="edit-picks">
          <div><span>Pos</span><span>Player</span><span>Paid (£m)</span></div>
          {picks.map(({ id, price }, i) => {
            const player = players.get(String(id));
            const pos = ["", "GK", "DEF", "MID", "FWD"][player.position];
            return (
              <div key={i}>
                <small>{pos}</small>
                <select value={id} disabled={busy} aria-label={pos + " slot " + (i + 1)}
                  onChange={event => update(i, { id: Number(event.target.value), price: "" })}>
                  {options[i]}
                </select>
                <Input aria-label={"Purchase price for " + player.full_name} inputMode="decimal"
                  value={price} disabled={busy} aria-invalid={!!amountError(price, 1)}
                  onChange={event => update(i, { price: event.target.value })} />
              </div>
            );
          })}
        </div>
        {changed && excess && <label><input type="checkbox" checked={confirm} disabled={busy}
          onChange={event => setConfirm(event.target.checked)} /> My FPL squad has more than three at one club.</label>}
        {hasPlan && changed && <p>Saving these changes clears your transfer plan.</p>}
        {error && <p role="alert" className="error">{error}</p>}
        <div className="squad-price-actions">
          <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={busy || (changed ? excess && !confirm : override == null)
            || (balanceEdit != null && !calendar.data)}>Save squad</Button>
        </div>
      </form>
    </SquadDialog>
  );
}
