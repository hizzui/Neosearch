import React, { useEffect, useState } from 'react';
import { motion, AnimatePresence } from 'motion/react';
import { Database, Zap } from 'lucide-react';
import { GENRES } from '../data/genres';

interface IngestionPanelProps {
  onGenreClick?: (id: string) => void;
}

interface Packet {
  uid: number;
  genreId: string;
  name: string;
  y: number;
}

export const IngestionPanel: React.FC<IngestionPanelProps> = ({ onGenreClick }) => {
  const [streams, setStreams] = useState<Packet[]>([]);
  const [glitchKey, setGlitchKey] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => {
      const picked = GENRES[Math.floor(Math.random() * GENRES.length)];
      const newStream: Packet = {
        uid: Date.now() + Math.random(),
        genreId: picked.id,
        name: picked.name.toUpperCase(),
        y: Math.random() * 78 + 10,
      };
      setStreams((prev) => [...prev.slice(-18), newStream]);

      if (Math.random() < 0.2) {
        setGlitchKey((k) => k + 1);
      }
    }, 450);
    return () => clearInterval(interval);
  }, []);

  return (
    <div className="h-full w-full flex flex-col bg-brutal-paper relative overflow-hidden">
      <div className="p-6 bg-brutal-black text-brutal-white">
        <h2 className="text-4xl leading-none">NEOSEARCH</h2>
        <div className="flex items-center gap-2 mt-2 font-mono text-xs opacity-70">
          <Database size={14} />
          <span>STREAMING FROM DEEZER API</span>
        </div>
      </div>

      <div className="flex-1 relative">
        <AnimatePresence>
          {streams.map((stream, idx) => (
            <motion.button
              type="button"
              key={stream.uid}
              onClick={() => onGenreClick?.(stream.genreId)}
              initial={{ x: -120, opacity: 0 }}
              animate={{
                x: '120%',
                opacity: [0, 1, 1, 0],
                skewX: idx % 5 === 0 ? [0, -2, 2, -1, 0] : 0,
                scaleY: idx % 7 === 0 ? [1, 0.98, 1.02, 1] : 1,
              }}
              exit={{ opacity: 0 }}
              transition={{
                duration: 2.2,
                ease: 'linear',
                skewX: { duration: 0.1 },
                scaleY: { duration: 0.1 },
              }}
              className="absolute whitespace-nowrap font-mono font-bold text-sm tracking-tighter cursor-pointer bg-transparent border-0 p-0"
              style={{ top: `${stream.y}%` }}
            >
              <div className="flex items-center gap-2">
                <span className="bg-brutal-black text-brutal-white hover:bg-brutal-pink px-1.5 py-0.5 transition-colors">
                  {stream.name}
                </span>
                <div className="h-[1px] w-16 bg-brutal-black opacity-20" />
                <Zap size={10} className="text-brutal-orange" />
              </div>
            </motion.button>
          ))}
        </AnimatePresence>

        {glitchKey % 3 === 0 && (
          <motion.div
            key={`glitch-${glitchKey}`}
            initial={{ opacity: 1 }}
            animate={{ opacity: [1, 0.3, 1, 0] }}
            transition={{ duration: 0.15 }}
            className="absolute inset-0 pointer-events-none"
            style={{
              background:
                'linear-gradient(125deg, rgba(255,0,255,0.1) 0%, transparent 50%, rgba(204,255,0,0.12) 100%)',
              mixBlendMode: 'screen',
            }}
          />
        )}

        <div className="absolute left-4 top-1/2 -translate-y-1/2 flex flex-col gap-4 z-10 pointer-events-none">
          <motion.div
            animate={{ rotate: glitchKey % 2 === 0 ? [0, -2, 2, -1, 0] : 0 }}
            className="brutal-border bg-brutal-black text-brutal-white p-2 text-xs font-bold rotate-[-5deg]"
          >
            DEEZER_FEED
          </motion.div>
          <div className="brutal-border bg-brutal-white text-brutal-black p-2 text-xs font-bold rotate-[3deg]">
            GENRE_GRAPH_DB
          </div>
        </div>
      </div>

      <div className="p-4 border-t-4 border-brutal-black bg-brutal-lime font-mono text-[10px] font-bold">
        STATUS: INGESTING_DEEZER_PACKETS... [OK]
      </div>
    </div>
  );
};
