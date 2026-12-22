import { useEffect, useLayoutEffect, useRef, useState } from "react";
import SquadPicker from "./SquadPicker.jsx";
import { toMillions, toTenths } from "./prices.js";

const groups = [
  { position: 1, label: "Goalkeepers", slot: "Goalkeeper", count: 2 },
  { position: 2, label: "Defenders", slot: "Defender", count: 5 },
  { position: 3, label: "Midfielders", slot: "Midfielder", count: 5 },
  { position: 4, label: "Forwards", slot: "Forward", count: 3 },
];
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

function SquadForm({ catalog, squad }) {
  const [draft, setDraft] = useState(() => draftFrom(squad));
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [active, setActive] = useState(null);
  const [bankEdit, setBankEdit] = useState(null);
  const [bankError, setBankError] = useState("");
  const [marketPrices, setMarketPrices] = useState(catalog.market_prices);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState("");
  const bankButton = useRef(null);
  const bankInput = useRef(null);
  const restoreBankFocus = useRef(false);
  const editingBank = bankEdit !== null;
  const playersById = new Map(catalog.players.map(player => [String(player.id), player]));
  const chosen = new Set(draft.picks.filter(pick => pick.player).map(pick => pick.player));
  const activePick = active === null ? null : draft.picks[active];
  const currentPlayer = activePick && playersById.get(activePick.player);
  const remainingClubs = new Map();
  if (currentPlayer) {
    draft.picks.forEach((pick, index) => {
      const club = playersById.get(pick.player)?.club;
      if (index !== active && club) {
        remainingClubs.set(club, (remainingClubs.get(club) ?? 0) + 1);
      }
    });
  }
  const nextOpen = draft.picks.findIndex(pick => !pick.player);
  const season = `${catalog.season}/${String(catalog.season + 1).slice(-2)}`;
  const captured = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium", timeZone: "UTC",
  }).format(new Date(catalog.captured_at));
  const checkedAt = marketPrices.checked_at;
  const checkedLabel = checkedAt && new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium", timeStyle: "short",
  }).format(new Date(checkedAt));

  useLayoutEffect(() => {
    if (editingBank) {
      bankInput.current?.focus();
    } else if (restoreBankFocus.current) {
      bankButton.current?.focus();
      restoreBankFocus.current = false;
    }
  }, [editingBank]);

  function update(nextDraft) {
    setDraft(nextDraft);
    setNotice("");
    setError("");
  }

  function updatePick(index, changes, bankAfter) {
    update({
      bank: bankAfter == null ? draft.bank : toMillions(bankAfter),
      picks: draft.picks.map((pick, i) => i === index ? { ...pick, ...changes } : pick),
    });
    if (bankAfter != null) setNotice("Replacement and bank updated in your draft.");
  }

  function closeBankEditor() {
    restoreBankFocus.current = true;
    setBankEdit(null);
    setBankError("");
  }

  function applyBank(event) {
    event.preventDefault();
    const invalid = amountError(bankEdit, 0);
    if (invalid) {
      setBankError(invalid);
      bankInput.current?.focus();
      return;
    }
    update({ ...draft, bank: toMillions(toTenths(bankEdit.trim())) });
    closeBankEditor();
    setNotice("Bank updated in your draft.");
  }

  async function refreshPrices() {
    setRefreshing(true);
    setRefreshError("");
    try {
      const response = await fetch("/api/squad/prices/", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ season: catalog.season }),
        signal: AbortSignal.timeout(75000),
      });
      const data = await response.json();
      if (response.ok) setMarketPrices(data);
      else setRefreshError(data.detail || "Couldn’t refresh prices and stats. Try again.");
    } catch {
      setRefreshError("Couldn’t refresh prices and stats. Try again.");
    } finally {
      setRefreshing(false);
    }
  }

  async function save(event) {
    event.preventDefault();
    if (saving || active !== null) return;
    setNotice("");
    setError("");
    if (nextOpen !== -1) {
      setError(`Fill ${slots.length - chosen.size} more ${slots.length - chosen.size === 1 ? "slot" : "slots"} to save.`);
      document.getElementById(`squad-slot-${nextOpen}`)?.focus();
      return;
    }
    if (amountError(draft.bank, 0)) {
      bankButton.current?.focus();
      setError("Set the cash in the bank before saving.");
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

  function closePicker() {
    setActive(null);
    document.getElementById(`squad-slot-${active}`)?.focus({ preventScroll: true });
  }

  return (
    <>
      <div className="squad-summary">
        <div>
          <p className="catalog-date">{season} / Official FPL catalog, {captured}</p>
          <div className="squad-price-refresh">
            <button type="button" onClick={refreshPrices} disabled={refreshing}>
              {refreshing ? "Refreshing prices and stats…" : "Refresh prices & stats"}
            </button>
            <p className="catalog-date" role="status">
              {checkedAt ? <>FPL data last checked <time dateTime={checkedAt}>{checkedLabel}</time></>
                : "Prices haven’t been checked yet"}
            </p>
          </div>
          {marketPrices.provisional && <p className="catalog-date">Season stats may include provisional points.</p>}
          {refreshError && <p className="error" role="alert">{refreshError}</p>}
        </div>
        <div className="squad-progress">
          <strong>{chosen.size} / {slots.length}</strong>
          <span>Players picked</span>
          <progress max={slots.length} value={chosen.size} aria-label="Players picked" />
        </div>
      </div>
      <div className="squad-workspace">
        {active !== null && (
          <div className="squad-picker-home">
            <SquadPicker
              key={active}
              season={catalog.season}
              slot={slots[active]}
              current={currentPlayer ? { player: currentPlayer, price: activePick.price } : null}
              bank={draft.bank === "" ? null : toTenths(draft.bank)}
              players={catalog.players.filter(player =>
                player.position === slots[active].position &&
                !chosen.has(String(player.id)) &&
                (remainingClubs.get(player.club) ?? 0) < 3,
              )}
              marketData={marketPrices}
              amountError={amountError}
              onConfirm={(pick, bankAfter) => updatePick(active, pick, bankAfter)}
              onClose={closePicker}
            />
          </div>
        )}
        <section className="squad-board" aria-labelledby="squad-pitch-title">
          <header><h3 id="squad-pitch-title">Squad pitch</h3><span>Prices paid in £m</span></header>
          <div className="squad-pitch">
            <div className="squad-markings" aria-hidden="true"><i /><b /></div>
            {groups.map(({ position, label, count }) => (
              <section className="squad-position" key={position}>
                <h4>{label}</h4>
                <div className="squad-slots" style={{ "--squad-columns": count }}>
                  {slots.map((slot, index) => {
                    if (slot.position !== position) return null;
                    const pick = draft.picks[index];
                    const player = playersById.get(pick.player);
                    const name = player?.name || (pick.player ? `Player ${pick.player}` : "Add player");
                    const detail = pick.player ? `£${pick.price}m` : "Open slot";
                    return (
                      <button
                        key={slot.name}
                        id={`squad-slot-${index}`}
                        type="button"
                        className={pick.player ? "squad-slot" : "squad-slot squad-slot-empty"}
                        aria-label={`${slot.name}, ${name}, ${detail}`}
                        aria-expanded={index === active}
                        aria-controls={index === active ? "squad-picker" : undefined}
                        disabled={saving || editingBank}
                        onClick={() => setActive(index)}
                      >
                        <span className="squad-club" aria-hidden="true">{player?.club || "+"}</span>
                        <strong title={name}>{name}</strong>
                        <small>{detail}</small>
                      </button>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        </section>
      </div>
      <form className="squad-actions" onSubmit={editingBank ? applyBank : save} noValidate>
        <div className={editingBank ? "squad-bank squad-bank-edit" : "squad-bank"}>
          {editingBank ? (
            <>
              <label htmlFor="squad-bank">Cash in the bank (£m)</label>
              <div className="squad-bank-controls">
                <input
                  id="squad-bank"
                  ref={bankInput}
                  type="text"
                  inputMode="decimal"
                  autoComplete="off"
                  placeholder="0.0"
                  value={bankEdit}
                  aria-invalid={Boolean(bankError)}
                  aria-describedby={bankError ? "squad-bank-error" : undefined}
                  onChange={event => { setBankEdit(event.target.value); setBankError(""); }}
                  required
                />
                <button className="squad-primary" type="submit">Apply</button>
                <button type="button" onClick={closeBankEditor}>Cancel</button>
              </div>
              {bankError && <p id="squad-bank-error" className="error" role="alert">{bankError}</p>}
            </>
          ) : (
            <>
              <div className="squad-bank-balance">
                <span>Cash in the bank</span>
                <strong>{draft.bank ? `£${draft.bank}m` : "Not set"}</strong>
              </div>
              <button
                ref={bankButton}
                type="button"
                disabled={saving || active !== null}
                onClick={() => { setBankEdit(draft.bank); setError(""); setNotice(""); }}
              >{draft.bank ? "Edit bank" : "Set bank"}</button>
            </>
          )}
        </div>
        {!editingBank && (
          <button className="squad-primary" type="submit" disabled={saving || active !== null}>
            {saving ? "Saving squad…" : "Save squad"}
          </button>
        )}
        <p className="squad-notice" role="status" hidden={editingBank}>{notice}</p>
        {error && <p className="error" role="alert">{error}</p>}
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
