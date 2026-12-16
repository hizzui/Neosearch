import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  LayoutGrid,
  List as ListIcon,
  Layers,
  Play,
  Pause,
  Check,
  X,
  Ban,
  RotateCcw,
  RefreshCw,
  Search,
  Download,
  ExternalLink,
  SlidersHorizontal,
  Send,
  Network,
  Undo2,
  Music,
} from 'lucide-react';
import { GENRES } from '../data/genres';
import {
  type BlockedArtist,
  type DiscoverAction,
  type DiscoverStatus,
  type DiscoverViewMode,
  type IntegrationsStatus,
  type QueueCounts,
  type RecommendationItem,
  REJECT_REASONS,
  buildM3UContent,
  buildXSPFContent,
  triggerDownload,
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
  onBulkDecide: (action: 'approve_above' | 'reject_below', threshold: number) => Promise<number>;
  onUnblockArtist: (artistName: string) => Promise<void>;
  onRunScan: (genreId?: string) => Promise<string>;
  onSendToLidarr: (item: RecommendationItem) => Promise<string>;
  onResetLocal: () => Promise<void>;
  onOpenInGraph: (genreId: string) => void;
}

type StatusTab = DiscoverStatus | 'all';

function scoreBadgeClass(score: number): string {
  if (score >= 85) return 'bg-brutal-lime text-brutal-black';
  if (score >= 70) return 'bg-brutal-orange text-brutal-white';
  return 'bg-brutal-gray text-brutal-black';
}

