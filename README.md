# Neosearch

Music discovery platform combining a Digarr-style review workflow (Today's Pick, approval decisions, similar-track discovery, search, and playlists) with a Neo-Brutalist React + D3 genre graph and an optional self-hosted FastAPI + SQLite backend.

Live demo (GitHub Pages): https://hizzui.github.io/Neosearch/

![Dashboard Today's Pick](docs/screenshots/dashboard-hero.png)

![Your Decisions and Similar Discovery](docs/screenshots/dashboard-similar.png)

![Genre Graph Studio](docs/screenshots/graph-overview.png)

## Components

- `frontend/` - React 19, TypeScript, Tailwind CSS v4, and D3.js UI with five connected workspaces:
  - **Dashboard**: focal Today's Pick spotlight with HD artist/album art, `% MATCH` score, genre tags, streaming links (`SP`, `YT`, `AM`, `DZ`), inline 30-second Deezer preview player, `Discover Similar`, and `Reject / Skip / Approve / Block`. Approving adds tracks to **Your Decisions** and updates **Similar Tracks & Genre Bridges**.
  - **Discover**: full recommendation queue with `Pending / Approved / Rejected / Blocked` tabs, `Grid / List / Stack` triage views (keyboard shortcuts `A`, `R`, `B`, `Space`, `Z`), reject reasons, bulk score actions, and artist blocklist.
  - **Search**: search tracks, artists, albums, or genres, preview 30s clips, approve, or expand inline similar tracks and graph bridges (with live Deezer / AI mood scans in self-hosted mode).
  - **Playlists**: auto-generated `Approved Mix`, `Taste Graph Radio`, `Audition Queue`, and `Weekly High Match` with sequential playback and `.m3u` / `.xspf` export.
  - **Graph**: interactive force-directed D3 genre network (`16` genres, `32` symmetric links) synced with approved genres, live packet feed, and genre preview player.
- `api.py` - FastAPI service exposing genre graph endpoints, SQLite Discover Queue (`/api/discover/*`, `/api/discover/{id}/similar`), playlist exports, and optional integrations. Also serves `frontend/dist` inside Docker.
- `neosearch/store.py` - SQLite persistence (`data/neosearch.db`) for recommendations, review decisions, and blocked artists.
- `neosearch/scoring.py` - Match scoring (genre popularity, Deezer rank, and graph proximity to approved genres) plus M3U and XSPF generators.
- `neosearch/integrations.py` - Optional self-hosted connectors for Last.fm similar-artist scans, Lidarr artist dispatch, and OpenAI-compatible AI mood scans (OpenAI, OpenRouter, Ollama).
- `neosearch/graph.py`, `neosearch/deezer.py`, `neosearch/cache.py` - Symmetric graph utilities, Deezer client (HD covers, artist portraits, 30s previews), and thread-safe in-memory track cache.
- `scripts/build_catalog.py` - Builds `frontend/public/data/catalog.json` with deterministic coordinates and fresh Deezer preview URLs for GitHub Pages.
- `Dockerfile`, `docker-compose.yml`, `.env.example` - Single-container self-hosted setup.
- `tests/test_neosearch.py` - Pytest suite covering graph symmetry, cache, Deezer client, scoring, SQLite store, similarity lookup, and FastAPI routes.

## Usage

### Static mode (GitHub Pages)

Open https://hizzui.github.io/Neosearch/ directly. Approvals, skips, artist blocks, taste scores, and playlists run in the browser (`localStorage`), with `.m3u` and `.xspf` exports available offline.

### Self-hosted with Docker

```bash
cp .env.example .env
# Optional: set LASTFM_*, LIDARR_*, or AI_* in .env
docker compose up -d --build
```

Open `http://localhost:8000`. The UI auto-detects `/health` and switches from browser storage to SQLite persistence.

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

- Deezer preview URLs expire periodically; `.github/workflows/pages.yml` rebuilds `frontend/public/data/catalog.json` and redeploys GitHub Pages daily at 08:00 UTC.
- In static mode, you can connect the hosted UI to a self-hosted backend at runtime via **Connections** in the top bar.
- Last.fm, Lidarr, and AI integrations are optional; the self-hosted container works out of the box with SQLite and Deezer.
