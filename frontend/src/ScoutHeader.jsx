import { useRef, useState } from "react";
import { Equal, Info, Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { columns } from "./ScoutTable.jsx";
import { clubName } from "./clubs.js";
import { priceLabel, toTenths } from "./prices.js";
import Shirt from "./Shirt.jsx";

export default function ScoutHeader({
  current,
  slot,
  bank,
  currentPrice,
  sellingPrice,
  budget,
  onEdit,
  onCorrect,
  closeButton,
  close,
  busy,
  title,
  budgetStatus,
  retry,
}) {
  const [guide, setGuide] = useState(false);
  const popup = useRef(null);
  function open(stats) {
    setGuide(stats);
    popup.current.showModal();
  }
  function act(action) {
    popup.current.close();
    action();
  }
  const player = current?.player;
  const amounts = [
    ["Selling price", sellingPrice, "SP"],
    ["In the bank", bank],
    ["Max price", budget],
  ];
  return (
    <>
      <div className="section-head">
        <h1 id="squad-picker-title">{title}</h1>
        {current && (
          <Button variant="ghost" size="sm" onClick={() => open(true)}>
            <Info data-icon="inline-start" />
            Stats guide
          </Button>
        )}
        <Button
          ref={closeButton}
          disabled={busy}
          variant="ghost"
          size="icon-sm"
          aria-label="Back to pitch"
          title="Back to pitch"
          onClick={close}
        >
          <X />
        </Button>
      </div>
      {current && (
        <>
          <div className="budget">
            <button className="bio" type="button" onClick={() => open(false)} title={player.full_name}>
              <Shirt player={player} />
              <span>
                <b>{player.full_name}</b>
                <small>
                  {clubName(player.club)} · {slot.label}
                </small>
                <span className="price-link">
                  <Info aria-hidden="true" />
                  Price details
                </span>
              </span>
            </button>
            <div className="equation" aria-live="polite">
              {amounts.map(([label, value], index) => (
                <div key={label}>
                  {index === 1 && <Plus aria-hidden="true" />}
                  {index === 2 && <Equal aria-hidden="true" />}
                  <span>
                    {label}
                    <b>{value == null ? <span aria-label="Unavailable">—</span> : priceLabel(value)}</b>
                  </span>
                </div>
              ))}
            </div>
          </div>
          {budgetStatus && (
            <p className="data-note" role="status">
              {budgetStatus}
              {retry && (
                <Button variant="outline" size="sm" onClick={retry}>
                  Retry budget
                </Button>
              )}
            </p>
          )}
          <dialog
            ref={popup}
            className="help"
            aria-labelledby="help-title"
            onCancel={(event) => event.stopPropagation()}
            onKeyDown={(event) => event.stopPropagation()}
          >
            <h2 id="help-title">{guide ? "Stats guide" : "Price details"}</h2>
            {guide ? (
              <>
                <dl className="guide">
                  {Object.values(columns).map(([name, description]) => (
                    <div key={name}>
                      <dt>{name}</dt>
                      <dd>{description}</dd>
                    </div>
                  ))}
                </dl>
                <p>
                  A dash means the figure is unavailable. Averages are withheld if the appearances cannot be
                  verified.
                </p>
                <p>
                  Press <kbd>/</kbd> to search. Use the arrow keys to browse and Enter to compare. Escape
                  returns to Scout, clears a search or closes the picker.
                </p>
              </>
            ) : (
              <>
                <p>
                  {player.full_name} · {clubName(player.club)}
                </p>
                <dl className="guide">
                  {[
                    ["Purchase price", toTenths(current.price), "PP"],
                    ["Current price", currentPrice, "CP"],
                    ...amounts,
                  ].map(([name, amount, abbreviation]) => (
                    <div key={name}>
                      <dt>{abbreviation ? `${name} (${abbreviation})` : name}</dt>
                      <dd>{priceLabel(amount)}</dd>
                    </div>
                  ))}
                </dl>
                <p>
                  You keep half of any price rise, rounded down to the nearest £0.1m. If the price falls, you
                  sell at the current price.
                </p>
              </>
            )}
            <div className="help-actions">
              {!guide && (
                <>
                  <Button variant="outline" onClick={() => act(onEdit)}>
                    Edit purchase price
                  </Button>
                  <Button variant="outline" onClick={() => act(onCorrect)}>
                    Correct pick
                  </Button>
                </>
              )}
              <Button onClick={() => popup.current.close()}>Close</Button>
            </div>
          </dialog>
        </>
      )}
    </>
  );
}
