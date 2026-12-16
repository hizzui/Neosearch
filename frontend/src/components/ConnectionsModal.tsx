import React, { useState } from 'react';
import {
  X,
  Server,
  Radio,
  Sparkles,
  Download,
  RefreshCw,
  CheckCircle2,
  AlertTriangle,
  HardDrive,
} from 'lucide-react';
import {
  type IntegrationsStatus,
  type RecommendationItem,
  buildM3UContent,
  buildXSPFContent,
  getSavedCustomApiUrl,
  saveCustomApiUrl,
  triggerDownload,
} from '../lib/discoverStore';

interface ConnectionsModalProps {
  open: boolean;
  onClose: () => void;
  status: IntegrationsStatus;
  items: RecommendationItem[];
  onRefreshBackend: () => Promise<void>;
  onRunSpecialScan: (mode: 'lastfm' | 'mood', mood?: string) => Promise<void>;
}

export const ConnectionsModal: React.FC<ConnectionsModalProps> = ({
  open,
  onClose,
  status,
  items,
  onRefreshBackend,
  onRunSpecialScan,
}) => {
  const [apiInput, setApiInput] = useState<string>(() => getSavedCustomApiUrl() || status.api_url || '');
  const [moodPrompt, setMoodPrompt] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);

  if (!open) return null;

  const approvedItems = items.filter((i) => i.status === 'approved');
  const pendingItems = items.filter((i) => i.status === 'pending');

  const handleSaveApi = async () => {
    setBusy('connect');
    setFeedback(null);
    saveCustomApiUrl(apiInput);
    await onRefreshBackend();
    setBusy(null);
    setFeedback(
      apiInput.trim()
        ? 'API ENDPOINT UPDATED — RECHECKED CONNECTION'
        : 'CLEARED CUSTOM URL — USING AUTO-DETECT / STATIC PAGES',
    );
  };

  const handleSpecialScan = async (mode: 'lastfm' | 'mood') => {
    setBusy(mode);
    setFeedback(null);
    try {
      await onRunSpecialScan(mode, moodPrompt);
      setFeedback(mode === 'lastfm' ? 'LAST.FM SIMILAR ARTISTS QUEUED' : 'MOOD SCAN QUEUED');
      if (mode === 'mood') setMoodPrompt('');
    } catch (err) {
      setFeedback(err instanceof Error ? err.message : 'Scan failed');
    } finally {
      setBusy(null);
    }
  };

  const handleExport = (targetStatus: 'approved' | 'pending', format: 'm3u' | 'xspf') => {
    const list = targetStatus === 'approved' ? approvedItems : pendingItems;
    if (list.length === 0) {
      setFeedback(`NO ${targetStatus.toUpperCase()} TRACKS TO EXPORT`);
      return;
    }
    const title = targetStatus === 'approved' ? 'Neosearch Approved' : 'Neosearch Audition Queue';
    if (format === 'm3u') {
      triggerDownload(
        `neosearch-${targetStatus}.m3u`,
        buildM3UContent(list, title),
        'audio/x-mpegurl;charset=utf-8',
      );
    } else {
      triggerDownload(
        `neosearch-${targetStatus}.xspf`,
        buildXSPFContent(list, title),
        'application/xspf+xml;charset=utf-8',
      );
    }
    setFeedback(`EXPORTED ${list.length} TRACKS AS .${format.toUpperCase()}`);
  };

  const isSelfHosted = status.mode === 'self-hosted';

  return (
    <div
      className="fixed inset-0 z-50 bg-brutal-black/70 flex items-center justify-center p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90vh] overflow-y-auto brutal-border bg-brutal-white brutal-shadow flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="p-5 bg-brutal-black text-brutal-white flex items-center justify-between border-b-4 border-brutal-black">
          <div>
            <h2 className="text-2xl leading-none">HYBRID CONNECTIONS & EXPORT</h2>
            <p className="font-mono text-[11px] opacity-75 mt-1">
              STATIC GITHUB PAGES OR SELF-HOSTED DOCKER / FASTAPI
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="border-4 border-brutal-white bg-brutal-pink text-brutal-white p-1.5 cursor-pointer hover:bg-brutal-orange"
            aria-label="Close connections modal"
          >
            <X size={20} />
          </button>
        </div>

        <div className="p-5 flex flex-col gap-5 bg-brutal-paper">
          {/* Runtime Mode Card */}
          <div className="brutal-border bg-brutal-white p-4 brutal-shadow-sm flex flex-col gap-3">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div className="flex items-center gap-2">
                <Server size={18} />
                <span className="font-display text-lg uppercase">BACKEND ENDPOINT</span>
              </div>
              <span
                className={`border-2 border-brutal-black px-2 py-0.5 font-mono text-[11px] font-bold uppercase ${
                  isSelfHosted ? 'bg-brutal-lime text-brutal-black' : 'bg-brutal-orange text-brutal-white'
                }`}
              >
                {isSelfHosted ? 'CONNECTED: SELF-HOSTED API' : 'MODE: GITHUB PAGES STATIC'}
              </span>
            </div>

            <div className="flex gap-2 flex-col sm:flex-row">
              <input
                type="text"
                value={apiInput}
                onChange={(e) => setApiInput(e.target.value)}
                placeholder="http://localhost:8000 (leave empty for static mode)"
                className="flex-1 brutal-border bg-brutal-white px-3 py-2 font-mono text-xs focus:outline-none focus:bg-brutal-lime"
              />
              <button
                type="button"
                onClick={handleSaveApi}
                disabled={busy === 'connect'}
                className="brutal-btn bg-brutal-lime text-brutal-black text-xs px-4 py-2 flex items-center justify-center gap-2 cursor-pointer"
              >
                <RefreshCw size={14} className={busy === 'connect' ? 'animate-spin' : ''} />
                TEST & SAVE
              </button>
            </div>
            <p className="font-mono text-[11px] opacity-75">
              On GitHub Pages, queue decisions persist locally in your browser. Run{' '}
              <code className="bg-brutal-black text-brutal-lime px-1.5 py-0.5">docker compose up -d</code>{' '}
              to unlock SQLite persistence, Last.fm, Lidarr, and AI mood scans.
            </p>
          </div>

          {/* Integrations Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            {/* Last.fm */}
            <div className="brutal-border bg-brutal-white p-3.5 brutal-shadow-sm flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="font-display text-sm uppercase flex items-center gap-1.5">
                  <Radio size={15} /> LAST.FM
                </span>
                {status.lastfm.configured ? (
                  <CheckCircle2 size={16} className="text-brutal-black fill-brutal-lime" />
                ) : (
                  <AlertTriangle size={16} className="text-brutal-orange" />
                )}
              </div>
              <p className="font-mono text-[10px] opacity-75 leading-snug">
                {status.lastfm.configured
                  ? `USER: ${status.lastfm.user}`
                  : 'Set LASTFM_API_KEY + LASTFM_USER in .env'}
              </p>
              <button
                type="button"
                disabled={!isSelfHosted || !status.lastfm.configured || busy === 'lastfm'}
                onClick={() => handleSpecialScan('lastfm')}
                className="mt-auto border-2 border-brutal-black bg-brutal-lime disabled:bg-brutal-gray disabled:opacity-50 px-2.5 py-1.5 font-mono text-[10px] font-bold uppercase cursor-pointer disabled:cursor-not-allowed"
              >
                {busy === 'lastfm' ? 'SCANNING...' : 'SCAN SIMILAR ARTISTS'}
              </button>
            </div>

            {/* Lidarr */}
            <div className="brutal-border bg-brutal-white p-3.5 brutal-shadow-sm flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="font-display text-sm uppercase flex items-center gap-1.5">
                  <HardDrive size={15} /> LIDARR
                </span>
                {status.lidarr.configured ? (
                  <CheckCircle2 size={16} className="text-brutal-black fill-brutal-lime" />
                ) : (
                  <AlertTriangle size={16} className="text-brutal-orange" />
                )}
              </div>
              <p className="font-mono text-[10px] opacity-75 leading-snug break-all">
                {status.lidarr.configured
                  ? status.lidarr.url
                  : 'Set LIDARR_URL + LIDARR_API_KEY in .env'}
              </p>
              <div className="mt-auto border-2 border-brutal-black bg-brutal-paper px-2 py-1 font-mono text-[10px] font-bold uppercase text-center">
                {status.lidarr.configured ? 'PUSH ENABLED ON CARDS' : 'OPTIONAL TARGET'}
              </div>
            </div>

            {/* BYO AI */}
            <div className="brutal-border bg-brutal-white p-3.5 brutal-shadow-sm flex flex-col gap-2">
              <div className="flex items-center justify-between">
                <span className="font-display text-sm uppercase flex items-center gap-1.5">
                  <Sparkles size={15} /> BYO AI
                </span>
                {status.ai.configured ? (
                  <CheckCircle2 size={16} className="text-brutal-black fill-brutal-lime" />
                ) : (
                  <AlertTriangle size={16} className="text-brutal-orange" />
                )}
              </div>
              <p className="font-mono text-[10px] opacity-75 leading-snug break-all">
                {status.ai.configured
                  ? `MODEL: ${status.ai.model}`
                  : 'Set AI_BASE_URL + AI_MODEL (OpenAI / Ollama)'}
              </p>
              <div className="mt-auto border-2 border-brutal-black bg-brutal-paper px-2 py-1 font-mono text-[10px] font-bold uppercase text-center">
                {status.ai.configured ? 'MOOD SCAN READY' : 'OPENAI / OLLAMA READY'}
              </div>
            </div>
          </div>

          {/* Mood Scan Bar (Self-Hosted) */}
          {isSelfHosted && (
            <div className="brutal-border bg-brutal-white p-4 brutal-shadow-sm flex flex-col gap-2">
              <span className="font-display text-sm uppercase">
                MOOD / VIBE DISCOVERY SCAN ({status.ai.configured ? status.ai.model : 'DEEZER LIVE'})
              </span>
              <div className="flex gap-2">
                <input
                  type="text"
                  value={moodPrompt}
                  onChange={(e) => setMoodPrompt(e.target.value)}
                  placeholder="e.g. rainy midnight cyberpunk synth..."
                  className="flex-1 brutal-border px-3 py-2 font-mono text-xs focus:outline-none focus:bg-brutal-lime"
                />
                <button
                  type="button"
                  disabled={!moodPrompt.trim() || busy === 'mood'}
                  onClick={() => handleSpecialScan('mood')}
                  className="brutal-btn bg-brutal-pink text-brutal-white text-xs px-4 py-2 cursor-pointer disabled:opacity-50"
                >
                  {busy === 'mood' ? 'DIGGING...' : 'DIG MOOD'}
                </button>
              </div>
            </div>
          )}

          {/* Playlist Export Card */}
          <div className="brutal-border bg-brutal-white p-4 brutal-shadow-sm flex flex-col gap-3">
            <div className="flex items-center justify-between">
              <span className="font-display text-lg uppercase flex items-center gap-2">
                <Download size={18} /> PLAYLIST EXPORT (M3U / XSPF)
              </span>
              <span className="font-mono text-[11px] font-bold">
                APPROVED: {approvedItems.length} · AUDITION: {pendingItems.length}
              </span>
            </div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => handleExport('approved', 'm3u')}
                className="border-2 border-brutal-black bg-brutal-lime px-3 py-2 font-mono text-[11px] font-bold uppercase cursor-pointer hover:translate-x-[1px] hover:translate-y-[1px]"
              >
                APPROVED .M3U
              </button>
              <button
                type="button"
                onClick={() => handleExport('approved', 'xspf')}
                className="border-2 border-brutal-black bg-brutal-lime px-3 py-2 font-mono text-[11px] font-bold uppercase cursor-pointer hover:translate-x-[1px] hover:translate-y-[1px]"
              >
                APPROVED .XSPF
              </button>
              <button
                type="button"
                onClick={() => handleExport('pending', 'm3u')}
                className="border-2 border-brutal-black bg-brutal-white px-3 py-2 font-mono text-[11px] font-bold uppercase cursor-pointer hover:bg-brutal-pink hover:text-brutal-white"
              >
                AUDITION .M3U
              </button>
              <button
                type="button"
                onClick={() => handleExport('pending', 'xspf')}
                className="border-2 border-brutal-black bg-brutal-white px-3 py-2 font-mono text-[11px] font-bold uppercase cursor-pointer hover:bg-brutal-pink hover:text-brutal-white"
              >
                AUDITION .XSPF
              </button>
            </div>
          </div>

          {feedback && (
            <div className="brutal-border bg-brutal-black text-brutal-lime px-3 py-2 font-mono text-xs font-bold uppercase">
              &gt; {feedback}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
