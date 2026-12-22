import { priceLabel } from "./prices.js";

export default function SquadDetails({ picks, players, market, sales, history }) {
  function name(id) {
    const player = players.get(String(id));
    return player ? `${player.full_name} · ${player.club}` : `Player ${id}`;
  }
  return (
    <div className="squad-details">
      <details>
        <summary>Player values</summary>
        <table>
          <caption>Draft squad · prices in £m</caption>
          <thead><tr><th scope="col">Player</th><th scope="col">Paid</th>
            <th scope="col">Market</th><th scope="col">Sell</th></tr></thead>
          <tbody>
            {picks.map(({ player, price }, index) => player && (
              <tr key={player}>
                <th scope="row">{name(player)}</th>
                <td>£{price}m</td><td>{priceLabel(market[player])}</td><td>{priceLabel(sales[index])}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
      <details>
        <summary>Transfer history ({history.length})</summary>
        {history.length === 0 ? <p>No completed transfers recorded.</p> :
          <ol>
            {history.map(move => (
              <li key={move.id}>
                <time dateTime={move.recorded_at}>
                  {new Date(move.recorded_at).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" })}
                </time>
                <strong>{players.get(String(move.outgoing)).full_name} → {players.get(String(move.incoming)).full_name}</strong>
                <span>Sold for {priceLabel(move.selling_price)} · Bought for {priceLabel(move.purchase_price)}</span>
                <span>Bank {priceLabel(move.bank_before)} → {priceLabel(move.bank_after)}</span>
              </li>
            ))}
          </ol>}
      </details>
    </div>
  );
}
