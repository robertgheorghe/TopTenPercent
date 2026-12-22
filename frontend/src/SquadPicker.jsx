import { useLayoutEffect, useRef, useState } from "react";
import PlayerComparison from "./PlayerComparison.jsx";
import { amountError, priceLabel, toMillions, toTenths } from "./prices.js";
import { candidates, shortlist } from "./scouting.js";
import TransferReview from "./TransferReview.jsx";
import useReplacementBudget from "./useReplacementBudget.js";

const mobilePicker = "(max-width: 44rem)";
const statLabels = {
  total_points: "Total points",
  points_per_game: "Points per appearance",
  form: "Form (last 5 apps)",
  ownership: "Ownership %",
};

export default function SquadPicker({
  season, slot, current, bank, players, owned, marketData, onClose, onConfirm,
  logMode, onLog, saving, refreshing,
}) {
  const [query, setQuery] = useState("");
  const [entry, setEntry] = useState(null);
  const [candidateId, setCandidateId] = useState(null);
  const [correcting, setCorrecting] = useState(false);
  const candidate = players.find(player => player.id === candidateId);
  const scouting = Boolean(current && !correcting && !logMode);
  const manual = !current || correcting;
  const busy = saving || refreshing;
  const [weeks, setWeeks] = useState(6);
  const [stat, setStat] = useState("total_points");
  const [sort, setSort] = useState({ column: current ? "stat" : "price", ascending: false });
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
  const { sellingPrice, budget, loading, error: budgetError, retry } = useReplacementBudget(
    current ? toTenths(current.price) : null, currentPrice, bank,
  );
  const editing = entry?.mode === "price";
  const reviewing = entry?.mode === "log" || entry?.mode === "draft";
  const affordableOnly = scouting && !showAll;
  const pool = candidates(players, owned, slot.position, current?.player.id, manual);
  const eligible = player => pool.some(item => item.id === player.id);
  const results = shortlist(pool, marketData, {
    query, affordableOnly, budget, sort: scouting ? sort : { column: "price", ascending: false }, stat,
  });

  useLayoutEffect(() => {
    const picker = dialog.current;
    const mobile = window.matchMedia(mobilePicker);
    function showPicker() {
      if (picker.open) picker.close();
      if (mobile.matches) picker.showModal();
      else picker.show();
      const focusTarget = priceInput.current ||
        (mobile.matches ? closeButton.current : search.current);
      focusTarget?.focus({ preventScroll: true });
    }
    showPicker();
    mobile.addEventListener("change", showPicker);
    return () => {
      mobile.removeEventListener("change", showPicker);
      if (picker.open) picker.close();
    };
  }, []);

  function close() {
    if (saving) return;
    dialog.current.close();
    onClose();
  }

  function choose(player, mode = "pick") {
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

  function sortBy(column) {
    setSort({ column, ascending: sort.column === column && !sort.ascending });
  }

  function sortButton(column, label) {
    const active = sort.column === column;
    const direction = sort.ascending ? "ascending" : "descending";
    return (
      <button type="button" onClick={() => sortBy(column)} aria-pressed={active}
        aria-label={active ? `${label}, sorted ${direction}` : `Sort by ${label}`}>
        {label}{active && <span aria-hidden="true">{sort.ascending ? " ↑" : " ↓"}</span>}
      </button>
    );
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
      await onLog({ outgoing: current.player.id, incoming: entry.id, selling_price: sale, purchase_price: cost });
    } else {
      onConfirm({ player: String(entry.id), price: toMillions(cost) }, after);
    }
    close();
  }

  useLayoutEffect(() => { priceInput.current?.focus(); }, [entry?.id]);
  const selected = entry && players.find(player => player.id === entry.id);

  let budgetStatus = "";
  if (loading) budgetStatus = "Calculating budget…";
  else if (budgetError) budgetStatus = "Couldn’t calculate the budget.";
  else if (current && currentPrice == null) {
    budgetStatus = "Use Refresh prices & stats from the pitch to check this player’s market price.";
  } else if (current && bank == null) budgetStatus = "Set the bank balance from the pitch.";

  return (
    <dialog
      ref={dialog}
      id="squad-picker"
      className={current ? "squad-picker squad-scouting" : "squad-picker"}
      aria-labelledby="squad-picker-title"
      onCancel={event => { event.preventDefault(); close(); }}
      onKeyDown={event => {
        if (event.key === "Escape" && !event.currentTarget.matches(":modal")) {
          event.preventDefault();
          close();
        }
      }}
      onClick={event => {
        if (event.target === event.currentTarget &&
            event.clientY < event.currentTarget.getBoundingClientRect().top) close();
      }}
    >
      <header className="squad-picker-head">
        <div>
          <h3 id="squad-picker-title">{slot.name}</h3>
          <p>{entry?.mode === "log" ? "Log completed transfer"
            : reviewing ? "Review replacement" : editing ? "Edit your pick"
            : logMode ? `Who replaced ${current.player.name}?`
            : correcting ? "Correct pick · bank stays the same"
            : candidate ? "Compare players" : current ? "Find a replacement" : "Choose a player"}</p>
        </div>
        <button ref={closeButton} disabled={saving} type="button" onClick={close}>Back to pitch</button>
      </header>
      {reviewing ? (
        <TransferReview
          current={current.player} player={selected} logging={entry.mode === "log"}
          bank={bank} sellingPrice={sellingPrice} currentPrice={currentPrice}
          marketPrice={marketPrices[entry.id]} eligible={eligible(selected)}
          loading={loading} budgetStatus={budgetStatus} retry={budgetError ? retry : null}
          busy={busy} onConfirm={confirmMove}
          onBack={() => candidate ? setEntry(null) : returnToList(entry.id)}
        />
      ) : entry ? (
        <form className="squad-price-entry" onSubmit={confirm} noValidate>
          <p className="squad-picked-player">
            <strong>{selected.full_name}</strong> · {selected.club}
          </p>
          <label htmlFor="squad-purchase-price">Purchase price (£m)</label>
          <input ref={priceInput} id="squad-purchase-price" inputMode="decimal" autoComplete="off"
            placeholder="5.0" value={entry.price} aria-invalid={Boolean(error)}
            aria-describedby={error ? "squad-purchase-error" : "squad-purchase-guide"}
            onChange={event => { setEntry({ ...entry, price: event.target.value }); setError(""); }}
            required />
          <p id="squad-purchase-guide">Enter what you paid, with up to one decimal place.</p>
          {error && <p className="error" id="squad-purchase-error" role="alert">{error}</p>}
          <div className="squad-price-actions">
            <button type="button" onClick={() => returnToList(entry.id)}>Back</button>
            <button className="squad-primary" type="submit">
              {editing ? "Update price" : correcting ? "Correct pick" : "Confirm pick"}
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
          bank={bank} sellingPrice={sellingPrice} budget={budget}
          eligible={eligible(candidate)} busy={busy}
          onBack={() => returnToList(candidate.id)}
          onChoose={() => choose(candidate, "draft")}
          onLog={onLog ? () => choose(candidate, "log") : null}
        />
      ) : (
        <>
          {correcting && <div className="squad-current-pick">
            <p>Replace {current.player.name} without changing cash or history.</p>
            <button type="button" onClick={() => { setCorrecting(false); setQuery(""); search.current?.focus(); }}>
              Cancel correction
            </button>
          </div>}
          {scouting && (
            <>
              <div className="squad-current-pick">
                <div>
                  <strong>{current.player.full_name} · {current.player.club}</strong>
                  <small>Paid £{current.price}m · Market {priceLabel(currentPrice)}</small>
                </div>
                <div className="pick-options">
                  <button type="button" onClick={() => choose(current.player, "price")}>Edit price</button>
                  <button type="button" onClick={() => { setCorrecting(true); setQuery(""); search.current?.focus(); }}>
                    Correct pick
                  </button>
                </div>
              </div>
              <div className="squad-replacement-budget">
                <dl>
                  <div><dt>Selling price</dt><dd>{priceLabel(sellingPrice)}</dd></div>
                  <div><dt>Bank</dt><dd>{bank == null ? "Not set" : priceLabel(bank)}</dd></div>
                  <div><dt>Max buy price</dt><dd><strong>{priceLabel(budget)}</strong></dd></div>
                </dl>
                {budgetStatus && <p role="status">{budgetStatus}</p>}
                {budgetError && <button type="button" onClick={retry}>Retry budget</button>}
              </div>
            </>
          )}
          <div className="squad-search">
            {scouting && (
              <div className="squad-affordability" role="group" aria-label="Replacement filters">
                <button type="button" aria-pressed={!showAll} onClick={() => setShowAll(false)}>
                  Affordable only
                </button>
                <button type="button" aria-pressed={showAll} onClick={() => setShowAll(true)}>
                  Show all
                </button>
              </div>
            )}
            <label htmlFor="squad-search">Search players</label>
            <input
              id="squad-search"
              ref={search}
              type="search"
              placeholder="Player or club code"
              autoComplete="off"
              value={query}
              onKeyDown={event => {
                if (event.key === "ArrowDown" && results.length) {
                  event.preventDefault();
                  resultList.current?.firstElementChild?.focus();
                }
              }}
              onChange={event => setQuery(event.target.value)}
            />
            {scouting && (
              <div className="squad-stat-select">
                <label htmlFor="squad-scout-stat">Shortlist stat</label>
                <select id="squad-scout-stat" value={stat} onChange={event => {
                  setStat(event.target.value);
                  setSort({ column: "stat", ascending: false });
                }}>
                  {Object.entries(statLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
              </div>
            )}
            <div className={scouting ? "squad-result-heading squad-scout-row" : "squad-result-heading"}>
              <p role="status">{results.length} {results.length === 1 ? "player" : "players"}</p>
              {results.length > 0 && (scouting
                ? <>{sortButton("price", "Market price")}{sortButton("stat", statLabels[stat])}</>
                : <p>Market price</p>)}
            </div>
          </div>
          <div className="squad-results" ref={resultList} key={`${scouting}:${showAll}:${query}:${stat}:${sort.column}:${sort.ascending}`}
            onKeyDown={event => {
              if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                const sibling = event.key === "ArrowDown" ? event.target.nextElementSibling : event.target.previousElementSibling;
                (sibling || search.current)?.focus();
              }
            }}>
            {results.length ? results.map(player => (
              <button key={player.id} type="button"
                className={scouting ? "squad-result squad-scout-row" : "squad-result"}
                id={`compare-${player.id}`}
                aria-label={scouting ? `Compare ${player.full_name}, ${player.club}` : undefined}
                aria-describedby={scouting ? `scout-price-${player.id} scout-stat-${player.id}` : undefined}
                onClick={() => openResult(player)}>
                {scouting ? (
                  <span className="squad-scout-name">
                    <strong title={player.full_name}>{player.name}</strong>
                    <small>{player.club} · Compare</small>
                  </span>
                ) : (
                  <>
                    <span className="squad-club">{player.club}</span>
                    <strong title={player.full_name}>{player.name}</strong>
                  </>
                )}
                <span className="squad-market-price" id={scouting ? `scout-price-${player.id}` : undefined}>
                  {priceLabel(marketPrices[player.id])}
                  {scouting && showAll && budget !== null && marketPrices[player.id] > budget && <small>Over budget</small>}
                </span>
                {scouting && <span className="squad-stat-value" id={`scout-stat-${player.id}`}>
                  {stats[player.id]?.[stat] == null ? <abbr title="Unavailable">—</abbr>
                    : stat === "total_points" ? stats[player.id][stat]
                      : `${stats[player.id][stat].toFixed(1)}${stat === "ownership" ? "%" : ""}`}
                  {stats[player.id]?.unreconciled && ["points_per_game", "form"].includes(stat) &&
                    <small>Unverified</small>}
                  {stats[player.id]?.appearances > 0 && ["points_per_game", "form"].includes(stat) &&
                    <small>{stat === "form" ? Math.min(5, stats[player.id].appearances) : stats[player.id].appearances} apps</small>}
                </span>}
              </button>
            )) : !(affordableOnly && loading) && (
              <div className="squad-no-results">
                <strong>{affordableOnly
                  ? budget === null ? "Affordability unavailable" : "No affordable players found"
                  : "No players found"}</strong>
                {!manual && !pool.length && <p>Choose an outgoing player from the club over the limit, or check your squad.</p>}
                {affordableOnly && pool.length > 0 && <p>Use Show all to browse eligible players.</p>}
                {query.trim() && (
                  <>
                    <p>Try another player name or club code.</p>
                    <button type="button" onClick={() => { setQuery(""); search.current.focus(); }}>Clear search</button>
                  </>
                )}
              </div>
            )}
          </div>
        </>
      )}
    </dialog>
  );
}
