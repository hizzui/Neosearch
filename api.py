"""
FastAPI REST service for Neosearch (Hybrid Self-Hosted & Discovery Queue API).
Exposes:
  - Genre graph topology & Deezer track previews (`/api/genres`, `/api/graph`, `/api/genre/{id}/tracks`, `/api/search`)
  - Digarr-inspired Discover Queue (`/api/discover`, `/api/discover/scan`, `/api/discover/{id}/decision`, `/api/discover/bulk`, `/api/discover/export`)
  - Optional self-hosted integrations (`/api/integrations/status`, `/api/integrations/lidarr/send/{id}`)
  - Static frontend serving when `frontend/dist` is built (Docker / self-hosted single-port mode)
"""

from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import PlainTextResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from neosearch.cache import track_cache
from neosearch.deezer import DeezerClient, build_fallback_tracks
from neosearch.graph import (
    build_edges,
    compute_force_layout,
    get_genre_map,
    get_neighbors,
    load_genres,
)
from neosearch.integrations import (
    fetch_ai_mood_suggestions,
    fetch_lastfm_similar_artists,
    get_integrations_status,
    send_artist_to_lidarr,
)
from neosearch.scoring import build_m3u, build_xspf, score_track
from neosearch.store import DiscoverStore

app = FastAPI(
    title="Neosearch API",
    description="Neo-Brutalist music discovery queue, genre graph, and optional self-hosted integrations.",
    version="2.0.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)

deezer = DeezerClient()
store = DiscoverStore()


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


class ScanRequest(BaseModel):
    mode: str = Field(default="graph", description="graph | lastfm | mood")
    genre_id: Optional[str] = None
    mood: Optional[str] = None
    limit: int = Field(default=12, ge=1, le=40)


class DecisionRequest(BaseModel):
    action: str = Field(..., description="approve | reject | block | reset")
    reason: str = Field(default="", max_length=200)
    send_to_lidarr: bool = False


class BulkDecisionRequest(BaseModel):
    action: str = Field(..., description="approve_above | reject_below")
    threshold: int = Field(..., ge=0, le=100)


def _scan_graph_genres(
    genre_id: Optional[str] = None,
    tracks_per_genre: int = 4,
) -> int:
    genres = load_genres()
    approved_genres = store.get_approved_genre_ids()
    target_genres = genres
    if genre_id and genre_id != "all":
        target_genres = [g for g in genres if g["id"] == genre_id]
        if not target_genres:
            raise HTTPException(status_code=404, detail=f"Genre '{genre_id}' not found.")

    batch: List[Dict[str, Any]] = []
    for g in target_genres:
        gid = g["id"]
        cached = track_cache.get_entry(gid)
        if cached:
            tracks, src = cached
        else:
            tracks = deezer.search_tracks(g["name"], limit=max(tracks_per_genre, 8))
            if tracks:
                track_cache.set(gid, tracks, source="deezer")
                src = "deezer"
            else:
                tracks = build_fallback_tracks(gid, g["name"], limit=tracks_per_genre)
                track_cache.set(gid, tracks, source="fallback", ttl_minutes=2)
                src = "fallback"

        for t in tracks[:tracks_per_genre]:
            score, reason = score_track(t, g, genres, approved_genres, source=src)
            batch.append(
                {
                    "id": f"dz-{gid}-{t['id']}",
                    "title": t["title"],
                    "artist": t["artist"],
                    "album": t.get("album", ""),
                    "genre_id": gid,
                    "genre_name": g["name"],
                    "score": score,
                    "reason": reason,
                    "source": src,
                    "cover_url": t.get("cover_url", ""),
                    "artist_picture": t.get("artist_picture", ""),
                    "preview_url": t.get("preview_url", ""),
                    "duration_sec": t.get("duration_sec", 30),
                    "rank": t.get("rank", 0),
                    "link": t.get("link", ""),
                }
            )
    return store.upsert_recommendations(batch)


@app.get("/health")
def health() -> Dict[str, Any]:
    return {
        "status": "ok",
        "service": "neosearch-api",
        "version": "2.0.0",
        "queue_counts": store.get_counts(),
    }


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


@app.get("/api/discover")
def list_discover_queue(
    status: str = Query(default="pending"),
    genre_id: Optional[str] = Query(default=None),
    min_score: int = Query(default=0, ge=0, le=100),
    search: Optional[str] = Query(default=None),
    limit: int = Query(default=200, ge=1, le=500),
) -> Dict[str, Any]:
    if store.count_total() == 0:
        _scan_graph_genres(tracks_per_genre=3)

    items = store.list_recommendations(
        status=status,
        genre_id=genre_id,
        min_score=min_score,
        search=search,
        limit=limit,
    )
    return {
        "items": items,
        "counts": store.get_counts(),
        "blocked_artists": store.list_blocked_artists(),
    }


@app.post("/api/discover/scan")
def run_discover_scan(req: ScanRequest) -> Dict[str, Any]:
    genres = load_genres()
    approved_genres = store.get_approved_genre_ids()
    inserted = 0

    if req.mode == "lastfm":
        similar = fetch_lastfm_similar_artists(limit_seeds=5, similar_per_seed=3)
        if not similar:
            raise HTTPException(
                status_code=400,
                detail="Last.fm is not configured or returned no similar artists. Set LASTFM_API_KEY and LASTFM_USER.",
            )
        batch: List[Dict[str, Any]] = []
        default_genre = genres[0]
        for artist_name, seed in similar[: req.limit]:
            tracks = deezer.search_tracks(artist_name, limit=1)
            if not tracks:
                continue
            t = tracks[0]
            score, reason = score_track(
                t,
                default_genre,
                genres,
                approved_genres,
                source="lastfm",
                extra_reason=f"Similar to {seed} (Last.fm)",
            )
            batch.append(
                {
                    "id": f"lfm-{t['id']}",
                    "title": t["title"],
                    "artist": t["artist"],
                    "album": t.get("album", ""),
                    "genre_id": default_genre["id"],
                    "genre_name": "Last.fm Match",
                    "score": score,
                    "reason": reason,
                    "source": "lastfm",
                    "cover_url": t.get("cover_url", ""),
                    "artist_picture": t.get("artist_picture", ""),
                    "preview_url": t.get("preview_url", ""),
                    "duration_sec": t.get("duration_sec", 30),
                    "rank": t.get("rank", 0),
                    "link": t.get("link", ""),
                }
            )
        inserted = store.upsert_recommendations(batch)

    elif req.mode == "mood":
        mood = (req.mood or "").strip()
        if not mood:
            raise HTTPException(status_code=400, detail="Field 'mood' is required for mood scan.")

        ai_suggestions = fetch_ai_mood_suggestions(
            mood=mood,
            seed_artists=store.get_approved_artists(),
            limit=min(req.limit, 10),
        )
        batch = []
        default_genre = genres[0]

        if ai_suggestions:
            for item in ai_suggestions:
                query = f"{item['artist']} {item['track']}".strip()
                tracks = deezer.search_tracks(query, limit=1)
                if not tracks:
                    continue
                t = tracks[0]
                score, reason = score_track(
                    t,
                    default_genre,
                    genres,
                    approved_genres,
                    source="ai",
                    extra_reason=item["reason"],
                )
                batch.append(
                    {
                        "id": f"ai-{t['id']}",
                        "title": t["title"],
                        "artist": t["artist"],
                        "album": t.get("album", ""),
                        "genre_id": default_genre["id"],
                        "genre_name": f"Mood: {mood[:20]}",
                        "score": score,
                        "reason": reason,
                        "source": "ai",
                        "cover_url": t.get("cover_url", ""),
                        "preview_url": t.get("preview_url", ""),
                        "duration_sec": t.get("duration_sec", 30),
                        "rank": t.get("rank", 0),
                        "link": t.get("link", ""),
                    }
                )
        else:
            tracks = deezer.search_tracks(mood, limit=min(req.limit, 12))
            for t in tracks:
                score, reason = score_track(
                    t,
                    default_genre,
                    genres,
                    approved_genres,
                    source="deezer",
                    extra_reason=f"Mood search: {mood}",
                )
                batch.append(
                    {
                        "id": f"mood-{t['id']}",
                        "title": t["title"],
                        "artist": t["artist"],
                        "album": t.get("album", ""),
                        "genre_id": default_genre["id"],
                        "genre_name": f"Mood: {mood[:20]}",
                        "score": score,
                        "reason": reason,
                        "source": "deezer",
                        "cover_url": t.get("cover_url", ""),
                        "preview_url": t.get("preview_url", ""),
                        "duration_sec": t.get("duration_sec", 30),
                        "rank": t.get("rank", 0),
                        "link": t.get("link", ""),
                    }
                )
        inserted = store.upsert_recommendations(batch)

    else:
        inserted = _scan_graph_genres(
            genre_id=req.genre_id,
            tracks_per_genre=max(2, min(req.limit, 8)),
        )

    return {
        "mode": req.mode,
        "inserted": inserted,
        "counts": store.get_counts(),
    }


@app.get("/api/discover/{rec_id}/similar")
def get_similar_recommendations(
    rec_id: str,
    limit: int = Query(default=8, ge=1, le=24),
) -> Dict[str, Any]:
    seed = store.get_recommendation(rec_id)
    if not seed:
        raise HTTPException(status_code=404, detail=f"Recommendation '{rec_id}' not found.")

    genres = load_genres()
    neighbor_ids = set(get_neighbors(genres, seed["genre_id"]))
    all_items = store.list_recommendations(status="all", limit=400)
    scored: List[tuple[int, Dict[str, Any]]] = []
    for item in all_items:
        if item["id"] == seed["id"] or item["status"] in ("rejected", "blocked"):
            continue
        affinity = 0
        if item["artist_key"] == seed["artist_key"]:
            affinity += 35
        if item["genre_id"] == seed["genre_id"]:
            affinity += 30
        elif item["genre_id"] in neighbor_ids:
            affinity += 22
        if affinity == 0:
            continue
        scored.append((affinity + item["score"], item))

    scored.sort(key=lambda pair: pair[0], reverse=True)
    return {
        "seed": seed,
        "neighbor_genre_ids": list(neighbor_ids),
        "similar": [item for _, item in scored[:limit]],
    }


@app.post("/api/discover/{rec_id}/decision")
def decide_recommendation(rec_id: str, req: DecisionRequest) -> Dict[str, Any]:
    try:
        updated = store.decide(rec_id, req.action, req.reason)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    if not updated:
        raise HTTPException(status_code=404, detail=f"Recommendation '{rec_id}' not found.")

    lidarr_result = None
    if req.action == "approve" and req.send_to_lidarr:
        lidarr_result = send_artist_to_lidarr(updated["artist"])
        store.mark_target_status(
            rec_id,
            lidarr_result["status"],
            lidarr_result["message"],
        )
        updated = store.get_recommendation(rec_id) or updated

    return {
        "item": updated,
        "lidarr": lidarr_result,
        "counts": store.get_counts(),
    }


@app.post("/api/discover/bulk")
def bulk_decide(req: BulkDecisionRequest) -> Dict[str, Any]:
    try:
        affected = store.bulk_decide(req.action, req.threshold)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"affected": affected, "counts": store.get_counts()}


