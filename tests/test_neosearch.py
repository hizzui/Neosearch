"""Unit and integration tests for Neosearch graph, cache, Deezer client, Discover Queue, and FastAPI."""

from __future__ import annotations

from pathlib import Path
from unittest.mock import MagicMock

import pytest
from fastapi.testclient import TestClient

import api as api_module
from neosearch.cache import TrackCache
from neosearch.deezer import DeezerClient, build_fallback_tracks
from neosearch.graph import build_edges, compute_force_layout, get_neighbors, load_genres
from neosearch.scoring import build_m3u, build_xspf, score_track
from neosearch.store import DiscoverStore


def test_genres_catalog_is_symmetric_and_valid() -> None:
    genres = load_genres()
    assert len(genres) == 16
    by_id = {g["id"]: set(g["connections"]) for g in genres}

    for gid, conns in by_id.items():
        assert gid not in conns, f"Self-loop found on genre {gid}"
        for target in conns:
            assert target in by_id, f"Unknown neighbor {target} on genre {gid}"
            assert gid in by_id[target], f"Asymmetric edge: {gid} -> {target}"


def test_build_edges_deduplicates_and_filters_invalid() -> None:
    sample = [
        {"id": "0", "name": "A", "popularity": 5, "connections": ["0", "1", "99"]},
        {"id": "1", "name": "B", "popularity": 6, "connections": ["0"]},
    ]
    assert build_edges(sample) == [("0", "1")]
    assert get_neighbors(sample, "0") == ["1"]
    assert get_neighbors(sample, "1") == ["0"]


def test_force_layout_is_deterministic() -> None:
    genres = load_genres()
    c1 = compute_force_layout(genres)
    c2 = compute_force_layout(genres)
    assert c1 == c2
    assert set(c1.keys()) == {g["id"] for g in genres}


def test_track_cache_tracks_source_and_returns_copies() -> None:
    cache = TrackCache(ttl_minutes=10)
    original = [{"id": "1", "title": "Nightcall"}]
    cache.set("0", original, source="deezer")

    tracks, source = cache.get_entry("0")  # type: ignore[misc]
    assert source == "deezer"
    assert tracks == original

    tracks.append({"id": "2", "title": "Mutated"})
    assert len(cache.get("0") or []) == 1
    assert cache.stats()["cached_genres"] == 1


def test_deezer_client_handles_errors_none_fields_and_deduplicates() -> None:
    mock_session = MagicMock()
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {
        "data": [
            {
                "id": 101,
                "title": "After Dark",
                "artist": {"name": "Mr.Kitty"},
                "album": None,
                "preview": "https://cdn.example/1.mp3",
                "duration": None,
                "rank": None,
            },
            {
                "id": 102,
                "title": "After Dark",
                "artist": {"name": "Mr.Kitty"},
                "album": {"title": "Time"},
                "preview": "https://cdn.example/dup.mp3",
            },
            {
                "id": 103,
                "title": "No Preview",
                "artist": {"name": "Ghost"},
                "preview": "",
            },
        ]
    }
    mock_session.get.return_value = mock_resp

    client = DeezerClient(session=mock_session)
    tracks = client.search_tracks("Synthwave", limit=5)
    assert len(tracks) == 1
    assert tracks[0]["title"] == "After Dark"
    assert tracks[0]["artist"] == "Mr.Kitty"
    assert tracks[0]["duration_sec"] == 30

    # Quota/API error payload returns [] cleanly
    mock_resp.json.return_value = {"error": {"type": "Exception", "code": 4}}
    assert client.search_tracks("Synthwave") == []


def test_score_track_and_playlist_exporters() -> None:
    genres = load_genres()
    synthwave = genres[0]
    track = {
        "id": "1",
        "title": "Nightcall",
        "artist": "Kavinsky",
        "album": "OutRun",
        "preview_url": "https://cdn.example/nightcall.mp3",
        "duration_sec": 30,
        "rank": 600000,
    }
    base_score, _ = score_track(track, synthwave, genres, approved_genre_ids=[])
    boosted_score, reason = score_track(track, synthwave, genres, approved_genre_ids=[synthwave["id"]])
    assert boosted_score > base_score
    assert "Synthwave" in reason

    m3u = build_m3u([track], title="Approved")
    assert "#EXTM3U" in m3u
    assert "Kavinsky - Nightcall" in m3u

    xspf = build_xspf([track], title="Approved")
    assert "<playlist" in xspf
    assert "<creator>Kavinsky</creator>" in xspf


