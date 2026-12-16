"""
Deezer public API client for fetching genre tracks and 30-second MP3 preview URLs.
Falls back to sample streamable tracks if the network or external API is unreachable.
"""

from __future__ import annotations

import logging
from typing import Any, Dict, List, Optional

import requests

logger = logging.getLogger("neosearch.deezer")


class DeezerClient:
    BASE_URL = "https://api.deezer.com"
    TIMEOUT_SEC = 8

    def __init__(self, session: Optional[requests.Session] = None) -> None:
        self._session = session or requests.Session()
        self._session.headers.setdefault(
            "User-Agent",
            "Neosearch/1.1 (+https://github.com/hizzui/Neosearch)",
        )

    def search_tracks(self, query: str, limit: int = 20) -> List[Dict[str, Any]]:
        """Query Deezer `/search` and return deduplicated track records with preview URLs."""
        clean_query = query.strip()
        if not clean_query or limit <= 0:
            return []

        try:
            resp = self._session.get(
                f"{self.BASE_URL}/search",
                params={"q": clean_query, "limit": max(limit * 2, 25), "output": "json"},
                timeout=self.TIMEOUT_SEC,
            )
            if resp.status_code != 200:
                logger.warning(
                    "Deezer API returned status %d for query=%s",
                    resp.status_code,
                    clean_query,
                )
                return []

            payload = resp.json()
            if not isinstance(payload, dict):
                return []
            if payload.get("error"):
                logger.warning("Deezer API error for query=%s: %s", clean_query, payload["error"])
                return []

            raw_items = payload.get("data") or []
            tracks: List[Dict[str, Any]] = []
            seen_keys = set()

            for item in raw_items:
                if not isinstance(item, dict):
                    continue
                preview = item.get("preview")
                if not preview:
                    continue

                artist_obj = item.get("artist") or {}
                album_obj = item.get("album") or {}
                title = str(item.get("title") or "Untitled").strip()
                artist_name = str(artist_obj.get("name") or "Unknown Artist").strip()

                dedup_key = (title.lower(), artist_name.lower())
                if dedup_key in seen_keys:
                    continue
                seen_keys.add(dedup_key)

                raw_duration = item.get("duration")
                raw_rank = item.get("rank")
                tracks.append(
                    {
                        "id": str(item.get("id") or f"{len(tracks)}"),
                        "title": title,
                        "artist": artist_name,
                        "artist_id": str(artist_obj.get("id") or ""),
                        "artist_picture": str(
                            artist_obj.get("picture_big")
                            or artist_obj.get("picture_medium")
                            or artist_obj.get("picture")
                            or ""
                        ),
                        "album": str(album_obj.get("title") or ""),
                        "cover_url": str(
                            album_obj.get("cover_big")
                            or album_obj.get("cover_medium")
                            or album_obj.get("cover")
                            or ""
                        ),
                        "preview_url": str(preview),
                        "link": str(item.get("link") or ""),
                        "duration_sec": int(raw_duration) if raw_duration is not None else 30,
                        "rank": int(raw_rank) if raw_rank is not None else 0,
                    }
                )
                if len(tracks) >= limit:
                    break

            return tracks
        except (requests.RequestException, ValueError, TypeError) as exc:
            logger.warning("Deezer request failed for '%s': %s", clean_query, exc)
            return []


def build_fallback_tracks(genre_id: str, genre_name: str, limit: int = 10) -> List[Dict[str, Any]]:
    """Return streamable fallback tracks when offline or rate-limited."""
    base_num = int(genre_id) if genre_id.isdigit() else 0
    return [
        {
            "id": f"demo-{genre_id}-{idx}",
            "title": f"{genre_name} Session #{idx + 1}",
            "artist": f"{genre_name} Collective",
            "artist_id": "",
            "artist_picture": "",
            "album": "Offline Discovery Mix",
            "cover_url": "",
            "preview_url": (
                f"https://www.soundhelix.com/examples/mp3/SoundHelix-Song-{(base_num + idx) % 16 + 1}.mp3"
            ),
            "link": "",
            "duration_sec": 30,
            "rank": 50000 - (idx * 1500),
        }
        for idx in range(max(0, limit))
    ]
