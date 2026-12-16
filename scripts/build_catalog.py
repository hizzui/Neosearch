#!/usr/bin/env python3
"""
Build the static catalog JSON (`frontend/public/data/catalog.json`) used by the GitHub Pages
web explorer and Discover Queue. Computes deterministic spring-layout coordinates from
`neosearch.graph` and fetches fresh 30-second Deezer preview URLs for all 16 genres.
"""

from __future__ import annotations

import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

BASE_DIR = Path(__file__).resolve().parent.parent
if str(BASE_DIR) not in sys.path:
    sys.path.insert(0, str(BASE_DIR))

from neosearch.deezer import DeezerClient, build_fallback_tracks
from neosearch.graph import build_edges, compute_force_layout, get_neighbors, load_genres

OUT_PATH = BASE_DIR / "frontend" / "public" / "data" / "catalog.json"


def build_catalog(tracks_per_genre: int = 10) -> dict:
    genres = load_genres()
    coords = compute_force_layout(genres)
    edges = build_edges(genres)
    client = DeezerClient()

    nodes = []
    tracks_by_genre = {}
    live_count = 0

    for idx, g in enumerate(genres):
        gid = g["id"]
        neighbors = get_neighbors(genres, gid)
        nodes.append(
            {
                "id": gid,
                "name": g["name"],
                "popularity": g["popularity"],
                "connections": neighbors,
                "degree": len(neighbors),
                "x": coords[gid][0],
                "y": coords[gid][1],
            }
        )

        if idx > 0:
            time.sleep(0.25)
        tracks = client.search_tracks(g["name"], limit=tracks_per_genre)
        if tracks:
            tracks_by_genre[gid] = {"source": "deezer", "tracks": tracks}
            live_count += 1
        else:
            tracks_by_genre[gid] = {
                "source": "fallback",
                "tracks": build_fallback_tracks(gid, g["name"], limit=tracks_per_genre),
            }

    return {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "genre_count": len(nodes),
        "edge_count": len(edges),
        "live_genres": live_count,
        "nodes": nodes,
        "links": [{"source": u, "target": v} for u, v in edges],
        "tracks_by_genre": tracks_by_genre,
    }


def main() -> None:
    catalog = build_catalog()
    OUT_PATH.parent.mkdir(parents=True, exist_ok=True)
    OUT_PATH.write_text(json.dumps(catalog, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(
        f"Built {OUT_PATH} ({catalog['genre_count']} genres, "
        f"{catalog['edge_count']} edges, {catalog['live_genres']}/{catalog['genre_count']} live Deezer feeds)"
    )


if __name__ == "__main__":
    main()
