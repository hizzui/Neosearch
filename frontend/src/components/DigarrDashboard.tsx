import React, { useEffect, useMemo, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Sparkles,
  Check,
  X,
  FastForward,
  Ban,
  Network,
  ArrowRight,
  Music,
  ExternalLink,
} from 'lucide-react';
import { GENRES } from '../data/genres';
import { getGenreProfile } from '../data/genreProfiles';
import {
  type DiscoverAction,
  type QueueCounts,
  type RecommendationItem,
  buildStreamingLinks,
  findSimilarItems,
} from '../lib/discoverStore';
import { cn } from '../lib/utils';
import { enableAudio, playClickSound, playTransitionSound } from '../lib/audioEffects';

interface DigarrDashboardProps {
  items: RecommendationItem[];
  counts: QueueCounts;
  loading: boolean;
  onDecide: (item: RecommendationItem, action: DiscoverAction, reason?: string) => Promise<void>;
  onOpenDiscover: (genreId?: string) => void;
  onOpenGraph: (genreId: string) => void;
}

function scoreColor(score: number): string {
  if (score >= 85) return 'bg-brutal-lime text-brutal-black';
  if (score >= 70) return 'bg-brutal-orange text-brutal-white';
  return 'bg-brutal-pink text-brutal-white';
}

