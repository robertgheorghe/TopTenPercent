import { useState } from "react";
import { ArrowRight, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { amountError, priceLabel, toMillions } from "./prices.js";
import { actualPlan, planBalance } from "./plan.js";
import { SquadDialog } from "./SquadEdit.jsx";
import { TransferTerms, useTransferTerms } from "./TransferTerms.jsx";
import "./plan.css";

const positions = ["", "GK", "DEF", "MID", "FWD"];

export function PlanBar({ plan, onClose, onReset, onReview, scouting }) {
  const open = plan.lines.filter(line => !line.replacement);
  const remaining = positions.slice(1).flatMap((label, i) => {
    const count = open.filter(line => line.out.position === i + 1).length;
    return count ? [count + " " + label] : [];
  });
  return (
    <div className="plan-bar">
      <div role="status">
        <strong className={plan.available < 0 ? "debt" : undefined}>
          {planBalance(plan.available)} {plan.available >= 0 && plan.available != null && (open.length ? "available" : "in bank")}
        </strong>
        <span>{remaining.length ? remaining.join(" · ") + " remaining" : "All slots filled"}</span>
      </div>
      {scouting && <Button variant="outline" onClick={onReview}>Review plan</Button>}
      <Button variant="ghost" onClick={onClose}>View saved squad</Button>
      {!!plan.lines.length && <Button variant="ghost" onClick={onReset}>Reset plan</Button>}
    </div>
  );
}

export function PlanReview({ plan, bank, onOpen, onUndo, onClear, onApply, busy }) {
  return (
    <section className="plan-review" aria-label="Review plan">
      <div className="section-head">
        <h2>Transfer plan</h2>
        <span>{plan.incoming.length} of {plan.lines.length} filled</span>
      </div>
      <p>Use × to sell another player or tap a shirt to scout replacements. Your saved squad stays unchanged.</p>
      <div className="plan-lines">
        {plan.lines.map(({ index, out, selling, replacement, cost }) => (
          <div key={out.id}>
            <span><b>{out.name}</b>{positions[out.position]} · {priceLabel(selling)}</span>
            <ArrowRight size={17} aria-hidden="true" />
            <button type="button" onClick={() => onOpen(index)}
              aria-label={replacement ? "Change " + replacement.name : "Replace " + out.name}>
              <b>{replacement?.name ?? "Find " + positions[out.position]}</b>
              {replacement ? priceLabel(cost) : "Open Scout"}
            </button>
            {replacement ? (
              <Button variant="ghost" size="icon-sm" onClick={() => onClear(index)}
                aria-label={"Remove " + replacement.name + " from plan"} title="Remove replacement"><X /></Button>
            ) : <span />}
            <Button variant="ghost" size="icon-sm" onClick={() => onUndo(index)}
              aria-label={"Undo sale of " + out.name} title="Undo move"><Undo2 /></Button>
          </div>
        ))}
      </div>
      <dl>
        <div><dt>Starting bank</dt><dd>{priceLabel(bank)}</dd></div>
        <div><dt>Sales</dt><dd>{priceLabel(plan.sales)}</dd></div>
        <div><dt>Purchases</dt><dd>{priceLabel(plan.costs)}</dd></div>
        <div><dt>{plan.lines.length > plan.incoming.length ? "Available" : "Bank after moves"}</dt>
          <dd className={plan.available < 0 ? "debt" : undefined}>{planBalance(plan.available)}</dd></div>
      </dl>
      {plan.available == null && <p>Missing prices. Refresh or enter actual prices when applying the plan.</p>}
      {!!plan.excess.length && <p className="error">More than three players from {plan.excess.join(", ")}.</p>}
      <Button disabled={busy || plan.lines.length !== plan.incoming.length} onClick={onApply}>
        Review actual prices
      </Button>
    </section>
  );
}

export function ApplyPlan({ plan, bank, calendar, onClose, onApply, busy }) {
  const [edits, setEdits] = useState({});
  const [error, setError] = useState("");
  const terms = useTransferTerms(calendar);
  const { moves, balance } = actualPlan(plan.lines, edits, bank);
  const blocked = busy || !terms.fields || !!plan.excess.length || balance == null ||
    balance < 0 || !!amountError(toMillions(balance), 0);

  function amount(out, player, kind, value) {
    const text = edits[out.id]?.[kind] ?? (value == null ? "" : toMillions(value));
    const sale = kind === "saleEdit";
    return (
      <label>
        <b>{player.name} · {player.club}</b>
        {sale ? "Sell" : "Buy"} (£m)
        <Input disabled={busy} inputMode="decimal" value={text} aria-invalid={!!amountError(text, 1)}
          onChange={event => {
            setEdits({ ...edits, [out.id]: { ...edits[out.id], [kind]: event.target.value } });
            setError("");
          }} />
      </label>
    );
  }

  async function apply() {
    if (blocked) return;
    try {
      await onApply({ ...terms.fields, moves });
    } catch (failure) {
      setError(failure.detail || "Couldn’t confirm the save. Check history before retrying.");
    }
  }

  return (
    <SquadDialog title="Apply plan" onClose={onClose} busy={busy}>
      <p>Only apply moves you’ve made in FPL. Check the actual prices below. Nothing is sent to FPL.</p>
      <div className="actual-prices">
        {plan.lines.map(({ out, replacement, selling, cost }) => (
          <div key={out.id}>
            {amount(out, out, "saleEdit", selling)}
            <ArrowRight size={17} aria-hidden="true" />
            {amount(out, replacement, "costEdit", cost)}
          </div>
        ))}
      </div>
      <div className="bank-summary" aria-live="polite">
        <span>Bank before <b>{priceLabel(bank)}</b></span>
        <span>Bank after <b className={balance < 0 ? "debt" : undefined}>{planBalance(balance)}</b></span>
      </div>
      {balance == null && <p className="error">Use positive prices with up to one decimal place.</p>}
      {balance > 2_147_483_647 && <p className="error">Bank too large. Check your prices.</p>}
      {!!plan.excess.length && <p className="error">More than three players from {plan.excess.join(", ")}.</p>}
      <TransferTerms terms={terms} count={moves.length} busy={busy} />
      {error && <p role="alert" className="error">{error}</p>}
      <div className="squad-price-actions">
        <Button variant="outline" disabled={busy} onClick={onClose}>Back to plan</Button>
        <Button onClick={apply} disabled={blocked}>{busy ? "Saving…" : "Apply plan"}</Button>
      </div>
    </SquadDialog>
  );
}
