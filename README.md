# Neosearch

Interactive music genre discovery graph and 30-second audio preview explorer powered by a Fruchterman-Reingold spring layout and the public Deezer API.

Live web app: https://hizzui.github.io/Neosearch/

- `web/` — Static browser interface deployed to GitHub Pages (interactive SVG genre graph, album artwork, 30s MP3 audio dock, and live artist/track search with local catalog fallback).
- `neosearch/graph.py` — Symmetric undirected graph loader (`data/genres.json`), deterministic force-directed layout, and dark Plotly renderer.
- `neosearch/deezer.py` — Deezer `/search` client with deduplication, defensive null/error handling, and offline fallback tracks.
- `neosearch/cache.py` — Thread-safe in-memory TTL cache (30-minute TTL for live Deezer lookups, 2-minute TTL for fallbacks without mislabeling source).
- `api.py` — FastAPI service exposing `/health`, `/api/genres`, `/api/graph`, `/api/genre/{id}/tracks`, `/api/search`, `/api/cache/stats`, and `/api/cache/clear`.
- `app.py` — Streamlit desktop/local UI backed by the same `neosearch` core package.
- `scripts/build_catalog.py` — Generates `web/data/catalog.json` with precomputed graph coordinates and fresh Deezer preview URLs for all 16 genres.
- `.github/workflows/` — Runs `pytest` on every push/PR (`ci.yml`) and refreshes Deezer preview URLs daily before deploying `web/` to GitHub Pages (`pages.yml`).

## Screenshots

### Genre Graph & Audio Previews
![Neosearch Genre Graph](./docs/screenshots/graph-overview.png)

### Connected Node Inspection & Audio Dock
![Neosearch Genre Player](./docs/screenshots/genre-player.png)

## Usage

### Python UI & REST API

```bash
git clone https://github.com/hizzui/Neosearch.git
cd Neosearch
pip install -r requirements.txt

# Run Streamlit UI
streamlit run app.py

# Or run FastAPI service (http://127.0.0.1:8000/docs)
uvicorn api:app --reload --port 8000

# Run tests
python -m pytest tests/ -v
```

### Static Web Explorer (GitHub Pages build)

```bash
python scripts/build_catalog.py
python -m http.server 8080 --directory web
```

## Notes

- Deezer signed preview URLs expire periodically; the daily scheduled GitHub Actions workflow (`pages.yml`, 08:00 UTC) regenerates `web/data/catalog.json` and redeploys Pages automatically.
- Browser-side custom search uses Deezer's public JSONP endpoint and falls back to searching the preloaded 16-genre catalog if Deezer is blocked or unreachable.
