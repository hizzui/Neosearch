import React, { useState, useEffect } from 'react';
import { motion } from 'motion/react';
import { Search, Compass, ArrowRight, Music } from 'lucide-react';
import { apiService, type Genre } from '../lib/api';
import { GENRES as DEFAULT_GENRES } from '../data/genres';
import { cn } from '../lib/utils';
import { GenreMusicPlayer } from './GenreMusicPlayer';
import { playClickSound, playTransitionSound, enableAudio } from '../lib/audioEffects';

interface DashboardPanelProps {
  selectedId?: string | null;
  onSelect?: (id: string) => void;
  onOpenDiscoverQueue?: (genreId: string) => void;
}

export const DashboardPanel: React.FC<DashboardPanelProps> = ({
  selectedId,
  onSelect,
  onOpenDiscoverQueue,
}) => {
  const [search, setSearch] = useState('');
  const [genres, setGenres] = useState<Genre[]>(DEFAULT_GENRES);
  const [prevSelectedId, setPrevSelectedId] = useState<string | null>(null);

  const handleGenreClick = (genreId: string) => {
    enableAudio();
    playClickSound();
    onSelect?.(genreId);
  };

  useEffect(() => {
    if (selectedId && selectedId !== prevSelectedId && prevSelectedId !== null) {
      enableAudio();
      playTransitionSound();
    }
    setPrevSelectedId(selectedId ?? null);
  }, [selectedId, prevSelectedId]);

  useEffect(() => {
    let active = true;
    apiService
      .getGenres()
      .then((list) => {
        if (active && list.length > 0) setGenres(list);
      })
      .catch(() => {
        if (active) setGenres(DEFAULT_GENRES);
      });
    return () => {
      active = false;
    };
  }, []);

  const filteredGenres = genres.filter((g) =>
    g.name.toLowerCase().includes(search.trim().toLowerCase()),
  );
  const selectedGenre = selectedId ? genres.find((g) => g.id === selectedId) || genres[0] : genres[0];

  const connectedGenres = (selectedGenre?.connections || [])
    .map((id) => genres.find((g) => g.id === id))
    .filter((g): g is Genre => Boolean(g));

  const handleExploreHop = () => {
    enableAudio();
    playClickSound(0.4);
    const pool = connectedGenres.length > 0 ? connectedGenres : genres;
    const next = pool[Math.floor(Math.random() * pool.length)];
    if (next) onSelect?.(next.id);
  };

  const toPct = (pop: number) => (pop <= 10 ? pop * 10 : pop);
  const alertNeighbor = connectedGenres[0];

  return (
    <div className="h-full w-full flex flex-col bg-brutal-white relative overflow-hidden">
      <div className="p-6 bg-brutal-black text-brutal-white">
        <h2 className="text-4xl leading-none">DISCOVERY DASHBOARD</h2>
        <div className="flex items-center gap-2 mt-2 font-mono text-xs opacity-70">
          <Compass size={14} />
          <span>USER INTERFACE LAYER</span>
        </div>
      </div>

      <div className="flex-1 flex flex-col p-6 gap-5 overflow-y-auto">
        {selectedGenre && (
          <motion.div
            key={selectedGenre.id}
            initial={{ opacity: 0, scale: 0.98 }}
            animate={{ opacity: 1, scale: 1 }}
            className="order-first"
          >
            <GenreMusicPlayer genreId={selectedGenre.id} genreName={selectedGenre.name} />
          </motion.div>
        )}

        {/* Search Bar */}
        <div className="relative">
          <input
            type="text"
            placeholder="SEARCH GENRES..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full brutal-border p-3.5 pr-12 font-display text-lg uppercase focus:outline-none focus:bg-brutal-lime transition-colors placeholder:text-brutal-black/30"
          />
          <Search className="absolute right-4 top-1/2 -translate-y-1/2 pointer-events-none" />
        </div>

        {/* Explore Hop + Queue Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={handleExploreHop}
            className="brutal-btn bg-brutal-lime text-brutal-black text-base py-3 flex items-center justify-center gap-2 cursor-pointer"
          >
            HOP GENRE <ArrowRight size={18} />
          </button>
          {onOpenDiscoverQueue && selectedGenre && (
            <button
              type="button"
              onClick={() => onOpenDiscoverQueue(selectedGenre.id)}
              className="brutal-btn bg-brutal-pink text-brutal-white text-base py-3 flex items-center justify-center gap-2 cursor-pointer"
            >
              TRIAGE QUEUE <Compass size={18} />
            </button>
          )}
        </div>

        {/* Genre Cards Grid */}
        <div className="grid grid-cols-2 gap-4">
          {filteredGenres.slice(0, 8).map((genre) => {
            const pct = toPct(genre.popularity);
            const active = selectedGenre?.id === genre.id;
            return (
              <motion.div
                key={genre.id}
                whileHover={{ scale: 1.02 }}
                onClick={() => handleGenreClick(genre.id)}
                className={cn(
                  'brutal-card p-4 flex flex-col gap-2 cursor-pointer group transition-colors',
                  active ? 'bg-brutal-lime' : 'bg-brutal-white',
                )}
              >
                <div className="flex justify-between items-start">
                  <Music size={16} className={cn(active ? 'text-brutal-black' : 'text-brutal-pink')} />
                  <span className="font-mono text-[10px] opacity-60">#{genre.id}</span>
                </div>
                <h3 className="text-base leading-tight group-hover:text-brutal-pink transition-colors">
                  {genre.name}
                </h3>
                <div className="mt-auto pt-2 border-t-2 border-brutal-black/15 flex justify-between items-center">
                  <div className="flex gap-1">
                    {Array.from({ length: 3 }).map((_, i) => (
                      <div
                        key={i}
                        className={`h-2.5 w-2.5 border-2 border-brutal-black ${
                          pct >= (i + 1) * 30 ? 'bg-brutal-orange' : 'bg-brutal-gray'
                        }`}
                      />
                    ))}
                  </div>
                  <span className="font-mono text-[10px] font-bold">POP: {pct}%</span>
                </div>
              </motion.div>
            );
          })}
        </div>

        {/* Dynamic Connection Alert */}
        {selectedGenre && alertNeighbor && (
          <div
            onClick={() => handleGenreClick(alertNeighbor.id)}
            className="mt-auto brutal-border bg-brutal-orange p-4 text-brutal-white font-bold flex items-center gap-3 cursor-pointer hover:brightness-95 transition-all"
          >
            <div className="h-5 w-5 bg-brutal-white shrink-0" />
            <div className="flex flex-col min-w-0">
              <span className="text-[10px] font-mono uppercase tracking-widest opacity-85">
                Direct Graph Link ({connectedGenres.length} total)
              </span>
              <span className="text-sm uppercase truncate">
                {selectedGenre.name} ↔ {alertNeighbor.name}
              </span>
            </div>
          </div>
        )}
      </div>

      <div className="p-4 border-t-4 border-brutal-black bg-brutal-black text-brutal-white font-mono text-[10px] font-bold flex justify-between">
        <span>GENRES: {genres.length}</span>
        <span>FEED: DEEZER_30S_PREVIEW</span>
      </div>
    </div>
  );
};
