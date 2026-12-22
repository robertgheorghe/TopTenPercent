import { priceLabel } from "./prices.js";

export default function SquadDetails({ picks, players, market, sales }) {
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
    </div>
  );
}
