"""
Optional self-hosted integrations for Neosearch:
  - Last.fm (listening history + similar artists)
  - Lidarr (dispatch approved artists for monitoring/search)
  - OpenAI-compatible AI provider (OpenAI, OpenRouter, Ollama, Gemini OpenAI endpoint)
"""

from __future__ import annotations

import json
import logging
import os
from typing import Any, Dict, List, Optional, Tuple

import requests

logger = logging.getLogger("neosearch.integrations")


def get_integrations_status() -> Dict[str, Any]:
    lastfm_configured = bool(os.getenv("LASTFM_API_KEY") and os.getenv("LASTFM_USER"))
    lidarr_configured = bool(os.getenv("LIDARR_URL") and os.getenv("LIDARR_API_KEY"))
    ai_configured = bool(os.getenv("AI_BASE_URL") and os.getenv("AI_MODEL"))

    return {
        "mode": "self-hosted",
        "lastfm": {
            "configured": lastfm_configured,
            "user": os.getenv("LASTFM_USER", "") if lastfm_configured else "",
        },
        "lidarr": {
            "configured": lidarr_configured,
            "url": os.getenv("LIDARR_URL", "") if lidarr_configured else "",
        },
        "ai": {
            "configured": ai_configured,
            "model": os.getenv("AI_MODEL", "") if ai_configured else "",
            "base_url": os.getenv("AI_BASE_URL", "") if ai_configured else "",
        },
    }


def fetch_lastfm_similar_artists(
    limit_seeds: int = 5,
    similar_per_seed: int = 3,
    session: Optional[requests.Session] = None,
) -> List[Tuple[str, str]]:
    """
    Returns list of (recommended_artist, seed_artist) from Last.fm listening history.
    """
    api_key = os.getenv("LASTFM_API_KEY", "").strip()
    user = os.getenv("LASTFM_USER", "").strip()
    if not api_key or not user:
        return []

    http = session or requests.Session()
    base = "https://ws.audioscrobbler.com/2.0/"
    try:
        top_resp = http.get(
            base,
            params={
                "method": "user.gettopartists",
                "user": user,
                "api_key": api_key,
                "format": "json",
                "period": "3month",
                "limit": limit_seeds,
            },
            timeout=10,
        )
        if top_resp.status_code != 200:
            return []
        top_artists = [
            a.get("name", "").strip()
            for a in (top_resp.json().get("topartists", {}).get("artist") or [])
            if isinstance(a, dict) and a.get("name")
        ]

        results: List[Tuple[str, str]] = []
        seen = {a.lower() for a in top_artists}

        for seed in top_artists[:limit_seeds]:
            sim_resp = http.get(
                base,
                params={
                    "method": "artist.getsimilar",
                    "artist": seed,
                    "api_key": api_key,
                    "format": "json",
                    "limit": similar_per_seed,
                },
                timeout=10,
            )
            if sim_resp.status_code != 200:
                continue
            for item in sim_resp.json().get("similarartists", {}).get("artist") or []:
                name = str(item.get("name") or "").strip()
                if name and name.lower() not in seen:
                    seen.add(name.lower())
                    results.append((name, seed))
        return results
    except (requests.RequestException, ValueError, TypeError) as exc:
        logger.warning("Last.fm fetch failed: %s", exc)
        return []


