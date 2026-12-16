"""
SQLite persistence layer for Neosearch Discover Queue, decisions, and blocked artists.
Zero external database server required; uses Python stdlib sqlite3.
"""

from __future__ import annotations

import os
import sqlite3
import threading
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

BASE_DIR = Path(__file__).resolve().parent.parent
DEFAULT_DB_PATH = BASE_DIR / "data" / "neosearch.db"

VALID_STATUSES = {"pending", "approved", "rejected", "blocked"}


def _utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class DiscoverStore:
    def __init__(self, db_path: Optional[Path | str] = None) -> None:
        env_path = os.getenv("NEOSEARCH_DB_PATH")
        self.db_path = Path(db_path or env_path or DEFAULT_DB_PATH)
        self.db_path.parent.mkdir(parents=True, exist_ok=True)
        self._lock = threading.Lock()
        self._init_schema()

    def _connect(self) -> sqlite3.Connection:
        conn = sqlite3.connect(str(self.db_path), check_same_thread=False)
        conn.row_factory = sqlite3.Row
        return conn

    def _init_schema(self) -> None:
        with self._lock, self._connect() as conn:
            conn.executescript(
                """
                CREATE TABLE IF NOT EXISTS recommendations (
                    id TEXT PRIMARY KEY,
                    title TEXT NOT NULL,
                    artist TEXT NOT NULL,
                    artist_key TEXT NOT NULL,
                    album TEXT DEFAULT '',
                    genre_id TEXT NOT NULL,
                    genre_name TEXT NOT NULL,
                    score INTEGER NOT NULL DEFAULT 70,
                    reason TEXT DEFAULT '',
                    source TEXT NOT NULL DEFAULT 'deezer',
                    cover_url TEXT DEFAULT '',
                    artist_picture TEXT DEFAULT '',
                    preview_url TEXT DEFAULT '',
                    duration_sec INTEGER DEFAULT 30,
                    rank INTEGER DEFAULT 0,
                    link TEXT DEFAULT '',
                    status TEXT NOT NULL DEFAULT 'pending',
                    reject_reason TEXT DEFAULT '',
                    target_status TEXT NOT NULL DEFAULT 'none',
                    target_message TEXT DEFAULT '',
                    created_at TEXT NOT NULL,
                    decided_at TEXT DEFAULT ''
                );

                CREATE INDEX IF NOT EXISTS idx_rec_status ON recommendations(status);
                CREATE INDEX IF NOT EXISTS idx_rec_genre ON recommendations(genre_id);
                CREATE INDEX IF NOT EXISTS idx_rec_artist ON recommendations(artist_key);

                CREATE TABLE IF NOT EXISTS blocked_artists (
                    artist_key TEXT PRIMARY KEY,
                    artist_name TEXT NOT NULL,
                    reason TEXT DEFAULT '',
                    created_at TEXT NOT NULL
                );
                """
            )
            cols = {r["name"] for r in conn.execute("PRAGMA table_info(recommendations)").fetchall()}
            if "artist_picture" not in cols:
                conn.execute("ALTER TABLE recommendations ADD COLUMN artist_picture TEXT DEFAULT ''")
            conn.commit()

    def is_artist_blocked(self, artist: str) -> bool:
        key = artist.strip().lower()
        if not key:
            return False
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT 1 FROM blocked_artists WHERE artist_key = ?", (key,)
            ).fetchone()
            return row is not None

    def list_blocked_artists(self) -> List[Dict[str, Any]]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT artist_key, artist_name, reason, created_at "
                "FROM blocked_artists ORDER BY created_at DESC"
            ).fetchall()
            return [dict(r) for r in rows]

    def unblock_artist(self, artist: str) -> bool:
        key = artist.strip().lower()
        with self._lock, self._connect() as conn:
            cur = conn.execute("DELETE FROM blocked_artists WHERE artist_key = ?", (key,))
            conn.execute(
                "UPDATE recommendations SET status = 'pending', decided_at = '' "
                "WHERE artist_key = ? AND status = 'blocked'",
                (key,),
            )
            conn.commit()
            return cur.rowcount > 0

    def upsert_recommendations(self, items: List[Dict[str, Any]]) -> int:
        """Insert new recommendations or refresh pending metadata without overwriting decisions."""
        now = _utc_now()
        inserted = 0
        with self._lock, self._connect() as conn:
            blocked_rows = conn.execute("SELECT artist_key FROM blocked_artists").fetchall()
            blocked = {r["artist_key"] for r in blocked_rows}

            for item in items:
                artist = str(item.get("artist") or "Unknown Artist").strip()
                artist_key = artist.lower()
                if artist_key in blocked:
                    continue

                rec_id = str(item["id"])
                existing = conn.execute(
                    "SELECT status FROM recommendations WHERE id = ?", (rec_id,)
                ).fetchone()

                if existing:
                    if existing["status"] == "pending":
                        conn.execute(
                            """
                            UPDATE recommendations
                            SET score = ?, reason = ?, cover_url = ?, artist_picture = ?,
                                preview_url = ?, link = ?, rank = ?
                            WHERE id = ?
                            """,
                            (
                                int(item.get("score", 70)),
                                str(item.get("reason") or ""),
                                str(item.get("cover_url") or ""),
                                str(item.get("artist_picture") or ""),
                                str(item.get("preview_url") or ""),
                                str(item.get("link") or ""),
                                int(item.get("rank", 0)),
                                rec_id,
                            ),
                        )
                    continue

                conn.execute(
                    """
                    INSERT INTO recommendations (
                        id, title, artist, artist_key, album, genre_id, genre_name,
                        score, reason, source, cover_url, artist_picture, preview_url, duration_sec,
                        rank, link, status, reject_reason, target_status, target_message,
                        created_at, decided_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'pending', '', 'none', '', ?, '')
                    """,
                    (
                        rec_id,
                        str(item.get("title") or "Untitled").strip(),
                        artist,
                        artist_key,
                        str(item.get("album") or ""),
                        str(item.get("genre_id") or "0"),
                        str(item.get("genre_name") or "Unknown"),
                        int(item.get("score", 70)),
                        str(item.get("reason") or ""),
                        str(item.get("source") or "deezer"),
                        str(item.get("cover_url") or ""),
                        str(item.get("artist_picture") or ""),
                        str(item.get("preview_url") or ""),
                        int(item.get("duration_sec", 30)),
                        int(item.get("rank", 0)),
                        str(item.get("link") or ""),
                        now,
                    ),
                )
                inserted += 1
            conn.commit()
        return inserted

    def list_recommendations(
        self,
        status: Optional[str] = None,
        genre_id: Optional[str] = None,
        min_score: int = 0,
        search: Optional[str] = None,
        limit: int = 200,
    ) -> List[Dict[str, Any]]:
        clauses = ["score >= ?"]
        params: List[Any] = [int(min_score)]

        if status and status != "all":
            if status not in VALID_STATUSES:
                return []
            clauses.append("status = ?")
            params.append(status)

        if genre_id and genre_id != "all":
            clauses.append("genre_id = ?")
            params.append(genre_id)

        if search and search.strip():
            like = f"%{search.strip().lower()}%"
            clauses.append(
                "(LOWER(title) LIKE ? OR LOWER(artist) LIKE ? OR LOWER(album) LIKE ? OR LOWER(genre_name) LIKE ?)"
            )
            params.extend([like, like, like, like])

        where_sql = " AND ".join(clauses)
        params.append(max(1, min(limit, 500)))

        with self._lock, self._connect() as conn:
            rows = conn.execute(
                f"""
                SELECT * FROM recommendations
                WHERE {where_sql}
                ORDER BY score DESC, rank DESC, created_at DESC
                LIMIT ?
                """,
                params,
            ).fetchall()
            return [dict(r) for r in rows]

    def get_recommendation(self, rec_id: str) -> Optional[Dict[str, Any]]:
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM recommendations WHERE id = ?", (rec_id,)
            ).fetchone()
            return dict(row) if row else None

    def get_counts(self) -> Dict[str, int]:
        counts = {"pending": 0, "approved": 0, "rejected": 0, "blocked": 0, "total": 0}
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT status, COUNT(*) as cnt FROM recommendations GROUP BY status"
            ).fetchall()
            for r in rows:
                if r["status"] in counts:
                    counts[r["status"]] = int(r["cnt"])
                    counts["total"] += int(r["cnt"])
        return counts

    def get_approved_genre_ids(self) -> List[str]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                "SELECT DISTINCT genre_id FROM recommendations WHERE status = 'approved'"
            ).fetchall()
            return [str(r["genre_id"]) for r in rows]

    def get_approved_artists(self, limit: int = 20) -> List[str]:
        with self._lock, self._connect() as conn:
            rows = conn.execute(
                """
                SELECT DISTINCT artist FROM recommendations
                WHERE status = 'approved'
                ORDER BY decided_at DESC
                LIMIT ?
                """,
                (limit,),
            ).fetchall()
            return [str(r["artist"]) for r in rows]

    def decide(
        self,
        rec_id: str,
        action: str,
        reason: str = "",
    ) -> Optional[Dict[str, Any]]:
        action_map = {
            "approve": "approved",
            "reject": "rejected",
            "block": "blocked",
            "reset": "pending",
        }
        new_status = action_map.get(action)
        if not new_status:
            raise ValueError(f"Unsupported action: {action}")

        now = _utc_now() if new_status != "pending" else ""
        with self._lock, self._connect() as conn:
            row = conn.execute(
                "SELECT * FROM recommendations WHERE id = ?", (rec_id,)
            ).fetchone()
            if not row:
                return None

            if new_status == "blocked":
                conn.execute(
                    """
                    INSERT OR REPLACE INTO blocked_artists (artist_key, artist_name, reason, created_at)
                    VALUES (?, ?, ?, ?)
                    """,
                    (row["artist_key"], row["artist"], reason.strip(), _utc_now()),
                )
                conn.execute(
                    """
                    UPDATE recommendations
                    SET status = 'blocked', reject_reason = ?, decided_at = ?
                    WHERE artist_key = ?
                    """,
                    (reason.strip() or "Artist blocked", now, row["artist_key"]),
                )
            else:
                conn.execute(
                    """
                    UPDATE recommendations
                    SET status = ?, reject_reason = ?, decided_at = ?
                    WHERE id = ?
                    """,
                    (
                        new_status,
                        reason.strip() if new_status == "rejected" else "",
                        now,
                        rec_id,
                    ),
                )

            conn.commit()
            updated = conn.execute(
                "SELECT * FROM recommendations WHERE id = ?", (rec_id,)
            ).fetchone()
            return dict(updated) if updated else None

    def mark_target_status(self, rec_id: str, status: str, message: str = "") -> None:
        with self._lock, self._connect() as conn:
            conn.execute(
                "UPDATE recommendations SET target_status = ?, target_message = ? WHERE id = ?",
                (status, message, rec_id),
            )
            conn.commit()

    def bulk_decide(self, action: str, threshold: int) -> int:
        now = _utc_now()
        with self._lock, self._connect() as conn:
            if action == "approve_above":
                cur = conn.execute(
                    """
                    UPDATE recommendations
                    SET status = 'approved', decided_at = ?
                    WHERE status = 'pending' AND score >= ?
                    """,
                    (now, int(threshold)),
                )
            elif action == "reject_below":
                cur = conn.execute(
                    """
                    UPDATE recommendations
                    SET status = 'rejected', reject_reason = 'Below bulk score threshold', decided_at = ?
                    WHERE status = 'pending' AND score < ?
                    """,
                    (now, int(threshold)),
                )
            else:
                raise ValueError(f"Unsupported bulk action: {action}")
            conn.commit()
            return cur.rowcount

    def count_total(self) -> int:
        with self._lock, self._connect() as conn:
            row = conn.execute("SELECT COUNT(*) as cnt FROM recommendations").fetchone()
            return int(row["cnt"]) if row else 0
