import { useState, useEffect, useCallback } from 'react';
import { Compass, Network, Plug } from 'lucide-react';
import { IngestionPanel } from './components/IngestionPanel';
import { GraphPanel } from './components/GraphPanel';
import { DashboardPanel } from './components/DashboardPanel';
import { DiscoverQueuePanel } from './components/DiscoverQueuePanel';
import { ConnectionsModal } from './components/ConnectionsModal';
import { GENRES } from './data/genres';
import {
  discoverClient,
  type BlockedArtist,
  type DiscoverAction,
  type IntegrationsStatus,
  type QueueCounts,
  type RecommendationItem,
} from './lib/discoverStore';
import { cn } from './lib/utils';

const VALID_IDS = new Set(GENRES.map((g) => g.id));

type WorkspaceTab = 'discover' | 'graph';

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('discover');
  const [discoverGenreFilter, setDiscoverGenreFilter] = useState<string>('all');
  const [connectionsOpen, setConnectionsOpen] = useState(false);

  const [selectedGenreId, setSelectedGenreId] = useState<string>(() => {
    try {
      const saved = localStorage.getItem('selectedGenreId');
      if (saved && VALID_IDS.has(saved)) return saved;
    } catch {
      // ignore storage errors
    }
    return '0';
  });

  const [queueItems, setQueueItems] = useState<RecommendationItem[]>([]);
  const [queueCounts, setQueueCounts] = useState<QueueCounts>({
    pending: 0,
    approved: 0,
    rejected: 0,
    blocked: 0,
    total: 0,
  });
  const [blockedArtists, setBlockedArtists] = useState<BlockedArtist[]>([]);
  const [queueLoading, setQueueLoading] = useState(true);
  const [integrations, setIntegrations] = useState<IntegrationsStatus>({
    mode: 'static-pages',
    api_url: '',
    lastfm: { configured: false, user: '' },
    lidarr: { configured: false, url: '' },
    ai: { configured: false, model: '', base_url: '' },
  });

  const refreshQueue = useCallback(async (forceRecheckBackend = false) => {
    try {
      const status = await discoverClient.detectBackend(forceRecheckBackend);
      setIntegrations(status);
      const data = await discoverClient.getQueue();
      setQueueItems(data.items);
      setQueueCounts(data.counts);
      setBlockedArtists(data.blocked_artists);
    } finally {
      setQueueLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshQueue();
  }, [refreshQueue]);

  useEffect(() => {
    try {
      localStorage.setItem('selectedGenreId', selectedGenreId);
    } catch {
      // ignore storage errors
    }
  }, [selectedGenreId]);

  const handleOpenInGraph = (genreId: string) => {
    if (VALID_IDS.has(genreId)) {
      setSelectedGenreId(genreId);
    }
    setActiveTab('graph');
  };

  const handleOpenGenreInQueue = (genreId: string) => {
    setDiscoverGenreFilter(genreId);
    setActiveTab('discover');
  };

  const handleDecide = async (item: RecommendationItem, action: DiscoverAction, reason = '') => {
    await discoverClient.decide(item, action, reason);
    await refreshQueue();
  };

  const handleBulkDecide = async (
    action: 'approve_above' | 'reject_below',
    threshold: number,
  ): Promise<number> => {
    const affected = await discoverClient.bulkDecide(queueItems, action, threshold);
    await refreshQueue();
    return affected;
  };

  const handleUnblockArtist = async (artistName: string) => {
    await discoverClient.unblockArtist(artistName);
    await refreshQueue();
  };

  const handleRunScan = async (genreId?: string): Promise<string> => {
    const res = await discoverClient.runScan({ mode: 'graph', genre_id: genreId });
    await refreshQueue();
    return res.message;
  };

  const handleSpecialScan = async (mode: 'lastfm' | 'mood', mood?: string): Promise<void> => {
    await discoverClient.runScan({ mode, mood });
    await refreshQueue();
  };

  const handleSendToLidarr = async (item: RecommendationItem): Promise<string> => {
    const res = await discoverClient.sendToLidarr(item.id);
    await refreshQueue();
    return res.message;
  };

  const handleResetLocal = async () => {
    discoverClient.resetLocalQueue();
    await refreshQueue();
  };

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-brutal-paper selection:bg-brutal-lime selection:text-brutal-black">
      {/* Top Neo-Brutalist Navigation Bar */}
      <header className="h-14 shrink-0 bg-brutal-black text-brutal-white border-b-4 border-brutal-black px-4 flex items-center justify-between gap-3 z-40">
        <div className="flex items-center gap-3">
          <div className="flex items-center gap-2">
            <span className="font-display text-2xl tracking-tighter leading-none text-brutal-lime">
              NEOSEARCH
            </span>
            <span className="border-2 border-brutal-white px-1.5 py-0.5 font-mono text-[10px] font-bold hidden sm:inline">
              v2.0
            </span>
          </div>

          <nav className="flex items-center gap-1.5 ml-2">
            <button
              type="button"
              onClick={() => setActiveTab('discover')}
              className={cn(
                'px-3 py-1.5 border-2 font-mono text-xs font-bold uppercase flex items-center gap-2 cursor-pointer transition-colors',
                activeTab === 'discover'
                  ? 'bg-brutal-lime text-brutal-black border-brutal-lime'
                  : 'bg-brutal-black text-brutal-white border-brutal-white/50 hover:border-brutal-lime',
              )}
            >
              <Compass size={14} />
              <span>DISCOVER QUEUE</span>
              <span
                className={cn(
                  'px-1.5 py-0.5 text-[10px] leading-none font-bold',
                  activeTab === 'discover'
                    ? 'bg-brutal-black text-brutal-lime'
                    : 'bg-brutal-pink text-brutal-white',
                )}
              >
                {queueCounts.pending}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('graph')}
              className={cn(
                'px-3 py-1.5 border-2 font-mono text-xs font-bold uppercase flex items-center gap-2 cursor-pointer transition-colors',
                activeTab === 'graph'
                  ? 'bg-brutal-pink text-brutal-white border-brutal-pink'
                  : 'bg-brutal-black text-brutal-white border-brutal-white/50 hover:border-brutal-pink',
              )}
            >
              <Network size={14} />
              <span>GRAPH STUDIO</span>
            </button>
          </nav>
        </div>

        <div className="flex items-center gap-2">
          <div className="hidden md:flex items-center gap-2 font-mono text-[11px] font-bold border-2 border-brutal-white/40 px-2.5 py-1">
            <span className="text-brutal-lime">APPROVED: {queueCounts.approved}</span>
            <span className="opacity-40">|</span>
            <span className="text-brutal-orange">BLOCKED: {queueCounts.blocked}</span>
          </div>

          <button
            type="button"
            onClick={() => setConnectionsOpen(true)}
            className={cn(
              'px-3 py-1.5 border-2 font-mono text-[11px] font-bold uppercase flex items-center gap-1.5 cursor-pointer transition-colors',
              integrations.mode === 'self-hosted'
                ? 'bg-brutal-pink text-brutal-white border-brutal-white'
                : 'bg-brutal-white text-brutal-black border-brutal-lime hover:bg-brutal-lime',
            )}
          >
            <Plug size={13} />
            <span className="hidden sm:inline">
              {integrations.mode === 'self-hosted' ? 'SELF-HOSTED API' : 'CONNECTIONS / EXPORT'}
            </span>
          </button>
        </div>
      </header>

      {/* Active Workspace */}
      <main className="flex-1 min-h-0 w-full flex overflow-hidden">
        {activeTab === 'discover' ? (
          <DiscoverQueuePanel
            items={queueItems}
            counts={queueCounts}
            blockedArtists={blockedArtists}
            integrations={integrations}
            loading={queueLoading}
            initialGenreFilter={discoverGenreFilter}
            onDecide={handleDecide}
            onBulkDecide={handleBulkDecide}
            onUnblockArtist={handleUnblockArtist}
            onRunScan={handleRunScan}
            onSendToLidarr={handleSendToLidarr}
            onResetLocal={handleResetLocal}
            onOpenInGraph={handleOpenInGraph}
          />
        ) : (
          <div className="h-full w-full flex overflow-hidden">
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
              <DashboardPanel
                selectedId={selectedGenreId}
                onSelect={setSelectedGenreId}
                onOpenDiscoverQueue={handleOpenGenreInQueue}
              />
            </section>
          </div>
        )}
      </main>

      {/* Hybrid Connections & Export Modal */}
      <ConnectionsModal
        open={connectionsOpen}
        onClose={() => setConnectionsOpen(false)}
        status={integrations}
        items={queueItems}
        onRefreshBackend={() => refreshQueue(true)}
        onRunSpecialScan={handleSpecialScan}
      />
    </div>
  );
}