export const DigarrDashboard: React.FC<DigarrDashboardProps> = ({
  items,
  counts,
  loading,
  onDecide,
  onOpenDiscover,
  onOpenGraph,
}) => {
  const [skippedIds, setSkippedIds] = useState<string[]>([]);
  const [pinnedHeroId, setPinnedHeroId] = useState<string | null>(null);
  const [decisionsFilter, setDecisionsFilter] = useState<'approved' | 'all'>('approved');
  const [similarSeed, setSimilarSeed] = useState<RecommendationItem | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  // Shared inline preview player
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [progress, setProgress] = useState(0);

  // Clean up audio on unmount
  useEffect(() => {
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.src = '';
      }
    };
  }, []);

  // Pending pool ordered so skipped tracks rotate to the end
  const pendingPool = useMemo(() => {
    const skippedSet = new Set(skippedIds);
    const pending = items.filter((i) => i.status === 'pending');
    const fresh = pending.filter((i) => !skippedSet.has(i.id));
    const skipped = skippedIds
      .map((id) => pending.find((i) => i.id === id))
      .filter((x): x is RecommendationItem => Boolean(x));
    return [...fresh, ...skipped];
  }, [items, skippedIds]);

  const heroItem = useMemo(() => {
    if (pinnedHeroId) {
      const found = items.find((i) => i.id === pinnedHeroId);
      if (found) return found;
    }
    return pendingPool[0] || items[0] || null;
  }, [items, pendingPool, pinnedHeroId]);

  // Tracks in the same genre/artist as Hero for prev/next preview stepping inside Today's Pick
  const heroSiblingTracks = useMemo(() => {
    if (!heroItem) return [];
    const same = items.filter(
      (i) => i.genre_id === heroItem.genre_id && i.status !== 'blocked' && i.preview_url,
    );
    const idx = same.findIndex((i) => i.id === heroItem.id);
    if (idx > 0) {
      return [same[idx], ...same.slice(0, idx), ...same.slice(idx + 1)];
    }
    return same.length > 0 ? same : [heroItem];
  }, [items, heroItem]);

  const [heroTrackOffset, setHeroTrackOffset] = useState(0);

  useEffect(() => {
    setHeroTrackOffset(0);
  }, [heroItem?.id]);

  const activeHeroPreviewTrack =
    heroSiblingTracks[heroTrackOffset % Math.max(1, heroSiblingTracks.length)] || heroItem;

  // Decisions list (Approved or All decided)
  const decidedItems = useMemo(() => {
    const decided = items
      .filter((i) => (decisionsFilter === 'approved' ? i.status === 'approved' : i.status !== 'pending'))
      .sort((a, b) => (b.decided_at || '').localeCompare(a.decided_at || ''));
    return decided;
  }, [items, decisionsFilter]);

  const approvedItems = useMemo(
    () =>
      items
        .filter((i) => i.status === 'approved')
        .sort((a, b) => (b.decided_at || '').localeCompare(a.decided_at || '')),
    [items],
  );

  // Active similarity seed: explicit Discover Similar click > latest approved > current hero
  const effectiveSeed = similarSeed || approvedItems[0] || heroItem;

  const { similar: similarTracks, linkedGenres } = useMemo(() => {
    if (!effectiveSeed) return { similar: [], linkedGenres: [] };
    return findSimilarItems(effectiveSeed, items, 8);
  }, [effectiveSeed, items]);

  const togglePlayTrack = (track: RecommendationItem) => {
    enableAudio();
    const audio = audioRef.current;
    if (!audio || !track.preview_url) return;

    if (playingId === track.id) {
      if (isPlaying) {
        audio.pause();
        setIsPlaying(false);
      } else {
        audio.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
      }
      return;
    }

    audio.pause();
    audio.src = track.preview_url;
    audio.currentTime = 0;
    setPlayingId(track.id);
    setProgress(0);
    audio
      .play()
      .then(() => setIsPlaying(true))
      .catch(() => setIsPlaying(false));
  };

  const handleHeroDecision = async (action: DiscoverAction, reason = '') => {
    if (!heroItem) return;
    enableAudio();
    playClickSound(action === 'approve' ? 0.35 : 0.2);

    if (playingId === heroItem.id || (activeHeroPreviewTrack && playingId === activeHeroPreviewTrack.id)) {
      audioRef.current?.pause();
      setIsPlaying(false);
    }

    const decided = heroItem;
    setPinnedHeroId(null);
    await onDecide(decided, action, reason);

    if (action === 'approve') {
      playTransitionSound();
      setSimilarSeed(decided);
      const { linkedGenres: lg } = findSimilarItems(decided, items, 6);
      const bridges = lg.slice(0, 3).map((g) => g.name.toUpperCase()).join(' · ');
      setBannerNotice(
        `APPROVED "${decided.artist} — ${decided.title}" · SIMILAR PICKS UPDATED (${bridges || decided.genre_name.toUpperCase()})`,
      );
    } else if (action === 'reject') {
      setBannerNotice(`REJECTED "${decided.title}" — NEXT MATCH LOADED`);
    } else if (action === 'block') {
      setBannerNotice(`BLOCKED ARTIST "${decided.artist}"`);
    }
  };

  const handleSkipHero = () => {
    if (!heroItem) return;
    enableAudio();
    playClickSound(0.18);
    setPinnedHeroId(null);
    setSkippedIds((prev) => [...prev.filter((id) => id !== heroItem.id), heroItem.id]);
    setBannerNotice(`SKIPPED "${heroItem.title}" FOR LATER`);
  };

  const handleDiscoverSimilar = (seed: RecommendationItem) => {
    enableAudio();
    playTransitionSound();
    setSimilarSeed(seed);
    setBannerNotice(`DISCOVERING TRACKS & GENRES SIMILAR TO ${seed.artist.toUpperCase()} (${seed.genre_name.toUpperCase()})`);
    const el = document.getElementById('similar-discovery-section');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const heroProfile = heroItem ? getGenreProfile(heroItem.genre_id, heroItem.genre_name) : null;
  const heroGenreObj = heroItem ? GENRES.find((g) => g.id === heroItem.genre_id) : null;
  const heroConnectedNames = (heroGenreObj?.connections || [])
    .map((cid) => GENRES.find((g) => g.id === cid))
    .filter((g): g is NonNullable<typeof g> => Boolean(g));
  const streaming = heroItem ? buildStreamingLinks(heroItem) : null;

  const heroVisual = heroItem?.artist_picture || heroItem?.cover_url || '';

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
          setIsPlaying(false);
          setProgress(0);
        }}
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col gap-7 pb-14">
        {/* Page Header */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-4xl sm:text-5xl leading-none">DASHBOARD</h1>
            <p className="font-mono text-xs font-bold uppercase opacity-70 mt-1">
              APPROVE WHAT HITS · AUTO-DISCOVER SIMILAR ARTISTS &amp; LINKED GENRES
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <div className="border-4 border-brutal-black bg-brutal-white px-3 py-1.5 font-mono text-xs font-bold uppercase shadow-[4px_4px_0px_0px_#000]">
              PENDING: <span className="bg-brutal-lime px-1.5">{counts.pending}</span> · APPROVED:{' '}
              <span className="bg-brutal-pink text-brutal-white px-1.5">{counts.approved}</span>
            </div>
            <button
              type="button"
              onClick={() => onOpenDiscover()}
              className="border-4 border-brutal-black bg-brutal-black text-brutal-lime px-3.5 py-1.5 font-mono text-xs font-bold uppercase shadow-[4px_4px_0px_0px_#FF00FF] cursor-pointer hover:translate-x-[1px] hover:translate-y-[1px]"
            >
              FULL QUEUE ({counts.total}) →
            </button>
          </div>
        </div>

        {/* Live Feedback Strip after Approve / Discover Similar */}
        {bannerNotice && (
          <div className="border-4 border-brutal-black bg-brutal-lime text-brutal-black px-4 py-2.5 font-mono text-xs font-bold uppercase shadow-[4px_4px_0px_0px_#000] flex items-center justify-between gap-3">
            <span>&gt; {bannerNotice}</span>
            <button
              type="button"
              onClick={() => setBannerNotice(null)}
              className="border-2 border-brutal-black bg-brutal-white px-1.5 py-0.5 cursor-pointer"
              aria-label="Dismiss notice"
            >
              <X size={13} />
            </button>
          </div>
        )}

        {/* ==================== SECTION 1: TODAY'S PICK HERO ==================== */}
        <section className="flex flex-col gap-2.5">
          <div className="flex items-center justify-between">
            <span className="font-display text-lg uppercase tracking-tight flex items-center gap-2">
              <span className="inline-block w-3 h-3 bg-brutal-pink border-2 border-brutal-black" />
              TODAY&apos;S PICK
            </span>
            {heroItem && (
              <span className="font-mono text-[11px] font-bold uppercase opacity-75">
                {pendingPool.length} IN ROTATION · SOURCE: {heroItem.source.toUpperCase()}
              </span>
            )}
          </div>

          {loading || !heroItem ? (
            <div className="brutal-card bg-brutal-white py-16 text-center font-mono font-bold uppercase">
              {loading ? 'LOADING TODAY\'S PICK...' : 'NO TRACKS AVAILABLE — RUN SCAN TO REFILL'}
            </div>
          ) : (
            <AnimatePresence mode="wait">
              <motion.div
                key={heroItem.id}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -12 }}
                transition={{ duration: 0.16 }}
                className="border-4 border-brutal-black bg-brutal-white shadow-[8px_8px_0px_0px_#000] grid grid-cols-1 lg:grid-cols-12 overflow-hidden"
              >
                {/* LEFT HALF: Big Visual Artist / Album Portrait + % MATCH + Artist Name */}
                <div className="lg:col-span-6 relative min-h-[340px] sm:min-h-[410px] bg-brutal-black border-b-4 lg:border-b-0 lg:border-r-4 border-brutal-black overflow-hidden group">
                  {heroVisual ? (
                    <img
                      src={heroVisual}
                      alt={heroItem.artist}
                      className="absolute inset-0 w-full h-full object-cover object-center"
                    />
                  ) : (
                    <div className="absolute inset-0 flex items-center justify-center text-brutal-lime">
                      <Music size={72} />
                    </div>
                  )}

                  {/* High-contrast bottom scrim for legibility */}
                  <div className="absolute inset-x-0 bottom-0 h-44 bg-gradient-to-t from-black/95 via-black/60 to-transparent pointer-events-none" />

                  {/* Top-left quick play trigger on image */}
                  <button
                    type="button"
                    onClick={() => activeHeroPreviewTrack && togglePlayTrack(activeHeroPreviewTrack)}
                    className={cn(
                      'absolute top-4 left-4 border-4 border-brutal-black px-3 py-1.5 font-mono text-xs font-bold uppercase flex items-center gap-1.5 shadow-[4px_4px_0px_0px_#000] cursor-pointer transition-colors',
                      playingId === activeHeroPreviewTrack?.id && isPlaying
                        ? 'bg-brutal-pink text-brutal-white'
                        : 'bg-brutal-lime text-brutal-black hover:bg-brutal-pink hover:text-brutal-white',
                    )}
                  >
                    {playingId === activeHeroPreviewTrack?.id && isPlaying ? (
                      <>
                        <Pause size={14} /> PAUSE 30S
                      </>
                    ) : (
                      <>
                        <Play size={14} /> LISTEN 30S
                      </>
                    )}
                  </button>

                  {/* Top-right % MATCH stamp (matching Digarr's focal badge!) */}
                  <div
                    className={cn(
                      'absolute top-4 right-4 border-4 border-brutal-black px-3.5 py-1.5 font-mono text-base font-bold uppercase shadow-[4px_4px_0px_0px_#000]',
                      scoreColor(heroItem.score),
                    )}
                  >
                    {heroItem.score}% MATCH
                  </div>

                  {/* Bottom-left Artist & Track Identity */}
                  <div className="absolute inset-x-4 bottom-4 flex flex-col gap-1.5">
                    <span className="self-start border-2 border-brutal-black bg-brutal-lime text-brutal-black px-2 py-0.5 font-mono text-[11px] font-bold uppercase">
                      {heroItem.genre_name} · {heroItem.reason}
                    </span>
                    <h2 className="text-3xl sm:text-4xl text-brutal-white leading-none drop-shadow-[3px_3px_0px_#000]">
                      {heroItem.artist}
                    </h2>
                    <p className="font-mono text-xs sm:text-sm font-bold text-brutal-paper">
                      FEATURED TRACK: <span className="text-brutal-lime">{heroItem.title}</span>
                      {heroItem.album ? ` · ${heroItem.album}` : ''}
                    </p>
                  </div>
                </div>

                {/* RIGHT HALF: Tags + Editorial Blurb + Streaming Links + Inline Player + Discover Similar + Reject/Skip/Approve */}
                <div className="lg:col-span-6 p-5 sm:p-6 flex flex-col gap-4 justify-between bg-brutal-white">
                  <div className="flex flex-col gap-3.5">
                    {/* Genre Tags (clickable -> Graph / Discover) */}
                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenGraph(heroItem.genre_id)}
                        className="border-3 border-brutal-black bg-brutal-black text-brutal-lime px-2.5 py-1 font-mono text-[11px] font-bold uppercase flex items-center gap-1 cursor-pointer hover:bg-brutal-pink hover:text-brutal-white"
                        title="Inspect genre in D3 Graph"
                      >
                        <Network size={12} /> {heroItem.genre_name}
                      </button>
                      {heroProfile?.tags.slice(1).map((tag) => (
                        <span
                          key={tag}
                          className="border-2 border-brutal-black bg-brutal-paper px-2 py-1 font-mono text-[11px] font-bold uppercase"
                        >
                          {tag}
                        </span>
                      ))}
                      {heroConnectedNames.slice(0, 2).map((neighbor) => (
                        <button
                          key={neighbor.id}
                          type="button"
                          onClick={() => onOpenDiscover(neighbor.id)}
                          className="border-2 border-brutal-black bg-brutal-white hover:bg-brutal-lime px-2 py-1 font-mono text-[11px] font-bold uppercase cursor-pointer"
                          title={`Explore connected genre: ${neighbor.name}`}
                        >
                          ↔ {neighbor.name}
                        </button>
                      ))}
                    </div>

                    {/* Editorial Sonic Description */}
                    <p className="text-sm leading-relaxed font-medium text-brutal-black/90">
                      <strong className="font-display uppercase">{heroItem.artist}</strong> —{' '}
                      {heroProfile?.blurb}
                    </p>

                    {/* Streaming Quick Badges: SP | YT | AM | DZ */}
                    {streaming && (
                      <div className="flex items-center gap-2 flex-wrap">
                        <a
                          href={streaming.spotify}
                          target="_blank"
                          rel="noreferrer"
                          className="border-3 border-brutal-black bg-brutal-lime text-brutal-black px-2.5 py-0.5 font-mono text-xs font-bold hover:translate-y-[-1px] inline-flex items-center gap-1"
                        >
                          SP <ExternalLink size={10} />
                        </a>
                        <a
                          href={streaming.youtube}
                          target="_blank"
                          rel="noreferrer"
                          className="border-3 border-brutal-black bg-brutal-orange text-brutal-white px-2.5 py-0.5 font-mono text-xs font-bold hover:translate-y-[-1px] inline-flex items-center gap-1"
                        >
                          YT <ExternalLink size={10} />
                        </a>
                        <a
                          href={streaming.apple}
                          target="_blank"
                          rel="noreferrer"
                          className="border-3 border-brutal-black bg-brutal-pink text-brutal-white px-2.5 py-0.5 font-mono text-xs font-bold hover:translate-y-[-1px] inline-flex items-center gap-1"
                        >
                          AM <ExternalLink size={10} />
                        </a>
                        <a
                          href={streaming.deezer}
                          target="_blank"
                          rel="noreferrer"
                          className="border-3 border-brutal-black bg-brutal-black text-brutal-white px-2.5 py-0.5 font-mono text-xs font-bold hover:translate-y-[-1px] inline-flex items-center gap-1"
                        >
                          DZ <ExternalLink size={10} />
                        </a>

                        {/* Discover Similar inline trigger */}
                        <button
                          type="button"
                          onClick={() => handleDiscoverSimilar(heroItem)}
                          className="ml-auto border-3 border-brutal-black bg-brutal-white hover:bg-brutal-pink hover:text-brutal-white px-3 py-0.5 font-mono text-xs font-bold uppercase flex items-center gap-1.5 cursor-pointer shadow-[2px_2px_0px_0px_#000]"
                        >
                          <Sparkles size={13} /> DISCOVER SIMILAR
                        </button>
                      </div>
                    )}

                    {/* Embedded 30s Preview Player inside Hero (Digarr Spotify/Preview Box equivalent) */}
                    {activeHeroPreviewTrack && (
                      <div className="border-4 border-brutal-black bg-brutal-black text-brutal-white p-3.5 shadow-[4px_4px_0px_0px_#CCFF00] flex flex-col gap-2.5">
                        <div className="flex items-center gap-3">
                          <div className="w-12 h-12 shrink-0 border-2 border-brutal-lime bg-brutal-paper overflow-hidden">
                            {activeHeroPreviewTrack.cover_url ? (
                              <img
                                src={activeHeroPreviewTrack.cover_url}
                                alt={activeHeroPreviewTrack.title}
                                className="w-full h-full object-cover"
                              />
                            ) : (
                              <div className="w-full h-full flex items-center justify-center bg-brutal-black text-brutal-lime">
                                <Music size={20} />
                              </div>
                            )}
                          </div>

                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <span className="bg-brutal-pink text-brutal-white px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase">
                                30S PREVIEW
                              </span>
                              <span className="font-mono text-[10px] opacity-65 truncate">
                                {heroTrackOffset + 1}/{heroSiblingTracks.length} IN {heroItem.genre_name.toUpperCase()}
                              </span>
                            </div>
                            <div className="font-display text-sm uppercase truncate mt-0.5 text-brutal-lime">
                              {activeHeroPreviewTrack.title}
                            </div>
                            <div className="font-mono text-[11px] opacity-80 truncate">
                              {activeHeroPreviewTrack.artist}
                            </div>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                setHeroTrackOffset((n) =>
                                  n === 0 ? Math.max(0, heroSiblingTracks.length - 1) : n - 1,
                                )
                              }
                              className="border-2 border-brutal-white p-1.5 hover:bg-brutal-pink cursor-pointer"
                              aria-label="Previous genre preview"
                            >
                              <SkipBack size={14} />
                            </button>
                            <button
                              type="button"
                              onClick={() => togglePlayTrack(activeHeroPreviewTrack)}
                              className="border-2 border-brutal-black bg-brutal-lime text-brutal-black p-2 hover:bg-brutal-pink hover:text-brutal-white cursor-pointer"
                              aria-label={
                                playingId === activeHeroPreviewTrack.id && isPlaying
                                  ? 'Pause preview'
                                  : 'Play 30s preview'
                              }
                            >
                              {playingId === activeHeroPreviewTrack.id && isPlaying ? (
                                <Pause size={16} />
                              ) : (
                                <Play size={16} />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                setHeroTrackOffset((n) => (n + 1) % Math.max(1, heroSiblingTracks.length))
                              }
                              className="border-2 border-brutal-white p-1.5 hover:bg-brutal-pink cursor-pointer"
                              aria-label="Next genre preview"
                            >
                              <SkipForward size={14} />
                            </button>
                          </div>
                        </div>

                        {/* Progress Track */}
                        <div className="h-2 border border-brutal-white/50 bg-brutal-black overflow-hidden">
                          <div
                            className="h-full bg-brutal-lime transition-all duration-150"
                            style={{
                              width:
                                playingId === activeHeroPreviewTrack.id ? `${progress}%` : '0%',
                            }}
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Primary Action Bar: REJECT | SKIP | APPROVE | BLOCK */}
                  <div className="grid grid-cols-12 gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => handleHeroDecision('reject', 'DASHBOARD REJECT')}
                      className="col-span-4 brutal-btn bg-brutal-white hover:bg-brutal-pink hover:text-brutal-white text-sm py-3 px-2 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <X size={16} /> REJECT
                    </button>
                    <button
                      type="button"
                      onClick={handleSkipHero}
                      className="col-span-3 brutal-btn bg-brutal-paper hover:bg-brutal-orange hover:text-brutal-white text-sm py-3 px-2 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <FastForward size={15} /> SKIP
                    </button>
                    <button
                      type="button"
                      onClick={() => handleHeroDecision('approve')}
                      className="col-span-4 brutal-btn bg-brutal-lime text-brutal-black text-sm py-3 px-2 flex items-center justify-center gap-1.5 cursor-pointer"
                    >
                      <Check size={16} /> APPROVE
                    </button>
                    <button
                      type="button"
                      onClick={() => handleHeroDecision('block', 'BLOCKED ARTIST')}
                      className="col-span-1 border-4 border-brutal-black bg-brutal-orange text-brutal-white shadow-[4px_4px_0px_0px_#000] flex items-center justify-center cursor-pointer hover:brightness-95"
                      title={`Block all tracks by ${heroItem.artist}`}
                      aria-label={`Block ${heroItem.artist}`}
                    >
                      <Ban size={16} />
                    </button>
                  </div>
                </div>
              </motion.div>
            </AnimatePresence>
          )}
        </section>

        {/* ==================== SECTION 2: YOUR DECISIONS (VISUAL COVER STRIP) ==================== */}
        <section className="flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-3">
              <h2 className="text-2xl leading-none">YOUR DECISIONS</h2>
              <div className="flex border-3 border-brutal-black bg-brutal-white font-mono text-xs font-bold">
                <button
                  type="button"
                  onClick={() => setDecisionsFilter('approved')}
                  className={cn(
                    'px-3 py-1 border-r-2 border-brutal-black cursor-pointer',
                    decisionsFilter === 'approved'
                      ? 'bg-brutal-lime text-brutal-black'
                      : 'hover:bg-brutal-paper',
                  )}
                >
                  APPROVED ({counts.approved})
                </button>
                <button
                  type="button"
                  onClick={() => setDecisionsFilter('all')}
                  className={cn(
                    'px-3 py-1 cursor-pointer',
                    decisionsFilter === 'all'
                      ? 'bg-brutal-black text-brutal-lime'
                      : 'hover:bg-brutal-paper',
                  )}
                >
                  ALL ({counts.approved + counts.rejected + counts.blocked})
                </button>
              </div>
            </div>

            <button
              type="button"
              onClick={() => onOpenDiscover()}
              className="font-mono text-xs font-bold uppercase underline hover:text-brutal-pink cursor-pointer"
            >
              MANAGE ALL DECISIONS →
            </button>
          </div>

          {decidedItems.length === 0 ? (
            <div className="border-4 border-brutal-black bg-brutal-white p-5 shadow-[6px_6px_0px_0px_#000] flex flex-col sm:flex-row items-center justify-between gap-4">
              <div>
                <h3 className="text-lg">NO DECISIONS YET — APPROVE YOUR FIRST PICK ABOVE</h3>
                <p className="font-mono text-xs opacity-75 mt-1">
                  Every approved track saves here, boosts connected genres in the D3 graph, and unlocks tailored similar picks below.
                </p>
              </div>
              {heroItem && (
                <button
                  type="button"
                  onClick={() => handleHeroDecision('approve')}
                  className="brutal-btn bg-brutal-lime text-xs px-4 py-2.5 shrink-0 cursor-pointer"
                >
                  APPROVE {heroItem.artist.toUpperCase()}
                </button>
              )}
            </div>
          ) : (
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-4">
              {decidedItems.slice(0, 12).map((item) => {
                const img = item.artist_picture || item.cover_url;
                const active = playingId === item.id && isPlaying;
                return (
                  <div
                    key={item.id}
                    className="border-4 border-brutal-black bg-brutal-white shadow-[5px_5px_0px_0px_#000] flex flex-col overflow-hidden group"
                  >
                    <div className="relative aspect-square bg-brutal-black overflow-hidden border-b-4 border-brutal-black">
                      {img ? (
                        <img
                          src={img}
                          alt={item.artist}
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                          loading="lazy"
                        />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center text-brutal-lime">
                          <Music size={32} />
                        </div>
                      )}
                      <span
                        className={cn(
                          'absolute top-2 left-2 border-2 border-brutal-black px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase',
                          item.status === 'approved' && 'bg-brutal-lime text-brutal-black',
                          item.status === 'rejected' && 'bg-brutal-pink text-brutal-white',
                          item.status === 'blocked' && 'bg-brutal-orange text-brutal-white',
                        )}
                      >
                        {item.status}
                      </span>
                      <button
                        type="button"
                        onClick={() => togglePlayTrack(item)}
                        className={cn(
                          'absolute bottom-2 right-2 border-2 border-brutal-black p-1.5 cursor-pointer',
                          active ? 'bg-brutal-pink text-brutal-white' : 'bg-brutal-lime text-brutal-black',
                        )}
                        aria-label={`Play ${item.title}`}
                      >
                        {active ? <Pause size={13} /> : <Play size={13} />}
                      </button>
                    </div>
                    <div className="p-2.5 flex flex-col gap-1 flex-1">
                      <div className="font-display text-xs uppercase leading-tight truncate">
                        {item.artist}
                      </div>
                      <div className="font-mono text-[10px] opacity-70 truncate">{item.title}</div>
                      <button
                        type="button"
                        onClick={() => handleDiscoverSimilar(item)}
                        className="mt-auto pt-1.5 border-t-2 border-brutal-black/15 font-mono text-[10px] font-bold uppercase text-brutal-pink hover:text-brutal-black flex items-center gap-1 cursor-pointer"
                      >
                        <Sparkles size={11} /> FIND SIMILAR
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* ==================== SECTION 3: BECAUSE YOU LIKED / SIMILAR DISCOVERY ==================== */}
        {effectiveSeed && (
          <section id="similar-discovery-section" className="flex flex-col gap-4">
            <div className="border-4 border-brutal-black bg-brutal-black text-brutal-white p-4 shadow-[6px_6px_0px_0px_#CCFF00] flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <div className="font-mono text-[11px] font-bold text-brutal-lime uppercase flex items-center gap-1.5">
                  <Sparkles size={13} />
                  {approvedItems.length > 0 && !similarSeed
                    ? 'BECAUSE YOU APPROVED'
                    : 'SIMILAR TRACKS & GENRE BRIDGES FOR'}
                </div>
                <h2 className="text-2xl sm:text-3xl leading-none mt-1">
                  {effectiveSeed.artist} — <span className="text-brutal-pink">{effectiveSeed.genre_name}</span>
                </h2>
              </div>

              {/* Linked Genre Graph Bridges */}
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-[10px] uppercase opacity-75">LINKED GENRES:</span>
                {linkedGenres.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => onOpenGraph(g.id)}
                    className="border-2 border-brutal-lime bg-brutal-black hover:bg-brutal-lime hover:text-brutal-black text-brutal-lime px-2.5 py-1 font-mono text-[11px] font-bold uppercase flex items-center gap-1 cursor-pointer transition-colors"
                  >
                    <Network size={11} /> {g.name}
                  </button>
                ))}
              </div>
            </div>

            {/* Similar Track Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              {similarTracks.map((track) => {
                const active = playingId === track.id && isPlaying;
                return (
                  <div
                    key={track.id}
                    className="border-4 border-brutal-black bg-brutal-white shadow-[5px_5px_0px_0px_#000] flex flex-col overflow-hidden"
                  >
                    <div className="px-3 py-1.5 bg-brutal-paper border-b-3 border-brutal-black flex items-center justify-between font-mono text-[10px] font-bold uppercase">
                      <span className={cn('px-1.5 py-0.5 border-2 border-brutal-black', scoreColor(track.score))}>
                        {track.score}%
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenGraph(track.genre_id)}
                        className="hover:text-brutal-pink cursor-pointer truncate"
                      >
                        {track.genre_name}
                      </button>
                    </div>

                    <div className="p-3 flex gap-3 items-center">
                      <div className="relative w-16 h-16 shrink-0 border-3 border-brutal-black bg-brutal-black overflow-hidden">
                        {track.cover_url ? (
                          <img
                            src={track.cover_url}
                            alt={track.title}
                            className="w-full h-full object-cover"
                            loading="lazy"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center text-brutal-lime">
                            <Music size={20} />
                          </div>
                        )}
                        <button
                          type="button"
                          onClick={() => togglePlayTrack(track)}
                          className={cn(
                            'absolute bottom-0.5 right-0.5 border-2 border-brutal-black p-1 cursor-pointer',
                            active ? 'bg-brutal-pink text-brutal-white' : 'bg-brutal-lime text-brutal-black',
                          )}
                          aria-label={`Play ${track.title}`}
                        >
                          {active ? <Pause size={11} /> : <Play size={11} />}
                        </button>
                      </div>

                      <div className="min-w-0 flex-1">
                        <h3 className="text-sm leading-tight truncate">{track.title}</h3>
                        <p className="font-mono text-[11px] font-bold opacity-75 truncate">
                          {track.artist}
                        </p>
                        <p className="font-mono text-[9px] uppercase opacity-60 truncate mt-1">
                          {track.reason}
                        </p>
                      </div>
                    </div>

                    <div className="mt-auto border-t-3 border-brutal-black grid grid-cols-2 divide-x-3 divide-brutal-black font-mono text-[10px] font-bold uppercase">
                      <button
                        type="button"
                        onClick={() => {
                          setPinnedHeroId(track.id);
                          window.scrollTo({ top: 0, behavior: 'smooth' });
                        }}
                        className="py-2 bg-brutal-white hover:bg-brutal-paper flex items-center justify-center gap-1 cursor-pointer"
                      >
                        SPOTLIGHT <ArrowRight size={11} />
                      </button>
                      {track.status === 'pending' ? (
                        <button
                          type="button"
                          onClick={async () => {
                            await onDecide(track, 'approve');
                            setSimilarSeed(track);
                            setBannerNotice(`APPROVED "${track.artist} — ${track.title}" · REFRESHING SIMILAR`);
                          }}
                          className="py-2 bg-brutal-lime hover:brightness-95 flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Check size={12} /> APPROVE
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => handleDiscoverSimilar(track)}
                          className="py-2 bg-brutal-pink text-brutal-white flex items-center justify-center gap-1 cursor-pointer"
                        >
                          <Sparkles size={11} /> SIMILAR
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        )}
      </div>
    </div>
  );
};
