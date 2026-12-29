import { Activity, lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { ApplyPlan, PlanBar, PlanReview } from "./TransferPlan.jsx";
import SquadEdit, { AllowanceBar } from "./SquadEdit.jsx";
import { useAllowance } from "./TransferTerms.jsx";
import { projectPlan, restorePlan } from "./plan.js";
import SquadPicker, { mobilePicker } from "./SquadPicker.jsx";
import { amountError, toMillions, toTenths } from "./prices.js";
import { clubCounts, currentPlayers, transferPreview } from "./scouting.js";
import { requestJSON } from "./api.js";
import useSnapshot from "./useSnapshot.js";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { correctPick, replacementBudget, squadValues } from "./values.js";
import SquadDetails from "./SquadDetails.jsx";

import WorkspaceHeader from "./WorkspaceHeader.jsx";
import { Tabs, TabsContent } from "@/components/ui/tabs";
import Pitch, { slots } from "./Pitch.jsx";
import { ShirtDefinitions } from "./Shirt.jsx";
import PlayerDetails from "./PlayerDetails.jsx";

const CurrentLineup = lazy(() => import("./CurrentLineup.jsx"));
const SeasonPanel = lazy(() => import("./CurrentLineup.jsx").then(module => ({ default: module.SeasonPanel })));
const LineupReminder = lazy(() => import("./CurrentLineup.jsx").then(module => ({ default: module.LineupReminder })));

const workspaceTabKey = "toptenpercent.workspaceTab";
const workspaceTabs = ["current-squad", "transfers", "values", "season", "history"];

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
  const [dialog, setDialog] = useState(null);
  const [priceEditorKey, setPriceEditorKey] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [preview, setPreview] = useState(null);
  const [discarding, setDiscarding] = useState(false);
  const [confirmExcess, setConfirmExcess] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [checkLineup, setCheckLineup] = useState(false);
  const [lineupTab, setLineupTab] = useState("pick");
  const [requestedWeek, setRequestedWeek] = useState(null);
  const [historyVersion, setHistoryVersion] = useState(0);
  const seasonScroll = useRef(0);
  const [error, setError] = useState("");
  const [active, setActive] = useState(null);
  const [tab, setTab] = useState(loadWorkspaceTab);
  const [detail, setDetail] = useState(null);
  const [bankEdit, setBankEdit] = useState(null);
  const [bankError, setBankError] = useState("");
  const [marketPrices, setMarketPrices] = useState(catalog.market_prices);
  const [refreshing, setRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState("");
  const bankButton = useRef(null);
  const bankInput = useRef(null);
  const restoreBankFocus = useRef(false);
  const editingBank = bankEdit !== null;
  const players = useMemo(
    () => currentPlayers(marketPrices.players ?? catalog.players, marketPrices.teams),
    [marketPrices, catalog.players],
  );
  const playersById = useMemo(() => new Map(players.map(player => [String(player.id), player])), [players]);
  const chosen = new Set(draft.picks.filter((pick) => pick.player).map((pick) => pick.player));
  const activePick = active === null ? null : draft.picks[active];
  const currentPlayer = activePick && playersById.get(activePick.player);
  const detailPlayer = playersById.get(String(detail?.id));
  const detailSlot = draft.picks.findIndex((pick) => pick.player === String(detail?.id));
  const owned = draft.picks.map((pick) => playersById.get(pick.player)).filter(Boolean);
  const counts = clubCounts(owned);
  const excess = [
    ...new Set(owned.filter((player) => counts.get(player.clubId) > 3).map((player) => player.club)),
  ];
  const bank = draft.bank === "" ? null : toTenths(draft.bank);
  const values = squadValues(draft.picks, marketPrices.prices, bank);
  const storageKey = "toptenpercent.plan." + catalog.season;
  const [moves, setMoves] = useState(() => {
    try {
      return restorePlan(localStorage.getItem(storageKey), squad, playersById);
    } catch {
      return {};
    }
  });
  const hasPlan = Object.keys(moves).length > 0;
  const [planning, setPlanning] = useState(hasPlan);
  const [storageWarning, setStorageWarning] = useState(false);
  const plan = planning ? projectPlan(moves, values.rows, playersById, marketPrices.prices, bank, active) : null;
  // Browsing a retained player includes their sale only in Scout until a replacement is chosen.
  const scoutPlan = plan && activePick && !Object.hasOwn(moves, activePick.player)
    ? projectPlan({ ...moves, [activePick.player]: null }, values.rows, playersById, marketPrices.prices, bank, active)
    : plan;
  const transfer = preview && transferPreview(draft.picks, active, bank, preview);
  const pitchPicks = plan ? draft.picks.map(pick => moves[pick.player]
    ? { player: moves[pick.player] } : pick) : transfer?.picks ?? draft.picks;
  const pitchValues = transfer ? squadValues(pitchPicks, marketPrices.prices, transfer.bank) : values;
  const nextOpen = draft.picks.findIndex((pick) => !pick.player);
  const season = `${catalog.season}/${String(catalog.season + 1).slice(-2)}`;
  const captured = new Intl.DateTimeFormat("en-GB", {
    dateStyle: "medium",
    timeZone: "UTC",
  }).format(new Date(catalog.captured_at));
  const checkedAt = marketPrices.checked_at;
  const calendar = useAllowance(catalog.season, saved?.revision ?? 0, checkedAt);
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

  function saveMoves(next) {
    setMoves(next);
    try {
      if (Object.keys(next).length) {
        localStorage.setItem(storageKey, JSON.stringify({ revision: saved.revision, moves: next }));
      } else {
        localStorage.removeItem(storageKey);
      }
      setStorageWarning(false);
    } catch {
      setStorageWarning(true);
    }
  }

  function toggleSale(index) {
    const next = { ...moves };
    const id = draft.picks[index].player;
    if (!Object.hasOwn(next, id)) next[id] = null;
    else if (planning) delete next[id];
    setPlanning(Object.keys(next).length > 0);
    setNotice("");
    setActive(null);
    saveMoves(next);
  }

  function setReplacement(index, player) {
    setActive(null);
    saveMoves({ ...moves, [draft.picks[index].player]: player ? String(player.id) : null });
  }

  function showSquad() {
    setPlanning(false);
    setActive(null);
  }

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

  async function saveBalance(fields) {
    setSaving(true);
    try {
      await requestJSON("/api/squad/", {
        method: "PATCH",
        body: { season: catalog.season, revision: saved.revision, checked_at: checkedAt, ...fields },
      });
      calendar.retry();
    } finally {
      setSaving(false);
    }
  }

  async function persist(move, correction) {
    if (hasPlan && !move?.moves && !window.confirm("Saving squad changes will clear your transfer plan. Continue?")) {
      throw { detail: "Save cancelled. Your plan is unchanged." };
    }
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
          ...(move || correction || {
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
      setDialog(null);
      setPlanning(false);
      if (hasPlan) saveMoves({});
      setSaved(data);
      setCheckLineup(Boolean(move) || !!saved && saved.picks.some(pick =>
        !data.picks.some(next => next.player_id === pick.player_id)));
      setDraft(draftFrom(data));
      setDirty(false);
      setConfirmExcess(false);
      setNotice(move?.moves ? "Plan applied. Squad, bank and history updated." :
        move ? "Transfer confirmed. Squad, bank and history updated." : "Squad saved.");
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
    showSquad();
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

  function openWeek(week) {
    seasonScroll.current = tab === "season" ? window.scrollY : 0;
    setRequestedWeek(week);
    setLineupTab("points");
    navigate("current-squad");
    window.scrollTo(0, 0);
  }

  function returnToSeason() {
    navigate("season");
    requestAnimationFrame(() => window.scrollTo(0, seasonScroll.current));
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
            <Suspense fallback={<p role="status">Loading lineup…</p>}>
              <CurrentLineup
                tab={lineupTab}
                onTab={setLineupTab}
                requestedWeek={requestedWeek}
                clearRequest={setRequestedWeek}
                onOpen={openWeek}
                onSeason={returnToSeason}
                historyVersion={historyVersion}
                onSaved={() => setHistoryVersion(version => version + 1)}
                season={catalog.season}
                revision={saved?.revision}
                players={playersById}
                onPlayer={setDetail}
                onTransfers={() => navigate("transfers")}
                dirty={dirty}
              />
            </Suspense>
          </Activity>
          {detailPlayer && (
            <PlayerDetails
              player={detailPlayer}
              season={catalog.season}
              market={marketPrices}
              availability={detail.availability}
              onClose={() => setDetail(null)}
              action={detailSlot < 0 ? undefined : "Find replacement"}
              onAction={() => openTransfersFor(detailSlot)}
            />
          )}
        </TabsContent>
        <TabsContent value="season" keepMounted>
          <Activity mode={tab === "season" ? "visible" : "hidden"}>
            <Suspense fallback={<p role="status">Loading season points…</p>}>
              <SeasonPanel season={catalog.season} historyVersion={historyVersion} onOpen={openWeek} />
            </Suspense>
          </Activity>
        </TabsContent>
        <TabsContent value="transfers" keepMounted>
          {checkLineup && !dirty && (
            <Suspense fallback={null}>
              <LineupReminder
                key={saved.revision}
                season={catalog.season}
                revision={saved.revision}
                onReview={() => { setLineupTab("pick"); navigate("current-squad"); }}
              />
            </Suspense>
          )}
          {storageWarning && <p role="alert">Browser storage unavailable. Draft changes may be lost on reload.</p>}
          {saved && !dirty && !preview && active === null && !editingBank && (
            <AllowanceBar key={calendar.data?.upcoming} calendar={calendar} count={plan?.lines.length ?? 0}
              onEdit={() => setDialog("edit")} onBalance={saveBalance} busy={saving || refreshing} />
          )}
          {dialog === "edit" && (
            <SquadEdit squad={saved} players={playersById} calendar={calendar} hasPlan={hasPlan}
              busy={saving || refreshing} onClose={() => setDialog(null)} onBalance={saveBalance}
              onSave={changes => persist(null, changes)} />
          )}
          {dialog === "apply" && (
            <ApplyPlan plan={plan} bank={bank} calendar={calendar} onApply={persist}
              busy={saving || refreshing} onClose={() => setDialog(null)} />
          )}
          {planning && (
            <PlanBar plan={plan} scouting={active !== null}
              onClose={showSquad} onReview={closePicker}
              onReset={() => {
                if (window.confirm("Discard all planned moves?")) {
                  saveMoves({});
                  showSquad();
                }
              }} />
          )}
          {!planning && excess.length > 0 && (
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
            {planning && active === null && (
              <PlanReview plan={plan} bank={bank}
                onApply={() => setDialog("apply")} busy={saving || refreshing}
                onOpen={setActive} onUndo={toggleSale} onClear={setReplacement} />
            )}
            {active !== null && (
              <div className="squad-picker-home">
                <SquadPicker
                  key={active + "-" + priceEditorKey}
                  editPrice={priceEditorKey > 0}
                  visible={tab === "transfers"}
                  season={catalog.season}
                  slot={slots[active]}
                  current={currentPlayer ? {
                    player: currentPlayer,
                    price: activePick.price,
                    ...replacementBudget(values.rows, active, bank),
                    ...(scoutPlan && { budget: scoutPlan.budget }),
                  } : null}
                  bank={bank}
                  players={players}
                  owned={plan ? [...owned, ...plan.incoming] : owned}
                  plan={scoutPlan}
                  onAdd={plan ? player => {
                    setReplacement(active, player);
                    closePicker();
                  } : null}
                  preview={preview}
                  amounts={transfer?.amounts}
                  onPreview={setPreview}
                  onTransfer={saved && !dirty ? persist : null}
                  calendar={calendar}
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
              plan={plan}
              onSale={saved && !dirty && !preview && !editingBank && !priceEditorKey ? toggleSale : null}
              onClear={setReplacement}
              planAction={hasPlan && !dirty && !planning && active === null && !editingBank && (
                <Button className="plan-start" size="sm" disabled={saving || refreshing} onClick={() => {
                  setPlanning(true);
                  setNotice("");
                }}>Resume plan</Button>
              )}
              prices={marketPrices.prices}
              stats={marketPrices.stats}
              currentValue={pitchValues.current}
              players={playersById}
              active={active}
              onSelect={selectSlot}
              disabled={saving || editingBank || Boolean(preview)}
              preview={Boolean(preview)}
              bank={transfer ? transfer.bank : bank}
            />
          </div>
          {!planning && !preview && (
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
          values={values}
          bank={bank}
          dirty={dirty}
          preview={preview}
          onEdit={
            preview || editingBank || saving || refreshing
              ? null
              : (index) => {
                  showSquad();
                  setPriceEditorKey((key) => key + 1);
                  setActive(index);
                  setTab("transfers");
                }
          }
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
  const { data: result, retry } = useSnapshot("/api/squad/");

  if (result?.catalog) return <SquadForm catalog={result.catalog} squad={result.squad} />;

  return (
    <main className="wrap startup">
      <h1>TopTenPercent</h1>
      {result === null ? (
        <>
          <p className="error" role="alert">Couldn’t load the squad.</p>
          <Button type="button" onClick={retry}>Retry loading squad</Button>
        </>
      ) : !result ? (
        <p role="status">Loading squad…</p>
      ) : (
        <p>Import an official player catalog using the README setup command, then reload this page.</p>
      )}
    </main>
  );
}