def fetch_ai_mood_suggestions(
    mood: str,
    seed_artists: Optional[List[str]] = None,
    limit: int = 8,
    session: Optional[requests.Session] = None,
) -> List[Dict[str, str]]:
    """
    Query an OpenAI-compatible chat completions endpoint (OpenAI, Ollama, OpenRouter, etc.)
    for JSON artist/track discovery suggestions.
    """
    base_url = os.getenv("AI_BASE_URL", "").strip().rstrip("/")
    model = os.getenv("AI_MODEL", "").strip()
    api_key = os.getenv("AI_API_KEY", "").strip()
    if not base_url or not model:
        return []

    http = session or requests.Session()
    headers = {"Content-Type": "application/json"}
    if api_key:
        headers["Authorization"] = f"Bearer {api_key}"

    seeds_text = ", ".join(seed_artists[:8]) if seed_artists else "none"
    prompt = (
        f"Recommend {limit} distinct music artists/tracks matching mood or request: '{mood}'. "
        f"User already likes: {seeds_text}. "
        "Return ONLY a JSON array of objects with keys 'artist', 'track', 'reason' (max 8 words)."
    )

    try:
        resp = http.post(
            f"{base_url}/chat/completions",
            headers=headers,
            json={
                "model": model,
                "temperature": 0.7,
                "messages": [
                    {"role": "system", "content": "You are a concise music discovery engine returning strict JSON."},
                    {"role": "user", "content": prompt},
                ],
            },
            timeout=25,
        )
        if resp.status_code != 200:
            logger.warning("AI endpoint returned %d", resp.status_code)
            return []

        content = resp.json()["choices"][0]["message"]["content"].strip()
        if content.startswith("```"):
            content = content.split("\n", 1)[-1].rsplit("```", 1)[0].strip()
        parsed = json.loads(content)
        if not isinstance(parsed, list):
            return []
        cleaned: List[Dict[str, str]] = []
        for row in parsed[:limit]:
            if isinstance(row, dict) and row.get("artist"):
                cleaned.append(
                    {
                        "artist": str(row.get("artist")).strip(),
                        "track": str(row.get("track") or "").strip(),
                        "reason": str(row.get("reason") or f"AI match: {mood}").strip(),
                    }
                )
        return cleaned
    except (requests.RequestException, ValueError, KeyError, IndexError, TypeError) as exc:
        logger.warning("AI suggestion request failed: %s", exc)
        return []


def send_artist_to_lidarr(
    artist_name: str,
    session: Optional[requests.Session] = None,
) -> Dict[str, Any]:
    """Lookup an artist in Lidarr and add it monitored if not already present."""
    base_url = os.getenv("LIDARR_URL", "").strip().rstrip("/")
    api_key = os.getenv("LIDARR_API_KEY", "").strip()
    if not base_url or not api_key:
        return {"ok": False, "status": "unconfigured", "message": "LIDARR_URL or LIDARR_API_KEY not set"}

    http = session or requests.Session()
    headers = {"X-Api-Key": api_key, "Content-Type": "application/json"}

    try:
        lookup = http.get(
            f"{base_url}/api/v1/artist/lookup",
            params={"term": artist_name},
            headers=headers,
            timeout=10,
        )
        if lookup.status_code != 200:
            return {"ok": False, "status": "error", "message": f"Lidarr lookup failed ({lookup.status_code})"}

        candidates = lookup.json()
        if not candidates:
            return {"ok": False, "status": "not_found", "message": f"Artist '{artist_name}' not found in Lidarr"}

        artist_data = candidates[0]

        root_folders = http.get(f"{base_url}/api/v1/rootfolder", headers=headers, timeout=10).json()
        quality_profiles = http.get(f"{base_url}/api/v1/qualityprofile", headers=headers, timeout=10).json()
        metadata_profiles = http.get(f"{base_url}/api/v1/metadataprofile", headers=headers, timeout=10).json()

        if not root_folders or not quality_profiles or not metadata_profiles:
            return {"ok": False, "status": "error", "message": "Lidarr missing root folder or profiles"}

        payload = {
            "foreignArtistId": artist_data.get("foreignArtistId"),
            "artistName": artist_data.get("artistName", artist_name),
            "qualityProfileId": quality_profiles[0]["id"],
            "metadataProfileId": metadata_profiles[0]["id"],
            "rootFolderPath": root_folders[0]["path"],
            "monitored": True,
            "addOptions": {"searchForMissingAlbums": True},
        }
        add_resp = http.post(f"{base_url}/api/v1/artist", headers=headers, json=payload, timeout=12)
        if add_resp.status_code in (200, 201):
            return {"ok": True, "status": "sent", "message": f"Added '{payload['artistName']}' to Lidarr"}
        if add_resp.status_code == 400 and "already been added" in add_resp.text.lower():
            return {"ok": True, "status": "exists", "message": f"'{payload['artistName']}' already in Lidarr"}
        return {"ok": False, "status": "error", "message": f"Lidarr add failed ({add_resp.status_code})"}
    except (requests.RequestException, ValueError, KeyError, IndexError) as exc:
        return {"ok": False, "status": "error", "message": str(exc)}
