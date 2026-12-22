import { useLayoutEffect, useRef, useState } from "react";
import { amountError, priceLabel, toMillions } from "./prices.js";
import { reviewAmounts } from "./scouting.js";

function fieldValue(edit, price) {
  return edit ?? (price == null ? "" : toMillions(price));
}

export default function TransferReview({
  current, player, bank, sellingPrice, currentPrice, marketPrice, eligible,
  loading, budgetStatus, retry, onBack, onConfirm, busy,
}) {
  const [costEdit, setCostEdit] = useState(null);
  const [editing, setEditing] = useState(false);
  const heading = useRef(null);
  const firstInput = useRef(null);
  const editCost = editing || marketPrice == null || costEdit != null;
  const signature = JSON.stringify([currentPrice, sellingPrice, marketPrice, bank]);
  const [reviewed, setReviewed] = useState(loading ? null : signature);
  const changed = !loading && reviewed !== null && reviewed !== signature;
  const { sale, cost, after } = reviewAmounts({ bank, sellingPrice, marketPrice, costEdit });
  const invalidBalance = after != null && (after < 0 || amountError(toMillions(after), 0));
  const blocked = busy || !eligible || changed || loading || after == null || Boolean(invalidBalance);

  useLayoutEffect(() => {
    if (!loading && reviewed === null) setReviewed(signature);
  }, [loading, reviewed, signature]);

  useLayoutEffect(() => {
    (firstInput.current || heading.current)?.focus();
  }, [editing]);

  function submit(event) {
    event.preventDefault();
    if (!blocked) onConfirm({ cost, after });
  }

  const value = fieldValue(costEdit, marketPrice);
  const invalid = costEdit !== null && amountError(value, 1);
  return (
    <form className="squad-price-entry" onSubmit={submit} noValidate>
      <h4 tabIndex={-1} ref={heading}>
        {current.name} · {current.club} → {player.name} · {player.club}
      </h4>
      <p>This changes your draft only. Save the squad to keep it.</p>
      <div className="review-prices">
        <div className="review-amount"><span>Selling price</span><strong>{priceLabel(sellingPrice)}</strong></div>
        <div className="review-amount">
          {editCost ? <>
            <label htmlFor="squad-purchase-price">Purchase price (£m)</label>
            <input id="squad-purchase-price" ref={firstInput} inputMode="decimal" autoComplete="off"
              value={value} required aria-invalid={Boolean(invalid)} aria-describedby="price-guide"
              onChange={event => { setCostEdit(event.target.value); }} />
            <small id="price-guide">{invalid || (marketPrice == null ? "Enter the actual amount."
              : `Market price ${priceLabel(marketPrice)}`)}</small>
          </> : <><span>Purchase price</span><strong>{priceLabel(marketPrice)}</strong></>}
        </div>
      </div>
      {!editing && marketPrice != null &&
        <button type="button" onClick={() => setEditing(true)}>
          Edit purchase price
        </button>}
      {costEdit !== null &&
        <button type="button" onClick={() => { setCostEdit(null); setEditing(false); }}>
          Reset prices
        </button>}
      <div className="squad-replacement-budget squad-bank-preview">
        <dl>
          <div><dt>Bank before</dt><dd>{bank == null ? "Not set" : priceLabel(bank)}</dd></div>
          <div><dt>Max buy</dt><dd>{priceLabel(bank != null && sale > 0 && Number.isInteger(sale) ? bank + sale : null)}</dd></div>
          <div><dt>Bank after</dt><dd><strong aria-live="polite">
            {after < 0 ? `Over by ${priceLabel(-after)}` : invalidBalance ? "Too large" : priceLabel(after)}
          </strong></dd></div>
        </dl>
        {budgetStatus && <p role="status">{budgetStatus}</p>}
        {retry && <button type="button" onClick={retry}>Retry budget</button>}
      </div>
      {!eligible && <p role="alert" className="error">Club eligibility changed. Choose another replacement.</p>}
      {changed && <div>
        <p role="alert">FPL prices changed. Check the updated bank and any prices you entered.</p>
        <button type="button" onClick={() => setReviewed(signature)}>Accept updated prices</button>
      </div>}
      <div className="squad-price-actions">
        <button type="button" onClick={onBack} disabled={busy}>Back</button>
        <button className="squad-primary" type="submit" disabled={blocked}>
          Apply to draft
        </button>
      </div>
    </form>
  );
}
