import { useLayoutEffect, useState } from "react";
import { ArrowDown, ArrowUp, ChevronRight, Info, Plus, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Table, TableHeader, TableBody, TableHead, TableRow, TableCell } from "@/components/ui/table";
import Shirt from "./Shirt.jsx";
import { priceLabel } from "./prices.js";
import { availabilityInfo, shortlistWindow } from "./scouting.js";

export const columns = {
  price: ["Price", "Current price"],
  ownership: ["Sel. %", "Percentage of FPL managers who selected this player"],
  form: ["Form", "Average points over the last five appearances, or fewer if available"],
  points_per_game: ["PPG", "Points per game, calculated over appearances"],
  total_points: ["Total pts", "Total points this season"],
};

function metric(key, price, stats) {
  const value = key === "price" ? price : stats?.[key];
  const average = key === "form" || key === "points_per_game";
  if (value == null) {
    const reason = average && stats?.unreconciled ? "Unverified" : "Unavailable";
    return (
      <span title={reason} aria-label={reason}>
        —
      </span>
    );
  }
  if (key === "price") return priceLabel(value);
  if (key === "total_points") return value;
  const apps = key === "form" ? Math.min(5, stats.appearances) : stats.appearances;
  const sample = average && apps ? `Based on ${apps} appearances` : undefined;
  return (
    <span title={sample}>
      {value.toFixed(1)}
      {key === "ownership" && "%"}
      {sample && <span className="sr-only"> {sample}</span>}
    </span>
  );
}

// Fit complete rows between the pinned player and the bottom of the pitch.
function usePage(list, count, scroll, visible) {
  const [page, setPage] = useState(null);
  useLayoutEffect(() => {
    const box = list.current;
    if (!visible || !count || !box) return;
    let height, room;
    function update(top) {
      if (!height || room <= 0) return;
      const start = Math.ceil((top - 1) / height);
      const end = Math.min(count, Math.floor((top + room + 1) / height));
      const before = top > 1;
      const more = count * height - room > top + 1;
      setPage(previous =>
        previous?.start === start && previous.end === end && previous.before === before && previous.more === more
          ? previous
          : { start, end, before, more },
      );
    }
    function fit() {
      if (!box.clientHeight) return;
      const firstRow = box.querySelector(".option");
      room = box.clientHeight - firstRow.offsetTop;
      const rows = Math.max(1, Math.min(Math.floor(room / 48), Math.round(room / 52)));
      // Use exact fractions of a pixel so hundreds of skipped rows don't accumulate rounding errors.
      height = Math.max(48, Math.floor((room / rows) * 16) / 16);
      box.style.setProperty("--row", height + "px");
      if (scroll.current) {
        box.scrollTop = scroll.current;
        scroll.current = box.scrollTop;
      }
      update(scroll.current);
    }
    function onScroll() {
      if (!box.clientHeight) return;
      scroll.current = box.scrollTop;
      update(scroll.current);
    }
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(box);
    box.addEventListener("scroll", onScroll);
    return () => {
      observer.disconnect();
      box.removeEventListener("scroll", onScroll);
    };
  }, [list, count, scroll, visible]);
  return page;
}

