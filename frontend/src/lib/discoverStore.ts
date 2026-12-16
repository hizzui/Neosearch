/**
 * Hybrid Discover Queue store for Neosearch v2.0.
 * - Static Pages mode: builds a scored discovery queue from `./data/catalog.json`
 *   and persists Approve / Reject / Block decisions in localStorage.
 * - Self-Hosted API mode: syncs directly with FastAPI + SQLite (`/api/discover/*`)
 *   and enables Last.fm, Lidarr, and OpenAI-compatible AI mood scans.
 */

import { GENRES, type Genre } from '../data/genres';

export type DiscoverStatus = 'pending' | 'approved' | 'rejected' | 'blocked';
export type DiscoverAction = 'approve' | 'reject' | 'block' | 'reset';
export type DiscoverViewMode = 'grid' | 'list' | 'stack';

export interface RecommendationItem {
  id: string;
  title: string;
  artist: string;
  artist_key: string;
  album: string;
  genre_id: string;
  genre_name: string;
  score: number;
  reason: string;
  source: string;
  cover_url: string;
  artist_picture: string;
  preview_url: string;
  duration_sec: number;
  rank: number;
  link: string;
  status: DiscoverStatus;
  reject_reason: string;
  target_status: string;
  target_message: string;
  created_at: string;
  decided_at: string;
}

export interface BlockedArtist {
  artist_key: string;
  artist_name: string;
  reason: string;
  created_at: string;
}

export interface QueueCounts {
  pending: number;
  approved: number;
  rejected: number;
  blocked: number;
  total: number;
}

export interface IntegrationsStatus {
  mode: 'self-hosted' | 'static-pages';
  api_url: string;
  lastfm: { configured: boolean; user: string };
  lidarr: { configured: boolean; url: string };
  ai: { configured: boolean; model: string; base_url: string };
}

interface StaticCatalog {
  generated_at: string;
  nodes: Array<{
    id: string;
    name: string;
    popularity: number;
    connections: string[];
    degree: number;
  }>;
  links: Array<{ source: string; target: string }>;
  tracks_by_genre: Record<string, { source: string; tracks: Array<Record<string, unknown>> }>;
}

interface LocalDecisionRecord {
  status: DiscoverStatus;
  reject_reason: string;
  decided_at: string;
}

interface LocalPersistedState {
  decisions: Record<string, LocalDecisionRecord>;
  blockedArtists: Record<string, BlockedArtist>;
}

const STORAGE_KEY = 'neosearch_queue_v2';
const CUSTOM_API_KEY = 'neosearch_api_url';
const ENV_API_URL = (import.meta.env.VITE_API_URL as string | undefined)?.trim().replace(/\/+$/, '') || '';

export const REJECT_REASONS = [
  'NOT MY VIBE',
  'WRONG GENRE',
  'ALREADY HAVE IT',
  'LOW ENERGY',
];

function loadLocalState(): LocalPersistedState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalPersistedState>;
      return {
        decisions: parsed.decisions || {},
        blockedArtists: parsed.blockedArtists || {},
      };
    }
  } catch {
    // ignore storage errors
  }
  return { decisions: {}, blockedArtists: {} };
}

function saveLocalState(state: LocalPersistedState): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage errors
  }
}

export function getSavedCustomApiUrl(): string {
  try {
    return (localStorage.getItem(CUSTOM_API_KEY) || '').trim().replace(/\/+$/, '');
  } catch {
    return '';
  }
}

export function saveCustomApiUrl(url: string): void {
  const clean = url.trim().replace(/\/+$/, '');
  try {
    if (clean) localStorage.setItem(CUSTOM_API_KEY, clean);
    else localStorage.removeItem(CUSTOM_API_KEY);
  } catch {
    // ignore storage errors
  }
}

