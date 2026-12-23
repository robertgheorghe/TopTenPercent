# TopTenPercent

A personal Fantasy Premier League app being built to compare players, find
affordable replacements and support transfer decisions using official FPL data.
Built with Django, React and PostgreSQL.

## Run locally

Use Docker Desktop with a Linux engine (28+ recommended) and Compose 2.24+.
In PowerShell at `D:\FPL`, use Python 3.12 for local setup and offline checks.

```powershell
if (-not (Test-Path -LiteralPath .\.venv\Scripts\python.exe)) { py -3.12 -m venv .venv }
if (-not (Test-Path -LiteralPath .env)) {
    $djangoKey = .\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_hex(32))"
    $dbPassword = .\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_hex(24))"
    Set-Content .env -Encoding Ascii -Value @("DJANGO_SECRET_KEY=$djangoKey", "POSTGRES_PASSWORD=$dbPassword")
}
docker compose up --build
```

Open [localhost:4000](http://localhost:4000). Stop with Ctrl+C.
Keep `.env` private. Database data survives restarts; `down --volumes` deletes it.

In a second PowerShell window, import a TopTenPercent snapshot once per season.
Snapshots are local files excluded from Git. Replace the example path with
your own. To create one, select a goalkeeper, defender, midfielder and forward
who all played in both completed gameweeks. Use their season-specific FPL IDs.

```powershell
# Only if you need a new snapshot. Adjust the example IDs, weeks and output path.
.\.venv\Scripts\python.exe -m fpl fetch --players 1 4 12 411 --gameweeks 1 2 --output data\validation-2026-11-07\snapshot.json
cmd /c 'docker compose exec -T app python manage.py import_player_catalog < "data\validation-2026-11-07\snapshot.json"'
```

Reload the page. Pick 15 players, enter purchase prices in £m, set your bank
and **Save squad**. **Refresh** updates clubs, prices and scouting for the
imported players. In **Transfers**, the pitch and list show current prices.
Squad value totals those prices. The TopTenPercent logo opens **Current squad**.
In **Pick Team**, set your starting XI, bench order, captain and vice-captain,
then save before the displayed deadline. Save a lineup for each gameweek.
Drag one player onto another to swap them. On touchscreens, drag from the
swap icon. You can also use the swap buttons directly.
**Points** follows the latest locked gameweek and applies automatic
substitutions after FPL confirms the results. Select a player for details.
In **Transfers**, select the player you want to replace. Use the info button
to the left of a candidate to open their details, then choose **Compare**.
Press `/` to search, use the arrow keys to browse and Enter to compare.
**Show all** includes over-budget and unpriced options.
**Club limit** marks players you can compare and preview. Confirmation is
blocked if the move would leave more than three players from a club.
In **Compare**, choose the last three or six gameweeks and open **Breakdown**
for scoring details. **Preview transfer** shows the updated squad and bank.
Switching away from **Transfers** closes the comparison and clears the
selected player.
Use **Edit prices** to match the actual sale and purchase, or **Undo** to
return to Compare without saving. After making the move in FPL, choose
**Confirm transfer** to update your local squad, bank and history together.
The app never submits transfers to FPL. Undo is available until confirmation.

Use **Price details** for **Edit purchase price** or **Correct pick**.
Save manual corrections with **Save squad**. They stay out of transfer history.
In **Player values**, sort by purchase price (PP), current price,
selling price (SP) or price change. Updating a purchase price returns you to
**Player values** and leaves your bank unchanged. Save in **Transfers**.
**History** groups confirmed transfers by the month they were recorded.

## Development

For frontend live reload, use Compose 2.39.4+ and stop the app first.

```powershell
docker compose down --remove-orphans
docker compose -f compose.yaml -f compose.dev.yaml up --build --watch
```

To return to normal mode, stop with Ctrl+C, then run:

```powershell
docker compose -f compose.yaml -f compose.dev.yaml down --remove-orphans
docker compose up --build
```

Run offline checks with the Python environment above and Node.js 24.

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
node --test frontend/tests/scouting.test.js
```
