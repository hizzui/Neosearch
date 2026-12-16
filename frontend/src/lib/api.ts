/**
 * Unified data client for Neosearch frontend.
 * Supports:
 *   1. FastAPI backend when VITE_API_URL is set
 *   2. Static daily-refreshed catalog (`./data/catalog.json`) on GitHub Pages
 *   3. Built-in symmetric fallback catalog if offline
 */

import { GENRES, type Genre } from '../data/genres';

export type { Genre };

export interface GraphNode {
  id: string;
  name: string;
  popularity: number;
  connections?: string[];
  degree?: number;
  x?: number;
  y?: number;
}

export interface GraphLink {
  source: string;
  target: string;
}

export interface GraphData {
  nodes: GraphNode[];
  links: GraphLink[];
}

export interface Track {
  id: string;
  name: string;
  artists: string[];
  album?: string;
  cover_url?: string;
  preview_url: string;
  duration_ms: number;
  link?: string;
}

export interface GenreTrackResponse {
  genre_id: string;
  genre_name: string;
  tracks: Track[];
  count: number;
  source: string;
}

interface StaticCatalog {
  generated_at: string;
  nodes: Array<{
    id: string;
    name: string;
    popularity: number;
    connections: string[];
    degree: number;
    x: number;
    y: number;
  }>;
  links: GraphLink[];
  tracks_by_genre: Record<string, { source: string; tracks: Array<Record<string, unknown>> }>;
}

const API_BASE_URL = (import.meta.env.VITE_API_URL as string | undefined)?.trim().replace(/\/+$/, '') || '';

function normalizeTrack(raw: Record<string, unknown>, idx: number): Track {
  const title = String(raw.title || raw.name || `Track ${idx + 1}`);
  const artistList = Array.isArray(raw.artists)
    ? raw.artists.map(String)
    : [String(raw.artist || 'Unknown Artist')];
  const durationMs =
    typeof raw.duration_ms === 'number'
      ? raw.duration_ms
      : typeof raw.duration_sec === 'number'
        ? raw.duration_sec * 1000
        : 30000;

  return {
    id: String(raw.id || `track-${idx}`),
    name: title,
    artists: artistList,
    album: raw.album ? String(raw.album) : '',
    cover_url: raw.cover_url ? String(raw.cover_url) : '',
    preview_url: String(raw.preview_url || ''),
    duration_ms: durationMs,
    link: raw.link ? String(raw.link) : '',
  };
}

function buildFallbackLinks(genres: Genre[]): GraphLink[] {
  const seen = new Set<string>();
  const links: GraphLink[] = [];
  for (const g of genres) {
    for (const dst of g.connections) {
      const key = g.id < dst ? `${g.id}:${dst}` : `${dst}:${g.id}`;
      if (!seen.has(key)) {
        seen.add(key);
        links.push({ source: g.id, target: dst });
      }
    }
  }
  return links;
}

class ApiService {
  private catalogPromise: Promise<StaticCatalog | null> | null = null;

  private async loadStaticCatalog(): Promise<StaticCatalog | null> {
    if (!this.catalogPromise) {
      this.catalogPromise = fetch('./data/catalog.json', { cache: 'no-store' })
        .then((res) => (res.ok ? (res.json() as Promise<StaticCatalog>) : null))
        .catch(() => null);
    }
    return this.catalogPromise;
  }

  async getGenres(): Promise<Genre[]> {
    if (API_BASE_URL) {
      try {
        const res = await fetch(`${API_BASE_URL}/api/genres`);
        if (res.ok) return (await res.json()) as Genre[];
      } catch {
        // Fall through to static catalog
      }
    }

    const catalog = await this.loadStaticCatalog();
    if (catalog?.nodes?.length) {
      return catalog.nodes.map((n) => ({
        id: n.id,
        name: n.name,
        popularity: n.popularity,
        connections: n.connections,
      }));
    }
    return GENRES;
  }

  async getGraph(): Promise<GraphData> {
    if (API_BASE_URL) {
      try {
        const res = await fetch(`${API_BASE_URL}/api/graph`);
        if (res.ok) return (await res.json()) as GraphData;
      } catch {
        // Fall through to static catalog
      }
    }

    const catalog = await this.loadStaticCatalog();
    if (catalog?.nodes?.length && catalog?.links?.length) {
      return {
        nodes: catalog.nodes,
        links: catalog.links,
      };
    }

    return {
      nodes: GENRES.map((g) => ({
        id: g.id,
        name: g.name,
        popularity: g.popularity,
        connections: g.connections,
      })),
      links: buildFallbackLinks(GENRES),
    };
  }

  async getGenreTracks(genreId: string, limit = 12): Promise<GenreTrackResponse> {
    if (API_BASE_URL) {
      try {
        const res = await fetch(`${API_BASE_URL}/api/genre/${genreId}/tracks?limit=${limit}`);
        if (res.ok) {
          const data = await res.json();
          const tracks = ((data.tracks || []) as Array<Record<string, unknown>>)
            .map(normalizeTrack)
            .filter((t) => Boolean(t.preview_url));
          return {
            genre_id: genreId,
            genre_name: String(data.genre_name || 'Unknown'),
            tracks,
            count: tracks.length,
            source: String(data.source || 'deezer'),
          };
        }
      } catch {
        // Fall through to static catalog
      }
    }

    const catalog = await this.loadStaticCatalog();
    const node = catalog?.nodes?.find((n) => n.id === genreId);
    const entry = catalog?.tracks_by_genre?.[genreId];
    if (entry?.tracks?.length) {
      const tracks = entry.tracks
        .map(normalizeTrack)
        .filter((t) => Boolean(t.preview_url))
        .slice(0, limit);
      return {
        genre_id: genreId,
        genre_name: node?.name || 'Unknown',
        tracks,
        count: tracks.length,
        source: entry.source || 'deezer',
      };
    }

    const fallbackGenre = GENRES.find((g) => g.id === genreId);
    return {
      genre_id: genreId,
      genre_name: fallbackGenre?.name || 'Unknown',
      tracks: [],
      count: 0,
      source: 'fallback',
    };
  }
}

export const apiService = new ApiService();