export const DiscoverQueuePanel: React.FC<DiscoverQueuePanelProps> = ({
  items,
  counts,
  blockedArtists,
  integrations,
  loading,
  initialGenreFilter = 'all',
  onDecide,
  onBulkDecide,
  onUnblockArtist,
  onRunScan,
  onSendToLidarr,
  onResetLocal,
  onOpenInGraph,
}) => {
  const [statusTab, setStatusTab] = useState<StatusTab>('pending');
  const [viewMode, setViewMode] = useState<DiscoverViewMode>('grid');
  const [genreFilter, setGenreFilter] = useState<string>(initialGenreFilter);
  const [minScore, setMinScore] = useState<number>(0);
  const [search, setSearch] = useState('');
  const [showBulkMenu, setShowBulkMenu] = useState(false);
  const [rejectPickerId, setRejectPickerId] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [lidarrBusyId, setLidarrBusyId] = useState<string | null>(null);

  // Undo stack for Stack/Grid/List quick recovery
  const [undoStack, setUndoStack] = useState<RecommendationItem[]>([]);

  // Shared 30s audio preview player
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingItem, setPlayingItem] = useState<RecommendationItem | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [audioProgress, setAudioProgress] = useState(0);

  useEffect(() => {
    if (initialGenreFilter) {
      setGenreFilter(initialGenreFilter);
    }
  }, [initialGenreFilter]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3200);
    return () => clearTimeout(t);
  }, [toast]);

  const showToast = (msg: string) => setToast(msg.toUpperCase());

  // Stop audio on unmount
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
    };
  }, []);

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
    audio
      .play()
      .then(() => setIsPlaying(true))
      .catch(() => {
        setIsPlaying(false);
        showToast('PREVIEW STREAM BLOCKED BY BROWSER — CLICK AGAIN');
      });
  };

  const filteredItems = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (statusTab !== 'all' && item.status !== statusTab) return false;
      if (genreFilter !== 'all' && item.genre_id !== genreFilter) return false;
      if (item.score < minScore) return false;
      if (q) {
        const hay = `${item.title} ${item.artist} ${item.album} ${item.genre_name} ${item.reason}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [items, statusTab, genreFilter, minScore, search]);

  const handleDecision = async (item: RecommendationItem, action: DiscoverAction, reason = '') => {
    enableAudio();
    playClickSound(action === 'approve' ? 0.35 : 0.2);
    setRejectPickerId(null);

    if (action !== 'reset') {
      setUndoStack((prev) => [item, ...prev.slice(0, 14)]);
    }

    // Pause audio if active track is being rejected or blocked
    if (playingItem?.id === item.id && (action === 'reject' || action === 'block')) {
      audioRef.current?.pause();
      setIsPlaying(false);
    }

    await onDecide(item, action, reason);
    const labelMap: Record<DiscoverAction, string> = {
      approve: `APPROVED: ${item.artist} — ${item.title}`,
      reject: `REJECTED: ${item.title}${reason ? ` (${reason})` : ''}`,
      block: `BLOCKED ARTIST: ${item.artist}`,
      reset: `RESTORED TO PENDING: ${item.title}`,
    };
    showToast(labelMap[action]);
  };

  const handleUndo = async () => {
    const last = undoStack[0];
    if (!last) return;
    setUndoStack((prev) => prev.slice(1));
    await handleDecision(last, 'reset');
  };

  const handleScanClick = async () => {
    setScanning(true);
    try {
      const msg = await onRunScan(genreFilter !== 'all' ? genreFilter : undefined);
      showToast(msg);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'SCAN FAILED');
    } finally {
      setScanning(false);
    }
  };

  const handleBulk = async (action: 'approve_above' | 'reject_below', threshold: number) => {
    setShowBulkMenu(false);
    const affected = await onBulkDecide(action, threshold);
    showToast(
      action === 'approve_above'
        ? `BULK APPROVED ${affected} TRACKS ≥ ${threshold}%`
        : `BULK REJECTED ${affected} TRACKS < ${threshold}%`,
    );
  };

  const handleExport = (format: 'm3u' | 'xspf', target: 'approved' | 'pending') => {
    setShowBulkMenu(false);
    const list = items.filter((i) => i.status === target);
    if (list.length === 0) {
      showToast(`NO ${target.toUpperCase()} TRACKS TO EXPORT`);
      return;
    }
    const title = target === 'approved' ? 'Neosearch Approved' : 'Neosearch Audition';
    if (format === 'm3u') {
      triggerDownload(`neosearch-${target}.m3u`, buildM3UContent(list, title), 'audio/x-mpegurl');
    } else {
      triggerDownload(`neosearch-${target}.xspf`, buildXSPFContent(list, title), 'application/xspf+xml');
    }
    showToast(`EXPORTED ${list.length} TRACKS (.${format.toUpperCase()})`);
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

  // Stack view keyboard shortcuts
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
        handleDecision(activeStackCard, 'reject', 'STACK SKIP');
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        handleDecision(activeStackCard, 'block', 'BLOCKED FROM STACK');
      } else if (e.key === ' ') {
        e.preventDefault();
        togglePlay(activeStackCard);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  });

  const statusTabs: Array<{ id: StatusTab; label: string; count: number; accent: string }> = [
    { id: 'pending', label: 'PENDING', count: counts.pending, accent: 'bg-brutal-lime text-brutal-black' },
    { id: 'approved', label: 'APPROVED', count: counts.approved, accent: 'bg-brutal-black text-brutal-lime' },
    { id: 'rejected', label: 'REJECTED', count: counts.rejected, accent: 'bg-brutal-pink text-brutal-white' },
    { id: 'blocked', label: 'BLOCKED', count: counts.blocked, accent: 'bg-brutal-orange text-brutal-white' },
    { id: 'all', label: 'ALL', count: counts.total, accent: 'bg-brutal-white text-brutal-black' },
  ];

  return (
    <div className="h-full w-full flex flex-col bg-brutal-paper overflow-hidden relative">
      {/* Hidden shared HTML5 audio element */}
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

      {/* Toolbar */}
      <div className="bg-brutal-white border-b-4 border-brutal-black px-4 py-3 flex flex-col gap-3 shrink-0">
        {/* Row 1: Status Tabs + View Switcher + Scan/Bulk */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          {/* Status Tabs */}
          <div className="flex flex-wrap items-center gap-1.5">
            {statusTabs.map((tab) => {
              const active = statusTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setStatusTab(tab.id)}
                  className={cn(
                    'border-3 border-brutal-black px-3 py-1.5 font-mono text-xs font-bold uppercase flex items-center gap-2 cursor-pointer transition-all',
                    active
                      ? `${tab.accent} shadow-[3px_3px_0px_0px_#000]`
                      : 'bg-brutal-paper text-brutal-black hover:bg-brutal-white',
                  )}
                >
                  <span>{tab.label}</span>
                  <span className="border-2 border-current px-1 text-[10px] leading-tight">
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Right Controls: View Switcher + Scan + Bulk */}
          <div className="flex items-center gap-2 flex-wrap">
            {/* Grid / List / Stack switcher */}
            <div className="flex border-3 border-brutal-black bg-brutal-paper shadow-[3px_3px_0px_0px_#000]">
              {(
                [
                  { id: 'grid', label: 'GRID', icon: LayoutGrid },
                  { id: 'list', label: 'LIST', icon: ListIcon },
                  { id: 'stack', label: 'STACK', icon: Layers },
                ] as const
              ).map((v) => {
                const Icon = v.icon;
                const active = viewMode === v.id;
                return (
                  <button
                    key={v.id}
                    type="button"
                    onClick={() => setViewMode(v.id)}
                    className={cn(
                      'px-3 py-1.5 font-mono text-xs font-bold flex items-center gap-1.5 cursor-pointer border-r-2 last:border-r-0 border-brutal-black transition-colors',
                      active
                        ? 'bg-brutal-pink text-brutal-white'
                        : 'bg-brutal-white text-brutal-black hover:bg-brutal-lime',
                    )}
                  >
                    <Icon size={14} />
                    <span>{v.label}</span>
                  </button>
                );
              })}
            </div>

            {undoStack.length > 0 && (
              <button
                type="button"
                onClick={handleUndo}
                className="border-3 border-brutal-black bg-brutal-white px-2.5 py-1.5 font-mono text-xs font-bold uppercase flex items-center gap-1 cursor-pointer hover:bg-brutal-lime shadow-[3px_3px_0px_0px_#000]"
                title="Undo last decision (Z)"
              >
                <Undo2 size={14} /> UNDO
              </button>
            )}

            <button
              type="button"
              onClick={handleScanClick}
              disabled={scanning}
              className="border-3 border-brutal-black bg-brutal-lime text-brutal-black px-3.5 py-1.5 font-mono text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer shadow-[3px_3px_0px_0px_#000] hover:translate-x-[1px] hover:translate-y-[1px] hover:shadow-none transition-all"
            >
              <RefreshCw size={14} className={scanning ? 'animate-spin' : ''} />
              {scanning ? 'SCANNING...' : 'RUN SCAN'}
            </button>

            {/* Bulk & Export Dropdown */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowBulkMenu((v) => !v)}
                className="border-3 border-brutal-black bg-brutal-black text-brutal-white px-3 py-1.5 font-mono text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer shadow-[3px_3px_0px_0px_#FF00FF]"
              >
                <SlidersHorizontal size={14} /> BULK / EXPORT
              </button>

              {showBulkMenu && (
                <div className="absolute right-0 mt-2 w-60 brutal-border bg-brutal-white brutal-shadow z-40 flex flex-col font-mono text-xs font-bold uppercase">
                  <button
                    type="button"
                    onClick={() => handleBulk('approve_above', 85)}
                    className="px-3 py-2.5 text-left border-b-2 border-brutal-black hover:bg-brutal-lime cursor-pointer flex items-center gap-2"
                  >
                    <Check size={14} /> APPROVE ALL ≥ 85%
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBulk('reject_below', 60)}
                    className="px-3 py-2.5 text-left border-b-2 border-brutal-black hover:bg-brutal-pink hover:text-brutal-white cursor-pointer flex items-center gap-2"
                  >
                    <X size={14} /> REJECT ALL &lt; 60%
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport('m3u', 'approved')}
                    className="px-3 py-2.5 text-left border-b-2 border-brutal-black hover:bg-brutal-lime cursor-pointer flex items-center gap-2"
                  >
                    <Download size={14} /> EXPORT APPROVED .M3U
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport('xspf', 'approved')}
                    className="px-3 py-2.5 text-left border-b-2 border-brutal-black hover:bg-brutal-lime cursor-pointer flex items-center gap-2"
                  >
                    <Download size={14} /> EXPORT APPROVED .XSPF
                  </button>
                  <button
                    type="button"
                    onClick={() => handleExport('m3u', 'pending')}
                    className="px-3 py-2.5 text-left border-b-2 border-brutal-black hover:bg-brutal-paper cursor-pointer flex items-center gap-2"
                  >
                    <Download size={14} /> EXPORT AUDITION .M3U
                  </button>
                  {integrations.mode === 'static-pages' && (
                    <button
                      type="button"
                      onClick={async () => {
                        setShowBulkMenu(false);
                        await onResetLocal();
                        showToast('LOCAL QUEUE DECISIONS RESET');
                      }}
                      className="px-3 py-2.5 text-left bg-brutal-orange text-brutal-white hover:brightness-95 cursor-pointer flex items-center gap-2"
                    >
                      <RotateCcw size={14} /> RESET LOCAL QUEUE
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Row 2: Search + Genre Filter + Score Filter */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[210px]">
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="SEARCH ARTIST, TRACK, ALBUM, OR REASON..."
              className="w-full border-3 border-brutal-black bg-brutal-paper px-3 py-1.5 pr-9 font-mono text-xs font-bold uppercase focus:outline-none focus:bg-brutal-lime placeholder:text-brutal-black/40"
            />
            <Search size={15} className="absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          </div>

          <select
            value={genreFilter}
            onChange={(e) => setGenreFilter(e.target.value)}
            aria-label="Filter by genre"
            className="border-3 border-brutal-black bg-brutal-white px-3 py-1.5 font-mono text-xs font-bold uppercase focus:outline-none focus:bg-brutal-lime cursor-pointer"
          >
            <option value="all">ALL GENRES ({GENRES.length})</option>
            {GENRES.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name.toUpperCase()}
              </option>
            ))}
          </select>

          <div className="flex border-3 border-brutal-black bg-brutal-white font-mono text-[11px] font-bold">
            {[0, 75, 85].map((scoreVal) => (
              <button
                key={scoreVal}
                type="button"
                onClick={() => setMinScore(scoreVal)}
                className={cn(
                  'px-2.5 py-1.5 border-r-2 last:border-r-0 border-brutal-black cursor-pointer',
                  minScore === scoreVal ? 'bg-brutal-black text-brutal-lime' : 'hover:bg-brutal-paper',
                )}
              >
                {scoreVal === 0 ? 'ALL SCORES' : `≥ ${scoreVal}%`}
              </button>
            ))}
          </div>

          <span className="font-mono text-[11px] font-bold opacity-70 ml-auto hidden xl:inline">
            SHOWING {filteredItems.length} OF {counts.total}
          </span>
        </div>
      </div>

      {/* Blocked Artists Strip (when viewing Blocked tab) */}
      {statusTab === 'blocked' && blockedArtists.length > 0 && (
        <div className="bg-brutal-orange border-b-4 border-brutal-black px-4 py-2.5 flex items-center gap-2 flex-wrap shrink-0">
          <span className="font-mono text-xs font-bold text-brutal-white uppercase mr-1">
            PERMANENT ARTIST BLOCKLIST ({blockedArtists.length}):
          </span>
          {blockedArtists.map((b) => (
            <button
              key={b.artist_key}
              type="button"
              onClick={async () => {
                await onUnblockArtist(b.artist_name);
                showToast(`UNBLOCKED ARTIST: ${b.artist_name}`);
              }}
              className="border-2 border-brutal-black bg-brutal-white text-brutal-black px-2.5 py-0.5 font-mono text-[11px] font-bold uppercase flex items-center gap-1.5 cursor-pointer hover:bg-brutal-lime"
              title="Click to unblock artist"
            >
              <span>{b.artist_name}</span>
              <X size={12} />
            </button>
          ))}
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 overflow-y-auto p-4 sm:p-5">
        {loading ? (
          <div className="h-full flex items-center justify-center">
            <div className="brutal-card bg-brutal-lime font-mono font-bold text-sm uppercase">
              LOADING DISCOVER QUEUE FROM CATALOG...
            </div>
          </div>
        ) : filteredItems.length === 0 ? (
          <div className="h-full flex items-center justify-center">
            <div className="brutal-card max-w-md text-center flex flex-col items-center gap-4">
              <Music size={36} />
              <h3 className="text-2xl">QUEUE EMPTY FOR THIS FILTER</h3>
              <p className="font-mono text-xs opacity-75">
                Switch status tabs, clear filters, or run a fresh discovery scan across the genre graph.
              </p>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setStatusTab('all');
                    setGenreFilter('all');
                    setMinScore(0);
                    setSearch('');
                  }}
                  className="brutal-btn bg-brutal-white text-xs px-4 py-2 cursor-pointer"
                >
                  SHOW ALL
                </button>
                <button
                  type="button"
                  onClick={handleScanClick}
                  className="brutal-btn bg-brutal-lime text-xs px-4 py-2 cursor-pointer"
                >
                  RUN SCAN
                </button>
              </div>
            </div>
          </div>
        ) : viewMode === 'grid' ? (
          /* ================= GRID VIEW ================= */
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-5 pb-20">
            {filteredItems.map((item) => {
              const activeAudio = playingItem?.id === item.id && isPlaying;
              const showingReject = rejectPickerId === item.id;
              return (
                <div
                  key={item.id}
                  className={cn(
                    'border-4 border-brutal-black shadow-[6px_6px_0px_0px_#000] bg-brutal-white flex flex-col overflow-hidden transition-transform hover:-translate-y-0.5',
                    item.status === 'approved' && 'ring-0',
                  )}
                >
                  {/* Card Top Strip */}
                  <div className="px-3 py-2 border-b-4 border-brutal-black bg-brutal-black text-brutal-white flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        'px-2 py-0.5 font-mono text-xs font-bold border-2 border-brutal-black',
                        scoreBadgeClass(item.score),
                      )}
                    >
                      {item.score}% MATCH
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenInGraph(item.genre_id)}
                      className="font-mono text-[11px] font-bold uppercase text-brutal-lime hover:text-brutal-pink flex items-center gap-1 cursor-pointer truncate"
                      title="Inspect genre in D3 Graph Studio"
                    >
                      <Network size={12} />
                      <span className="truncate">{item.genre_name}</span>
                    </button>
                  </div>

                  {/* Cover + Metadata */}
                  <div className="p-3.5 flex gap-3.5">
                    <div className="relative w-24 h-24 shrink-0 border-4 border-brutal-black bg-brutal-paper overflow-hidden">
                      {item.cover_url ? (
                        <img
                          src={item.cover_url}
                          alt={item.title}
                          className="w-full h-full object-cover"
                          loading="lazy"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center bg-brutal-black text-brutal-lime">
                          <Music size={28} />
                        </div>
                      )}
                      <button
                        type="button"
                        onClick={() => togglePlay(item)}
                        className={cn(
                          'absolute bottom-1 right-1 border-2 border-brutal-black p-1.5 cursor-pointer transition-colors',
                          activeAudio
                            ? 'bg-brutal-pink text-brutal-white'
                            : 'bg-brutal-lime text-brutal-black hover:bg-brutal-pink hover:text-brutal-white',
                        )}
                        aria-label={activeAudio ? `Pause ${item.title}` : `Play 30s preview of ${item.title}`}
                      >
                        {activeAudio ? <Pause size={14} /> : <Play size={14} />}
                      </button>
                    </div>

                    <div className="min-w-0 flex-1 flex flex-col justify-between">
                      <div>
                        <h3 className="text-base leading-tight line-clamp-2">{item.title}</h3>
                        <p className="font-mono text-xs font-bold text-brutal-black/80 truncate mt-0.5">
                          {item.artist}
                        </p>
                        {item.album && (
                          <p className="font-mono text-[10px] opacity-60 truncate">{item.album}</p>
                        )}
                      </div>

                      <div className="flex items-center gap-1.5 mt-2 flex-wrap">
                        <span className="border-2 border-brutal-black bg-brutal-paper px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase">
                          {item.source}
                        </span>
                        {item.status !== 'pending' && (
                          <span
                            className={cn(
                              'border-2 border-brutal-black px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase',
                              item.status === 'approved' && 'bg-brutal-lime text-brutal-black',
                              item.status === 'rejected' && 'bg-brutal-pink text-brutal-white',
                              item.status === 'blocked' && 'bg-brutal-orange text-brutal-white',
                            )}
                          >
                            {item.status}
                          </span>
                        )}
                        {item.link && (
                          <a
                            href={item.link}
                            target="_blank"
                            rel="noreferrer"
                            className="ml-auto opacity-60 hover:opacity-100"
                            title="Open on Deezer"
                          >
                            <ExternalLink size={13} />
                          </a>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Reason Strip */}
                  <div className="px-3.5 pb-3">
                    <div className="border-2 border-brutal-black bg-brutal-paper px-2.5 py-1 font-mono text-[10px] font-bold uppercase truncate">
                      {item.reject_reason ? `REASON: ${item.reject_reason}` : item.reason}
                    </div>
                  </div>

                  {/* Reject Reason Picker (Digarr-style) */}
                  {showingReject && (
                    <div className="px-3.5 pb-3 flex flex-wrap gap-1.5">
                      {REJECT_REASONS.map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => handleDecision(item, 'reject', r)}
                          className="border-2 border-brutal-black bg-brutal-pink text-brutal-white px-2 py-1 font-mono text-[10px] font-bold uppercase cursor-pointer hover:bg-brutal-black"
                        >
                          {r}
                        </button>
                      ))}
                      <button
                        type="button"
                        onClick={() => handleDecision(item, 'reject', '')}
                        className="border-2 border-brutal-black bg-brutal-white px-2 py-1 font-mono text-[10px] font-bold uppercase cursor-pointer hover:bg-brutal-gray"
                      >
                        NO REASON
                      </button>
                    </div>
                  )}

                  {/* Action Footer */}
                  <div className="mt-auto border-t-4 border-brutal-black grid grid-cols-3 divide-x-4 divide-brutal-black font-mono text-[11px] font-bold uppercase">
                    {item.status === 'pending' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDecision(item, 'approve')}
                          className="py-2.5 bg-brutal-lime hover:brightness-95 flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Check size={14} /> APPROVE
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setRejectPickerId((cur) => (cur === item.id ? null : item.id))
                          }
                          className="py-2.5 bg-brutal-white hover:bg-brutal-pink hover:text-brutal-white flex items-center justify-center gap-1 cursor-pointer transition-colors"
                        >
                          <X size={14} /> REJECT
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDecision(item, 'block', 'BLOCKED ARTIST')}
                          className="py-2.5 bg-brutal-orange text-brutal-white hover:brightness-95 flex items-center justify-center gap-1 cursor-pointer"
                          title="Block all tracks by this artist"
                        >
                          <Ban size={13} /> BLOCK
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDecision(item, 'reset')}
                          className={cn(
                            'py-2.5 bg-brutal-white hover:bg-brutal-lime flex items-center justify-center gap-1 cursor-pointer',
                            !(item.status === 'approved' && integrations.lidarr.configured) &&
                              'col-span-3',
                            item.status === 'approved' && integrations.lidarr.configured && 'col-span-1',
                          )}
                        >
                          <RotateCcw size={13} /> RESTORE
                        </button>
                        {item.status === 'approved' && integrations.lidarr.configured && (
                          <button
                            type="button"
                            disabled={lidarrBusyId === item.id}
                            onClick={() => handleLidarrPush(item)}
                            className="col-span-2 py-2.5 bg-brutal-pink text-brutal-white hover:brightness-95 flex items-center justify-center gap-1.5 cursor-pointer"
                          >
                            <Send size={13} />
                            {lidarrBusyId === item.id
                              ? 'SENDING...'
                              : item.target_status === 'sent'
                                ? 'SENT TO LIDARR'
                                : 'SEND TO LIDARR'}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : viewMode === 'list' ? (
          /* ================= LIST VIEW ================= */
          <div className="flex flex-col gap-3 max-w-6xl mx-auto pb-20">
            {filteredItems.map((item) => {
              const activeAudio = playingItem?.id === item.id && isPlaying;
              return (
                <div
                  key={item.id}
                  className="border-4 border-brutal-black shadow-[4px_4px_0px_0px_#000] bg-brutal-white p-3 flex items-center gap-3 flex-wrap sm:flex-nowrap"
                >
                  <button
                    type="button"
                    onClick={() => togglePlay(item)}
                    className={cn(
                      'w-11 h-11 shrink-0 border-3 border-brutal-black flex items-center justify-center cursor-pointer',
                      activeAudio ? 'bg-brutal-pink text-brutal-white' : 'bg-brutal-lime text-brutal-black',
                    )}
                    aria-label={activeAudio ? `Pause ${item.title}` : `Play ${item.title}`}
                  >
                    {activeAudio ? <Pause size={18} /> : <Play size={18} />}
                  </button>

                  {item.cover_url && (
                    <img
                      src={item.cover_url}
                      alt={item.title}
                      className="w-11 h-11 border-3 border-brutal-black object-cover shrink-0 hidden sm:block"
                      loading="lazy"
                    />
                  )}

                  <span
                    className={cn(
                      'px-2 py-1 border-3 border-brutal-black font-mono text-xs font-bold shrink-0 w-16 text-center',
                      scoreBadgeClass(item.score),
                    )}
                  >
                    {item.score}%
                  </span>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="text-base leading-none truncate">{item.title}</h3>
                      <span className="font-mono text-xs font-bold opacity-70 truncate">
                        — {item.artist}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 mt-1 flex-wrap">
                      <button
                        type="button"
                        onClick={() => onOpenInGraph(item.genre_id)}
                        className="border-2 border-brutal-black bg-brutal-black text-brutal-lime px-1.5 py-0.5 font-mono text-[10px] font-bold uppercase cursor-pointer hover:bg-brutal-pink hover:text-brutal-white"
                      >
                        {item.genre_name}
                      </button>
                      <span className="font-mono text-[10px] uppercase opacity-75 truncate">
                        {item.reject_reason || item.reason}
                      </span>
                    </div>
                  </div>

                  {/* Row Actions */}
                  <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                    {item.status === 'pending' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => handleDecision(item, 'approve')}
                          className="border-3 border-brutal-black bg-brutal-lime px-3 py-1.5 font-mono text-xs font-bold uppercase cursor-pointer hover:translate-x-[1px] hover:translate-y-[1px]"
                        >
                          APPROVE
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDecision(item, 'reject', 'LIST REJECT')}
                          className="border-3 border-brutal-black bg-brutal-white hover:bg-brutal-pink hover:text-brutal-white px-3 py-1.5 font-mono text-xs font-bold uppercase cursor-pointer"
                        >
                          REJECT
                        </button>
                        <button
                          type="button"
                          onClick={() => handleDecision(item, 'block', 'BLOCKED ARTIST')}
                          className="border-3 border-brutal-black bg-brutal-orange text-brutal-white px-2.5 py-1.5 font-mono text-xs font-bold uppercase cursor-pointer"
                          title="Block artist"
                        >
                          <Ban size={14} />
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => handleDecision(item, 'reset')}
                        className="border-3 border-brutal-black bg-brutal-white hover:bg-brutal-lime px-3 py-1.5 font-mono text-xs font-bold uppercase flex items-center gap-1 cursor-pointer"
                      >
                        <RotateCcw size={13} /> RESTORE
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          /* ================= STACK VIEW (DIGARR TRIAGE DECK) ================= */
          <div className="h-full flex flex-col items-center justify-center pb-16">
            {activeStackCard && (
              <div className="w-full max-w-xl relative">
                {/* Position Counter */}
                <div className="flex items-center justify-between mb-3 font-mono text-xs font-bold uppercase">
                  <span className="border-3 border-brutal-black bg-brutal-black text-brutal-lime px-2.5 py-1">
                    STACK CARD 01 / {String(filteredItems.length).padStart(2, '0')}
                  </span>
                  <span className="border-3 border-brutal-black bg-brutal-white px-2.5 py-1">
                    KEYS: [A/→] APPROVE · [R/←] REJECT · [B] BLOCK · [SPACE] PLAY
                  </span>
                </div>

                {/* Decorative Neo-Brutalist Stacked Cards Behind */}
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
                      initial={{ opacity: 0, x: 32, rotate: 1 }}
                      animate={{ opacity: 1, x: 0, rotate: 0 }}
                      exit={{ opacity: 0, x: -32, rotate: -1 }}
                      transition={{ duration: 0.16 }}
                      className="relative border-4 border-brutal-black bg-brutal-white shadow-[8px_8px_0px_0px_#000] overflow-hidden"
                    >
                      {/* Top Strip */}
                      <div className="px-5 py-3 bg-brutal-black text-brutal-white border-b-4 border-brutal-black flex items-center justify-between">
                        <span
                          className={cn(
                            'px-3 py-1 border-2 border-brutal-black font-mono text-sm font-bold',
                            scoreBadgeClass(activeStackCard.score),
                          )}
                        >
                          {activeStackCard.score}% MATCH SCORE
                        </span>
                        <button
                          type="button"
                          onClick={() => onOpenInGraph(activeStackCard.genre_id)}
                          className="font-mono text-xs font-bold uppercase text-brutal-lime hover:text-brutal-pink flex items-center gap-1.5 cursor-pointer"
                        >
                          <Network size={14} /> {activeStackCard.genre_name}
                        </button>
                      </div>

                      {/* Hero Content */}
                      <div className="p-6 flex flex-col sm:flex-row gap-5">
                        <div className="w-40 h-40 shrink-0 border-4 border-brutal-black bg-brutal-paper relative overflow-hidden mx-auto sm:mx-0">
                          {activeStackCard.cover_url ? (
                            <img
                              src={activeStackCard.cover_url}
                              alt={activeStackCard.title}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <div className="w-full h-full flex items-center justify-center bg-brutal-black text-brutal-lime">
                              <Music size={48} />
                            </div>
                          )}
                        </div>

                        <div className="flex-1 min-w-0 flex flex-col justify-between gap-3">
                          <div>
                            <h3 className="text-3xl leading-none">{activeStackCard.title}</h3>
                            <p className="font-mono text-base font-bold mt-2">
                              {activeStackCard.artist}
                            </p>
                            {activeStackCard.album && (
                              <p className="font-mono text-xs opacity-65 mt-0.5 truncate">
                                ALBUM: {activeStackCard.album}
                              </p>
                            )}
                          </div>

                          <div className="border-3 border-brutal-black bg-brutal-paper p-2.5 font-mono text-xs font-bold uppercase">
                            WHY: {activeStackCard.reason}
                          </div>

                          {/* 30s Preview Progress */}
                          <div className="flex items-center gap-3">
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
                        </div>
                      </div>

                      {/* Stack Decision Buttons */}
                      <div className="border-t-4 border-brutal-black grid grid-cols-3 divide-x-4 divide-brutal-black font-display text-lg uppercase">
                        <button
                          type="button"
                          onClick={() => handleDecision(activeStackCard, 'reject', 'STACK REJECT')}
                          className="py-4 bg-brutal-pink text-brutal-white hover:brightness-95 flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <X size={20} /> REJECT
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

      {/* Persistent Bottom 30s Audio Preview Bar */}
      {playingItem && (
        <div className="border-t-4 border-brutal-black bg-brutal-black text-brutal-white px-4 py-2.5 flex items-center gap-3 shrink-0 z-30">
          <button
            type="button"
            onClick={() => togglePlay(playingItem)}
            className="border-2 border-brutal-white bg-brutal-lime text-brutal-black p-2 cursor-pointer"
            aria-label={isPlaying ? 'Pause preview' : 'Play preview'}
          >
            {isPlaying ? <Pause size={16} /> : <Play size={16} />}
          </button>

          {playingItem.cover_url && (
            <img
              src={playingItem.cover_url}
              alt={playingItem.title}
              className="w-9 h-9 border-2 border-brutal-white object-cover hidden sm:block"
            />
          )}

          <div className="min-w-0 w-48 sm:w-64">
            <div className="font-display text-sm uppercase truncate">{playingItem.title}</div>
            <div className="font-mono text-[10px] text-brutal-lime truncate">
              {playingItem.artist} · {playingItem.genre_name.toUpperCase()}
            </div>
          </div>

          <div className="flex-1 h-3 border-2 border-brutal-white bg-brutal-black overflow-hidden hidden md:block">
            <div
              className="h-full bg-brutal-lime transition-all duration-150"
              style={{ width: `${audioProgress}%` }}
            />
          </div>

          <div className="flex items-center gap-1.5 ml-auto">
            {playingItem.status === 'pending' && (
              <>
                <button
                  type="button"
                  onClick={() => handleDecision(playingItem, 'approve')}
                  className="border-2 border-brutal-white bg-brutal-lime text-brutal-black px-2.5 py-1 font-mono text-[10px] font-bold uppercase cursor-pointer"
                >
                  APPROVE
                </button>
                <button
                  type="button"
                  onClick={() => handleDecision(playingItem, 'reject', 'PREVIEW REJECT')}
                  className="border-2 border-brutal-white bg-brutal-pink text-brutal-white px-2.5 py-1 font-mono text-[10px] font-bold uppercase cursor-pointer"
                >
                  REJECT
                </button>
              </>
            )}
            <button
              type="button"
              onClick={() => {
                audioRef.current?.pause();
                setIsPlaying(false);
                setPlayingItem(null);
              }}
              className="border-2 border-brutal-white px-2 py-1 font-mono text-[10px] hover:bg-brutal-orange cursor-pointer"
              aria-label="Close audio bar"
            >
              <X size={13} />
            </button>
          </div>
        </div>
      )}

      {/* Neo-Brutalist Status Toast */}
      {toast && (
        <div className="fixed bottom-16 right-5 z-50 border-4 border-brutal-black bg-brutal-lime text-brutal-black px-4 py-2 font-mono text-xs font-bold uppercase shadow-[4px_4px_0px_0px_#000]">
          &gt; {toast}
        </div>
      )}
    </div>
  );
};
