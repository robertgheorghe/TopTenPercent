import { useEffect, useLayoutEffect, useRef, useState } from "react";
import SquadPicker from "./SquadPicker.jsx";
import { amountError, priceLabel, toMillions, toTenths, valuation } from "./prices.js";
import { clubCounts, currentPlayers } from "./scouting.js";
import { requestJSON } from "./api.js";
import SquadDetails from "./SquadDetails.jsx";

const groups = [
  { position: 1, label: "Goalkeepers", slot: "Goalkeeper", count: 2 },
  { position: 2, label: "Defenders", slot: "Defender", count: 5 },
  { position: 3, label: "Midfielders", slot: "Midfielder", count: 5 },
  { position: 4, label: "Forwards", slot: "Forward", count: 3 },
];
const slots = groups.flatMap(({ position, slot, count }) =>
  Array.from({ length: count }, (_, index) => ({ position, name: `${slot} ${index + 1}` })),
);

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

function SquadForm({ catalog, squad }) {
  const [draft, setDraft] = useState(() => draftFrom(squad));
  const [saved, setSaved] = useState(squad);
  const [dirty, setDirty] = useState(false);
  const [discarding, setDiscarding] = useState(false);
  const [logMode, setLogMode] = useState(false);
  const [confirmExcess, setConfirmExcess] = useState(false);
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
  const players = currentPlayers(catalog.players, marketPrices.teams);
  const playersById = new Map(players.map(player => [String(player.id), player]));
  const chosen = new Set(draft.picks.filter(pick => pick.player).map(pick => pick.player));
  const activePick = active === null ? null : draft.picks[active];
  const currentPlayer = activePick && playersById.get(activePick.player);
  const owned = draft.picks.map(pick => playersById.get(pick.player)).filter(Boolean);
  const counts = clubCounts(owned);
  const excess = [...new Set(owned.filter(player => counts.get(player.clubId) > 3).map(player => player.club))];
  const bank = draft.bank === "" ? null : toTenths(draft.bank);
  const { sales, total, combined } = valuation(draft.picks, marketPrices.prices, bank);
  const canLog = Boolean(saved && !dirty);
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
    setDirty(true);
    setDiscarding(false);
    setConfirmExcess(false);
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
      const data = await requestJSON("/api/squad/prices/", {
        method: "POST", body: { season: catalog.season }, timeout: 75000,
      });
      setMarketPrices(data);
      setConfirmExcess(false);
      if (dirty) setNotice("FPL updated. Review your draft prices and bank before saving.");
    } catch (failure) {
      setRefreshError((failure.detail || "Couldn’t refresh prices and stats. Try again.") +
        (checkedAt ? " Showing the previous check." : " No data has been saved."));
    } finally {
      setRefreshing(false);
    }
  }

  async function persist(move) {
    setSaving(true);
    setNotice("");
    setError("");
    try {
      const data = await requestJSON(move ? "/api/squad/transfers/" : "/api/squad/", {
        method: move ? "POST" : "PUT",
        body: {
          season: catalog.season, revision: saved?.revision ?? 0, checked_at: checkedAt,
          ...(move || {
            bank, confirm_existing_excess: confirmExcess,
            picks: draft.picks.map(({ player, price }) => ({
              player_id: Number(player), purchase_price: toTenths(price),
            })),
          }),
        },
      });
      setSaved(data);
      setDraft(draftFrom(data));
      setDirty(false);
      setConfirmExcess(false);
      setNotice(move ? "Transfer recorded. Squad and bank saved." : "Squad saved.");
    } finally {
      setSaving(false);
    }
  }

  async function save(event) {
    event.preventDefault();
    if (saving || refreshing || active !== null || logMode) return;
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

    if (excess.length && !confirmExcess) {
      setError("Check the club limit warning before saving.");
      return;
    }
    try {
      await persist();
    } catch (failure) {
      setError(failure.detail || "Couldn’t confirm the save. Reload to check the saved squad.");
    }
  }

  function closePicker() {
    setActive(null);
    setLogMode(false);
    document.getElementById(`squad-slot-${active}`)?.focus({ preventScroll: true });
  }

  return (
    <>
      <div className="squad-summary">
        <div>
          <p className="catalog-date">{season} / Official FPL catalog, {captured}</p>
          <div className="squad-price-refresh">
            <button type="button" onClick={refreshPrices} disabled={refreshing || saving}>
              {refreshing ? "Refreshing prices and stats…" : "Refresh prices & stats"}
            </button>
            <p className="catalog-date" role="status">
              {checkedAt ? <>FPL data last checked <time dateTime={checkedAt}>{checkedLabel}</time></>
                : "Prices haven’t been checked yet"}
            </p>
          </div>
          {!marketPrices.verified && <p className="catalog-date">
            Using catalog clubs. Refresh to verify clubs, results and fixtures.
          </p>}
          {marketPrices.provisional && <p className="catalog-date">Season stats may include provisional points.</p>}
          {refreshError && <p className="error" role="alert">{refreshError}</p>}
        </div>
        {nextOpen === -1 ? (
          <dl className="squad-totals">
            <div><dt>Squad sale</dt><dd>{priceLabel(total)}</dd></div>
            <div><dt>Bank</dt><dd>{bank == null ? "Not set" : priceLabel(bank)}</dd></div>
            <div><dt>Combined</dt><dd>{priceLabel(combined)}</dd></div>
          </dl>
        ) : <div className="squad-progress">
          <strong>{chosen.size} / {slots.length}</strong>
          <span>Players picked</span>
          <progress max={slots.length} value={chosen.size} aria-label="Players picked" />
        </div>}
      </div>
      {excess.length > 0 && <div className="squad-warning">
        <p role="status">More than three players at {excess.join(", ")}. Your next transfer must fix this.</p>
        {dirty && <label><input type="checkbox" checked={confirmExcess}
          onChange={event => setConfirmExcess(event.target.checked)} />
          This is my existing FPL squad, including the extra player.
        </label>}
      </div>}
      <div className="squad-tools">
        <strong role="status">{dirty ? "Unsaved draft" : saved ? "Saved squad" : "Set up your squad"}</strong>
        {saved && active === null && <button type="button" disabled={!canLog || saving || editingBank}
          onClick={() => setLogMode(!logMode)}>{logMode ? "Cancel transfer" : "Log completed transfer"}</button>}
        {logMode && active === null && <span role="status">Select the player you sold on the pitch.</span>}
        {dirty && saved && active === null && !editingBank && !saving && (
          discarding ? <>
            <span>Discard all unsaved picks and bank changes?</span>
            <button type="button" onClick={() => {
              setDraft(draftFrom(saved));
              setDirty(false);
              setDiscarding(false);
              setConfirmExcess(false);
              setError("");
              setNotice("Returned to your saved squad.");
            }}>Discard changes</button>
            <button type="button" onClick={() => setDiscarding(false)}>Keep draft</button>
          </> : <button type="button" onClick={() => setDiscarding(true)}>Discard draft</button>
        )}
        {dirty && saved && <span>Log moves from your saved squad. Saving a draft won’t create a history entry.</span>}
      </div>
      <div className="squad-workspace">
        {active !== null && (
          <div className="squad-picker-home">
            <SquadPicker
              key={active}
              season={catalog.season}
              slot={slots[active]}
              current={currentPlayer ? { player: currentPlayer, price: activePick.price } : null}
              bank={bank}
              players={players}
              owned={owned}
              marketData={marketPrices}
              saving={saving}
              refreshing={refreshing}
              logMode={logMode}
              onLog={canLog ? persist : null}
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
                        aria-label={`${slot.name}, ${player ? player.full_name + ", " + player.club : name}, ${detail}`}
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
                disabled={saving || active !== null || logMode}
                onClick={() => { setBankEdit(draft.bank); setError(""); setNotice(""); }}
              >{draft.bank ? "Edit bank" : "Set bank"}</button>
            </>
          )}
        </div>
        {!editingBank && (
          <button className="squad-primary" type="submit" disabled={saving || refreshing || active !== null || logMode || (!dirty && Boolean(saved))}>
            {saving ? "Saving squad…" : "Save squad"}
          </button>
        )}
        <p className="squad-notice" role="status" hidden={editingBank}>{notice}</p>
        {error && <p className="error" role="alert">{error}</p>}
      </form>
      {chosen.size > 0 && <SquadDetails players={playersById} picks={draft.picks}
        sales={sales} market={marketPrices.prices} history={saved?.history ?? []} />}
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
        const data = await requestJSON("/api/squad/", { signal: controller.signal });
        if (!controller.signal.aborted) setResult(data);
      } catch {
        if (!controller.signal.aborted) setFailed(true);
      }
    }
    load();
    return () => controller.abort();
  }, [attempt]);

  return (
    <section className="squad-setup" aria-labelledby="squad-heading">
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
