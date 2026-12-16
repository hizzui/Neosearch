"""
Streamlit UI for exploring music genre connections and Deezer audio previews.
"""

from __future__ import annotations

from typing import Any, Dict, List, Tuple

import streamlit as st

from neosearch.cache import track_cache
from neosearch.deezer import DeezerClient, build_fallback_tracks
from neosearch.graph import build_plotly_graph, get_genre_map, get_neighbors, load_genres

st.set_page_config(
    page_title="Neosearch",
    page_icon="🎵",
    layout="wide",
)


@st.cache_resource
def get_deezer_client() -> DeezerClient:
    return DeezerClient()


def fetch_tracks_for_genre(
    genre_id: str,
    genre_name: str,
    limit: int = 8,
) -> Tuple[List[Dict[str, Any]], str]:
    cached = track_cache.get_entry(genre_id)
    if cached:
        tracks, cached_source = cached
        return tracks[:limit], ("cache" if cached_source == "deezer" else cached_source)

    tracks = get_deezer_client().search_tracks(genre_name, limit=20)
    if tracks:
        track_cache.set(genre_id, tracks, source="deezer")
        return tracks[:limit], "deezer"

    fallback = build_fallback_tracks(genre_id, genre_name, limit=12)
    track_cache.set(genre_id, fallback, source="fallback", ttl_minutes=2)
    return fallback[:limit], "fallback"


def fetch_tracks_for_query(query: str, limit: int = 8) -> Tuple[List[Dict[str, Any]], str]:
    cache_key = f"q:{query.lower()}"
    cached = track_cache.get_entry(cache_key)
    if cached:
        return cached[0][:limit], "cache"

    tracks = get_deezer_client().search_tracks(query, limit=max(limit, 15))
    if tracks:
        track_cache.set(cache_key, tracks, source="deezer")
    return tracks[:limit], "deezer"


def main() -> None:
    genres = load_genres()
    genre_map = get_genre_map()

    with st.sidebar:
        st.title("Neosearch")
        st.caption("Explore genre connections and listen to 30-second track previews via the Deezer API.")

        selected_id = st.selectbox(
            "Select Active Genre",
            options=[g["id"] for g in genres],
            format_func=lambda gid: genre_map[gid]["name"],
        )

        track_limit = st.slider("Tracks to load", min_value=3, max_value=15, value=6)

        custom_query = st.text_input(
            "Custom Artist / Keyword Search",
            placeholder="e.g. Gesaffelstein, Kavinsky, Aphex Twin...",
        )

        st.divider()
        stats = track_cache.stats()
        st.caption(
            f"TTL Cache: **{stats['cached_genres']}** queries ({stats['total_cached_tracks']} tracks cached)"
        )
        if st.button("Clear Track Cache", use_container_width=True):
            track_cache.clear()
            st.rerun()

    active_genre = genre_map[selected_id]
    neighbor_ids = get_neighbors(genres, selected_id)
    neighbor_names = [genre_map[nid]["name"] for nid in neighbor_ids if nid in genre_map]

    col_graph, col_player = st.columns([1.45, 1], gap="large")

    with col_graph:
        st.subheader("Genre Relationship Graph")
        st.caption(
            "Yellow node = active genre · Cyan nodes = directly connected genres · Node size = popularity"
        )
        fig = build_plotly_graph(genres, selected_id=selected_id)
        st.plotly_chart(fig, use_container_width=True, config={"displayModeBar": False})

        m1, m2, m3 = st.columns(3)
        m1.metric("Active Genre", active_genre["name"])
        m2.metric("Popularity Score", f"{active_genre['popularity']} / 10")
        m3.metric("Direct Connections", str(len(neighbor_names)))

        st.markdown(
            "**Connected Genres:** " + (", ".join(f"`{n}`" for n in neighbor_names) or "None")
        )

    with col_player:
        if custom_query.strip():
            q = custom_query.strip()
            st.subheader(f"Search Results: '{q}'")
            tracks, source_label = fetch_tracks_for_query(q, limit=track_limit)
        else:
            st.subheader(f"{active_genre['name']} — Audio Previews")
            tracks, source_label = fetch_tracks_for_genre(
                selected_id, active_genre["name"], limit=track_limit
            )

        st.caption(f"Data source: `{source_label.upper()}` (30s MP3 stream)")

        if not tracks:
            st.info("No preview tracks found for this query.")
        else:
            for idx, track in enumerate(tracks, start=1):
                with st.container(border=True):
                    c_art, c_info = st.columns([1, 4], vertical_alignment="center")
                    with c_art:
                        if track.get("cover_url"):
                            st.image(track["cover_url"], use_container_width=True)
                    with c_info:
                        st.markdown(f"**{idx}. {track['title']}** — *{track['artist']}*")
                        if track.get("album"):
                            st.caption(f"Album: {track['album']}")
                    if track.get("preview_url"):
                        st.audio(track["preview_url"], format="audio/mp3")


if __name__ == "__main__":
    main()
