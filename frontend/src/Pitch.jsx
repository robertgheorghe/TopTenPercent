import { useLayoutEffect, useRef, useState } from "react";
import { ArrowUpRight, ArrowDownLeft, ArrowLeftRight, Check, ChevronRight, List, Plus, Undo2, X } from "lucide-react";
import { priceLabel } from "./prices.js";
import { clubName } from "./clubs.js";
import { availabilityInfo } from "./scouting.js";
import Shirt from "./Shirt.jsx";
import Segment from "./Segment.jsx";

const groups = [
  { position: 1, label: "Goalkeeper", count: 2 },
  { position: 2, label: "Defender", count: 5 },
  { position: 3, label: "Midfielder", count: 5 },
  { position: 4, label: "Forward", count: 3 },
];

export const slots = groups.flatMap(({ position, label, count }) =>
  Array.from({ length: count }, (_, index) => ({ position, label, name: `${label} ${index + 1}` })),
);

export function PitchMarkings() {
  return <div className="chalk" aria-hidden="true"><i /><span /><i /><b /><b /><b /><b /></div>;
}

function PitchIcon() {
  return (
    <svg
      data-icon="inline-start"
      width="17"
      height="17"
      viewBox="0 0 24 24"
      stroke="currentColor"
      strokeWidth="1.8"
      fill="none"
      aria-hidden="true"
    >
      <rect x="2" y="4" width="20" height="16" rx="2" />
      <circle cx="12" cy="12" r="3" />
      <path d="M12 4v5m0 6v5M2 9h3v6H2m20-6h-3v6h3" />
    </svg>
  );
}

export default function Pitch({
  picks,
  plan,
  onSale,
  onClear,
  planAction,
  players,
  active,
  onSelect,
  disabled,
  preview,
  currentValue,
  prices,
  stats,
  bank,
}) {
  const [view, setView] = useState("pitch");
  const list = useRef(null);
  const count = picks.filter((pick) => pick.player).length;
  useLayoutEffect(() => {
    const box = list.current;
    const selected = box?.querySelector("[aria-pressed=true]");
    if (!selected) return;
    const bounds = box.getBoundingClientRect();
    const row = selected.getBoundingClientRect();
    if (row.top < bounds.top) box.scrollTop += row.top - bounds.top;
    if (row.bottom > bounds.bottom) box.scrollTop += row.bottom - bounds.bottom;
  }, [view, active]);

  function renderSlot(slot, index) {
    const pick = picks[index];
    const player = players.get(pick.player);
    const name = player?.name ?? (pick.player ? `Player ${pick.player}` : "Add");
    const line = plan?.lines.find(item => item.index === index);
    const outgoing = line && !line.replacement;
    const arrow = outgoing ? <ArrowUpRight aria-hidden="true" /> : <ArrowDownLeft aria-hidden="true" />;
    const current = outgoing ? line.selling : prices[pick.player];
    const { warning, tone } = availabilityInfo(stats[pick.player]?.availability);
    const price = !pick.player ? slot.label : current == null ? "—" : priceLabel(current);
    const title = player
      ? [player.full_name, clubName(player.club), (outgoing ? "Outgoing, selling price " : line ? "Incoming, price " : "Current price ") + priceLabel(current), warning].filter(Boolean).join(" · ")
      : `Add ${slot.name}`;
    const action = outgoing ? "Undo sale of " : line ? "Remove replacement " : "Plan sale of ";
    const shirt = (
      <button
        id={`squad-slot-${index}`}
        type="button"
        className={view === "pitch" ? "slot" : undefined}
        title={title}
        aria-label={`${slot.name}, ${title}`}
        data-move={line ? outgoing ? "out" : "in" : undefined}
        aria-pressed={index === active}
        aria-controls={index === active ? "squad-picker" : undefined}
        disabled={disabled}
        onClick={(event) => onSelect(index, event.detail === 0)}
      >
        {player ? <Shirt player={player} warningTone={tone} /> : <Plus aria-hidden="true" />}
        {view === "pitch" ? (
          <>
            <span className="plate">
              <b>{name}</b>
              <small>{price}</small>
            </span>
            {line ? <span className="mark">{arrow}</span> : active === index && (
              <span className="mark">
                {preview ? <Check aria-hidden="true" /> : <ArrowLeftRight aria-hidden="true" />}
              </span>
            )}
          </>
        ) : (
          <>
            <b>{name}</b>
            <span>{player?.club}</span>
            <span>{slot.label}</span>
            <b>{pick.player ? price : "—"}</b>
            {line ? arrow : <ChevronRight aria-hidden="true" />}
          </>
        )}
      </button>
    );
    return (
      <div key={slot.name} className={view === "pitch" ? "kit-slot" : "list-slot"}>
        {shirt}
        {onSale && player && (
          <button type="button" className="kit-action" disabled={disabled}
            aria-label={action + player.full_name} title={action + name}
            onClick={() => line?.replacement ? onClear(index) : onSale(index)}>
            {outgoing ? <Undo2 aria-hidden="true" /> : <X aria-hidden="true" />}
          </button>
        )}
      </div>
    );
  }

  return (
    <section className="squad" data-preview={preview || undefined} aria-label="Squad">
      <div className="section-head">
        <div className="headtitle">
          <h2>{plan ? "Planned squad" : preview ? "After transfer" : "Your squad"}</h2>
          {!plan && !planAction && <span className="price-hint">Current price</span>}
        </div>
        {planAction}
        <Segment
          label="Squad view"
          value={view}
          onChange={setView}
          choices={[
            [
              "pitch",
              <>
                <PitchIcon />
                Pitch
              </>,
            ],
            [
              "list",
              <>
                <List data-icon="inline-start" />
                List
              </>,
            ],
          ]}
        />
      </div>
      {view === "pitch" ? (
        <div className="pitch">
          <PitchMarkings />
          {groups.map(({ position, label }) => (
            <div key={position} className="line" role="group" aria-label={label + "s"}>
              {slots.map((slot, index) => slot.position === position && renderSlot(slot, index))}
            </div>
          ))}
        </div>
      ) : (
        <div className="squad-list" ref={list}>
          {slots.map(renderSlot)}
        </div>
      )}
      <div className="ledger">
        {plan ? (
          <span>Sales<b>{priceLabel(plan.sales)}</b></span>
        ) : count === slots.length ? (
          <span>
            Squad value<b>{priceLabel(currentValue)}</b>
          </span>
        ) : (
          <span>
            Players picked
            <b>
              {count} / {slots.length}
            </b>
          </span>
        )}
        <span>
          {plan ? <>Purchases<b>{priceLabel(plan.costs)}</b></> :
            <>In the bank<b>{bank == null ? (preview ? "—" : "Not set") : priceLabel(bank)}</b></>}
        </span>
      </div>
    </section>
  );
}