async function probeApiHealth(baseUrl: string): Promise<boolean> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 2200);
  try {
    const res = await fetch(`${baseUrl}/health`, {
      signal: controller.signal,
      cache: 'no-store',
    });
    if (!res.ok) return false;
    const data = (await res.json()) as { service?: string };
    return data?.service === 'neosearch-api';
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

function computeClientScore(
  genre: Genre,
  allGenres: Genre[],
  rank: number,
  approvedGenreIds: Set<string>,
): { score: number; reason: string } {
  const base = 44;
  const popPts = Math.min(22, Math.round((genre.popularity / 10) * 22));
  const rankPts = rank > 0 ? Math.min(22, Math.round(Math.log10(rank + 10) * 3.4)) : 8;

  let graphPts = 0;
  const parts: string[] = [];

  if (approvedGenreIds.has(genre.id)) {
    graphPts = 15;
    parts.push(`MATCHES APPROVED ${genre.name.toUpperCase()}`);
  } else {
    const linkedApproved = genre.connections
      .filter((cid) => approvedGenreIds.has(cid))
      .map((cid) => allGenres.find((g) => g.id === cid)?.name)
      .filter(Boolean) as string[];

    if (linkedApproved.length > 0) {
      graphPts = 12;
      parts.push(`LINKED TO ${linkedApproved[0].toUpperCase()}`);
    } else if (genre.connections.length > 0) {
      const firstNeighbor = allGenres.find((g) => g.id === genre.connections[0]);
      if (firstNeighbor) {
        parts.push(`GRAPH BRIDGE ↔ ${firstNeighbor.name.toUpperCase()}`);
      }
    }
  }

  if (rank >= 450000) {
    parts.push('TOP DEEZER RANK');
  } else if (genre.popularity >= 8) {
    parts.push('HIGH GENRE SIGNAL');
  }

  const score = Math.max(35, Math.min(99, base + popPts + rankPts + graphPts));
  return {
    score,
    reason: parts.slice(0, 2).join(' · ') || `${genre.name.toUpperCase()} CATALOG PICK`,
  };
}

export function computeCounts(items: RecommendationItem[]): QueueCounts {
  const counts: QueueCounts = { pending: 0, approved: 0, rejected: 0, blocked: 0, total: items.length };
  for (const item of items) {
    counts[item.status] += 1;
  }
  return counts;
}

export function buildM3UContent(items: RecommendationItem[], playlistTitle: string): string {
  const lines = ['#EXTM3U', `#PLAYLIST:${playlistTitle}`];
  for (const item of items) {
    const url = (item.preview_url || item.link || '').trim();
    if (!url) continue;
    lines.push(`#EXTINF:${item.duration_sec || 30},${item.artist} - ${item.title}`);
    lines.push(url);
  }
  return `${lines.join('\n')}\n`;
}

export function buildXSPFContent(items: RecommendationItem[], playlistTitle: string): string {
  const esc = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  const tracksXml = items
    .filter((i) => Boolean(i.preview_url || i.link))
    .map(
      (i) => `    <track>
      <title>${esc(i.title)}</title>
      <creator>${esc(i.artist)}</creator>
      <album>${esc(i.album)}</album>
      <duration>${(i.duration_sec || 30) * 1000}</duration>
      <location>${esc(i.preview_url || i.link)}</location>
    </track>`,
    )
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<playlist version="1" xmlns="http://xspf.org/ns/0/">
  <title>${esc(playlistTitle)}</title>
  <trackList>
${tracksXml}
  </trackList>
</playlist>
`;
}

export function triggerDownload(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

class HybridDiscoverClient {
  private resolvedApiBase: string | null = null;
  private isSelfHosted = false;
  private catalogCache: StaticCatalog | null = null;

  async detectBackend(forceRecheck = false): Promise<IntegrationsStatus> {
    if (forceRecheck) {
      this.resolvedApiBase = null;
    }

    if (this.resolvedApiBase === null) {
      const candidates: string[] = [];
      const custom = getSavedCustomApiUrl();
      if (custom) candidates.push(custom);
      if (ENV_API_URL) candidates.push(ENV_API_URL);
      // Same-origin auto-detect (Docker single-port deployment)
      candidates.push('');

      this.isSelfHosted = false;
      this.resolvedApiBase = '';

      for (const base of candidates) {
        const ok = await probeApiHealth(base);
        if (ok) {
          this.isSelfHosted = true;
          this.resolvedApiBase = base;
          break;
        }
      }
    }

    if (this.isSelfHosted) {
      try {
        const res = await fetch(`${this.resolvedApiBase}/api/integrations/status`);
        if (res.ok) {
          const data = await res.json();
          return {
            mode: 'self-hosted',
            api_url: this.resolvedApiBase || window.location.origin,
            lastfm: data.lastfm || { configured: false, user: '' },
            lidarr: data.lidarr || { configured: false, url: '' },
            ai: data.ai || { configured: false, model: '', base_url: '' },
          };
        }
      } catch {
        // fall through to static
      }
    }

    return {
      mode: 'static-pages',
      api_url: getSavedCustomApiUrl() || ENV_API_URL || '',
      lastfm: { configured: false, user: '' },
      lidarr: { configured: false, url: '' },
      ai: { configured: false, model: '', base_url: '' },
    };
  }

  private async loadStaticCatalog(): Promise<StaticCatalog | null> {
    if (!this.catalogCache) {
      try {
        const res = await fetch('./data/catalog.json', { cache: 'no-store' });
        if (res.ok) {
          this.catalogCache = (await res.json()) as StaticCatalog;
        }
      } catch {
        return null;
      }
    }
    return this.catalogCache;
  }

  private async buildStaticQueue(): Promise<{
    items: RecommendationItem[];
    blocked_artists: BlockedArtist[];
  }> {
    const catalog = await this.loadStaticCatalog();
    const persisted = loadLocalState();
    const genres: Genre[] = catalog?.nodes?.length
      ? catalog.nodes.map((n) => ({
          id: n.id,
          name: n.name,
          popularity: n.popularity,
          connections: n.connections,
        }))
      : GENRES;

    const approvedGenreIds = new Set<string>();
    const rawItems: Array<{
      id: string;
      genre: Genre;
      track: Record<string, unknown>;
      source: string;
    }> = [];

    const seenTrackKey = new Set<string>();

    for (const genre of genres) {
      const entry = catalog?.tracks_by_genre?.[genre.id];
      const tracks = entry?.tracks || [];
      const src = entry?.source || 'deezer';

      for (let i = 0; i < tracks.length; i++) {
        const t = tracks[i];
        const preview = String(t.preview_url || '');
        if (!preview) continue;
        const title = String(t.title || t.name || `Track ${i + 1}`);
        const artist = String(t.artist || (Array.isArray(t.artists) ? t.artists[0] : 'Unknown Artist'));
        const dedup = `${title.toLowerCase()}::${artist.toLowerCase()}`;
        if (seenTrackKey.has(dedup)) continue;
        seenTrackKey.add(dedup);

        const id = `dz-${genre.id}-${String(t.id || i)}`;
        const decision = persisted.decisions[id];
        if (decision?.status === 'approved') {
          approvedGenreIds.add(genre.id);
        }
        rawItems.push({ id, genre, track: t, source: src });
      }
    }

    const items: RecommendationItem[] = rawItems.map(({ id, genre, track, source }) => {
      const title = String(track.title || track.name || 'Untitled');
      const artist = String(
        track.artist || (Array.isArray(track.artists) ? track.artists[0] : 'Unknown Artist'),
      );
      const artistKey = artist.trim().toLowerCase();
      const rank = typeof track.rank === 'number' ? track.rank : 0;
      const { score, reason } = computeClientScore(genre, genres, rank, approvedGenreIds);

      const isBlockedArtist = Boolean(persisted.blockedArtists[artistKey]);
      const savedDecision = persisted.decisions[id];
      const status: DiscoverStatus = isBlockedArtist
        ? 'blocked'
        : savedDecision?.status || 'pending';

      return {
        id,
        title,
        artist,
        artist_key: artistKey,
        album: String(track.album || ''),
        genre_id: genre.id,
        genre_name: genre.name,
        score,
        reason,
        source,
        cover_url: String(track.cover_url || ''),
        artist_picture: String(track.artist_picture || ''),
        preview_url: String(track.preview_url || ''),
        duration_sec: typeof track.duration_sec === 'number' ? track.duration_sec : 30,
        rank,
        link: String(track.link || ''),
        status,
        reject_reason: isBlockedArtist
          ? persisted.blockedArtists[artistKey]?.reason || 'ARTIST BLOCKED'
          : savedDecision?.reject_reason || '',
        target_status: 'none',
        target_message: '',
        created_at: catalog?.generated_at || new Date().toISOString(),
        decided_at: savedDecision?.decided_at || '',
      };
    });

    items.sort((a, b) => b.score - a.score || b.rank - a.rank);

    const blockedList = Object.values(persisted.blockedArtists).sort((a, b) =>
      b.created_at.localeCompare(a.created_at),
    );
    return { items, blocked_artists: blockedList };
  }

  async getQueue(): Promise<{
    items: RecommendationItem[];
    counts: QueueCounts;
    blocked_artists: BlockedArtist[];
  }> {
    await this.detectBackend();

    if (this.isSelfHosted) {
      try {
        const res = await fetch(`${this.resolvedApiBase}/api/discover?status=all&limit=300`);
        if (res.ok) {
          const data = await res.json();
          const items = (data.items || []) as RecommendationItem[];
          return {
            items,
            counts: data.counts || computeCounts(items),
            blocked_artists: (data.blocked_artists || []) as BlockedArtist[],
          };
        }
      } catch {
        // fall through to static
      }
    }

    const { items, blocked_artists } = await this.buildStaticQueue();
    return { items, counts: computeCounts(items), blocked_artists };
  }

  async decide(
    item: RecommendationItem,
    action: DiscoverAction,
    reason = '',
    sendToLidarr = false,
  ): Promise<{ lidarrMessage?: string }> {
    if (this.isSelfHosted) {
      const res = await fetch(`${this.resolvedApiBase}/api/discover/${encodeURIComponent(item.id)}/decision`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, reason, send_to_lidarr: sendToLidarr }),
      });
      if (res.ok) {
        const data = await res.json();
        return { lidarrMessage: data?.lidarr?.message };
      }
    }

    const state = loadLocalState();
    const now = new Date().toISOString();
    if (action === 'block') {
      state.blockedArtists[item.artist_key] = {
        artist_key: item.artist_key,
        artist_name: item.artist,
        reason: reason || 'ARTIST BLOCKED',
        created_at: now,
      };
      state.decisions[item.id] = {
        status: 'blocked',
        reject_reason: reason || 'ARTIST BLOCKED',
        decided_at: now,
      };
    } else if (action === 'reset') {
      delete state.decisions[item.id];
      delete state.blockedArtists[item.artist_key];
    } else {
      state.decisions[item.id] = {
        status: action === 'approve' ? 'approved' : 'rejected',
        reject_reason: action === 'reject' ? reason : '',
        decided_at: now,
      };
    }
    saveLocalState(state);
    return {};
  }

  async unblockArtist(artistName: string): Promise<void> {
    if (this.isSelfHosted) {
      await fetch(`${this.resolvedApiBase}/api/discover/blocked/${encodeURIComponent(artistName)}`, {
        method: 'DELETE',
      });
      return;
    }

    const state = loadLocalState();
    const key = artistName.trim().toLowerCase();
    delete state.blockedArtists[key];
    for (const [id, rec] of Object.entries(state.decisions)) {
      if (rec.status === 'blocked') {
        delete state.decisions[id];
      }
    }
    saveLocalState(state);
  }

  async bulkDecide(
    items: RecommendationItem[],
    action: 'approve_above' | 'reject_below',
    threshold: number,
  ): Promise<number> {
    if (this.isSelfHosted) {
      const res = await fetch(`${this.resolvedApiBase}/api/discover/bulk`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action, threshold }),
      });
      if (res.ok) {
        const data = await res.json();
        return Number(data.affected || 0);
      }
    }

    const state = loadLocalState();
    const now = new Date().toISOString();
    let count = 0;
    for (const item of items) {
      if (item.status !== 'pending') continue;
      if (action === 'approve_above' && item.score >= threshold) {
        state.decisions[item.id] = { status: 'approved', reject_reason: '', decided_at: now };
        count += 1;
      } else if (action === 'reject_below' && item.score < threshold) {
        state.decisions[item.id] = {
          status: 'rejected',
          reject_reason: `BELOW ${threshold}% THRESHOLD`,
          decided_at: now,
        };
        count += 1;
      }
    }
    saveLocalState(state);
    return count;
  }

  async runScan(opts: { mode: 'graph' | 'lastfm' | 'mood'; genre_id?: string; mood?: string }): Promise<{
    inserted: number;
    message: string;
  }> {
    if (this.isSelfHosted) {
      const res = await fetch(`${this.resolvedApiBase}/api/discover/scan`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: opts.mode,
          genre_id: opts.genre_id && opts.genre_id !== 'all' ? opts.genre_id : undefined,
          mood: opts.mood,
          limit: 12,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.detail || `Scan failed (${res.status})`);
      }
      return {
        inserted: Number(data.inserted || 0),
        message: `SCAN COMPLETE: +${data.inserted || 0} NEW ITEMS QUEUED`,
      };
    }

    // Static pages mode: force catalog reload & re-score
    this.catalogCache = null;
    await this.loadStaticCatalog();
    return {
      inserted: 0,
      message: 'CATALOG REFRESHED & SCORES RECALCULATED FROM GRAPH',
    };
  }

  async sendToLidarr(recId: string): Promise<{ ok: boolean; message: string }> {
    if (!this.isSelfHosted) {
      return { ok: false, message: 'Connect a self-hosted Neosearch backend to push to Lidarr.' };
    }
    const res = await fetch(`${this.resolvedApiBase}/api/integrations/lidarr/send/${encodeURIComponent(recId)}`, {
      method: 'POST',
    });
    const data = await res.json().catch(() => ({}));
    return { ok: Boolean(data.ok), message: String(data.message || 'Lidarr request finished') };
  }

  resetLocalQueue(): void {
    saveLocalState({ decisions: {}, blockedArtists: {} });
  }
}

export function buildStreamingLinks(item: RecommendationItem): {
  spotify: string;
  youtube: string;
  apple: string;
  deezer: string;
} {
  const q = encodeURIComponent(`${item.artist} ${item.title}`);
  return {
    spotify: `https://open.spotify.com/search/${q}`,
    youtube: `https://www.youtube.com/results?search_query=${q}`,
    apple: `https://music.apple.com/us/search?term=${q}`,
    deezer: item.link || `https://www.deezer.com/search/${q}`,
  };
}

