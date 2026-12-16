# Neosearch

Interactive music genre discovery graph and 30-second audio preview explorer built with a Neo-Brutalist React + D3 frontend, a Python FastAPI/Streamlit backend, and the public Deezer API.

Live app: https://hizzui.github.io/Neosearch/

- `frontend/` — React 19 + TypeScript + Vite + D3 + Tailwind Neo-Brutalist 3-column interface (`IngestionPanel`, draggable/zoomable `GraphPanel`, `DashboardPanel`, and `MusicPlayer` with 30s MP3 previews and Web Audio UI sound effects).
- `neosearch/graph.py` — Symmetric undirected genre graph (`data/genres.json`), deterministic Fruchterman-Reingold spring layout, and Plotly renderer.
- `neosearch/deezer.py` — Deezer `/search` client with deduplication, error/null handling, and offline fallback tracks.
- `neosearch/cache.py` — Thread-safe in-memory TTL cache (30-minute TTL for live Deezer tracks, 2-minute TTL for fallback entries with accurate source tracking).
- `api.py` — FastAPI service exposing `/health`, `/api/genres`, `/api/graph`, `/api/genre/{id}/tracks`, `/api/search`, `/api/cache/stats`, and `/api/cache/clear`.
- `app.py` — Alternative Streamlit UI backed by `neosearch`.
- `scripts/build_catalog.py` — Refreshes `frontend/public/data/catalog.json` with graph coordinates and fresh Deezer preview URLs for all 16 genres.
- `.github/workflows/` — Runs `pytest` on push/PR (`ci.yml`) and refreshes Deezer previews daily before building and deploying `frontend/` to GitHub Pages (`pages.yml`).

## Screenshots

### Graph Explorer & Audio Preview Player
![Neosearch Graph Overview](./docs/screenshots/graph-overview.png)

### Active Genre Selection & Connected Nodes
![Neosearch Genre Player](./docs/screenshots/genre-player.png)

## Usage

### Frontend (React / Vite)

```bash
git clone https://github.com/hizzui/Neosearch.git
cd Neosearch

# Refresh Deezer previews locally
python scripts/build_catalog.py

cd frontend
npm install
npm run dev
```

To point the frontend at a local FastAPI instance instead of the static catalog:

```bash
VITE_API_URL=http://127.0.0.1:8000 npm run dev
```

### Python API, Streamlit & Tests

```bash
pip install -r requirements.txt

# FastAPI server (http://127.0.0.1:8000/docs)
uvicorn api:app --reload --port 8000

# Streamlit UI
streamlit run app.py

# Unit & API tests
python -m pytest tests/ -v
```

## Notes

- Deezer signed MP3 preview URLs expire periodically; the daily GitHub Actions job (`pages.yml`, 08:00 UTC) refreshes `frontend/public/data/catalog.json` and redeploys GitHub Pages automatically.
- `data/genres.json` is enforced as a symmetric undirected graph (16 genres, 32 edges) by `tests/test_neosearch.py`.
