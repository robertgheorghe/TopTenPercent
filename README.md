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
snapshot. Reload the page, select your 15 players, and enter your purchase
prices and bank in £ millions. Select **Save squad**. The saved squad opens
automatically when you return to the page.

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
