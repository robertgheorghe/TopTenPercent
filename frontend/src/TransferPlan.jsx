import { ArrowRight, Undo2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { priceLabel } from "./prices.js";
import { planBalance } from "./plan.js";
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

export function PlanReview({ plan, bank, onOpen, onUndo, onClear }) {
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
      {plan.available == null && <p className="error">Missing prices. Refresh prices or change your picks.</p>}
      {!!plan.excess.length && <p className="error">More than three players from {plan.excess.join(", ")}.</p>}
    </section>
  );
}
