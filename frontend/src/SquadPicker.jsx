import { useLayoutEffect, useRef, useState } from "react";
import { toMillions } from "./prices.js";

const mobilePicker = "(max-width: 44rem)";

function searchText(value) {
  return value.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
}

export default function SquadPicker({ slot, current, players, marketPrices, onClose, onConfirm, amountError }) {
  const [query, setQuery] = useState("");
  const [entry, setEntry] = useState(null);
  const [error, setError] = useState("");
  const dialog = useRef(null);
  const search = useRef(null);
  const closeButton = useRef(null);
  const priceInput = useRef(null);
  const queryText = searchText(query.trim());
  const results = players
    .filter(player =>
      searchText([player.name, player.full_name, player.club].join(" ")).includes(queryText),
    )
    .sort((a, b) => (marketPrices[b.id] ?? -1) - (marketPrices[a.id] ?? -1));

  useLayoutEffect(() => {
    const picker = dialog.current;
    const mobile = window.matchMedia(mobilePicker);
    function showPicker() {
      if (picker.open) picker.close();
      if (mobile.matches) picker.showModal();
      else picker.show();
      const focusTarget = priceInput.current || (mobile.matches ? closeButton.current : search.current);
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
    setEntry({ player, price });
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
    onConfirm({ player: String(entry.player.id), price: entry.price.trim() });
    close();
  }

  useLayoutEffect(() => {
    if (entry && priceInput.current !== document.activeElement) {
      priceInput.current?.focus();
    }
  }, [entry]);

  const editing = current && entry?.player.id === current.player.id;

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
          <p>{entry ? editing ? "Edit your pick" : "Enter what you paid"
            : current ? "Find a replacement" : "Choose a player for this slot"}</p>
        </div>
        <button ref={closeButton} type="button" onClick={close}>Back to pitch</button>
      </header>
      {entry ? (
        <form className="squad-price-entry" onSubmit={confirm} noValidate>
          <p className="squad-picked-player"><strong>{entry.player.name}</strong> <span>{entry.player.club}</span></p>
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
          {error && <p className="error" id="squad-purchase-error" role="alert">{error}</p>}
          <div className="squad-price-actions">
            <button type="button" onClick={() => {
              setEntry(null);
              requestAnimationFrame(() => search.current?.focus());
            }}>{current ? "Back to replacements" : "Back to players"}</button>
            <button className="squad-primary" type="submit">{editing ? "Update price" : "Confirm pick"}</button>
          </div>
        </form>
      ) : (
        <>
          {current && (
            <div className="squad-current-pick">
              <div><strong>{current.player.name}</strong><small>Paid £{current.price}m</small></div>
              <button type="button" onClick={() => choose(current.player, current.price)}>Edit price</button>
            </div>
          )}
          <div className="squad-search">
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
          <div className="squad-results" key={queryText}>
            {results.length ? results.map(player => (
              <button key={player.id} type="button" className="squad-result" onClick={() => choose(player)}>
                <span className="squad-club">{player.club}</span>
                <strong title={player.full_name}>{player.name}</strong>
                <span className="squad-market-price">
                  {marketPrices[player.id] == null ? "Unavailable" : `£${toMillions(marketPrices[player.id])}m`}
                </span>
              </button>
            )) : (
              <div className="squad-no-results">
                <strong>No players found</strong>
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
