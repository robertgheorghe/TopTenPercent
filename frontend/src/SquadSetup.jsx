import { useEffect, useState } from "react";
import { toMillions, toTenths } from "./prices.js";

const groups = [
  { position: 1, label: "Goalkeepers", slot: "Goalkeeper", count: 2 },
  { position: 2, label: "Defenders", slot: "Defender", count: 5 },
  { position: 3, label: "Midfielders", slot: "Midfielder", count: 5 },
  { position: 4, label: "Forwards", slot: "Forward", count: 3 },
];
const columns = [groups.slice(0, 2), groups.slice(2)];
const slots = groups.flatMap(({ position, slot, count }) =>
  Array.from({ length: count }, (_, index) => ({ position, name: `${slot} ${index + 1}` })),
);
const maxAmount = 2_147_483_647;

function draftFrom(squad) {
  return {
    bank: squad ? toMillions(squad.bank) : "",
    picks: slots.map((_, index) => {
      const pick = squad?.picks[index];
      return pick
        ? { player: String(pick.player_id), price: toMillions(pick.purchase_price) }
        : { player: "", price: "" };
    }),
  };
}

function amountError(value, minimum) {
  const amount = toTenths(value.trim());
  if (Number.isInteger(amount) && amount >= minimum && amount <= maxAmount) return "";
  return minimum === 0
    ? "Enter zero or a positive amount with up to one decimal place."
    : "Enter a positive amount with up to one decimal place.";
}

function PriceInput({ id, label, value, minimum, onChange }) {
  const [touched, setTouched] = useState(false);
  const error = touched ? amountError(value, minimum) : "";
  return (
    <div className="squad-amount">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        type="text"
        inputMode="decimal"
        autoComplete="off"
        placeholder={minimum === 0 ? "0.0" : "5.0"}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onBlur={() => setTouched(true)}
        aria-invalid={Boolean(error)}
        aria-describedby={error ? `${id}-error` : "squad-price-guide"}
        required
      />
      {error && <p id={`${id}-error`} className="error">{error}</p>}
    </div>
  );
}

function SquadForm({ catalog, squad }) {
  const [draft, setDraft] = useState(() => draftFrom(squad));
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState(squad ? "Saved squad loaded." : "");
  const [error, setError] = useState("");
  const chosen = new Set(draft.picks.map((pick) => pick.player));
  const season = `${catalog.season}/${String(catalog.season + 1).slice(-2)}`;
  const captured = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium", timeZone: "UTC",
  }).format(new Date(catalog.captured_at));

  function update(nextDraft) {
    setDraft(nextDraft);
    setNotice("");
    setError("");
  }

  function updatePick(index, changes) {
    update({ ...draft, picks: draft.picks.map((pick, i) => i === index ? { ...pick, ...changes } : pick) });
  }

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    setNotice("");
    setError("");
    const invalid = draft.picks.findIndex((pick) => amountError(pick.price, 1));
    const invalidId = invalid >= 0 ? `squad-price-${invalid}`
      : amountError(draft.bank, 0) ? "squad-bank" : "";
    if (invalidId) {
      event.currentTarget.ownerDocument.getElementById(invalidId).focus();
      setError("Check the amounts before saving.");
      return;
    }

    setSaving(true);
    try {
      const response = await fetch("/api/squad/", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          season: catalog.season,
          bank: toTenths(draft.bank.trim()),
          picks: draft.picks.map(({ player, price }) => ({
            player_id: Number(player), purchase_price: toTenths(price.trim()),
          })),
        }),
        signal: AbortSignal.timeout(10000),
      });
      const data = await response.json();
      if (!response.ok) {
        setError(data.detail || "Couldn’t save the squad. Try again.");
        return;
      }
      setDraft(draftFrom(data));
      setNotice("Squad saved.");
    } catch {
      setError("Couldn’t confirm the save. Try again.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <p className="catalog-date">{season} · Official FPL catalog, {captured}</p>
      <p id="squad-price-guide">All fields required. Use £m, with up to one decimal.</p>
      <form onSubmit={save}>
        <fieldset className="squad-fields" disabled={saving} aria-label="Squad picks and bank">
          <div className="squad-grid">
            {columns.map((column) => (
              <div className="squad-column" key={column[0].position}>
                {column.map(({ position, label }) => (
                  <fieldset className="squad-group" key={position}>
                    <legend>
                      <span>{label}</span>
                      <span className="squad-price-heading" aria-hidden="true">Paid (£m)</span>
                    </legend>
                    {slots.map((slot, index) => {
                      if (slot.position !== position) return null;
                      const pick = draft.picks[index];
                      const playerId = `squad-player-${index}`;
                      return (
                        <div className="squad-row" key={slot.name}>
                          <label className="visually-hidden" htmlFor={playerId}>{slot.name}</label>
                          <select
                            id={playerId}
                            required
                            value={pick.player}
                            onChange={(event) => updatePick(index, { player: event.target.value, price: "" })}
                          >
                            <option value="">{slot.name}</option>
                            {catalog.players.filter((player) => player.position === position).map((player) => {
                              const id = String(player.id);
                              return (
                                <option key={id} value={id} title={player.full_name}
                                  disabled={id !== pick.player && chosen.has(id)}>
                                  {player.name} · {player.club}
                                </option>
                              );
                            })}
                          </select>
                          <PriceInput
                            key={pick.player}
                            id={`squad-price-${index}`}
                            label={`Purchase price for ${slot.name.toLowerCase()}`}
                            minimum={1}
                            value={pick.price}
                            onChange={(price) => updatePick(index, { price })}
                          />
                        </div>
                      );
                    })}
                  </fieldset>
                ))}
              </div>
            ))}
          </div>
          <div className="squad-actions">
            <div className="squad-bank">
              <PriceInput id="squad-bank" label="Cash in the bank" minimum={0} value={draft.bank}
                onChange={(bank) => update({ ...draft, bank })} />
            </div>
            <button type="submit" disabled={saving}>{saving ? "Saving squad…" : "Save squad"}</button>
            <p className="squad-notice" role="status">{notice}</p>
            {error && <p className="error" role="alert">{error}</p>}
          </div>
        </fieldset>
      </form>
    </>
  );
}

export default function SquadSetup() {
  const [result, setResult] = useState(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      try {
        const response = await fetch("/api/squad/", {
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(10000)]),
        });
        if (!response.ok) throw new Error("Squad load failed");
        setResult(await response.json());
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    load();
    return () => controller.abort();
  }, [attempt]);

  return (
    <section className="calculator squad-setup" aria-labelledby="squad-heading">
      <h2 id="squad-heading">Your squad</h2>
      {failed ? (
        <>
          <p className="error" role="alert">Couldn’t load the squad.</p>
          <button type="button" onClick={() => { setFailed(false); setAttempt(attempt + 1); }}>
            Retry loading squad
          </button>
        </>
      ) : !result ? (
        <p role="status">Loading squad…</p>
      ) : result.catalog ? (
        <SquadForm catalog={result.catalog} squad={result.squad} />
      ) : (
        <p>Import an official player catalog using the README setup command, then reload this page.</p>
      )}
    </section>
  );
}
