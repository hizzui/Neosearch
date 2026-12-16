# Neosearch

Neo-Brutalist music discovery app modeled on a Digarr-style review loop (Today's Pick, approvals, similar-track discovery, search, and playlists) with an optional self-hosted FastAPI + SQLite backend.

Live demo (GitHub Pages): https://hizzui.github.io/Neosearch/

![Dashboard Today's Pick](docs/screenshots/dashboard-hero.png)

![Your Decisions and Similar Discovery](docs/screenshots/dashboard-similar.png)

![Discover Visual Grid](docs/screenshots/discover-grid.png)

## Components

- `frontend/` - React 19, TypeScript, and Tailwind CSS v4 UI with four connected pages:
  - **Dashboard**: focal Today's Pick spotlight with artist/album art, `% MATCH` score, genre tags, streaming links (`SP`, `YT`, `AM`, `DZ`), inline 30-second Deezer preview player, `Discover Similar`, and `Reject / Skip / Approve / Block`. Approving saves picks into **Your Decisions** and updates **Similar Tracks & Genre Bridges**.
  - **Discover**: visual card gallery (`Grid` and keyboard-driven `Stack` views) with `To Review / Approved / Passed / Blocked` tabs, genre filtering, `Find Similar`, and artist blocking.
  - **Search**: search tracks, artists, albums, or genres, preview 30s clips, approve, or expand similar tracks and related genres (with live Deezer / AI mood scans in self-hosted mode).
  - **Playlists**: auto-generated `Approved Mix`, `Taste Graph Radio`, `Audition Queue`, and `Weekly High Match` with sequential playback and `.m3u` / `.xspf` export.
- `api.py` - FastAPI service exposing genre catalog, SQLite Discover Queue (`/api/discover/*`, `/api/discover/{id}/similar`), playlist exports, and optional integrations. Serves `frontend/dist` inside Docker.
- `neosearch/store.py` - SQLite persistence (`data/neosearch.db`) for recommendations, review decisions, and permanently blocked artists.
- `neosearch/scoring.py`, `neosearch/graph.py` - Match scoring and symmetric genre-adjacency lookup used under the hood to surface similar tracks and related genres, plus M3U and XSPF generators.
- `neosearch/integrations.py` - Optional self-hosted connectors for Last.fm similar-artist scans, Lidarr artist dispatch, and OpenAI-compatible AI mood scans (OpenAI, OpenRouter, Ollama).
- `neosearch/deezer.py`, `neosearch/cache.py` - Deezer public search client (HD artist/album art + 30s previews) and thread-safe in-memory track cache.
- `scripts/build_catalog.py` - Builds `frontend/public/data/catalog.json` with fresh Deezer preview URLs for GitHub Pages.
- `Dockerfile`, `docker-compose.yml`, `.env.example` - Single-container self-hosted setup.
- `tests/test_neosearch.py` - Pytest suite covering genre symmetry, cache, Deezer client, scoring, SQLite store, similarity lookup, and FastAPI routes.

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
- Last.fm, Lidarr, and AI integrations are optional; the self-hosted container runs out of the box with SQLite and Deezer.
