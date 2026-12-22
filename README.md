# TopTenPercent

A personal Fantasy Premier League app being built to compare players, find
affordable replacements and support transfer decisions using official FPL data.
Built with Django, React and PostgreSQL.

## Run locally

Start Docker Desktop (Linux engine, Compose 2.24.0+), then open PowerShell in
`D:\FPL`. On first use, create local credentials if `.env` is missing:

```powershell
if (-not (Test-Path -LiteralPath .env)) {
    $djangoKey = .\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_hex(32))"
    $dbPassword = .\.venv\Scripts\python.exe -c "import secrets; print(secrets.token_hex(24))"
    Set-Content .env -Encoding Ascii -Value @("DJANGO_SECRET_KEY=$djangoKey", "POSTGRES_PASSWORD=$dbPassword")
}
docker compose up --build
```

Open [localhost:4000](http://localhost:4000). Stop with Ctrl+C.
Keep `.env` private. Database data survives restarts; `down --volumes` deletes it.

To enable squad setup, import the dated official FPL snapshot after the app starts:

```powershell
cmd /c 'docker compose exec -T app python manage.py import_player_catalog < "data\validation-2026-11-07\snapshot.json"'
```

Use the local snapshot at that path, or substitute another TopTenPercent
snapshot. Reload the page and select a pitch slot to search for a player and
enter what you paid in £ millions. A filled slot opens replacement search,
with **Edit price** beside the current player. Fill all 15 slots and use
**Set bank** to enter your cash in the bank. Use **Edit bank** for later
changes. Choose **Apply** to update the balance in your draft, then **Save squad**
to save your picks and balance. The saved squad opens automatically when you
return to the page. Select **Refresh prices & stats** to load current prices,
scouting stats and fixtures from FPL. Open a filled slot to see the maximum buy
price and affordable replacements. **Show all** also includes eligible players
above budget or with an unavailable price. Sort by market price or your chosen
stat, then select **Compare** on a candidate to see recent points and upcoming
fixtures side by side. Choose **Review replacement** to check the purchase price
and bank preview. Use **Edit purchase price** if needed, then **Confirm
replacement** and **Save squad**.

## Development

For frontend live reload, stop the app and run:

```powershell
docker compose down --remove-orphans
docker compose -f compose.yaml -f compose.dev.yaml up --build --watch
```

To return to normal mode, stop with Ctrl+C, then run:

```powershell
docker compose -f compose.yaml -f compose.dev.yaml down --remove-orphans
docker compose up --build
```

Run offline tests with the separate Python 3.12 `.venv`:

```powershell
.\.venv\Scripts\python.exe -m unittest discover -s tests -v
```
