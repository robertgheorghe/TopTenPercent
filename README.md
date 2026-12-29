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

Reload the page. In **Transfers**, pick 15 players, enter purchase prices in
£m and set your bank. Choose **Save squad**, then **Refresh** for new
players, current prices, clubs and scouting.

Use **Set free transfers** to enter your remaining FPL allowance for the
upcoming gameweek. Each deadline adds one up to five. Correct the balance
if you made unrecorded moves. **Edit squad** also lets you correct picks,
purchase prices and bank without logging transfers.

Tap a shirt to compare and preview a single move. To pool sales, tap **×**
on each outgoing shirt. Tap a faded shirt and use **+** in Scout or **Add
to plan** in Compare. The draft stays in this browser.

Make the moves in FPL first. Check the gameweek and actual prices in
**Preview transfer** or **Review actual prices**, then confirm locally.
Older weeks leave your current allowance unchanged. The app never submits
transfers to FPL.

In **Current squad**, save your lineup in **Pick Team** before each
gameweek deadline. Toggle **Bench Boost** or **Triple Captain** and save
the lineup to record a chip locally. Tap the active chip again to clear
it. Each chip is available once in GW1–19 and again in GW20–38.

**Points** opens on the latest locked gameweek. Tap a chip to compare
scores. Live comparisons are temporary. For a finished week, review the
preview and save that week only. If the chip is already recorded, open
the linked week and remove it there before saving it elsewhere.
**FPL average** shows the official average across managers for the
selected gameweek. A dash means the average is unavailable.
Each small shirt counts one starter. Purple means finished, green means
live and gold means still to play. Open **Hits** to record a deduction
with **−4**, undo one with **+4** or **Clear hits**. Hits save for that
gameweek and leave the lineup and bench scores unchanged.

Choose a finished gameweek in **Points**. Use **Edit lineup** to change
the XI, bench order, captain or vice within that week’s 15. For a missing
week, use **Add lineup** to select all 15 manually. The three-player
limit uses current catalog clubs, which may differ from that week.
Choose **Preview result**, check automatic changes, then save that week
only. Current picks, balances, transfers and other weeks stay unchanged.

Open **Season** for weekly net points and the FPL average.
The total includes saved chips and provisional scores, with transfer hits
deducted once. Missing lineups and incomplete results stay out of the total.
Only weeks with both scores count towards the difference. Select a chart
week or history row to open **Points**. Reopen **Season** or use its
**Refresh** button to update the scores.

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
