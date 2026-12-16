import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  LayoutGrid,
  Layers,
  Play,
  Pause,
  Check,
  X,
  Ban,
  RotateCcw,
  Search,
  Sparkles,
  Send,
  Undo2,
  Music,
} from 'lucide-react';
import { GENRES } from '../data/genres';
import {
  type BlockedArtist,
  type DiscoverAction,
  type DiscoverStatus,
  type IntegrationsStatus,
  type QueueCounts,
  type RecommendationItem,
  findSimilarItems,
} from '../lib/discoverStore';
import { cn } from '../lib/utils';
import { enableAudio, playClickSound } from '../lib/audioEffects';

interface DiscoverQueuePanelProps {
  items: RecommendationItem[];
  counts: QueueCounts;
  blockedArtists: BlockedArtist[];
  integrations: IntegrationsStatus;
  loading: boolean;
  initialGenreFilter?: string;
  onDecide: (item: RecommendationItem, action: DiscoverAction, reason?: string) => Promise<void>;
  onUnblockArtist: (artistName: string) => Promise<void>;
  onRunScan: (genreId?: string) => Promise<string>;
  onSendToLidarr: (item: RecommendationItem) => Promise<string>;
}

type SimpleViewMode = 'grid' | 'stack';

function scoreBadgeClass(score: number): string {
  if (score >= 85) return 'bg-brutal-lime text-brutal-black';
  if (score >= 70) return 'bg-brutal-orange text-brutal-white';
  return 'bg-brutal-pink text-brutal-white';
}