export function findSimilarItems(
  seed: RecommendationItem,
  allItems: RecommendationItem[],
  limit = 12,
): { similar: RecommendationItem[]; linkedGenres: Genre[] } {
  const seedGenre = GENRES.find((g) => g.id === seed.genre_id);
  const neighborIds = new Set(seedGenre?.connections || []);
  const linkedGenres = GENRES.filter((g) => neighborIds.has(g.id));

  const scored: Array<{ weight: number; item: RecommendationItem }> = [];
  for (const item of allItems) {
    if (item.id === seed.id) continue;
    if (item.status === 'rejected' || item.status === 'blocked') continue;

    let affinity = 0;
    if (item.artist_key === seed.artist_key) affinity += 40;
    if (item.genre_id === seed.genre_id) affinity += 28;
    else if (neighborIds.has(item.genre_id)) affinity += 24;
    else continue;

    // Prefer pending tracks for discovery, while still surfacing great neighbors
    const pendingBonus = item.status === 'pending' ? 12 : 0;
    scored.push({ weight: affinity + pendingBonus + item.score, item });
  }

  scored.sort((a, b) => b.weight - a.weight);
  return {
    similar: scored.slice(0, limit).map((s) => s.item),
    linkedGenres,
  };
}

export const discoverClient = new HybridDiscoverClient();
