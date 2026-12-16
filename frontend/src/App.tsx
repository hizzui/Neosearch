import { useState, useEffect, useCallback, useMemo } from 'react';
import {
  LayoutDashboard,
  Compass,
  Search,
  ListMusic,
  Network,
  Plug,
  RefreshCw,
} from 'lucide-react';
import { DigarrDashboard } from './components/DigarrDashboard';
import { DiscoverQueuePanel } from './components/DiscoverQueuePanel';
import { SearchPanel } from './components/SearchPanel';
import { PlaylistsPanel } from './components/PlaylistsPanel';
import { IngestionPanel } from './components/IngestionPanel';
import { GraphPanel } from './components/GraphPanel';
import { DashboardPanel } from './components/DashboardPanel';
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

type WorkspaceTab = 'dashboard' | 'discover' | 'search' | 'playlists' | 'graph';

export default function App() {
  const [activeTab, setActiveTab] = useState<WorkspaceTab>('dashboard');
  const [discoverGenreFilter, setDiscoverGenreFilter] = useState<string>('all');
  const [connectionsOpen, setConnectionsOpen] = useState(false);
  const [globalScanning, setGlobalScanning] = useState(false);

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

  const approvedGenreIds = useMemo(
    () => new Set(queueItems.filter((i) => i.status === 'approved').map((i) => i.genre_id)),
    [queueItems],
  );

  const handleOpenInGraph = (genreId: string) => {
    if (VALID_IDS.has(genreId)) {
      setSelectedGenreId(genreId);
    }
    setActiveTab('graph');
  };

  const handleOpenDiscover = (genreId?: string) => {
    setDiscoverGenreFilter(genreId || 'all');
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
    setGlobalScanning(true);
    try {
      const res = await discoverClient.runScan({ mode: 'graph', genre_id: genreId });
      await refreshQueue();
      return res.message;
    } finally {
      setGlobalScanning(false);
    }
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

  const navTabs: Array<{
    id: WorkspaceTab;
    label: string;
    icon: typeof LayoutDashboard;
    badge?: number;
  }> = [
    { id: 'dashboard', label: 'DASHBOARD', icon: LayoutDashboard },
    { id: 'discover', label: 'DISCOVER', icon: Compass, badge: queueCounts.pending },
    { id: 'search', label: 'SEARCH', icon: Search },
    { id: 'playlists', label: 'PLAYLISTS', icon: ListMusic, badge: queueCounts.approved || undefined },
    { id: 'graph', label: 'GRAPH', icon: Network },
  ];

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-brutal-paper selection:bg-brutal-lime selection:text-brutal-black">
      {/* Unified Digarr x Neo-Brutalist Top Navigation Bar */}
      <header className="h-14 shrink-0 bg-brutal-black text-brutal-white border-b-4 border-brutal-black px-3 sm:px-4 flex items-center justify-between gap-2 z-40">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          <button
            type="button"
            onClick={() => setActiveTab('dashboard')}
            className="flex items-center gap-1.5 cursor-pointer shrink-0"
          >
            <span className="font-display text-2xl tracking-tighter leading-none text-brutal-lime">
              NEOSEARCH
            </span>
          </button>

          <nav className="flex items-center gap-1 overflow-x-auto">
            {navTabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={cn(
                    'px-2.5 py-1.5 border-2 font-mono text-[11px] font-bold uppercase flex items-center gap-1.5 cursor-pointer transition-colors shrink-0',
                    active
                      ? 'bg-brutal-lime text-brutal-black border-brutal-lime'
                      : 'bg-brutal-black text-brutal-white border-transparent hover:border-brutal-white/60',
                  )}
                >
                  <Icon size={13} />
                  <span className="hidden md:inline">{tab.label}</span>
                  {typeof tab.badge === 'number' && (
                    <span
                      className={cn(
                        'px-1 py-0.5 text-[9px] leading-none font-bold',
                        active
                          ? 'bg-brutal-black text-brutal-lime'
                          : 'bg-brutal-pink text-brutal-white',
                      )}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setConnectionsOpen(true)}
            className={cn(
              'px-2.5 py-1.5 border-2 font-mono text-[11px] font-bold uppercase flex items-center gap-1.5 cursor-pointer transition-colors',
              integrations.mode === 'self-hosted'
                ? 'bg-brutal-orange text-brutal-white border-brutal-white'
                : 'bg-brutal-white text-brutal-black border-brutal-white hover:bg-brutal-lime',
            )}
            title="Connections, Lidarr, Last.fm, AI & Export"
          >
            <Plug size={13} />
            <span className="hidden lg:inline">
              {integrations.mode === 'self-hosted' ? 'SELF-HOSTED' : 'CONNECTIONS'}
            </span>
          </button>

          <button
            type="button"
            onClick={() => handleRunScan()}
            disabled={globalScanning}
            className="px-3 py-1.5 border-2 border-brutal-white bg-brutal-pink text-brutal-white hover:bg-brutal-orange font-mono text-[11px] font-bold uppercase flex items-center gap-1.5 cursor-pointer shadow-[2px_2px_0px_0px_#CCFF00]"
          >
            <RefreshCw size={13} className={globalScanning ? 'animate-spin' : ''} />
            <span>{globalScanning ? 'SCANNING' : 'RUN SCAN'}</span>
          </button>
        </div>
      </header>

      {/* Active Workspace */}
      <main className="flex-1 min-h-0 w-full flex overflow-hidden">
        {activeTab === 'dashboard' && (
          <DigarrDashboard
            items={queueItems}
            counts={queueCounts}
            loading={queueLoading}
            onDecide={handleDecide}
            onOpenDiscover={handleOpenDiscover}
            onOpenGraph={handleOpenInGraph}
          />
        )}

        {activeTab === 'discover' && (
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
        )}

        {activeTab === 'search' && (
          <SearchPanel
            items={queueItems}
            integrations={integrations}
            onDecide={handleDecide}
            onMoodScan={(mood) => handleSpecialScan('mood', mood)}
            onOpenGraph={handleOpenInGraph}
          />
        )}

        {activeTab === 'playlists' && (
          <PlaylistsPanel items={queueItems} onDecide={handleDecide} />
        )}

        {activeTab === 'graph' && (
          <div className="h-full w-full flex overflow-hidden">
            {/* Left Section: Data Ingestion */}
            <section className="w-[24%] min-w-[260px] h-full hidden lg:flex border-r-4 border-brutal-black overflow-hidden">
              <IngestionPanel onGenreClick={setSelectedGenreId} />
            </section>

            {/* Center Section: Graph Database (synced with Approved genres) */}
            <section className="flex-1 min-w-[440px] h-full border-r-4 border-brutal-black overflow-hidden">
              <GraphPanel
                selectedId={selectedGenreId}
                approvedGenreIds={approvedGenreIds}
                onSelect={setSelectedGenreId}
              />
            </section>

            {/* Right Section: User Interface */}
            <section className="w-[36%] min-w-[360px] h-full overflow-hidden">
              <DashboardPanel
                selectedId={selectedGenreId}
                onSelect={setSelectedGenreId}
                onOpenDiscoverQueue={handleOpenDiscover}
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