export default function ScoutTable({
  current,
  results,
  prices,
  stats,
  budget,
  sort,
  stat,
  restriction,
  onSort,
  onOpen,
  onInfo,
  onAdd,
  onMove,
  list,
  scroll,
  visible,
  children,
}) {
  const keys = current ? Object.keys(columns) : ["price"];
  const sorted = sort.column === "price" ? "price" : stat;
  const page = usePage(list, results.length, scroll, visible);
  const { first, after } = shortlistWindow(results.length, page);
  const headerRows = current ? 2 : 1;

  function shift(forward) {
    const index = forward ? Math.min(results.length - 1, page.end) : Math.max(0, page.start - 1);
    const row = list.current.querySelector(`[aria-rowindex="${headerRows + index + 1}"]`);
    list.current.scrollTop = forward
      ? row.offsetTop - list.current.querySelector(".option").offsetTop
      : row.offsetTop + row.offsetHeight - list.current.clientHeight;
    row.querySelector(".scout-result-button").focus({ preventScroll: true });
  }

  function renderRow(player, index) {
    const fixed = player === current;
    const price = prices[player.id];
    const over = !fixed && budget != null && price != null && price > budget;
    const blocked = !fixed && restriction?.(player);
    const { warning, tone } = availabilityInfo(stats[player.id]?.availability);
    const warningLabel = warning && (
      <span className="scout-warning" data-availability={tone} title={warning}>
        <TriangleAlert aria-hidden="true" />{warning}
      </span>
    );
    const id = "scout-" + player.id;
    const descriptions = keys.map((key) => id + key);
    if (blocked) descriptions.push(id + "-club");
    return (
      <TableRow
        key={player.id}
        aria-rowindex={headerRows + index + 1}
        className={fixed ? "baseline" : "option"}
        onClick={fixed ? undefined : () => onOpen(player)}
      >
        <TableHead scope="row">
          <div className={onInfo ? "player-with-info" : undefined}>
            {onInfo && (
              <button
                id={`player-info-${player.id}`}
                className="player-info-button"
                type="button"
                aria-haspopup="dialog"
                aria-label={`View ${player.full_name} details`}
                title="Player details"
                onClick={(event) => {
                  event.stopPropagation();
                  onInfo(player);
                }}
              >
                <Info aria-hidden="true" />
              </button>
            )}
            {onAdd && !fixed && (
              <button className="plan-add" type="button" title="Add to plan"
                aria-label={"Add " + player.full_name + " to plan"}
                onClick={event => { event.stopPropagation(); onAdd(player); }}>
                <Plus size={18} aria-hidden="true" />
              </button>
            )}
            {fixed ? (
              <span>
                <span className="keeper">
                  <span>Keep</span>
                  <b title={player.full_name}>{player.name}</b>
                </span>
                {warningLabel}
              </span>
            ) : (
              <button
                id={`compare-${player.id}`}
                className="scout-result-button"
                type="button"
                title={player.full_name}
                aria-label={[`${current ? "Compare" : "Select"} ${player.full_name}`, player.club, warning].filter(Boolean).join(", ")}
                aria-describedby={descriptions.join(" ")}
                onKeyDown={(event) => onMove(event, index)}
              >
                <span className="person">
                  <Shirt player={player} />
                  <span>
                    <b>{player.name}</b>
                    <small>
                      {player.club}
                      {blocked && <span id={id + "-club"} className="club-restriction">{blocked.label}</span>}
                    </small>
                  </span>
                </span>
                {warningLabel}
              </button>
            )}
          </div>
        </TableHead>
        {keys.map((key) => (
          <TableCell
            key={key}
            id={id + key}
            data-sort={sorted === key}
            data-column={key}
            data-metric={stat === key}
            className={key === "price" && over ? "debt" : undefined}
          >
            <span className="sr-only">{columns[key][0]} </span>
            {metric(key, price, stats[player.id])}
            {key === "price" && over && (
              <small>
                {priceLabel(price - budget)} over<span className="sr-only"> budget</span>
              </small>
            )}
          </TableCell>
        ))}
        {!onInfo && <TableCell>{!fixed && <ChevronRight aria-hidden="true" />}</TableCell>}
      </TableRow>
    );
  }

  return (
    <div className="results">
      <Table
        containerRef={list}
        aria-rowcount={headerRows + results.length}
        className={onInfo ? "has-player-info" : undefined}
        aria-label={current ? "Your player and replacement candidates" : "Available players"}
      >
        <TableHeader>
          <TableRow aria-rowindex={1}>
            <TableHead scope="col">
              Player{" "}
              <span aria-live="polite" className="count">
                ({results.length})
              </span>
            </TableHead>
            {keys.map((key) => (
              <TableHead
                scope="col"
                key={key}
                data-column={key}
                data-metric={stat === key}
                aria-sort={sorted === key ? (sort.ascending ? "ascending" : "descending") : "none"}
              >
                <button
                  type="button"
                  aria-label={columns[key][1]}
                  title={columns[key][1]}
                  onClick={() => onSort(key)}
                >
                  {columns[key][0]}
                  {sorted === key && (sort.ascending ? <ArrowUp /> : <ArrowDown />)}
                </button>
              </TableHead>
            ))}
            {!onInfo && <TableHead aria-label={current ? "Compare" : "Select"} />}
          </TableRow>
        </TableHeader>
        <TableBody>
          {current && renderRow(current, -1)}
          {results.length > 0 && renderRow(results[0], 0)}
          {first > 1 && (
            <tr aria-hidden="true" style={{ height: `calc(var(--row) * ${first - 1})` }} />
          )}
          {results.slice(first, after).map((player, i) => renderRow(player, first + i))}
          {after < results.length && (
            <tr aria-hidden="true" style={{ height: `calc(var(--row) * ${results.length - after})` }} />
          )}
        </TableBody>
      </Table>
      {!results.length && children}
      {results.length > 0 && page && (
        <div className="pager">
          <span>
            {page.end > page.start && `${page.start + 1}–${page.end} of `}
            {results.length} {results.length === 1 ? "player" : "players"}
          </span>
          {(page.before || page.more) && (
            <>
              <Button
                variant="ghost"
                size="icon-xs"
                disabled={!page.before}
                aria-label="Previous players"
                onClick={() => shift(false)}
              >
                <ArrowUp />
              </Button>
              <Button
                variant="ghost"
                size="icon-xs"
                disabled={!page.more}
                aria-label="More players"
                onClick={() => shift(true)}
              >
                <ArrowDown />
              </Button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
