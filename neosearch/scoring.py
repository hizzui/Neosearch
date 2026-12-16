"""
Deterministic match scoring and playlist export helpers for Neosearch Discover Queue.
"""

from __future__ import annotations

import html
import math
from typing import Any, Dict, Iterable, List, Optional, Sequence, Tuple

from neosearch.graph import get_neighbors


def score_track(
    track: Dict[str, Any],
    genre: Dict[str, Any],
    genres: List[Dict[str, Any]],
    approved_genre_ids: Optional[Sequence[str]] = None,
    source: str = "deezer",
    extra_reason: str = "",
) -> Tuple[int, str]:
    """
    Compute a 0..99 discovery score and short Neo-Brutalist reason string.
    Combines:
      - Genre popularity (0..22)
      - Deezer rank log-scale (0..24)
      - Graph proximity to approved genres (0..18)
      - Source confidence bonus (lastfm / ai)
    """
    approved_set = set(approved_genre_ids or [])
    gid = str(genre.get("id", "0"))
    gname = str(genre.get("name", "Unknown"))
    pop = int(genre.get("popularity", 5))
    rank = max(0, int(track.get("rank") or 0))

    base = 44
    pop_pts = min(22, int(round((pop / 10.0) * 22)))
    rank_pts = min(22, int(round(math.log10(rank + 10) * 3.4))) if rank > 0 else 8

    graph_pts = 0
    reason_parts: List[str] = []

    if extra_reason:
        reason_parts.append(extra_reason)

    if gid in approved_set:
        graph_pts = 15
        reason_parts.append(f"Matches approved {gname}")
    else:
        neighbors = set(get_neighbors(genres, gid))
        linked = [g["name"] for g in genres if g["id"] in (neighbors & approved_set)]
        if linked:
            graph_pts = 12
            reason_parts.append(f"Linked to {linked[0]}")
        else:
            neighbor_names = [g["name"] for g in genres if g["id"] in neighbors]
            if neighbor_names:
                reason_parts.append(f"Graph bridge ↔ {neighbor_names[0]}")

    source_pts = 6 if source in {"lastfm", "ai"} else 0
    if rank >= 450_000:
        reason_parts.append("Top Deezer rank")
    elif pop >= 8:
        reason_parts.append("High genre signal")

    final_score = max(35, min(99, base + pop_pts + rank_pts + graph_pts + source_pts))
    reason = " · ".join(reason_parts[:2]) or f"{gname} catalog discovery"
    return final_score, reason


def build_m3u(items: Iterable[Dict[str, Any]], title: str = "Neosearch Discover") -> str:
    lines = ["#EXTM3U", f"#PLAYLIST:{title}"]
    for item in items:
        url = str(item.get("preview_url") or item.get("link") or "").strip()
        if not url:
            continue
        dur = int(item.get("duration_sec") or 30)
        artist = str(item.get("artist") or "Unknown Artist").replace("\n", " ")
        track_title = str(item.get("title") or "Untitled").replace("\n", " ")
        lines.append(f"#EXTINF:{dur},{artist} - {track_title}")
        lines.append(url)
    return "\n".join(lines) + "\n"


def build_xspf(items: Iterable[Dict[str, Any]], title: str = "Neosearch Discover") -> str:
    track_xml: List[str] = []
    for item in items:
        url = str(item.get("preview_url") or item.get("link") or "").strip()
        if not url:
            continue
        t_title = html.escape(str(item.get("title") or "Untitled"))
        artist = html.escape(str(item.get("artist") or "Unknown Artist"))
        album = html.escape(str(item.get("album") or ""))
        loc = html.escape(url)
        dur_ms = int(item.get("duration_sec") or 30) * 1000
        track_xml.append(
            "    <track>\n"
            f"      <title>{t_title}</title>\n"
            f"      <creator>{artist}</creator>\n"
            f"      <album>{album}</album>\n"
            f"      <duration>{dur_ms}</duration>\n"
            f"      <location>{loc}</location>\n"
            "    </track>"
        )

    body = "\n".join(track_xml)
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n'
        '<playlist version="1" xmlns="http://xspf.org/ns/0/">\n'
        f"  <title>{html.escape(title)}</title>\n"
        "  <trackList>\n"
        f"{body}\n"
        "  </trackList>\n"
        "</playlist>\n"
    )
