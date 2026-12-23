import { useLayoutEffect, useRef, useState } from "react";
import { amountError, priceLabel, toMillions } from "./prices.js";
import { reviewAmounts } from "./scouting.js";

function fieldValue(edit, price) {
  return edit ?? (price == null ? "" : toMillions(price));
}

export default function TransferReview({
  current, player, logging, bank, sellingPrice, currentPrice, marketPrice, eligible,
  loading, budgetStatus, retry, onBack, onConfirm, busy,
}) {
  const [saleEdit, setSaleEdit] = useState(null);
  const [costEdit, setCostEdit] = useState(null);
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef(null);
  const firstInput = useRef(null);
  const editSale = logging && (editing || sellingPrice == null || saleEdit != null);
  const editCost = editing || marketPrice == null || costEdit != null;
  const signature = JSON.stringify([currentPrice, sellingPrice, marketPrice, bank]);
  const [reviewed, setReviewed] = useState(loading ? null : signature);
  const changed = !loading && reviewed !== null && reviewed !== signature;
  const { sale, cost, after } = reviewAmounts({ bank, sellingPrice, marketPrice, saleEdit, costEdit });
  const invalidBalance = after != null && (after < 0 || amountError(toMillions(after), 0));
  const blocked = busy || !eligible || changed || loading || after == null || Boolean(invalidBalance);

  useLayoutEffect(() => {
    if (!loading && reviewed === null) setReviewed(signature);
  }, [loading, reviewed, signature]);

  useLayoutEffect(() => {
    (firstInput.current || heading.current)?.focus();
  }, [editing]);

  async function submit(event) {
    event.preventDefault();
    if (blocked) return;
    setError("");
    try {
      await onConfirm({ sale, cost, after });
    } catch (failure) {
      setError(failure.detail || "Couldn’t confirm the save. Reload to check history before retrying.");
    }
  }

  function priceField(isSale) {
    const id = isSale ? "squad-sale-price" : "squad-purchase-price";
    const label = isSale ? "Selling price" : "Purchase price";
    const price = isSale ? sellingPrice : marketPrice;
    const edit = isSale ? saleEdit : costEdit;
    const value = fieldValue(edit, price);
    const invalid = edit !== null && amountError(value, 1);
    return (
      <div className="review-amount">
        {(isSale ? editSale : editCost) ? <>
          <label htmlFor={id}>{label} (£m)</label>
          <input id={id} ref={isSale || !editSale ? firstInput : undefined}
            inputMode="decimal" autoComplete="off" value={value} required
            aria-invalid={Boolean(invalid)} aria-describedby={id + "-guide"}
            onChange={event => {
              (isSale ? setSaleEdit : setCostEdit)(event.target.value);
              setError("");
            }} />
          <small id={id + "-guide"}>
            {invalid || (price == null ? "Enter the actual amount."
              : `${isSale ? "Calculated selling price" : "Current price"} ${priceLabel(price)}`)}
          </small>
        </> : <><span>{label}</span><strong>{priceLabel(price)}</strong></>}
      </div>
    );
  }

  return (
    <form className="squad-price-entry" onSubmit={submit} noValidate>
      <h4 tabIndex={-1} ref={heading}>
        {current.name} · {current.club} → {player.name} · {player.club}
      </h4>
      <p>{logging ? "Record a move you already made in FPL. Saving updates your local squad and history."
        : "This changes your draft only. Save the squad to keep it."}</p>
      <div className="review-prices">
        {priceField(true)}
        {priceField(false)}
      </div>
      {!editing && (logging || marketPrice != null) &&
        <button type="button" onClick={() => setEditing(true)}>
          {logging ? "Edit prices" : "Edit purchase price"}
        </button>}
      {(saleEdit !== null || costEdit !== null) &&
        <button type="button" onClick={() => { setSaleEdit(null); setCostEdit(null); setEditing(false); }}>
          Reset prices
        </button>}
      <div className="squad-replacement-budget squad-bank-preview">
        <dl>
          <div><dt>Bank before</dt><dd>{bank == null ? "Not set" : priceLabel(bank)}</dd></div>
          <div><dt>Max price</dt><dd>{priceLabel(bank != null && sale > 0 && Number.isInteger(sale) ? bank + sale : null)}</dd></div>
          <div><dt>Bank after</dt><dd><strong aria-live="polite">
            {after < 0 ? `Over by ${priceLabel(-after)}` : invalidBalance ? "Too large" : priceLabel(after)}
          </strong></dd></div>
        </dl>
        {(!logging || loading) && budgetStatus && <p role="status">{budgetStatus}</p>}
        {retry && <button type="button" onClick={retry}>Retry budget</button>}
      </div>
      {!eligible && <p role="alert" className="error">Club eligibility changed. Choose another replacement.</p>}
      {changed && <div>
        <p role="alert">FPL prices changed. Check the updated bank and any prices you entered.</p>
        <button type="button" onClick={() => setReviewed(signature)}>Accept updated prices</button>
      </div>}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="squad-price-actions">
        <button type="button" onClick={onBack} disabled={busy}>Back</button>
        <button className="squad-primary" type="submit" disabled={blocked}>
          {logging ? "Save transfer" : "Apply to draft"}
        </button>
      </div>
    </form>
  );
}
