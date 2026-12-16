import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ListMusic,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Download,
  Check,
  Music,
  Sparkles,
} from 'lucide-react';
import { GENRES } from '../data/genres';
import {
  type DiscoverAction,
  type RecommendationItem,
  buildM3UContent,
  buildXSPFContent,
  triggerDownload,
} from '../lib/discoverStore';
import { cn } from '../lib/utils';
import { enableAudio } from '../lib/audioEffects';

interface PlaylistsPanelProps {
  items: RecommendationItem[];
  onDecide: (item: RecommendationItem, action: DiscoverAction, reason?: string) => Promise<void>;
}

type PlaylistKey = 'approved' | 'audition' | 'taste-radio' | 'high-match';

export const PlaylistsPanel: React.FC<PlaylistsPanelProps> = ({ items, onDecide }) => {
  const [selectedPlaylist, setSelectedPlaylist] = useState<PlaylistKey>('approved');
  const [currentIdx, setCurrentIdx] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const playlists = useMemo(() => {
    const approved = items.filter((i) => i.status === 'approved');
    const audition = items.filter((i) => i.status === 'pending').slice(0, 30);
    const highMatch = items.filter((i) => i.status !== 'blocked' && i.status !== 'rejected' && i.score >= 82).slice(0, 30);

    // Taste Graph Radio: pulls tracks from approved genres + their symmetric graph neighbors
    const approvedGenreIds = new Set(approved.map((a) => a.genre_id));
    const expandedGenreIds = new Set<string>(approvedGenreIds);
    for (const gid of approvedGenreIds) {
      const g = GENRES.find((x) => x.id === gid);
      for (const n of g?.connections || []) expandedGenreIds.add(n);
    }

    const tasteRadio =
      expandedGenreIds.size > 0
        ? items
            .filter(
              (i) =>
                i.status !== 'blocked' &&
                i.status !== 'rejected' &&
                expandedGenreIds.has(i.genre_id),
            )
            .slice(0, 30)
        : highMatch;

    return [
      {
        id: 'approved' as PlaylistKey,
        title: 'APPROVED MIX',
        subtitle: 'Every track you approved across Dashboard & Discover',
        accent: 'bg-brutal-lime text-brutal-black',
        tracks: approved,
      },
      {
        id: 'taste-radio' as PlaylistKey,
        title: 'TASTE GRAPH RADIO',
        subtitle: 'Auto-built from your approved genres + linked graph neighbors',
        accent: 'bg-brutal-pink text-brutal-white',
        tracks: tasteRadio,
      },
      {
        id: 'audition' as PlaylistKey,
        title: 'AUDITION QUEUE',
        subtitle: 'Listen to pending recommendations sequentially before approving',
        accent: 'bg-brutal-orange text-brutal-white',
        tracks: audition,
      },
      {
        id: 'high-match' as PlaylistKey,
        title: 'WEEKLY HIGH MATCH (≥ 82%)',
        subtitle: 'Highest-scoring picks across all 16 graph genres',
        accent: 'bg-brutal-black text-brutal-lime',
        tracks: highMatch,
      },
    ];
  }, [items]);

  const activeList = playlists.find((p) => p.id === selectedPlaylist) || playlists[0];
  const activeTrack = activeList.tracks[currentIdx] || null;

  useEffect(() => {
    setCurrentIdx(0);
    if (audioRef.current) {
      audioRef.current.pause();
    }
    setIsPlaying(false);
    setProgress(0);
  }, [selectedPlaylist]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
    };
  }, []);

  const playIndex = (idx: number) => {
    const track = activeList.tracks[idx];
    const audio = audioRef.current;
    if (!track || !audio || !track.preview_url) return;
    enableAudio();

    if (idx === currentIdx && isPlaying) {
      audio.pause();
      setIsPlaying(false);
      return;
    }

    setCurrentIdx(idx);
    audio.pause();
    audio.src = track.preview_url;
    audio.currentTime = 0;
    setProgress(0);
    audio.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
  };

  const handleExport = (format: 'm3u' | 'xspf') => {
    if (activeList.tracks.length === 0) return;
    const slug = activeList.id;
    if (format === 'm3u') {
      triggerDownload(
        `neosearch-${slug}.m3u`,
        buildM3UContent(activeList.tracks, activeList.title),
        'audio/x-mpegurl',
      );
    } else {
      triggerDownload(
        `neosearch-${slug}.xspf`,
        buildXSPFContent(activeList.tracks, activeList.title),
        'application/xspf+xml',
      );
    }
  };

  return (
    <div className="h-full w-full overflow-y-auto bg-brutal-paper">
      <audio
        ref={audioRef}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          if (el.duration && Number.isFinite(el.duration)) {
            setProgress((el.currentTime / el.duration) * 100);
          }
        }}
        onEnded={() => {
          if (currentIdx + 1 < activeList.tracks.length) {
            playIndex(currentIdx + 1);
          } else {
            setIsPlaying(false);
            setProgress(0);
          }
        }}
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col gap-6 pb-14">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-4xl leading-none">PLAYLISTS &amp; AUDITION</h1>
            <p className="font-mono text-xs font-bold uppercase opacity-70 mt-1">
              PLAY SEQUENTIALLY IN BROWSER OR EXPORT AS M3U / XSPF FOR ANY PLAYER
            </p>
          </div>
        </div>

        {/* 4 Auto-Playlist Cards */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {playlists.map((pl) => {
            const selected = pl.id === selectedPlaylist;
            return (
              <button
                key={pl.id}
                type="button"
                onClick={() => setSelectedPlaylist(pl.id)}
                className={cn(
                  'text-left border-4 border-brutal-black p-4 flex flex-col gap-2 cursor-pointer transition-all',
                  selected
                    ? `${pl.accent} shadow-[6px_6px_0px_0px_#000] -translate-y-0.5`
                    : 'bg-brutal-white text-brutal-black shadow-[4px_4px_0px_0px_#000] hover:bg-brutal-paper',
                )}
              >
                <div className="flex items-center justify-between">
                  <ListMusic size={18} />
                  <span className="border-2 border-current px-2 py-0.5 font-mono text-[11px] font-bold">
                    {pl.tracks.length} TRACKS
                  </span>
                </div>
                <h2 className="text-lg leading-tight">{pl.title}</h2>
                <p className="font-mono text-[10px] opacity-80 leading-snug">{pl.subtitle}</p>
              </button>
            );
          })}
        </div>

        {/* Active Playlist Deck + Export + Tracklist */}
        <div className="border-4 border-brutal-black bg-brutal-white shadow-[8px_8px_0px_0px_#000] overflow-hidden">
          <div className="p-5 bg-brutal-black text-brutal-white border-b-4 border-brutal-black flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              {activeTrack?.cover_url ? (
                <img
                  src={activeTrack.cover_url}
                  alt={activeTrack.title}
                  className="w-16 h-16 border-3 border-brutal-lime object-cover shrink-0"
                />
              ) : (
                <div className="w-16 h-16 border-3 border-brutal-lime flex items-center justify-center text-brutal-lime shrink-0">
                  <Sparkles size={24} />
                </div>
              )}
              <div className="min-w-0">
                <span className="font-mono text-[10px] font-bold text-brutal-lime uppercase">
                  {activeList.title} · {activeList.tracks.length} TRACKS
                </span>
                <h2 className="text-2xl leading-tight truncate">
                  {activeTrack ? `${activeTrack.artist} — ${activeTrack.title}` : 'EMPTY PLAYLIST'}
                </h2>
                {activeTrack && (
                  <div className="mt-2 h-2 w-56 max-w-full border border-brutal-white/50 bg-brutal-black">
                    <div className="h-full bg-brutal-lime" style={{ width: `${progress}%` }} />
                  </div>
                )}
              </div>
            </div>

            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                disabled={activeList.tracks.length === 0}
                onClick={() =>
                  playIndex(currentIdx === 0 ? activeList.tracks.length - 1 : currentIdx - 1)
                }
                className="border-3 border-brutal-white p-2 hover:bg-brutal-pink cursor-pointer disabled:opacity-40"
                aria-label="Previous track"
              >
                <SkipBack size={16} />
              </button>
              <button
                type="button"
                disabled={activeList.tracks.length === 0}
                onClick={() => playIndex(currentIdx)}
                className="border-3 border-brutal-lime bg-brutal-lime text-brutal-black px-4 py-2 font-mono text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer disabled:opacity-40"
              >
                {isPlaying ? <Pause size={15} /> : <Play size={15} />}
                {isPlaying ? 'PAUSE' : 'PLAY MIX'}
              </button>
              <button
                type="button"
                disabled={activeList.tracks.length === 0}
                onClick={() => playIndex((currentIdx + 1) % activeList.tracks.length)}
                className="border-3 border-brutal-white p-2 hover:bg-brutal-pink cursor-pointer disabled:opacity-40"
                aria-label="Next track"
              >
                <SkipForward size={16} />
              </button>

              <button
                type="button"
                disabled={activeList.tracks.length === 0}
                onClick={() => handleExport('m3u')}
                className="border-3 border-brutal-white bg-brutal-white text-brutal-black px-3 py-2 font-mono text-xs font-bold uppercase flex items-center gap-1 cursor-pointer hover:bg-brutal-lime disabled:opacity-40"
              >
                <Download size={13} /> .M3U
              </button>
              <button
                type="button"
                disabled={activeList.tracks.length === 0}
                onClick={() => handleExport('xspf')}
                className="border-3 border-brutal-white bg-brutal-white text-brutal-black px-3 py-2 font-mono text-xs font-bold uppercase flex items-center gap-1 cursor-pointer hover:bg-brutal-lime disabled:opacity-40"
              >
                <Download size={13} /> .XSPF
              </button>
            </div>
          </div>

          {activeList.tracks.length === 0 ? (
            <div className="p-10 text-center font-mono text-xs font-bold uppercase opacity-75">
              APPROVE TRACKS ON THE DASHBOARD OR DISCOVER QUEUE TO POPULATE THIS PLAYLIST.
            </div>
          ) : (
            <div className="divide-y-3 divide-brutal-black max-h-[52vh] overflow-y-auto">
              {activeList.tracks.map((track, idx) => {
                const active = idx === currentIdx && isPlaying;
                return (
                  <div
                    key={track.id}
                    className={cn(
                      'px-4 py-2.5 flex items-center gap-3 transition-colors',
                      idx === currentIdx ? 'bg-brutal-lime/35' : 'hover:bg-brutal-paper/60',
                    )}
                  >
                    <span className="font-mono text-xs font-bold w-6 opacity-60">
                      {String(idx + 1).padStart(2, '0')}
                    </span>
                    <button
                      type="button"
                      onClick={() => playIndex(idx)}
                      className={cn(
                        'w-8 h-8 shrink-0 border-2 border-brutal-black flex items-center justify-center cursor-pointer',
                        active ? 'bg-brutal-pink text-brutal-white' : 'bg-brutal-lime text-brutal-black',
                      )}
                    >
                      {active ? <Pause size={13} /> : <Play size={13} />}
                    </button>
                    {track.cover_url ? (
                      <img
                        src={track.cover_url}
                        alt={track.title}
                        className="w-9 h-9 border-2 border-brutal-black object-cover shrink-0"
                        loading="lazy"
                      />
                    ) : (
                      <div className="w-9 h-9 border-2 border-brutal-black bg-brutal-black text-brutal-lime flex items-center justify-center shrink-0">
                        <Music size={14} />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="font-display text-sm uppercase truncate">{track.title}</div>
                      <div className="font-mono text-[11px] opacity-75 truncate">
                        {track.artist} · {track.genre_name}
                      </div>
                    </div>
                    <span className="border-2 border-brutal-black bg-brutal-paper px-2 py-0.5 font-mono text-[10px] font-bold">
                      {track.score}%
                    </span>
                    {track.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => onDecide(track, 'approve')}
                        className="border-2 border-brutal-black bg-brutal-lime px-2.5 py-1 font-mono text-[10px] font-bold uppercase cursor-pointer flex items-center gap-1"
                      >
                        <Check size={12} /> APPROVE
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
