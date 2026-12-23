import { TabsContent } from "@/components/ui/tabs";
import { priceLabel } from "./prices.js";

export default function SquadDetails({ picks, players, market, sales, history }) {
  function name(id) {
    const player = players.get(String(id));
    return player ? `${player.full_name} · ${player.club}` : `Player ${id}`;
  }
  return (
    <>
      <TabsContent value="values" className="squad-details">
        <h1>Player values</h1>
        {!picks.some((pick) => pick.player) ? (
          <p>Pick players in Transfers to see their values.</p>
        ) : (
          <table>
            <caption>Draft squad · prices in £m</caption>
            <thead>
              <tr>
                <th scope="col">Player</th>
                <th scope="col">Purchase price</th>
                <th scope="col">Current price</th>
                <th scope="col">Selling price</th>
              </tr>
            </thead>
            <tbody>
              {picks.map(
                ({ player, price }, index) =>
                  player && (
                    <tr key={player}>
                      <th scope="row">{name(player)}</th>
                      <td>£{price}m</td>
                      <td>{priceLabel(market[player])}</td>
                      <td>{priceLabel(sales[index])}</td>
                    </tr>
                  ),
              )}
            </tbody>
          </table>
        )}
      </TabsContent>
      <TabsContent value="history" className="squad-details">
        <h1>Transfer history ({history.length})</h1>
        {history.length === 0 ? (
          <p>No completed transfers recorded.</p>
        ) : (
          <ol>
            {history.map((move) => (
              <li key={move.id}>
                <time dateTime={move.recorded_at}>
                  {new Date(move.recorded_at).toLocaleString("en-GB", {
                    dateStyle: "medium",
                    timeStyle: "short",
                  })}
                </time>
                <strong>
                  {players.get(String(move.outgoing)).full_name} →{" "}
                  {players.get(String(move.incoming)).full_name}
                </strong>
                <span>
                  Selling price {priceLabel(move.selling_price)} · Purchase price {priceLabel(move.purchase_price)}
                </span>
                <span>
                  In the bank {priceLabel(move.bank_before)} → {priceLabel(move.bank_after)}
                </span>
              </li>
            ))}
          </ol>
        )}
      </TabsContent>
    </>
  );
}
