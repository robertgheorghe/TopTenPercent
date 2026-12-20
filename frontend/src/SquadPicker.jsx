import { useLayoutEffect, useRef, useState } from "react";
import { toMillions, toTenths } from "./prices.js";
import useReplacementBudget from "./useReplacementBudget.js";

const mobilePicker = "(max-width: 44rem)";

function searchText(value) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

function priceLabel(amount) {
  return amount == null ? "Unavailable" : `£${toMillions(amount)}m`;
}

export default function SquadPicker({ slot, current, bank, players, marketPrices, onClose, onConfirm, amountError }) {
  const [query, setQuery] = useState("");
  const [entry, setEntry] = useState(null);
  const [error, setError] = useState("");
  const [showAll, setShowAll] = useState(false);
  const dialog = useRef(null);
  const search = useRef(null);
  const closeButton = useRef(null);
  const priceInput = useRef(null);
  const replacementReview = useRef(null);
  const queryText = searchText(query.trim());
  const currentPrice = current ? marketPrices[current.player.id] : null;
  const { sellingPrice, budget, loading, error: budgetError, retry } = useReplacementBudget(
    current ? toTenths(current.price) : null, currentPrice, bank,
  );
  const editing = current && entry?.player.id === current.player.id;
  const replacing = Boolean(current && entry && !editing);
  const bankAfter = replacing && budget !== null && !amountError(entry.price, 1)
    ? budget - toTenths(entry.price.trim())
    : null;
  let balanceError = "";
  if (bankAfter !== null) {
    if (bankAfter < 0) balanceError = `Over budget by ${priceLabel(-bankAfter)}.`;
    else if (amountError(toMillions(bankAfter), 0)) balanceError = "The new bank balance is too large.";
  }
  const affordableOnly = Boolean(current) && !showAll;
  const results = players
    .filter(player => {
      const price = marketPrices[player.id];
      return (!affordableOnly || (budget !== null && price != null && price <= budget)) &&
        searchText([player.name, player.full_name, player.club].join(" ")).includes(queryText);
    })
    .sort((a, b) => (marketPrices[b.id] ?? -1) - (marketPrices[a.id] ?? -1));

  useLayoutEffect(() => {
    const picker = dialog.current;
    const mobile = window.matchMedia(mobilePicker);
    function showPicker() {
      if (picker.open) picker.close();
      if (mobile.matches) picker.showModal();
      else picker.show();
      const focusTarget = priceInput.current || replacementReview.current ||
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
    dialog.current.close();
    onClose();
  }

  function choose(player, price = "") {
    const marketPrice = current && player.id !== current.player.id ? marketPrices[player.id] : null;
    setEntry(marketPrice == null
      ? { player, price, editPrice: true }
      : { player, price: toMillions(marketPrice), editPrice: false });
    setError("");
  }

  function confirm(event) {
    event.preventDefault();
    const invalid = amountError(entry.price, 1);
    if (invalid) {
      setError(invalid);
      priceInput.current.focus();
      return;
    }
    if (replacing && (bankAfter === null || balanceError)) return;
    onConfirm({
      player: String(entry.player.id),
      price: toMillions(toTenths(entry.price.trim())),
    }, bankAfter);
    close();
  }

  useLayoutEffect(() => {
    const focusTarget = priceInput.current || replacementReview.current;
    focusTarget?.focus({ preventScroll: true });
  }, [entry?.player.id, entry?.editPrice]);

  let budgetStatus = "";
  if (loading) budgetStatus = "Calculating budget…";
  else if (budgetError) budgetStatus = "Couldn’t calculate the budget.";
  else if (current && currentPrice == null) {
    budgetStatus = "Refresh prices from the pitch to check this player’s market price.";
  } else if (current && bank == null) budgetStatus = "Set the bank balance from the pitch.";

  return (
    <dialog
      ref={dialog}
      id="squad-picker"
      className="squad-picker"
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
          <p>{entry ? replacing ? "Confirm replacement" : editing ? "Edit your pick" : "Enter what you paid"
            : current ? "Find a replacement" : "Choose a player for this slot"}</p>
        </div>
        <button ref={closeButton} type="button" onClick={close}>Back to pitch</button>
      </header>
      {entry ? (
        <form className="squad-price-entry" onSubmit={confirm} noValidate>
          <p className="squad-picked-player" ref={entry.editPrice ? undefined : replacementReview}
            tabIndex={entry.editPrice ? undefined : -1}>
            <strong>{entry.player.name}</strong> <span>{entry.player.club}</span>
          </p>
          {entry.editPrice ? (
            <>
              <label htmlFor="squad-purchase-price">Purchase price (£m)</label>
              <input
                ref={priceInput}
                id="squad-purchase-price"
                type="text"
                inputMode="decimal"
                autoComplete="off"
                placeholder="5.0"
                value={entry.price}
                aria-invalid={Boolean(error)}
                aria-describedby={error ? "squad-purchase-error" : "squad-purchase-guide"}
                onChange={event => { setEntry({ ...entry, price: event.target.value }); setError(""); }}
                required
              />
              <p id="squad-purchase-guide">Enter what you paid, with up to one decimal place.</p>
            </>
          ) : (
            <div className="squad-replacement-price">
              <div><span>Purchase price</span><strong>{priceLabel(toTenths(entry.price))}</strong></div>
              <button type="button" onClick={() => setEntry({ ...entry, editPrice: true })}>Edit purchase price</button>
            </div>
          )}
          {error && <p className="error" id="squad-purchase-error" role="alert">{error}</p>}
          {replacing && (
            <div className="squad-replacement-budget squad-bank-preview">
              <dl>
                <div><dt>Bank before</dt><dd>{bank == null ? "Not set" : priceLabel(bank)}</dd></div>
                <div><dt>Selling {current.player.name}</dt><dd>{priceLabel(sellingPrice)}</dd></div>
                <div><dt>Bank after</dt><dd><strong aria-live="polite">
                  {balanceError ? balanceError : priceLabel(bankAfter)}
                </strong></dd></div>
              </dl>
              {budgetStatus && <p role="status">{budgetStatus}</p>}
              {budgetError && <button type="button" onClick={retry}>Retry budget</button>}
            </div>
          )}
          <div className="squad-price-actions">
            <button type="button" onClick={() => {
              setEntry(null);
              requestAnimationFrame(() => search.current?.focus());
            }}>{current ? "Back to replacements" : "Back to players"}</button>
            <button className="squad-primary" type="submit"
              disabled={replacing && (budget === null || Boolean(balanceError))}>
              {replacing ? "Confirm replacement" : editing ? "Update price" : "Confirm pick"}
            </button>
          </div>
        </form>
      ) : (
        <>
          {current && (
            <>
              <div className="squad-current-pick">
                <div><strong>{current.player.name}</strong><small>Paid £{current.price}m</small></div>
                <button type="button" onClick={() => choose(current.player, current.price)}>Edit price</button>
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
            {current && (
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
              onChange={event => setQuery(event.target.value)}
            />
            <div className="squad-result-heading">
              <p role="status">{results.length} {results.length === 1 ? "player" : "players"}</p>
              {results.length > 0 && <p>Market price</p>}
            </div>
          </div>
          <div className="squad-results" key={`${showAll}:${queryText}`}>
            {results.length ? results.map(player => (
              <button key={player.id} type="button" className="squad-result" onClick={() => choose(player)}>
                <span className="squad-club">{player.club}</span>
                <strong title={player.full_name}>{player.name}</strong>
                <span className="squad-market-price">
                  {priceLabel(marketPrices[player.id])}
                  {showAll && budget !== null && marketPrices[player.id] > budget && <small>Over budget</small>}
                </span>
              </button>
            )) : !(affordableOnly && loading) && (
              <div className="squad-no-results">
                <strong>{affordableOnly
                  ? budget === null ? "Affordability unavailable" : "No affordable players found"
                  : "No players found"}</strong>
                {affordableOnly && <p>Use Show all to browse eligible players.</p>}
                {queryText && (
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
