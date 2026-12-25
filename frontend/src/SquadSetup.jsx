import { Activity, useEffect, useLayoutEffect, useRef, useState } from "react";
import SquadPicker, { mobilePicker } from "./SquadPicker.jsx";
import { amountError, toMillions, toTenths, valuation } from "./prices.js";
import { clubCounts, currentPlayers, transferPreview } from "./scouting.js";
import { requestJSON } from "./api.js";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { correctPick } from "./values.js";
import SquadDetails from "./SquadDetails.jsx";
import { playerValues, squadValue } from "./values.js";

import WorkspaceHeader from "./WorkspaceHeader.jsx";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import Pitch, { slots } from "./Pitch.jsx";
import { ShirtDefinitions } from "./Shirt.jsx";
import PlayerDetails from "./PlayerDetails.jsx";
import CurrentLineup, { LineupReminder } from "./CurrentLineup.jsx";

const workspaceTabKey = "toptenpercent.workspaceTab";
const workspaceTabs = ["current-squad", "transfers", "values", "history"];

function loadWorkspaceTab() {
  try {
    const tab = window.sessionStorage.getItem(workspaceTabKey);
    if (workspaceTabs.includes(tab)) return tab;
  } catch {
    // Navigation still works when the browser blocks storage.
  }
  return "transfers";
}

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
  const [priceEditorKey, setPriceEditorKey] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [preview, setPreview] = useState(null);
  const [discarding, setDiscarding] = useState(false);
  const [confirmExcess, setConfirmExcess] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [checkLineup, setCheckLineup] = useState(false);
  const [error, setError] = useState("");
  const [active, setActive] = useState(null);
  const [tab, setTab] = useState(loadWorkspaceTab);
  const [detailId, setDetailId] = useState(null);
  const [bankEdit, setBankEdit] = useState(null);
  const [bankError, setBankError] = useState("");
  const [marketPrices, setMarketPrices] = useState(catalog.market_prices);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState("");
  const bankButton = useRef(null);
  const bankInput = useRef(null);
  const restoreBankFocus = useRef(false);
  const editingBank = bankEdit !== null;
  const players = currentPlayers(marketPrices.players ?? catalog.players, marketPrices.teams);
  const playersById = new Map(players.map((player) => [String(player.id), player]));
  const chosen = new Set(draft.picks.filter((pick) => pick.player).map((pick) => pick.player));
  const activePick = active === null ? null : draft.picks[active];
  const currentPlayer = activePick && playersById.get(activePick.player);
  const detailPlayer = playersById.get(String(detailId));
  const detailSlot = draft.picks.findIndex((pick) => pick.player === String(detailId));
  const owned = draft.picks.map((pick) => playersById.get(pick.player)).filter(Boolean);
  const counts = clubCounts(owned);
  const excess = [
    ...new Set(owned.filter((player) => counts.get(player.clubId) > 3).map((player) => player.club)),
  ];
  const bank = draft.bank === "" ? null : toTenths(draft.bank);
  const { sales } = valuation(draft.picks, marketPrices.prices, bank);
  const transfer = preview && transferPreview(draft.picks, active, bank, preview);
  const pitchPicks = transfer?.picks ?? draft.picks;
  const pitchSales = transfer
    ? valuation(transfer.picks, marketPrices.prices, transfer.bank).sales
    : sales;
  const pitchRows = playerValues(pitchPicks, marketPrices.prices, pitchSales);
  const nextOpen = draft.picks.findIndex((pick) => !pick.player);
  const season = `${catalog.season}/${String(catalog.season + 1).slice(-2)}`;
  const captured = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(catalog.captured_at));
  const checkedAt = marketPrices.checked_at;
  const checkedLabel =
    checkedAt &&
    new Intl.DateTimeFormat("en-GB", {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(new Date(checkedAt));

  useEffect(() => {
    try {
      window.sessionStorage.setItem(workspaceTabKey, tab);
    } catch {
      // The active tab still works for the current page.
    }
  }, [tab]);

  useLayoutEffect(() => {
    if (editingBank) {
      bankInput.current?.focus();
    } else if (restoreBankFocus.current) {
      bankButton.current?.focus();
      restoreBankFocus.current = false;
    }
  }, [editingBank]);

  function update(nextDraft) {
    setPreview(null);
    setDraft(nextDraft);
    setDirty(true);
    setDiscarding(false);
    setConfirmExcess(false);
    setNotice("");
    setError("");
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
    setNotice("Bank updated. Save squad to keep the change.");
  }

  async function refreshPrices() {
    setRefreshing(true);
    setRefreshError("");
    try {
      const data = await requestJSON("/api/squad/prices/", {
        method: "POST",
        body: { season: catalog.season },
        timeout: 75000,
      });
      setMarketPrices(data);
      setConfirmExcess(false);
      if (dirty) setNotice("FPL updated. Review your purchase prices and bank before saving.");
    } catch (failure) {
      setRefreshError(
        (failure.detail || "Couldn’t refresh prices and stats. Try again.") +
          (checkedAt ? " Showing the previous check." : " No data has been saved."),
      );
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
          season: catalog.season,
          revision: saved?.revision ?? 0,
          checked_at: checkedAt,
          ...(move || {
            bank,
            confirm_existing_excess: confirmExcess,
            picks: draft.picks.map(({ player, price }) => ({
              player_id: Number(player),
              purchase_price: toTenths(price),
            })),
          }),
        },
      });
      setPreview(null);
      setSaved(data);
      setCheckLineup(Boolean(move));
      setDraft(draftFrom(data));
      setDirty(false);
      setConfirmExcess(false);
      setNotice(move ? "Transfer confirmed. Squad, bank and history updated." : "Squad saved.");
    } finally {
      setSaving(false);
    }
  }

  async function save(event) {
    event.preventDefault();
    if (saving || refreshing || active !== null || preview) return;
    setNotice("");
    setError("");
    if (nextOpen !== -1) {
      setError(
        `Fill ${slots.length - chosen.size} more ${slots.length - chosen.size === 1 ? "slot" : "slots"} to save.`,
      );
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
    setPriceEditorKey(0);
    setPreview(null);
    setActive(null);
    if (priceEditorKey > 0) {
      setTab("values");
      requestAnimationFrame(() => document.getElementById(`purchase-price-${active}`)?.focus());
    } else {
      requestAnimationFrame(() =>
        document.getElementById(`squad-slot-${active}`)?.focus({ preventScroll: true }),
      );
    }
  }

  function selectSlot(index, keyboard) {
    if (active !== index) {
      setPriceEditorKey(0);
      setPreview(null);
      setActive(index);
    } else if (keyboard) document.getElementById("squad-search")?.focus();
  }

  function openTransfersFor(index) {
    setTab("transfers");
    selectSlot(index, false);
    if (!window.matchMedia(mobilePicker).matches) {
      requestAnimationFrame(() => document.getElementById("squad-search")?.focus({ preventScroll: true }));
    }
  }

  function navigate(nextTab) {
    if (nextTab === tab) return;
    if (nextTab === "current-squad") setCheckLineup(false);
    if (tab === "transfers" && !priceEditorKey && !editingBank && !saving) {
      setPreview(null);
      setActive(null);
    }
    setTab(nextTab);
  }

  return (
    <Tabs value={tab} onValueChange={navigate}>
      <ShirtDefinitions />
      <WorkspaceHeader
        season={season}
        checkedAt={checkedAt}
        checkedLabel={checkedLabel}
        refreshing={refreshing}
        saving={saving || Boolean(preview)}
        refreshPrices={refreshPrices}
        openCurrentSquad={() => navigate("current-squad")}
      />
      <main className="wrap">
        {!marketPrices.verified && (
          <p className="data-note">Using catalog clubs. Refresh to verify clubs, results and fixtures.</p>
        )}
        {marketPrices.provisional && <p className="data-note">Season stats may include provisional points.</p>}
        {refreshError && (
          <p className="error" role="alert">
            {refreshError}
          </p>
        )}
        <TabsContent value="current-squad" keepMounted>
          <Activity mode={tab === "current-squad" ? "visible" : "hidden"}>
            <CurrentLineup
              key={saved?.revision}
              season={catalog.season}
              revision={saved?.revision}
              players={playersById}
              onPlayer={setDetailId}
              onTransfers={() => navigate("transfers")}
              dirty={dirty}
            />
          </Activity>
          {detailPlayer && (
            <PlayerDetails
              player={detailPlayer}
              season={catalog.season}
              market={marketPrices}
              onClose={() => setDetailId(null)}
              action={detailSlot < 0 ? undefined : "Find replacement"}
              onAction={() => openTransfersFor(detailSlot)}
            />
          )}
        </TabsContent>
        <TabsContent value="transfers" keepMounted>
          {checkLineup && !dirty && (
            <LineupReminder
              key={saved.revision}
              season={catalog.season}
              revision={saved.revision}
              onReview={() => navigate("current-squad")}
            />
          )}
          {excess.length > 0 && (
            <div className="squad-warning">
              <p role="status">
                More than three players at {excess.join(", ")}. Your next transfer must fix this.
              </p>
              {dirty && (
                <label>
                  <input
                    type="checkbox"
                    checked={confirmExcess}
                    onChange={(event) => setConfirmExcess(event.target.checked)}
                  />
                  This is my existing FPL squad, including the extra player.
                </label>
              )}
            </div>
          )}
          <div className="workspace">
            {!saved && active === null && (
              <section className="setup-guide">
                <h1>Set up your squad</h1>
                <p role="status">
                  {chosen.size} of {slots.length} players selected
                </p>
                <progress max={slots.length} value={chosen.size} aria-label="Players selected" />
                {nextOpen !== -1 ? (
                  <>
                    <p>Choose a player for each position and enter their purchase price from FPL.</p>
                    <Button disabled={editingBank || saving} onClick={() => selectSlot(nextOpen, true)}>
                      Add {slots[nextOpen].name.toLowerCase()}
                    </Button>
                  </>
                ) : (
                  <p>
                    {bank == null
                      ? "Set your bank balance below, even if it is zero."
                      : "Check your players and bank, then select Save squad."}
                  </p>
                )}
              </section>
            )}
            {active !== null && (
              <div className="squad-picker-home">
                <SquadPicker
                  key={active + "-" + priceEditorKey}
                  editPrice={priceEditorKey > 0}
                  visible={tab === "transfers"}
                  season={catalog.season}
                  slot={slots[active]}
                  current={currentPlayer ? { player: currentPlayer, price: activePick.price } : null}
                  bank={bank}
                  players={players}
                  owned={owned}
                  preview={preview}
                  amounts={transfer?.amounts}
                  onPreview={setPreview}
                  onTransfer={saved && !dirty ? persist : null}
                  marketData={marketPrices}
                  saving={saving}
                  refreshing={refreshing}
                  onConfirm={(changes) => update(correctPick(draft, active, changes))}
                  onClose={closePicker}
                />
              </div>
            )}
            <Pitch
              picks={pitchPicks}
              prices={marketPrices.prices}
              currentValue={squadValue(pitchRows, slots.length)}
              players={playersById}
              active={active}
              onSelect={selectSlot}
              disabled={saving || editingBank || Boolean(preview)}
              preview={Boolean(preview)}
              bank={transfer ? transfer.bank : bank}
            />
          </div>
          {!preview && (
            <div className="management">
              <div className="squad-tools">
                <strong role="status">
                  {dirty ? "Unsaved changes" : saved ? "Saved squad" : "Set up your squad"}
                </strong>
                {dirty &&
                  saved &&
                  active === null &&
                  !editingBank &&
                  !saving &&
                  (discarding ? (
                    <>
                      <span>Discard all unsaved picks and bank changes?</span>
                      <button
                        type="button"
                        onClick={() => {
                          setPreview(null);
                          setDraft(draftFrom(saved));
                          setDirty(false);
                          setDiscarding(false);
                          setConfirmExcess(false);
                          setError("");
                          setNotice("Returned to your saved squad.");
                        }}
                      >
                        Discard changes
                      </button>
                      <button type="button" onClick={() => setDiscarding(false)}>
                        Keep changes
                      </button>
                    </>
                  ) : (
                    <button type="button" onClick={() => setDiscarding(true)}>
                      Discard changes
                    </button>
                  ))}
                {dirty && saved && <span>Manual corrections won’t appear in transfer history.</span>}
              </div>
              <form className="squad-actions" onSubmit={editingBank ? applyBank : save} noValidate>
                <div className={editingBank ? "squad-bank squad-bank-edit" : "squad-bank"}>
                  {editingBank ? (
                    <>
                      <label htmlFor="squad-bank">Cash in the bank (£m)</label>
                      <div className="squad-bank-controls">
                        <Input
                          onKeyDown={(event) => {
                            if (event.key === "Escape") closeBankEditor();
                          }}
                          id="squad-bank"
                          ref={bankInput}
                          type="text"
                          inputMode="decimal"
                          autoComplete="off"
                          placeholder="0.0"
                          value={bankEdit}
                          aria-invalid={Boolean(bankError)}
                          aria-describedby={bankError ? "squad-bank-error" : undefined}
                          onChange={(event) => {
                            setBankEdit(event.target.value);
                            setBankError("");
                          }}
                          required
                        />
                        <button className="squad-primary" type="submit">
                          Apply
                        </button>
                        <button type="button" onClick={closeBankEditor}>
                          Cancel
                        </button>
                      </div>
                      {bankError && (
                        <p id="squad-bank-error" className="error" role="alert">
                          {bankError}
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <button
                        ref={bankButton}
                        type="button"
                        disabled={saving}
                        onClick={() => {
                          setPriceEditorKey(0);
                          setActive(null);
                          setBankEdit(draft.bank);
                          setError("");
                          setNotice("");
                        }}
                      >
                        {draft.bank ? "Edit bank" : "Set bank"}
                      </button>
                    </>
                  )}
                </div>
                {!editingBank && (dirty || !saved) && (
                  <button
                    className="squad-primary"
                    type="submit"
                    disabled={saving || refreshing || active !== null}
                  >
                    {saving ? "Saving squad…" : "Save squad"}
                  </button>
                )}
                <p className="squad-notice" role="status" hidden={editingBank}>
                  {notice}
                </p>
                {error && (
                  <p className="error" role="alert">
                    {error}
                  </p>
                )}
              </form>
            </div>
          )}
        </TabsContent>
        <SquadDetails
          players={playersById}
          picks={draft.picks}
          bank={bank}
          dirty={dirty}
          preview={preview}
          onEdit={
            preview || editingBank || saving || refreshing
              ? null
              : (index) => {
                  setPriceEditorKey((key) => key + 1);
                  setActive(index);
                  setTab("transfers");
                }
          }
          sales={sales}
          market={marketPrices.prices}
          history={saved?.history ?? []}
        />
        <footer>
          <span>
            Official FPL catalog · {season} · {captured}
          </span>
          <span>
            Prices and stats{" "}
            {checkedAt ? (
              <>
                checked <time dateTime={checkedAt}>{checkedLabel}</time>
              </>
            ) : (
              "not checked"
            )}
          </span>
        </footer>
      </main>
    </Tabs>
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

  if (result?.catalog) return <SquadForm catalog={result.catalog} squad={result.squad} />;

  return (
    <main className="wrap startup">
      <h1>TopTenPercent</h1>
      {failed ? (
        <>
          <p className="error" role="alert">
            Couldn’t load the squad.
          </p>
          <Button
            type="button"
            onClick={() => {
              setFailed(false);
              setAttempt(attempt + 1);
            }}
          >
            Retry loading squad
          </Button>
        </>
      ) : !result ? (
        <p role="status">Loading squad…</p>
      ) : (
        <p>Import an official player catalog using the README setup command, then reload this page.</p>
      )}
    </main>
  );
}
