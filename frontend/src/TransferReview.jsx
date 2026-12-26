import { useLayoutEffect, useRef, useState } from "react";
import { amountError, priceLabel, toMillions } from "./prices.js";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import Shirt from "./Shirt.jsx";
import { TransferTerms, useTransferTerms } from "./TransferTerms.jsx";

function fieldValue(edit, price) {
  return edit ?? (price == null ? "" : toMillions(price));
}

export default function TransferReview({
  current,
  player,
  bank,
  preview,
  amounts,
  onChange,
  restriction,
  onBack,
  onConfirm,
  busy,
  calendar,
}) {
  const terms = useTransferTerms(calendar);
  const { saleEdit, costEdit, sellingPrice, marketPrice } = preview;
  const { sale, cost, after } = amounts;
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef(null);
  const firstInput = useRef(null);
  const editSale = editing || sellingPrice == null || saleEdit != null;
  const editCost = editing || marketPrice == null || costEdit != null;
  const invalidBalance = after != null && (after < 0 || amountError(toMillions(after), 0));
  const [accepted, setAccepted] = useState(null);
  const checkKey = JSON.stringify([sale, cost]);
  const deviations = [
    ["Selling price", sale, sellingPrice],
    ["Purchase price", cost, marketPrice],
  ].filter(([, amount, reference]) => reference != null && amount > 0 && Math.abs(amount - reference) > 5);
  const needsCheck = deviations.length > 0 && !invalidBalance && after != null;
  const blocked =
    !terms.fields ||
    (needsCheck && accepted !== checkKey) ||
    busy ||
    Boolean(restriction) ||
    bank == null ||
    after == null ||
    Boolean(invalidBalance);

  useLayoutEffect(() => {
    (firstInput.current || heading.current)?.focus();
  }, [editing]);

  async function submit() {
    if (blocked) return;
    setError("");
    try {
      await onConfirm(terms.fields);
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
        {(isSale ? editSale : editCost) ? (
          <>
            <label htmlFor={id}>{label} (£m)</label>
            <Input
              id={id}
              ref={isSale || !editSale ? firstInput : undefined}
              inputMode="decimal"
              autoComplete="off"
              value={value}
              disabled={busy}
              required
              aria-invalid={Boolean(invalid)}
              aria-describedby={id + "-guide"}
              onChange={(event) => {
                onChange({ ...preview, [isSale ? "saleEdit" : "costEdit"]: event.target.value });
                setAccepted(null);
                setError("");
              }}
            />
            <small id={id + "-guide"}>
              {invalid ||
                (price == null
                  ? "Enter the actual amount."
                  : `${isSale ? "Calculated selling price" : "Current price"} ${priceLabel(price)}`)}
            </small>
          </>
        ) : (
          <>
            <span>{label}</span>
            <strong>{priceLabel(price)}</strong>
          </>
        )}
      </div>
    );
  }

  return (
    <section className="transfer-review">
      <form onSubmit={(event) => event.preventDefault()} noValidate>
        <h1 id="squad-picker-title" tabIndex={-1} ref={heading}>
          Transfer preview
        </h1>
        <div className="review-pair">
          {[current, player].map((pick, index) => (
            <div className="person" key={pick.id}>
              <Shirt player={pick} />
              <span>
                <b title={pick.full_name}>{pick.name}</b>
                <small>{pick.club}</small>
              </span>
              {index === 0 && <ArrowRight aria-label="replaced by" />}
            </div>
          ))}
        </div>
        <div className="review-prices">
          {priceField(true)}
          {priceField(false)}
        </div>
        {!editing && (!editSale || !editCost) && (
          <Button variant="outline" type="button" disabled={busy} onClick={() => setEditing(true)}>
            Edit prices
          </Button>
        )}
        {(saleEdit !== null || costEdit !== null) && (
          <Button
            variant="outline"
            type="button"
            disabled={busy}
            onClick={() => {
              setAccepted(null);
              onChange({ ...preview, saleEdit: null, costEdit: null });
              setError("");
              setEditing(false);
            }}
          >
            Reset prices
          </Button>
        )}
        <div className="squad-replacement-budget squad-bank-preview">
          <dl>
            <div>
              <dt>Bank before</dt>
              <dd>{bank == null ? "Not set" : priceLabel(bank)}</dd>
            </div>
            <div>
              <dt>Max price</dt>
              <dd>{priceLabel(bank != null && sale > 0 && Number.isInteger(sale) ? bank + sale : null)}</dd>
            </div>
            <div>
              <dt>Bank after</dt>
              <dd>
                <strong aria-live="polite">
                  {after < 0
                    ? `Over by ${priceLabel(-after)}`
                    : invalidBalance
                      ? "Too large"
                      : priceLabel(after)}
                </strong>
              </dd>
            </div>
          </dl>
        </div>
        <TransferTerms terms={terms} count={1} busy={busy} />
        {bank == null && <p role="alert">Set your bank balance on the pitch first.</p>}
        {restriction && (
          <p id="transfer-club-restriction" role="alert" className="error">
            {restriction.message}
          </p>
        )}
        {needsCheck && (
          <div className="check-prices">
            {deviations.map(([label, amount, reference]) => (
              <p key={label}>
                {label} is {priceLabel(Math.abs(amount - reference))} {amount > reference ? "above" : "below"}{" "}
                the default.
              </p>
            ))}
            <label>
              <input
                type="checkbox"
                disabled={busy}
                checked={accepted === checkKey}
                onChange={(event) => setAccepted(event.target.checked ? checkKey : null)}
              />{" "}
              I checked these prices
            </label>
          </div>
        )}
        {error && (
          <p role="alert" className="error">
            {error}
          </p>
        )}
        <p>
          Confirm only after making this transfer in FPL. This updates your local squad, bank and transfer
          history.
        </p>
        <div className="squad-price-actions">
          <Button variant="outline" type="button" onClick={onBack} disabled={busy}>
            Undo
          </Button>
          <Button
            type="button"
            onClick={submit}
            disabled={blocked}
            aria-describedby={restriction ? "transfer-club-restriction" : undefined}
          >
            Confirm transfer
          </Button>
        </div>
      </form>
    </section>
  );
}
