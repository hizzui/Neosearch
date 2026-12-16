"""
Thread-safe in-memory TTL cache for genre and query track lookups.
Avoids hitting the external Deezer search endpoint repeatedly while preserving
accurate data-source labels (e.g., never misreporting fallback data as live cache).
"""

from __future__ import annotations

from datetime import datetime, timedelta
from threading import Lock
from typing import Any, Dict, List, Optional, Tuple


class TrackCache:
    def __init__(self, ttl_minutes: int = 30) -> None:
        self._store: Dict[str, Dict[str, Any]] = {}
        self._ttl = timedelta(minutes=ttl_minutes)
        self._lock = Lock()

    def get_entry(self, key: str) -> Optional[Tuple[List[Dict[str, Any]], str]]:
        with self._lock:
            entry = self._store.get(key)
            if not entry:
                return None

            if datetime.now() >= entry["expires_at"]:
                self._store.pop(key, None)
                return None

            return list(entry["tracks"]), str(entry["source"])

    def get(self, key: str) -> Optional[List[Dict[str, Any]]]:
        entry = self.get_entry(key)
        return entry[0] if entry is not None else None

    def set(
        self,
        key: str,
        tracks: List[Dict[str, Any]],
        source: str = "deezer",
        ttl_minutes: Optional[int] = None,
    ) -> None:
        now = datetime.now()
        ttl = timedelta(minutes=ttl_minutes) if ttl_minutes is not None else self._ttl
        with self._lock:
            self._store[key] = {
                "tracks": list(tracks),
                "source": source,
                "cached_at": now,
                "expires_at": now + ttl,
            }

    def clear(self, key: Optional[str] = None) -> None:
        with self._lock:
            if key:
                self._store.pop(key, None)
            else:
                self._store.clear()

    def stats(self) -> Dict[str, Any]:
        now = datetime.now()
        with self._lock:
            expired = [k for k, v in self._store.items() if now >= v["expires_at"]]
            for k in expired:
                self._store.pop(k, None)

            active_keys = list(self._store.keys())
            total_tracks = sum(len(self._store[k]["tracks"]) for k in active_keys)
            return {
                "cached_genres": len(active_keys),
                "total_cached_tracks": total_tracks,
                "keys": active_keys,
            }


track_cache = TrackCache(ttl_minutes=30)