def test_discover_store_decisions_blocklist_and_bulk(tmp_path: Path) -> None:
    store = DiscoverStore(tmp_path / "discover.db")
    inserted = store.upsert_recommendations(
        [
            {
                "id": "rec-1",
                "title": "Track One",
                "artist": "Artist Alpha",
                "genre_id": "0",
                "genre_name": "Synthwave",
                "score": 91,
                "preview_url": "https://cdn.example/1.mp3",
            },
            {
                "id": "rec-2",
                "title": "Track Two",
                "artist": "Artist Alpha",
                "genre_id": "0",
                "genre_name": "Synthwave",
                "score": 52,
                "preview_url": "https://cdn.example/2.mp3",
            },
            {
                "id": "rec-3",
                "title": "Track Three",
                "artist": "Artist Beta",
                "genre_id": "3",
                "genre_name": "Industrial",
                "score": 88,
                "preview_url": "https://cdn.example/3.mp3",
            },
        ]
    )
    assert inserted == 3
    assert store.get_counts()["pending"] == 3

    # Block Artist Alpha -> blocks both rec-1 and rec-2
    store.decide("rec-1", "block", "Not interested")
    assert store.is_artist_blocked("Artist Alpha")
    assert store.get_counts()["blocked"] == 2
    assert store.get_counts()["pending"] == 1

    # Bulk approve >= 85% approves rec-3
    affected = store.bulk_decide("approve_above", 85)
    assert affected == 1
    assert store.get_counts()["approved"] == 1

    # Unblocking restores blocked tracks to pending
    assert store.unblock_artist("Artist Alpha")
    assert not store.is_artist_blocked("Artist Alpha")
    assert store.get_counts()["pending"] == 2


def test_fastapi_endpoints_and_discover_queue(
    monkeypatch: pytest.MonkeyPatch,
    tmp_path: Path,
) -> None:
    api_module.track_cache.clear()
    monkeypatch.setattr(api_module, "store", DiscoverStore(tmp_path / "api_test.db"))
    monkeypatch.setattr(api_module.deezer, "search_tracks", lambda q, limit=20: [])

    client = TestClient(api_module.app)

    assert client.get("/health").status_code == 200
    genres = client.get("/api/genres").json()
    assert len(genres) == 16

    graph = client.get("/api/graph").json()
    assert len(graph["nodes"]) == 16
    assert len(graph["links"]) > 20

    # First call falls back, second call still reports fallback (not misleading "cache")
    r1 = client.get("/api/genre/0/tracks?limit=5")
    assert r1.status_code == 200
    assert r1.json()["source"] == "fallback"
    assert len(r1.json()["tracks"]) == 5

    r2 = client.get("/api/genre/0/tracks?limit=5")
    assert r2.status_code == 200
    assert r2.json()["source"] == "fallback"

    # Invalid limit & unknown genre return proper HTTP errors
    assert client.get("/api/genre/0/tracks?limit=0").status_code == 422
    assert client.get("/api/genre/999/tracks").status_code == 404

    # Search endpoint works
    monkeypatch.setattr(
        api_module.deezer,
        "search_tracks",
        lambda q, limit=20: build_fallback_tracks("0", q, limit=3),
    )
    sr = client.get("/api/search?q=Kavinsky&limit=3")
    assert sr.status_code == 200
    assert len(sr.json()["tracks"]) == 3

    # Discover Queue auto-seeds and supports Approve / Reject / Bulk / Export
    dq = client.get("/api/discover?status=pending")
    assert dq.status_code == 200
    items = dq.json()["items"]
    assert len(items) > 0

    first_id = items[0]["id"]
    dec = client.post(
        f"/api/discover/{first_id}/decision",
        json={"action": "approve"},
    )
    assert dec.status_code == 200
    assert dec.json()["item"]["status"] == "approved"

    sim = client.get(f"/api/discover/{first_id}/similar?limit=5")
    assert sim.status_code == 200
    assert "similar" in sim.json()
    assert len(sim.json()["neighbor_genre_ids"]) > 0

    exp_m3u = client.get("/api/discover/export?format=m3u&status=approved")
    assert exp_m3u.status_code == 200
    assert "#EXTM3U" in exp_m3u.text

    exp_xspf = client.get("/api/discover/export?format=xspf&status=approved")
    assert exp_xspf.status_code == 200
    assert "<playlist" in exp_xspf.text

    status_resp = client.get("/api/integrations/status")
    assert status_resp.status_code == 200
    assert status_resp.json()["mode"] == "self-hosted"
