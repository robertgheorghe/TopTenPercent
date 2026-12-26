import { useState } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, ArrowRight, Pencil } from "lucide-react";
import { TabsContent } from "@/components/ui/tabs";
import { Button } from "@/components/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { priceLabel, toMillions } from "./prices.js";
import { sortedValues } from "./values.js";
import { historyBatches } from "./plan.js";
import { hitLabel } from "./TransferTerms.jsx";
import Shirt from "./Shirt.jsx";
import "./details.css";

const columns = [
  ["player", "Player", "Player"],
  ["purchase", "Purchase price", "PP"],
  ["current", "Current price", "Price"],
  ["selling", "Selling price", "SP"],
  ["change", "Price change", "+/−"],
];
const month = new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric" });
const date = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
});

function Identity({ player, id }) {
  if (!player) return <b>Player {id}</b>;
  return (
    <span className="identity" title={player.full_name}>
      <Shirt player={player} />
      <span>
        <b>{player.name}</b>
        <small>
          {player.club} · {["", "GKP", "DEF", "MID", "FWD"][player.position]}
        </small>
      </span>
    </span>
  );
}

function Money({ amount, signed = false }) {
  if (amount == null) return <span aria-label="Unavailable">—</span>;
  const sign = !signed || !amount ? "" : amount > 0 ? "+" : "−";
  return (
    <span data-direction={sign}>
      <span className="unit">{sign}£</span>
      <span className="compact">{sign}</span>
      {toMillions(Math.abs(amount))}
      <span className="unit">m</span>
    </span>
  );
}

function History({ history, players }) {
  const groups = new Map();
  for (const move of historyBatches(history)) {
    const key = month.format(new Date(move.recorded_at));
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(move);
  }
  return (
    <TabsContent value="history" className="squad-details">
      <header>
        <h1>Transfer history</h1>
        <span>
          {history.length} {history.length === 1 ? "transfer" : "transfers"}
        </span>
      </header>
      {!history.length ? (
        <div className="details-empty">
          <h2>No confirmed transfers yet</h2>
          <p>Transfers you confirm appear here. Manual squad corrections stay out of history.</p>
        </div>
      ) : (
        <>
          <p>Newest first, by date recorded. Shirts and clubs reflect the latest player data.</p>
          {Array.from(groups, ([label, moves]) => (
            <section className="history-month" key={label}>
              <h2>{label}</h2>
              <ol>
                {moves.map((move) => (
                  <li key={move.id}>
                    <div>
                      {move.gameweek && <b>GW{move.gameweek} · {move.moves.length} {move.moves.length === 1 ? "move" : "moves"}</b>}
                      <time dateTime={move.recorded_at}>{date.format(new Date(move.recorded_at))}</time>
                    </div>
                    <div className="history-batch">
                      {move.moves.map(line => (
                        <div className="movement" key={line.id}>
                          {["outgoing", "incoming"].map((key, i) => (
                            <div key={key}>
                              <small>{i ? "In" : "Out"}</small>
                              <Identity id={line[key]} player={players.get(String(line[key]))} />
                              <span>
                                <small>{i ? "Purchase price" : "Selling price"}</small>{" "}
                                {priceLabel(i ? line.purchase_price : line.selling_price)}
                              </span>
                            </div>
                          ))}
                        </div>
                      ))}
                    </div>
                    <div className="impact">
                      <small>In the bank</small>
                      <strong>
                        {priceLabel(move.bank_before)} <ArrowRight aria-label="to" />{" "}
                        {priceLabel(move.bank_after)}
                      </strong>
                      <Money amount={move.bank_after - move.bank_before} signed />
                      {move.free_before != null && <small>Free transfers {move.free_before} → {move.free_after}</small>}
                      {move.gameweek && <small>Estimated hit {hitLabel(move.estimated_hit)}</small>}
                    </div>
                  </li>
                ))}
              </ol>
            </section>
          ))}
        </>
      )}
    </TabsContent>
  );
}

export default function SquadDetails({
  values: { rows, size, current },
  players,
  history,
  bank,
  dirty,
  preview,
  onEdit,
}) {
  const [sort, setSort] = useState({ key: null, ascending: true });
  return (
    <>
      <TabsContent value="values" className="squad-details">
        <header>
          <h1>Player values</h1>
          <span>
            {rows.length} / {size} players
          </span>
        </header>
        {preview ? (
          <p>Showing your saved squad. Return to Transfers to confirm or undo the preview.</p>
        ) : (
          dirty && <p>Includes unsaved changes. Save your squad in Transfers to keep them.</p>
        )}
        {!rows.length ? (
          <div className="details-empty">
            <h2>No players selected</h2>
            <p>Choose players in Transfers to see their prices here.</p>
          </div>
        ) : (
          <>
            <dl className="value-totals">
              {[
                ["Squad value", current],
                ["In the bank", bank],
              ].map(([label, value]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{value == null ? "—" : priceLabel(value)}</dd>
                </div>
              ))}
            </dl>
            {current == null && (
              <p>
                {rows.length < size
                  ? "Select all 15 players to see squad totals."
                  : "Some prices are unavailable. Refresh to check for updates."}
              </p>
            )}
            <p className="compact">Prices in £m · PP purchase · SP selling</p>
            <Table className="value-list" aria-label="Player values in millions of pounds">
              <TableHeader>
                <TableRow>
                  {columns.map(([key, label, short]) => {
                    const active = sort.key === key;
                    const Icon = !active ? ArrowUpDown : sort.ascending ? ArrowUp : ArrowDown;
                    return (
                      <TableHead
                        key={key}
                        scope="col"
                        aria-sort={active ? (sort.ascending ? "ascending" : "descending") : undefined}
                      >
                        <button
                          type="button"
                          aria-label={label}
                          onClick={() =>
                            setSort({ key, ascending: active ? !sort.ascending : key === "player" })
                          }
                        >
                          <span className="unit">{label}</span>
                          <span className="compact">{short}</span>
                          <Icon aria-hidden="true" />
                        </button>
                      </TableHead>
                    );
                  })}
                </TableRow>
              </TableHeader>
              <TableBody>
                {sortedValues(rows, sort.key, sort.ascending, players).map((row) => {
                  const player = players.get(row.player);
                  return (
                    <TableRow key={row.player}>
                      <th scope="row">
                        <Identity player={player} id={row.player} />
                      </th>
                      <TableCell>
                        {onEdit && player ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={
                              "Edit purchase price for " + player.full_name + ", " + priceLabel(row.purchase)
                            }
                            id={`purchase-price-${row.index}`}
                            onClick={() => onEdit(row.index)}
                          >
                            <Money amount={row.purchase} />
                            <Pencil data-icon="inline-end" />
                          </Button>
                        ) : (
                          <Money amount={row.purchase} />
                        )}
                      </TableCell>
                      <TableCell>
                        <Money amount={row.current} />
                      </TableCell>
                      <TableCell>
                        <b>
                          <Money amount={row.selling} />
                        </b>
                      </TableCell>
                      <TableCell>
                        <Money amount={row.change} signed />
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
            <p>Price change is current price minus purchase price.</p>
          </>
        )}
      </TabsContent>
      <History history={history} players={players} />
    </>
  );
}
