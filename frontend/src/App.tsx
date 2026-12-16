import { useState, useEffect } from 'react';
import { IngestionPanel } from './components/IngestionPanel';
import { GraphPanel } from './components/GraphPanel';
import { DashboardPanel } from './components/DashboardPanel';
import { GENRES } from './data/genres';

const VALID_IDS = new Set(GENRES.map((g) => g.id));

export default function App() {
  const [selectedGenreId, setSelectedGenreId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('selectedGenreId');
      if (saved && VALID_IDS.has(saved)) return saved;
    } catch {
      // ignore storage errors
    }
    return '0';
  });

  useEffect(() => {
    try {
      localStorage.setItem('selectedGenreId', selectedGenreId);
    } catch {
      // ignore storage errors
    }
  }, [selectedGenreId]);

  return (
    <div className="h-screen w-screen flex overflow-hidden bg-brutal-paper selection:bg-brutal-lime selection:text-brutal-black">
      {/* Left Section: Data Ingestion */}
      <section className="w-[26%] min-w-[290px] h-full hidden lg:flex border-r-4 border-brutal-black overflow-hidden">
        <IngestionPanel onGenreClick={setSelectedGenreId} />
      </section>

      {/* Center Section: Graph Database */}
      <section className="flex-1 min-w-[440px] h-full border-r-4 border-brutal-black overflow-hidden">
        <GraphPanel selectedId={selectedGenreId} onSelect={setSelectedGenreId} />
      </section>

      {/* Right Section: User Interface */}
      <section className="w-[36%] min-w-[380px] h-full overflow-hidden">
        <DashboardPanel selectedId={selectedGenreId} onSelect={setSelectedGenreId} />
      </section>

      {/* Global Overlay */}
      <div className="fixed top-4 right-4 z-50 pointer-events-none">
        <div className="brutal-border bg-brutal-white px-2 py-1 text-[10px] font-mono font-bold brutal-shadow-sm">
          v1.1_DEEZER_EDITION
        </div>
      </div>
    </div>
  );
}