export const DiscoverQueuePanel: React.FC<DiscoverQueuePanelProps> = ({
  items,
  counts,
  blockedArtists,
  integrations,
  loading,
  initialGenreFilter = 'all',
  onDecide,
  onUnblockArtist,
  onRunScan,
  onSendToLidarr,
}) => {
  const [statusTab, setStatusTab] = useState<DiscoverStatus>('pending');
  const [viewMode, setViewMode] = useState<SimpleViewMode>('grid');
  const [genreFilter, setGenreFilter] = useState<string>(initialGenreFilter);
  const [search, setSearch] = useState('');
  const [similarSeed, setSimilarSeed] = useState<RecommendationItem | null>(null);
  const [undoStack, setUndoStack] = useState<RecommendationItem[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [lidarrBusyId, setLidarrBusyId] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingItem, setPlayingItem] = useState<RecommendationItem | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioProgress, setAudioProgress] = useState(0);

  useEffect(() => {
    setGenreFilter(initialGenreFilter || 'all');
  }, [initialGenreFilter]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2800);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
    };
  }, []);

  const showToast = (msg: string) => setToast(msg.toUpperCase());

  const togglePlay = (item: RecommendationItem) => {
    enableAudio();
    const audio = audioRef.current;
    if (!audio || !item.preview_url) return;

    if (playingItem?.id === item.id) {
      if (isPlaying) {
        audio.pause();
        setIsPlaying(false);
      } else {
        audio.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
      }
      return;
    }

    audio.pause();
    audio.src = item.preview_url;
    audio.currentTime = 0;
    setPlayingItem(item);
    setAudioProgress(0);
    audio.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
  };

  // Filtered tracks (or focused Similar tracks when user clicked "Similar" on a card)
  const filteredItems = useMemo(() => {
    if (similarSeed) {
      const { similar } = findSimilarItems(similarSeed, items, 24);
      return similar.filter((i) => (statusTab === 'pending' ? i.status === 'pending' : true));
    }

    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (item.status !== statusTab) return false;
      if (genreFilter !== 'all' && item.genre_id !== genreFilter) return false;
      if (q) {
        const hay = `${item.title} ${item.artist} ${item.album} ${item.genre_name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, statusTab, genreFilter, search, similarSeed]);

  const handleDecision = async (item: RecommendationItem, action: DiscoverAction, reason = '') => {
    enableAudio();
    playClickSound(action === 'approve' ? 0.35 : 0.18);

    if (action !== 'reset') {
      setUndoStack((prev) => [item, ...prev.slice(0, 12)]);
    }

    if (playingItem?.id === item.id && (action === 'reject' || action === 'block')) {
      audioRef.current?.pause();
      setIsPlaying(false);
    }

    await onDecide(item, action, reason);
    const messages: Record<DiscoverAction, string> = {
      approve: `APPROVED: ${item.artist} — ${item.title}`,
      reject: `PASSED: ${item.title}`,
      block: `BLOCKED ARTIST: ${item.artist}`,
      reset: `RESTORED: ${item.title}`,
    };
    showToast(messages[action]);
  };

  const handleUndo = async () => {
    const last = undoStack[0];
    if (!last) return;
    setUndoStack((prev) => prev.slice(1));
    await handleDecision(last, 'reset');
  };

  const handleLidarrPush = async (item: RecommendationItem) => {
    setLidarrBusyId(item.id);
    try {
      const msg = await onSendToLidarr(item);
      showToast(msg);
    } finally {
      setLidarrBusyId(null);
    }
  };

  // Keyboard shortcuts for Stack mode
  const activeStackCard = viewMode === 'stack' ? filteredItems[0] : undefined;

  useEffect(() => {
    if (viewMode !== 'stack') return;
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') return;

      if ((e.key === 'z' || e.key === 'Z') && undoStack.length > 0) {
        e.preventDefault();
        handleUndo();
        return;
      }
      if (!activeStackCard) return;

      if (e.key === 'ArrowRight' || e.key === 'a' || e.key === 'A') {
        e.preventDefault();
        handleDecision(activeStackCard, 'approve');
      } else if (e.key === 'ArrowLeft' || e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        handleDecision(activeStackCard, 'reject', 'PASSED');
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        handleDecision(activeStackCard, 'block', 'BLOCKED ARTIST');
      } else if (e.key === ' ') {
        e.preventDefault();
        togglePlay(activeStackCard);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const statusTabs: Array<{ id: DiscoverStatus; label: string; count: number; activeClass: string }> = [
    { id: 'pending', label: 'TO REVIEW', count: counts.pending, activeClass: 'bg-brutal-lime text-brutal-black' },
    { id: 'approved', label: 'APPROVED', count: counts.approved, activeClass: 'bg-brutal-black text-brutal-lime' },
    { id: 'rejected', label: 'PASSED', count: counts.rejected, activeClass: 'bg-brutal-pink text-brutal-white' },
    { id: 'blocked', label: 'BLOCKED', count: counts.blocked, activeClass: 'bg-brutal-orange text-brutal-white' },
  ];

  return (
    <div className="h-full w-full flex flex-col bg-brutal-paper overflow-hidden relative">
      <audio
        ref={audioRef}
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          if (el.duration && Number.isFinite(el.duration)) {
            setAudioProgress((el.currentTime / el.duration) * 100);
          }
        }}
        onEnded={() => {
          setIsPlaying(false);
          setAudioProgress(0);
        }}
      />

      {/* Clean Single-Header + Filter Strip */}
      <div className="bg-brutal-white border-b-4 border-brutal-black px-4 sm:px-6 py-4 shrink-0">
        <div className="max-w-7xl mx-auto flex flex-col gap-3">
          {/* Top line: Title + Clean Status Pills + Grid/Stack Toggle */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-3xl leading-none">DISCOVER</h1>
              <div className="flex items-center gap-1.5 flex-wrap">
                {statusTabs.map((tab) => {
                  const active = statusTab === tab.id && !similarSeed;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        setSimilarSeed(null);
                        setStatusTab(tab.id);
                      }}
                      className={cn(
                        'border-3 border-brutal-black px-3 py-1 font-mono text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer transition-all',
                        active
                          ? `${tab.activeClass} shadow-[3px_3px_0px_0px_#000]`
                          : 'bg-brutal-paper text-brutal-black hover:bg-brutal-white',
                      )}
                    >
                      <span>{tab.label}</span>
                      <span className="opacity-80">({tab.count})</span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-2">
              {undoStack.length > 0 && (
                <button
                  type="button"
                  onClick={handleUndo}
                  className="border-3 border-brutal-black bg-brutal-white hover:bg-brutal-lime px-2.5 py-1 font-mono text-xs font-bold uppercase flex items-center gap-1 cursor-pointer"
                >
                  <Undo2 size={13} /> UNDO
                </button>
              )}

              <div className="flex border-3 border-brutal-black bg-brutal-white shadow-[3px_3px_0px_0px_#000]">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  className={cn(
                    'px-3 py-1 font-mono text-xs font-bold flex items-center gap-1.5 border-r-2 border-brutal-black cursor-pointer',
                    viewMode === 'grid' ? 'bg-brutal-pink text-brutal-white' : 'hover:bg-brutal-lime',
                  )}
                >
                  <LayoutGrid size={13} /> GRID
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('stack')}
                  className={cn(
                    'px-3 py-1 font-mono text-xs font-bold flex items-center gap-1.5 cursor-pointer',
                    viewMode === 'stack' ? 'bg-brutal-pink text-brutal-white' : 'hover:bg-brutal-lime',
                  )}
                >
                  <Layers size={13} /> STACK
                </button>
              </div>
            </div>
          </div>

          {/* Second line: Simple Search + Genre Picker */}
          <div className="flex flex-wrap items-center gap-2.5">
            <div className="relative flex-1 min-w-[220px]">
              <input
                type="text"
                value={search}
                onChange={(e) => {
                  setSimilarSeed(null);
                  setSearch(e.target.value);
                }}
                placeholder="FILTER BY ARTIST, TRACK, OR GENRE..."
                className="w-full border-3 border-brutal-black bg-brutal-paper px-3 py-2 pr-9 font-mono text-xs font-bold uppercase focus:outline-none focus:bg-brutal-lime placeholder:text-brutal-black/40"
              />
              <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            <select
              value={genreFilter}
              onChange={(e) => {
                setSimilarSeed(null);
                setGenreFilter(e.target.value);
              }}
              aria-label="Filter by genre"
              className="border-3 border-brutal-black bg-brutal-white px-3 py-2 font-mono text-xs font-bold uppercase focus:outline-none focus:bg-brutal-lime cursor-pointer"
            >
              <option value="all">ALL GENRES ({GENRES.length})</option>
              {GENRES.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.name.toUpperCase()}
                </option>
              ))}
            </select>

            {(genreFilter !== 'all' || search || similarSeed) && (
              <button
                type="button"
                onClick={() => {
                  setGenreFilter('all');
                  setSearch('');
                  setSimilarSeed(null);
                }}
                className="border-3 border-brutal-black bg-brutal-black text-brutal-lime px-3 py-2 font-mono text-xs font-bold uppercase cursor-pointer"
              >
                CLEAR FILTER
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Active Similar Focus Banner */}
      {similarSeed && (
        <div className="bg-brutal-black text-brutal-white border-b-4 border-brutal-black px-4 sm:px-6 py-2.5 shrink-0">
          <div className="max-w-7xl mx-auto flex items-center justify-between gap-3">
            <div className="font-mono text-xs font-bold uppercase flex items-center gap-2">
              <Sparkles size={14} className="text-brutal-lime" />
              <span>
                SHOWING TRACKS SIMILAR TO{' '}
                <span className="text-brutal-lime">
                  {similarSeed.artist} — {similarSeed.title}
                </span>{' '}
                ({similarSeed.genre_name})
              </span>
            </div>
            <button
              type="button"
              onClick={() => setSimilarSeed(null)}
              className="border-2 border-brutal-white bg-brutal-pink text-brutal-white px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase cursor-pointer"
            >
              EXIT SIMILAR
            </button>
          </div>
        </div>
      )}

      {/* Blocked Artists Quick Unblock Strip */}
      {statusTab === 'blocked' && blockedArtists.length > 0 && !similarSeed && (
        <div className="bg-brutal-orange border-b-4 border-brutal-black px-4 sm:px-6 py-2.5 shrink-0">
          <div className="max-w-7xl mx-auto flex items-center gap-2 flex-wrap">
            <span className="font-mono text-xs font-bold text-brutal-white uppercase mr-1">
              BLOCKED ARTISTS ({blockedArtists.length}):
            </span>
            {blockedArtists.map((b) => (
              <button
                key={b.artist_key}
                type="button"
                onClick={async () => {
                  await onUnblockArtist(b.artist_name);
                  showToast(`UNBLOCKED: ${b.artist_name}`);
                }}
                className="border-2 border-brutal-black bg-brutal-white text-brutal-black px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase flex items-center gap-1.5 cursor-pointer hover:bg-brutal-lime"
              >
                <span>{b.artist_name}</span>
                <X size={12} />
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Content */}
      <div className="flex-1 overflow-y-auto px-4 sm:px-6 py-6">
        <div className="max-w-7xl mx-auto h-full">
          {loading ? (
            <div className="h-full flex items-center justify-center">
              <div className="brutal-card bg-brutal-lime font-mono font-bold text-sm uppercase">
                LOADING RECOMMENDATIONS...
              </div>
            </div>
          ) : filteredItems.length === 0 ? (
            <div className="h-full flex items-center justify-center">
              <div className="brutal-card max-w-md text-center flex flex-col items-center gap-4">
                <Music size={36} />
                <h2 className="text-2xl">NOTHING HERE YET</h2>
                <p className="font-mono text-xs opacity-75">
                  Try another tab, clear your genre filter, or run a fresh scan.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setStatusTab('pending');
                      setGenreFilter('all');
                      setSearch('');
                      setSimilarSeed(null);
                    }}
                    className="brutal-btn bg-brutal-white text-xs px-4 py-2 cursor-pointer"
                  >
                    SHOW TO REVIEW
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      const msg = await onRunScan();
                      showToast(msg);
                    }}
                    className="brutal-btn bg-brutal-lime text-xs px-4 py-2 cursor-pointer"
                  >
                    RUN SCAN
                  </button>
                </div>
              </div>
            </div>
          ) : viewMode === 'grid' ? (
            /* ================= CLEAN VISUAL GRID VIEW ================= */
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-5 pb-20">
              {filteredItems.map((item) => {
                const activeAudio = playingItem?.id === item.id && isPlaying;
                const visual = item.artist_picture || item.cover_url;
                return (
                  <div
                    key={item.id}
                    className="border-4 border-brutal-black shadow-[6px_6px_0px_0px_#000] bg-brutal-white flex flex-col overflow-hidden transition-transform hover:-translate-y-0.5"
                  >
                    {/* Visual Portrait / Cover */}
                    <div className="relative h-52 bg-brutal-black border-b-4 border-brutal-black overflow-hidden">
                      {visual ? (
                        <img
                          src={visual}
                          alt={item.artist}
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-brutal-lime">
                          <Music size={42} />
                        </div>
                      )}

                      <div className="absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/85 to-transparent pointer-events-none" />

                      {/* Genre pill top-left */}
                      <button
                        type="button"
                        onClick={() => {
                          setSimilarSeed(null);
                          setGenreFilter(item.genre_id);
                        }}
                        className="absolute top-2.5 left-2.5 border-2 border-brutal-black bg-brutal-black/90 text-brutal-lime hover:bg-brutal-pink hover:text-brutal-white px-2 py-0.5 font-mono text-[10px] font-bold uppercase cursor-pointer"
                      >
                        {item.genre_name}
                      </button>

                      {/* Score badge top-right */}
                      <span
                        className={cn(
                          'absolute top-2.5 right-2.5 border-2 border-brutal-black px-2 py-0.5 font-mono text-xs font-bold',
                          scoreBadgeClass(item.score),
                        )}
                      >
                        {item.score}%
                      </span>

                      {/* Artist overlay bottom-left */}
                      <div className="absolute left-3 right-14 bottom-2.5">
                        <div className="font-display text-lg text-brutal-white leading-tight truncate drop-shadow-[2px_2px_0px_#000]">
                          {item.artist}
                        </div>
                      </div>

                      {/* Play 30s button bottom-right */}
                      <button
                        type="button"
                        onClick={() => togglePlay(item)}
                        className={cn(
                          'absolute bottom-2.5 right-2.5 border-3 border-brutal-black p-2 cursor-pointer shadow-[2px_2px_0px_0px_#000]',
                          activeAudio
                            ? 'bg-brutal-pink text-brutal-white'
                            : 'bg-brutal-lime text-brutal-black hover:bg-brutal-pink hover:text-brutal-white',
                        )}
                        aria-label={activeAudio ? `Pause ${item.title}` : `Play ${item.title}`}
                      >
                        {activeAudio ? <Pause size={15} /> : <Play size={15} />}
                      </button>
                    </div>

                    {/* Track Info + Similar Link */}
                    <div className="p-3.5 flex flex-col gap-1.5 flex-1">
                      <h3 className="text-base leading-tight truncate">{item.title}</h3>
                      <p className="font-mono text-[11px] opacity-70 truncate">
                        {item.album || item.reason}
                      </p>
                      <button
                        type="button"
                        onClick={() => setSimilarSeed(item)}
                        className="self-start mt-1 font-mono text-[11px] font-bold uppercase text-brutal-pink hover:text-brutal-black flex items-center gap-1 cursor-pointer"
                      >
                        <Sparkles size={12} /> FIND SIMILAR
                      </button>
                    </div>

                    {/* Simple Action Row */}
                    <div className="mt-auto border-t-4 border-brutal-black flex divide-x-4 divide-brutal-black font-mono text-xs font-bold uppercase">
                      {item.status === 'pending' ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDecision(item, 'reject', 'PASSED')}
                            className="flex-1 py-2.5 bg-brutal-white hover:bg-brutal-pink hover:text-brutal-white flex items-center justify-center gap-1 cursor-pointer transition-colors"
                          >
                            <X size={14} /> PASS
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDecision(item, 'approve')}
                            className="flex-1 py-2.5 bg-brutal-lime hover:brightness-95 flex items-center justify-center gap-1 cursor-pointer"
                          >
                            <Check size={14} /> APPROVE
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDecision(item, 'block', 'BLOCKED ARTIST')}
                            className="px-3 py-2.5 bg-brutal-orange text-brutal-white hover:brightness-95 flex items-center justify-center cursor-pointer"
                            title={`Block all tracks by ${item.artist}`}
                            aria-label={`Block ${item.artist}`}
                          >
                            <Ban size={14} />
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDecision(item, 'reset')}
                            className="flex-1 py-2.5 bg-brutal-white hover:bg-brutal-lime flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <RotateCcw size={13} /> RESTORE
                          </button>
                          {item.status === 'approved' && integrations.lidarr.configured && (
                            <button
                              type="button"
                              disabled={lidarrBusyId === item.id}
                              onClick={() => handleLidarrPush(item)}
                              className="flex-1 py-2.5 bg-brutal-pink text-brutal-white flex items-center justify-center gap-1 cursor-pointer"
                            >
                              <Send size={13} />
                              {lidarrBusyId === item.id ? 'SENDING...' : 'LIDARR'}
                            </button>
                          )}
                        </>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            /* ================= CLEAN STACK MODE ================= */
            <div className="h-full flex flex-col items-center justify-center pb-16">
              {activeStackCard && (
                <div className="w-full max-w-xl">
                  <div className="flex items-center justify-between mb-3 font-mono text-xs font-bold uppercase">
                    <span className="border-3 border-brutal-black bg-brutal-black text-brutal-lime px-2.5 py-1">
                      01 / {String(filteredItems.length).padStart(2, '0')}
                    </span>
                    <span className="border-3 border-brutal-black bg-brutal-white px-2.5 py-1">
                      [A/→] APPROVE · [R/←] PASS · [SPACE] PLAY
                    </span>
                  </div>

                  <div className="relative">
                    {filteredItems.length > 2 && (
                      <div className="absolute inset-0 translate-x-4 translate-y-4 border-4 border-brutal-black bg-brutal-orange pointer-events-none" />
                    )}
                    {filteredItems.length > 1 && (
                      <div className="absolute inset-0 translate-x-2 translate-y-2 border-4 border-brutal-black bg-brutal-lime pointer-events-none" />
                    )}

                    <AnimatePresence mode="wait">
                      <motion.div
                        key={activeStackCard.id}
                        initial={{ opacity: 0, x: 28 }}
                        animate={{ opacity: 1, x: 0 }}
                        exit={{ opacity: 0, x: -28 }}
                        transition={{ duration: 0.15 }}
                        className="relative border-4 border-brutal-black bg-brutal-white shadow-[8px_8px_0px_0px_#000] overflow-hidden"
                      >
                        <div className="relative h-64 bg-brutal-black border-b-4 border-brutal-black overflow-hidden">
                          {activeStackCard.artist_picture || activeStackCard.cover_url ? (
                            <img
                              src={activeStackCard.artist_picture || activeStackCard.cover_url}
                              alt={activeStackCard.artist}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center text-brutal-lime">
                              <Music size={56} />
                            </div>
                          )}
                          <div className="absolute inset-x-0 bottom-0 h-28 bg-gradient-to-t from-black/90 to-transparent pointer-events-none" />

                          <span className="absolute top-3 left-3 border-3 border-brutal-black bg-brutal-black text-brutal-lime px-2.5 py-1 font-mono text-xs font-bold uppercase">
                            {activeStackCard.genre_name}
                          </span>
                          <span
                            className={cn(
                              'absolute top-3 right-3 border-3 border-brutal-black px-3 py-1 font-mono text-sm font-bold',
                              scoreBadgeClass(activeStackCard.score),
                            )}
                          >
                            {activeStackCard.score}% MATCH
                          </span>

                          <div className="absolute inset-x-5 bottom-4">
                            <h2 className="text-3xl text-brutal-white leading-none drop-shadow-[2px_2px_0px_#000]">
                              {activeStackCard.artist}
                            </h2>
                            <p className="font-mono text-sm font-bold text-brutal-lime mt-1">
                              {activeStackCard.title}
                            </p>
                          </div>
                        </div>

                        <div className="p-5 flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => togglePlay(activeStackCard)}
                            className="border-3 border-brutal-black bg-brutal-lime px-4 py-2 font-mono text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer shadow-[3px_3px_0px_0px_#000]"
                          >
                            {playingItem?.id === activeStackCard.id && isPlaying ? (
                              <>
                                <Pause size={15} /> PAUSE
                              </>
                            ) : (
                              <>
                                <Play size={15} /> PREVIEW 30S
                              </>
                            )}
                          </button>
                          <div className="flex-1 h-4 border-3 border-brutal-black bg-brutal-paper overflow-hidden">
                            <div
                              className="h-full bg-brutal-pink transition-all duration-150"
                              style={{
                                width:
                                  playingItem?.id === activeStackCard.id
                                    ? `${audioProgress}%`
                                    : '0%',
                              }}
                            />
                          </div>
                        </div>

                        <div className="border-t-4 border-brutal-black grid grid-cols-3 divide-x-4 divide-brutal-black font-display text-lg uppercase">
                          <button
                            type="button"
                            onClick={() => handleDecision(activeStackCard, 'reject', 'PASSED')}
                            className="py-4 bg-brutal-pink text-brutal-white hover:brightness-95 flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <X size={20} /> PASS
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDecision(activeStackCard, 'block', 'BLOCKED ARTIST')}
                            className="py-4 bg-brutal-orange text-brutal-white hover:brightness-95 flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <Ban size={18} /> BLOCK
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDecision(activeStackCard, 'approve')}
                            className="py-4 bg-brutal-lime text-brutal-black hover:brightness-95 flex items-center justify-center gap-2 cursor-pointer"
                          >
                            <Check size={20} /> APPROVE
                          </button>
                        </div>
                      </motion.div>
                    </AnimatePresence>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Shared Audio Bar when playing in Grid */}
      {playingItem && viewMode === 'grid' && (
        <div className="border-t-4 border-brutal-black bg-brutal-black text-brutal-white px-4 py-2.5 flex items-center gap-3 shrink-0 z-30">
          <button
            type="button"
            onClick={() => togglePlay(playingItem)}
            className="border-2 border-brutal-white bg-brutal-lime text-brutal-black p-2 cursor-pointer"
            aria-label={isPlaying ? 'Pause' : 'Play'}
          >
            {isPlaying ? <Pause size={15} /> : <Play size={15} />}
          </button>

          <div className="min-w-0 w-56">
            <div className="font-display text-sm uppercase truncate">{playingItem.title}</div>
            <div className="font-mono text-[10px] text-brutal-lime truncate">
              {playingItem.artist} · {playingItem.genre_name.toUpperCase()}
            </div>
          </div>

          <div className="flex-1 h-2.5 border-2 border-brutal-white bg-brutal-black overflow-hidden hidden md:block">
            <div
              className="h-full bg-brutal-lime transition-all duration-150"
              style={{ width: `${audioProgress}%` }}
            />
          </div>

          <button
            type="button"
            onClick={() => {
              audioRef.current?.pause();
              setIsPlaying(false);
              setPlayingItem(null);
            }}
            className="ml-auto border-2 border-brutal-white px-2 py-1 hover:bg-brutal-orange cursor-pointer"
            aria-label="Close player"
          >
            <X size={13} />
          </button>
        </div>
      )}

      {toast && (
        <div className="fixed bottom-16 right-5 z-50 border-4 border-brutal-black bg-brutal-lime text-brutal-black px-4 py-2 font-mono text-xs font-bold uppercase shadow-[4px_4px_0px_0px_#000]">
          &gt; {toast}
        </div>
      )}
    </div>
  );
};
