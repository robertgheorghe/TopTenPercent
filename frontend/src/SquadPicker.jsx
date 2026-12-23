import { useEffect, useLayoutEffect, useRef, useState } from "react";
import PlayerComparison from "./PlayerComparison.jsx";
import { amountError, priceLabel, toMillions, toTenths } from "./prices.js";
import { candidates, emptyReason, shortlist } from "./scouting.js";
import TransferReview from "./TransferReview.jsx";
import useReplacementBudget from "./useReplacementBudget.js";

import { Search, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { InputGroup, InputGroupAddon, InputGroupButton, InputGroupInput } from "@/components/ui/input-group";
import Segment from "./Segment.jsx";
import ScoutTable, { columns } from "./ScoutTable.jsx";
import ScoutHeader from "./ScoutHeader.jsx";

export const mobilePicker = "(max-width: 960px)";

function NoResults({ reason, over, showAll, clear, query, loading }) {
  if (loading) return null;
  const message = {
    budget: over == null ? "Affordability unavailable" : "No matches in budget",
    missing: "No matching players",
    position: "No matches in this position",
    owned: "Already in your squad",
    club: "Club limit reached",
  };
  return (
    <div className="zero" role="status">
      <h3>{message[reason]}</h3>
      {over > 0 && <p>The cheapest match is {priceLabel(over)} above your maximum price.</p>}
      {reason === "club" && (
        <p>Choose an outgoing player from the club at its limit. Show all only changes the budget filter.</p>
      )}
      {reason === "position" && <p>Select another position in your squad.</p>}
      {reason === "missing" && <p>Try another name or club.</p>}
      <div className="search-actions">
        {reason === "budget" && (
          <Button variant="outline" onClick={showAll}>
            Show all prices
          </Button>
        )}
        {query && (
          <Button variant="outline" onClick={clear}>
            Clear search
          </Button>
        )}
      </div>
    </div>
  );
}

export default function SquadPicker({
  season,
  slot,
  current,
  bank,
  players,
  owned,
  marketData,
  onClose,
  onConfirm,
  logMode,
  onLog,
  saving,
  refreshing,
  visible,
}) {
  const [query, setQuery] = useState("");
  const [entry, setEntry] = useState(null);
  const [candidateId, setCandidateId] = useState(null);
  const [correcting, setCorrecting] = useState(false);
  const candidate = players.find((player) => player.id === candidateId);
  const scouting = Boolean(current && !correcting && !logMode);
  const manual = !current || correcting;
  const busy = saving || refreshing;
  const [weeks, setWeeks] = useState(6);
  const [stat, setStat] = useState("total_points");
  const [sort, setSort] = useState({ column: current && !logMode ? "stat" : "price", ascending: false });
  const [error, setError] = useState("");
  const [showAll, setShowAll] = useState(false);
  const dialog = useRef(null);
  const search = useRef(null);
  const closeButton = useRef(null);
  const priceInput = useRef(null);
  const scrollPosition = useRef(0);
  const resultList = useRef(null);
  const { prices: marketPrices, stats } = marketData;
  const currentPrice = current ? marketPrices[current.player.id] : null;
  const {
    sellingPrice,
    budget,
    loading,
    error: budgetError,
    retry,
  } = useReplacementBudget(current ? toTenths(current.price) : null, currentPrice, bank);
  const editing = entry?.mode === "price";
  const reviewing = entry?.mode === "log" || entry?.mode === "draft";
  const affordableOnly = scouting && !showAll;
  const pool = candidates(players, owned, slot.position, current?.player.id, manual);
  const eligible = (player) => pool.some((item) => item.id === player.id);
  const results = shortlist(pool, marketData, {
    query,
    affordableOnly,
    budget,
    sort,
    stat,
  });

  useLayoutEffect(() => {
    if (!visible) return;
    const picker = dialog.current;
    const mobile = window.matchMedia(mobilePicker);
    function showPicker() {
      if (picker.open) picker.close();
      if (mobile.matches) {
        picker.showModal();
        closeButton.current?.focus({ preventScroll: true });
      } else {
        picker.open = true;
        if (document.activeElement?.id.startsWith("squad-slot-"))
          search.current?.focus({ preventScroll: true });
      }
    }
    showPicker();
    mobile.addEventListener("change", showPicker);
    return () => {
      mobile.removeEventListener("change", showPicker);
      if (picker.open) picker.close();
    };
  }, [visible]);

  useEffect(() => {
    if (!visible || entry || candidate) return;
    function shortcut(event) {
      if (
        event.key === "/" &&
        !event.ctrlKey &&
        !event.altKey &&
        !event.metaKey &&
        !event.target.closest("input, textarea, select, [contenteditable], .help")
      ) {
        event.preventDefault();
        search.current?.focus();
      }
    }
    document.addEventListener("keydown", shortcut);
    return () => document.removeEventListener("keydown", shortcut);
  }, [visible, entry, candidate]);

  function close() {
    if (saving) return;
    dialog.current.close();
    onClose();
  }

  function choose(player, mode = "pick") {
    if (mode === "price") scrollPosition.current = resultList.current.scrollTop;
    setEntry({ id: player.id, mode, price: mode === "price" ? current.price : "" });
    setError("");
  }

  function openResult(player) {
    scrollPosition.current = resultList.current.scrollTop;
    if (scouting) setCandidateId(player.id);
    else choose(player, logMode ? "log" : "pick");
  }

  function returnToList(id) {
    setCandidateId(null);
    setEntry(null);
    requestAnimationFrame(() => {
      if (resultList.current) resultList.current.scrollTop = scrollPosition.current;
      const button = document.getElementById(`compare-${id}`);
      if (button) {
        button.focus({ preventScroll: true });
        button.scrollIntoView({ block: "nearest" });
      } else search.current?.focus();
    });
  }

  function resetList() {
    scrollPosition.current = 0;
    if (resultList.current) resultList.current.scrollTop = 0;
  }

  function clear() {
    resetList();
    setQuery("");
    search.current?.focus();
  }

  function sortBy(key) {
    resetList();
    const column = key === "price" ? "price" : "stat";
    const same = sort.column === column && (column === "price" || key === stat);
    if (column === "stat") setStat(key);
    setSort({ column, ascending: same ? !sort.ascending : column === "price" });
  }

  function move(event, index) {
    if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
    event.preventDefault();
    const next = index + (event.key === "ArrowDown" ? 1 : -1);
    if (next < 0) search.current?.focus();
    else if (results[next]) document.getElementById("compare-" + results[next].id)?.focus();
  }

  function correct(value) {
    setCorrecting(value);
    setSort({ column: value ? "price" : "stat", ascending: false });
    clear();
  }

  function escape(event) {
    if (event.key !== "Escape" || saving) return;
    event.preventDefault();
    if (entry) {
      if (candidate) setEntry(null);
      else returnToList(entry.id);
    } else if (candidate) returnToList(candidate.id);
    else if (query || event.target.closest(".option")) clear();
    else if (correcting) correct(false);
    else close();
  }

  function confirm(event) {
    event.preventDefault();
    const invalid = amountError(entry.price, 1);
    if (invalid) {
      setError(invalid);
      priceInput.current.focus();
      return;
    }
    onConfirm({ player: String(entry.id), price: toMillions(toTenths(entry.price.trim())) });
    close();
  }

  async function confirmMove({ sale, cost, after }) {
    if (entry.mode === "log") {
      await onLog({
        outgoing: current.player.id,
        incoming: entry.id,
        selling_price: sale,
        purchase_price: cost,
      });
    } else {
      onConfirm({ player: String(entry.id), price: toMillions(cost) }, after);
    }
    close();
  }

  useLayoutEffect(() => {
    priceInput.current?.focus();
  }, [entry?.id]);
  const selected = entry && players.find((player) => player.id === entry.id);

  let budgetStatus = "";
  if (loading) budgetStatus = "Calculating budget…";
  else if (budgetError) budgetStatus = "Couldn’t calculate the budget.";
  else if (current && currentPrice == null) {
    budgetStatus = "Use Refresh from the pitch to check this player’s current price.";
  } else if (current && bank == null) budgetStatus = "Set the bank balance from the pitch.";

  const browsing = !entry && !candidate;
  const title = scouting
    ? "Scout " + slot.label.toLowerCase() + "s"
    : logMode
      ? "Who replaced " + current.player.name + "?"
      : correcting
        ? "Correct pick"
        : "Choose a " + slot.label.toLowerCase();

  return (
    <dialog
      ref={dialog}
      id="squad-picker"
      className={browsing ? "squad-picker market" : "squad-picker review"}
      aria-labelledby="squad-picker-title"
      onCancel={(event) => {
        event.preventDefault();
        close();
      }}
      onKeyDown={escape}
      onClick={(event) => {
        if (
          event.target === event.currentTarget &&
          event.clientY < event.currentTarget.getBoundingClientRect().top
        )
          close();
      }}
    >
      {browsing ? (
        <ScoutHeader
          current={scouting ? current : null}
          slot={slot}
          bank={bank}
          currentPrice={currentPrice}
          sellingPrice={sellingPrice}
          budget={budget}
          budgetStatus={budgetStatus}
          retry={budgetError ? retry : null}
          onEdit={() => choose(current.player, "price")}
          onCorrect={() => correct(true)}
          closeButton={closeButton}
          close={close}
          busy={saving}
          title={title}
        />
      ) : (
        <header className="squad-picker-head">
          <div>
            <h1 id="squad-picker-title">
              {entry?.mode === "log"
                ? "Log completed transfer"
                : reviewing
                  ? "Review replacement"
                  : editing
                    ? "Edit purchase price"
                    : candidate
                      ? "Compare players"
                      : slot.name}
            </h1>
          </div>
          <button ref={closeButton} disabled={saving} type="button" onClick={close}>
            Back to pitch
          </button>
        </header>
      )}
      {reviewing ? (
        <TransferReview
          current={current.player}
          player={selected}
          logging={entry.mode === "log"}
          bank={bank}
          sellingPrice={sellingPrice}
          currentPrice={currentPrice}
          marketPrice={marketPrices[entry.id]}
          eligible={eligible(selected)}
          loading={loading}
          budgetStatus={budgetStatus}
          retry={budgetError ? retry : null}
          busy={busy}
          onConfirm={confirmMove}
          onBack={() => (candidate ? setEntry(null) : returnToList(entry.id))}
        />
      ) : entry ? (
        <form className="squad-price-entry" onSubmit={confirm} noValidate>
          <p className="squad-picked-player">
            <strong>{selected.full_name}</strong> · {selected.club}
          </p>
          <label htmlFor="squad-purchase-price">Purchase price (£m)</label>
          <input
            ref={priceInput}
            id="squad-purchase-price"
            inputMode="decimal"
            autoComplete="off"
            placeholder="5.0"
            value={entry.price}
            aria-invalid={Boolean(error)}
            aria-describedby={error ? "squad-purchase-error" : "squad-purchase-guide"}
            onChange={(event) => {
              setEntry({ ...entry, price: event.target.value });
              setError("");
            }}
            required
          />
          <p id="squad-purchase-guide">Enter what you paid, with up to one decimal place.</p>
          {error && (
            <p className="error" id="squad-purchase-error" role="alert">
              {error}
            </p>
          )}
          <div className="squad-price-actions">
            <button type="button" onClick={() => returnToList(entry.id)}>
              Back
            </button>
            <button className="squad-primary" type="submit">
              {editing ? "Update purchase price" : correcting ? "Correct pick" : "Confirm pick"}
            </button>
          </div>
        </form>
      ) : candidate ? (
        <PlayerComparison
          season={season}
          current={current.player}
          candidate={candidate}
          weeks={weeks}
          setWeeks={setWeeks}
          marketData={marketData}
          bank={bank}
          sellingPrice={sellingPrice}
          budget={budget}
          eligible={eligible(candidate)}
          busy={busy}
          onBack={() => returnToList(candidate.id)}
          onChoose={() => choose(candidate, "draft")}
          onLog={onLog ? () => choose(candidate, "log") : null}
        />
      ) : (
        <>
          {correcting && (
            <div className="squad-current-pick">
              <p>Replace {current.player.name} without changing cash or history.</p>
              <Button variant="outline" onClick={() => correct(false)}>
                Cancel correction
              </Button>
            </div>
          )}
          <div className="filters">
            <InputGroup>
              <InputGroupInput
                ref={search}
                type="text"
                role="searchbox"
                id="squad-search"
                aria-keyshortcuts="/"
                aria-label="Search player or club"
                aria-description="Use Down Arrow for results."
                placeholder="Search player or club"
                autoComplete="off"
                value={query}
                onKeyDown={(event) => move(event, -1)}
                onChange={(event) => {
                  resetList();
                  setQuery(event.target.value);
                }}
              />
              <InputGroupAddon>
                <Search />
              </InputGroupAddon>
              <InputGroupAddon align="inline-end">
                {query ? (
                  <InputGroupButton aria-label="Clear search" onClick={clear}>
                    <X />
                  </InputGroupButton>
                ) : (
                  <kbd aria-hidden="true">/</kbd>
                )}
              </InputGroupAddon>
            </InputGroup>
            {scouting && (
              <Segment
                label="Budget filter"
                value={showAll ? "all" : "afford"}
                choices={[
                  ["afford", "Affordable"],
                  ["all", "Show all"],
                ]}
                onChange={(value) => {
                  resetList();
                  setShowAll(value === "all");
                }}
              />
            )}
            {scouting && (
              <select
                className="mobile-stat"
                aria-label="Shortlist stat"
                value={stat}
                onChange={(event) => sortBy(event.target.value)}
              >
                {Object.entries(columns)
                  .filter(([key]) => key !== "price")
                  .map(([key, [name]]) => (
                    <option key={key} value={key}>
                      {name}
                    </option>
                  ))}
              </select>
            )}
          </div>
          <ScoutTable
            current={scouting ? current.player : null}
            results={results}
            prices={marketPrices}
            stats={stats}
            budget={scouting ? budget : null}
            sort={sort}
            stat={stat}
            onSort={sortBy}
            onOpen={openResult}
            onMove={move}
            list={resultList}
            scroll={scrollPosition}
            visible={visible}
          >
            {!results.length && (
              <NoResults
                {...emptyReason(players, pool, owned, slot.position, query, marketPrices, budget)}
                query={query}
                clear={clear}
                loading={affordableOnly && loading}
                showAll={() => {
                  resetList();
                  setShowAll(true);
                  search.current?.focus();
                }}
              />
            )}
          </ScoutTable>
        </>
      )}
    </dialog>
  );
}
