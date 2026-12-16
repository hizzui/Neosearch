"""
FastAPI REST service for Neosearch.
Exposes genre graph topology, custom search, and cached Deezer track preview endpoints.
"""

from __future__ import annotations

from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

from neosearch.cache import track_cache
from neosearch.deezer import DeezerClient, build_fallback_tracks
from neosearch.graph import (
    build_edges,
    compute_force_layout,
    get_genre_map,
    get_neighbors,
    load_genres,
)

app = FastAPI(
    title="Neosearch API",
    description="Music genre relationship graph and track preview discovery service.",
    version="1.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

deezer = DeezerClient()


class GenreModel(BaseModel):
    id: str
    name: str
    popularity: int
    connections: List[str]


class GraphNodeModel(BaseModel):
    id: str
    name: str
    popularity: int
    x: float
    y: float
    degree: int


class GraphLinkModel(BaseModel):
    source: str
    target: str


class GraphResponse(BaseModel):
    nodes: List[GraphNodeModel]
    links: List[GraphLinkModel]


@app.get("/health")
def health() -> Dict[str, str]:
    return {"status": "ok", "service": "neosearch-api"}


@app.get("/api/genres", response_model=List[GenreModel])
def list_genres() -> List[GenreModel]:
    genres = load_genres()
    return [
        GenreModel(
            id=g["id"],
            name=g["name"],
            popularity=g["popularity"],
            connections=get_neighbors(genres, g["id"]),
        )
        for g in genres
    ]


@app.get("/api/graph", response_model=GraphResponse)
def get_graph() -> GraphResponse:
    genres = load_genres()
    coords = compute_force_layout(genres)
    nodes = [
        GraphNodeModel(
            id=g["id"],
            name=g["name"],
            popularity=g["popularity"],
            x=coords[g["id"]][0],
            y=coords[g["id"]][1],
            degree=len(get_neighbors(genres, g["id"])),
        )
        for g in genres
    ]
    links = [GraphLinkModel(source=u, target=v) for u, v in build_edges(genres)]
    return GraphResponse(nodes=nodes, links=links)


@app.get("/api/genre/{genre_id}/tracks")
def get_genre_tracks(
    genre_id: str,
    limit: int = Query(default=12, ge=1, le=50),
) -> Dict[str, Any]:
    genre = get_genre_map().get(genre_id)
    if not genre:
        raise HTTPException(status_code=404, detail=f"Genre '{genre_id}' not found.")

    cached = track_cache.get_entry(genre_id)
    if cached:
        tracks, cached_source = cached
        return {
            "genre_id": genre_id,
            "genre_name": genre["name"],
            "source": "cache" if cached_source == "deezer" else cached_source,
            "tracks": tracks[:limit],
        }

    tracks = deezer.search_tracks(genre["name"], limit=max(limit, 20))
    if tracks:
        track_cache.set(genre_id, tracks, source="deezer")
        source = "deezer"
    else:
        tracks = build_fallback_tracks(genre_id, genre["name"], limit=max(limit, 20))
        track_cache.set(genre_id, tracks, source="fallback", ttl_minutes=2)
        source = "fallback"

    return {
        "genre_id": genre_id,
        "genre_name": genre["name"],
        "source": source,
        "tracks": tracks[:limit],
    }


@app.get("/api/search")
def search_tracks(
    q: str = Query(..., min_length=1, max_length=100),
    limit: int = Query(default=10, ge=1, le=30),
) -> Dict[str, Any]:
    query = q.strip()
    if not query:
        raise HTTPException(status_code=400, detail="Query parameter 'q' cannot be empty.")

    cache_key = f"q:{query.lower()}"
    cached = track_cache.get_entry(cache_key)
    if cached:
        tracks, _ = cached
        return {"query": query, "source": "cache", "tracks": tracks[:limit]}

    tracks = deezer.search_tracks(query, limit=max(limit, 15))
    if tracks:
        track_cache.set(cache_key, tracks, source="deezer")
    return {"query": query, "source": "deezer", "tracks": tracks[:limit]}


@app.get("/api/cache/stats")
def cache_stats() -> Dict[str, Any]:
    return track_cache.stats()


@app.post("/api/cache/clear")
def clear_cache(genre_id: Optional[str] = None) -> Dict[str, Optional[str]]:
    track_cache.clear(genre_id)
    return {"status": "cleared", "genre_id": genre_id}
