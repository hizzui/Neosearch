import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Search,
  Play,
  Pause,
  Check,
  X,
  Sparkles,
  Network,
  Music,
  Wand2,
} from 'lucide-react';
import { GENRES } from '../data/genres';
import {
  type DiscoverAction,
  type IntegrationsStatus,
  type RecommendationItem,
  findSimilarItems,
} from '../lib/discoverStore';
import { cn } from '../lib/utils';
import { enableAudio } from '../lib/audioEffects';

interface SearchPanelProps {
  items: RecommendationItem[];
  integrations: IntegrationsStatus;
  onDecide: (item: RecommendationItem, action: DiscoverAction, reason?: string) => Promise<void>;
  onMoodScan: (mood: string) => Promise<void>;
  onOpenGraph: (genreId: string) => void;
}

const MOOD_PRESETS = [
  'Synthwave',
  'Darkwave',
  'Cyberpunk',
  'Industrial',
  'Shoegaze',
  'Chillwave',
  'Techno',
  'Ambient',
];

export const SearchPanel: React.FC<SearchPanelProps> = ({
  items,
  integrations,
  onDecide,
  onMoodScan,
  onOpenGraph,
}) => {
  const [query, setQuery] = useState('');
  const [selectedSimilarSeed, setSelectedSimilarSeed] = useState<RecommendationItem | null>(null);
  const [scanningMood, setScanningMood] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playingId, setPlayingId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);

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
    if (playingId === item.id) {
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
    setPlayingId(item.id);
    audio.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
  };

  const results = useMemo(() => {
    const q = query.trim().toLowerCase();
    const base = items.filter((i) => i.status !== 'blocked');
    if (!q) return base.slice(0, 24);
    return base.filter((i) => {
      const text = `${i.title} ${i.artist} ${i.album} ${i.genre_name} ${i.reason}`.toLowerCase();
      return text.includes(q);
    });
  }, [items, query]);

  const matchingGenres = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return GENRES.slice(0, 8);
    return GENRES.filter((g) => g.name.toLowerCase().includes(q));
  }, [query]);

  const similarBundle = useMemo(() => {
    if (!selectedSimilarSeed) return null;
    return findSimilarItems(selectedSimilarSeed, items, 6);
  }, [selectedSimilarSeed, items]);

  const handleLiveMoodDig = async () => {
    if (!query.trim()) return;
    setScanningMood(true);
    setNotice(null);
    try {
      await onMoodScan(query.trim());
      setNotice(`LIVE MOOD SCAN COMPLETE FOR "${query.trim().toUpperCase()}"`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : 'Mood scan failed');
    } finally {
      setScanningMood(false);
    }
  };

  return (
    <div className="h-full w-full overflow-y-auto bg-brutal-paper">
      <audio
        ref={audioRef}
        onEnded={() => {
          setIsPlaying(false);
          setPlayingId(null);
        }}
      />

      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 flex flex-col gap-6 pb-14">
        {/* Header */}
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h1 className="text-4xl leading-none">SEARCH &amp; SIMILAR FINDER</h1>
            <p className="font-mono text-xs font-bold uppercase opacity-70 mt-1">
              SEARCH ANY TRACK, ARTIST, OR GENRE — THEN DIG SIMILAR TRACKS ACROSS THE GRAPH
            </p>
          </div>
          <span className="border-3 border-brutal-black bg-brutal-white px-3 py-1 font-mono text-xs font-bold uppercase">
            INDEXED: {items.length} TRACKS · {GENRES.length} GENRES
          </span>
        </div>

        {/* Search Input Box */}
        <div className="border-4 border-brutal-black bg-brutal-white p-4 shadow-[6px_6px_0px_0px_#000] flex flex-col gap-3">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <input
                type="text"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="TYPE ARTIST, TRACK, GENRE, OR VIBE (E.G. KAVINSKY, DARKWAVE, MR.KITTY)..."
                className="w-full brutal-border bg-brutal-paper px-4 py-3 pr-11 font-display text-base uppercase focus:outline-none focus:bg-brutal-lime placeholder:text-brutal-black/35"
              />
              <Search size={18} className="absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            </div>

            {integrations.mode === 'self-hosted' && (
              <button
                type="button"
                disabled={!query.trim() || scanningMood}
                onClick={handleLiveMoodDig}
                className="brutal-btn bg-brutal-pink text-brutal-white text-xs px-5 py-3 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Wand2 size={15} />
                {scanningMood ? 'DIGGING...' : integrations.ai.configured ? 'AI MOOD DIG' : 'DEEZER LIVE DIG'}
              </button>
            )}
          </div>

          {/* Quick Genre / Vibe Chips */}
          <div className="flex items-center gap-1.5 flex-wrap">
            <span className="font-mono text-[10px] font-bold uppercase opacity-65 mr-1">QUICK DIG:</span>
            {MOOD_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setQuery(preset)}
                className={cn(
                  'border-2 border-brutal-black px-2.5 py-1 font-mono text-[11px] font-bold uppercase cursor-pointer',
                  query.toLowerCase() === preset.toLowerCase()
                    ? 'bg-brutal-lime text-brutal-black'
                    : 'bg-brutal-paper hover:bg-brutal-white',
                )}
              >
                {preset}
              </button>
            ))}
            {query && (
              <button
                type="button"
                onClick={() => setQuery('')}
                className="border-2 border-brutal-black bg-brutal-black text-brutal-white px-2.5 py-1 font-mono text-[11px] font-bold uppercase cursor-pointer"
              >
                CLEAR
              </button>
            )}
          </div>
        </div>

        {notice && (
          <div className="border-4 border-brutal-black bg-brutal-lime px-4 py-2 font-mono text-xs font-bold uppercase">
            &gt; {notice}
          </div>
        )}

        {/* Inline Similar Explorer Drawer when user clicks "SIMILAR" on any search result */}
        {selectedSimilarSeed && similarBundle && (
          <div className="border-4 border-brutal-black bg-brutal-black text-brutal-white p-4 shadow-[6px_6px_0px_0px_#FF00FF] flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <div className="font-mono text-[10px] text-brutal-lime font-bold uppercase flex items-center gap-1">
                  <Sparkles size={12} /> SIMILAR TO YOUR PICK
                </div>
                <h2 className="text-xl leading-none mt-0.5">
                  {selectedSimilarSeed.artist} — {selectedSimilarSeed.title}
                </h2>
              </div>
              <div className="flex items-center gap-2 flex-wrap">
                {similarBundle.linkedGenres.map((g) => (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => onOpenGraph(g.id)}
                    className="border-2 border-brutal-lime px-2 py-0.5 font-mono text-[10px] font-bold uppercase text-brutal-lime hover:bg-brutal-lime hover:text-brutal-black cursor-pointer"
                  >
                    ↔ {g.name}
                  </button>
                ))}
                <button
                  type="button"
                  onClick={() => setSelectedSimilarSeed(null)}
                  className="border-2 border-brutal-white px-2 py-0.5 font-mono text-[10px] cursor-pointer hover:bg-brutal-pink"
                >
                  CLOSE
                </button>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {similarBundle.similar.map((sim) => {
                const active = playingId === sim.id && isPlaying;
                return (
                  <div
                    key={sim.id}
                    className="border-3 border-brutal-white bg-brutal-white text-brutal-black p-2.5 flex items-center gap-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => togglePlay(sim)}
                      className={cn(
                        'w-9 h-9 shrink-0 border-2 border-brutal-black flex items-center justify-center cursor-pointer',
                        active ? 'bg-brutal-pink text-brutal-white' : 'bg-brutal-lime text-brutal-black',
                      )}
                    >
                      {active ? <Pause size={14} /> : <Play size={14} />}
                    </button>
                    <div className="min-w-0 flex-1">
                      <div className="font-display text-xs uppercase truncate">{sim.title}</div>
                      <div className="font-mono text-[10px] opacity-75 truncate">
                        {sim.artist} · {sim.genre_name}
                      </div>
                    </div>
                    {sim.status === 'pending' && (
                      <button
                        type="button"
                        onClick={() => onDecide(sim, 'approve')}
                        className="border-2 border-brutal-black bg-brutal-lime px-2 py-1 font-mono text-[10px] font-bold uppercase cursor-pointer"
                      >
                        + OK
                      </button>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Matching Genres Strip */}
        {matchingGenres.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-mono text-xs font-bold uppercase">MATCHING GENRES:</span>
            {matchingGenres.map((g) => (
              <button
                key={g.id}
                type="button"
                onClick={() => onOpenGraph(g.id)}
                className="border-3 border-brutal-black bg-brutal-white hover:bg-brutal-lime px-3 py-1 font-mono text-xs font-bold uppercase flex items-center gap-1.5 shadow-[3px_3px_0px_0px_#000] cursor-pointer"
              >
                <Network size={12} /> {g.name}
              </button>
            ))}
          </div>
        )}

        {/* Results Grid */}
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {results.slice(0, 36).map((item) => {
            const active = playingId === item.id && isPlaying;
            return (
              <div
                key={item.id}
                className="border-4 border-brutal-black bg-brutal-white shadow-[5px_5px_0px_0px_#000] p-3.5 flex flex-col gap-3"
              >
                <div className="flex gap-3">
                  <div className="relative w-18 h-18 shrink-0 border-3 border-brutal-black bg-brutal-black overflow-hidden">
                    {item.cover_url ? (
                      <img
                        src={item.cover_url}
                        alt={item.title}
                        className="w-full h-full object-cover"
                        loading="lazy"
                      />
                    ) : (
                      <div className="w-full h-full flex items-center justify-center text-brutal-lime">
                        <Music size={24} />
                      </div>
                    )}
                    <button
                      type="button"
                      onClick={() => togglePlay(item)}
                      className={cn(
                        'absolute bottom-1 right-1 border-2 border-brutal-black p-1 cursor-pointer',
                        active ? 'bg-brutal-pink text-brutal-white' : 'bg-brutal-lime text-brutal-black',
                      )}
                    >
                      {active ? <Pause size={12} /> : <Play size={12} />}
                    </button>
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="border-2 border-brutal-black bg-brutal-lime px-1.5 py-0.5 font-mono text-[10px] font-bold">
                        {item.score}%
                      </span>
                      <button
                        type="button"
                        onClick={() => onOpenGraph(item.genre_id)}
                        className="font-mono text-[10px] font-bold uppercase hover:text-brutal-pink truncate cursor-pointer"
                      >
                        {item.genre_name}
                      </button>
                    </div>
                    <h3 className="text-base leading-tight truncate mt-1">{item.title}</h3>
                    <p className="font-mono text-xs font-bold opacity-75 truncate">{item.artist}</p>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 pt-2 border-t-3 border-brutal-black/15 font-mono text-[10px] font-bold uppercase">
                  <button
                    type="button"
                    onClick={() => setSelectedSimilarSeed(item)}
                    className="flex-1 border-2 border-brutal-black bg-brutal-paper hover:bg-brutal-pink hover:text-brutal-white py-1.5 flex items-center justify-center gap-1 cursor-pointer"
                  >
                    <Sparkles size={12} /> SIMILAR
                  </button>
                  {item.status === 'approved' ? (
                    <span className="border-2 border-brutal-black bg-brutal-lime px-2.5 py-1.5">
                      APPROVED
                    </span>
                  ) : (
                    <>
                      <button
                        type="button"
                        onClick={() => onDecide(item, 'approve')}
                        className="border-2 border-brutal-black bg-brutal-lime px-2.5 py-1.5 cursor-pointer flex items-center gap-1"
                      >
                        <Check size={12} /> APPROVE
                      </button>
                      <button
                        type="button"
                        onClick={() => onDecide(item, 'reject', 'SEARCH REJECT')}
                        className="border-2 border-brutal-black bg-brutal-white hover:bg-brutal-pink hover:text-brutal-white px-2 py-1.5 cursor-pointer"
                        aria-label={`Reject ${item.title}`}
                      >
                        <X size={12} />
                      </button>
                    </>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
