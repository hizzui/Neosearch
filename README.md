# Neosearch

Music discovery queue and interactive genre graph built with a Neo-Brutalist React + D3 frontend and an optional self-hosted FastAPI + SQLite backend.

Live demo (GitHub Pages): https://hizzui.github.io/Neosearch/

![Discover Queue Grid](docs/screenshots/discover-grid.png)

![Discover Queue Stack Triage](docs/screenshots/discover-stack.png)

![Genre Graph Studio](docs/screenshots/graph-overview.png)

## Components

- `frontend/` - React 19, TypeScript, Tailwind CSS v4, and D3.js UI with two workspaces:
  - **Discover Queue**: scored recommendations with 30-second Deezer previews, Grid / List / Stack views, keyboard triage (`A` approve, `R` reject, `B` block artist, `Space` play, `Z` undo), bulk threshold actions, artist blocklist, and `.m3u` / `.xspf` export.
  - **Graph Studio**: force-directed genre network (`16` genres, `32` symmetric links), live packet feed, and genre preview player.
- `api.py` - FastAPI service exposing genre graph endpoints, SQLite-backed Discover Queue (`/api/discover/*`), playlist exports, and optional integrations. Also serves `frontend/dist` when run inside Docker.
- `neosearch/store.py` - SQLite persistence (`data/neosearch.db`) for recommendations, review decisions, and permanently blocked artists.
- `neosearch/scoring.py` - Match scoring (genre popularity, Deezer rank, and graph distance to approved genres) plus M3U and XSPF playlist generators.
- `neosearch/integrations.py` - Optional connectors for Last.fm similar-artist scans, Lidarr artist dispatch, and OpenAI-compatible AI mood scans (OpenAI, OpenRouter, Ollama).
- `neosearch/graph.py`, `neosearch/deezer.py`, `neosearch/cache.py` - Symmetric graph utilities, Deezer public search client, and thread-safe in-memory track cache.
- `scripts/build_catalog.py` - Generates `frontend/public/data/catalog.json` with deterministic layout coordinates and fresh 30-second Deezer preview URLs for GitHub Pages.
- `Dockerfile`, `docker-compose.yml`, `.env.example` - Single-container self-hosted deployment.
- `tests/test_neosearch.py` - Pytest suite covering graph symmetry, cache, Deezer client, scoring, SQLite store, and FastAPI routes.

## Usage

### Static mode (GitHub Pages)

Open https://hizzui.github.io/Neosearch/ directly. Queue decisions, artist blocks, and score boosts are stored locally in the browser (`localStorage`), and playlists export directly as `.m3u` or `.xspf`.

### Self-hosted with Docker

```bash
cp .env.example .env
# Optional: fill LASTFM_*, LIDARR_*, or AI_* variables in .env
docker compose up -d --build
```

Open `http://localhost:8000`. The UI auto-detects the local FastAPI backend on `/health` and switches from static browser storage to SQLite persistence.

### Local development

```bash
pip install -r requirements.txt
uvicorn api:app --reload --port 8000
```

```bash
cd frontend
npm install
VITE_API_URL=http://localhost:8000 npm run dev
```

### Tests and catalog refresh

```bash
python -m pytest tests/ -v
python scripts/build_catalog.py
```

## Notes

- Deezer preview URLs are signed and expire periodically. `.github/workflows/pages.yml` rebuilds `frontend/public/data/catalog.json` and redeploys GitHub Pages daily at 08:00 UTC.
- In static mode, you can point the hosted UI at a running self-hosted backend anytime via **Connections / Export** in the top bar.
- Last.fm, Lidarr, and AI integrations are all optional; the self-hosted container runs with SQLite and Deezer out of the box without any API keys.