@app.delete("/api/discover/blocked/{artist_name}")
def unblock_artist(artist_name: str) -> Dict[str, Any]:
    removed = store.unblock_artist(artist_name)
    return {"unblocked": removed, "counts": store.get_counts()}


@app.get("/api/discover/export")
def export_playlist(
    format: str = Query(default="m3u", pattern="^(m3u|xspf|json)$"),
    status: str = Query(default="approved"),
):
    items = store.list_recommendations(status=status, limit=500)
    if format == "json":
        return {"status": status, "count": len(items), "items": items}
    if format == "xspf":
        xml = build_xspf(items, title=f"Neosearch {status.title()}")
        return PlainTextResponse(
            content=xml,
            media_type="application/xspf+xml",
            headers={"Content-Disposition": f'attachment; filename="neosearch-{status}.xspf"'},
        )
    m3u = build_m3u(items, title=f"Neosearch {status.title()}")
    return PlainTextResponse(
        content=m3u,
        media_type="audio/x-mpegurl",
        headers={"Content-Disposition": f'attachment; filename="neosearch-{status}.m3u"'},
    )


@app.get("/api/integrations/status")
def integrations_status() -> Dict[str, Any]:
    return get_integrations_status()


@app.post("/api/integrations/lidarr/send/{rec_id}")
def push_to_lidarr(rec_id: str) -> Dict[str, Any]:
    rec = store.get_recommendation(rec_id)
    if not rec:
        raise HTTPException(status_code=404, detail=f"Recommendation '{rec_id}' not found.")
    result = send_artist_to_lidarr(rec["artist"])
    store.mark_target_status(rec_id, result["status"], result["message"])
    return {"rec_id": rec_id, "artist": rec["artist"], **result}


@app.get("/api/cache/stats")
def cache_stats() -> Dict[str, Any]:
    return track_cache.stats()


@app.post("/api/cache/clear")
def clear_cache(genre_id: Optional[str] = None) -> Dict[str, Optional[str]]:
    track_cache.clear(genre_id)
    return {"status": "cleared", "genre_id": genre_id}


FRONTEND_DIST = Path(__file__).resolve().parent / "frontend" / "dist"
if FRONTEND_DIST.is_dir():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIST), html=True), name="frontend")
