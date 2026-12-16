import React, { useState, useRef, useEffect } from 'react';
import { Play, Pause, SkipBack, SkipForward, ExternalLink } from 'lucide-react';
import type { Track } from '../lib/api';

interface MusicPlayerProps {
  tracks: Track[];
  genreName?: string;
  source?: string;
}

export const MusicPlayer: React.FC<MusicPlayerProps> = ({ tracks, genreName, source = 'deezer' }) => {
  const [currentTrackIndex, setCurrentTrackIndex] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(30);
  const audioRef = useRef<HTMLAudioElement>(null);

  // Reset player cleanly whenever track list / genre changes
  useEffect(() => {
    setCurrentTrackIndex(0);
    setIsPlaying(false);
    setCurrentTime(0);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  }, [tracks]);

  const currentTrack = tracks[currentTrackIndex] || tracks[0];

  const handlePlayPause = async () => {
    const audio = audioRef.current;
    if (!audio) return;

    if (!audio.paused) {
      audio.pause();
      setIsPlaying(false);
    } else {
      try {
        await audio.play();
        setIsPlaying(true);
      } catch (err) {
        console.error('Failed to play preview:', err);
        setIsPlaying(false);
      }
    }
  };

  const selectTrack = (nextIdx: number, autoPlay = false) => {
    setCurrentTrackIndex(nextIdx);
    setCurrentTime(0);
    setIsPlaying(false);
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
      if (autoPlay) {
        setTimeout(() => {
          audioRef.current
            ?.play()
            .then(() => setIsPlaying(true))
            .catch(() => setIsPlaying(false));
        }, 50);
      }
    }
  };

  const handlePrevious = () => {
    const prev = currentTrackIndex === 0 ? tracks.length - 1 : currentTrackIndex - 1;
    selectTrack(prev, isPlaying);
  };

  const handleNext = () => {
    const next = currentTrackIndex === tracks.length - 1 ? 0 : currentTrackIndex + 1;
    selectTrack(next, isPlaying);
  };

  const formatSec = (sec: number) => {
    const s = Math.max(0, Math.floor(sec || 0));
    const m = Math.floor(s / 60);
    return `${m}:${String(s % 60).padStart(2, '0')}`;
  };

  if (!currentTrack) {
    return (
      <div className="brutal-border bg-brutal-black p-6 text-brutal-white font-mono">
        <p>No tracks available</p>
      </div>
    );
  }

  const deezerHref =
    currentTrack.link || `https://www.deezer.com/track/${encodeURIComponent(currentTrack.id)}`;

  return (
    <div className="brutal-border brutal-shadow-sm bg-brutal-black p-5 text-brutal-white font-mono space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between border-b-2 border-brutal-white/30 pb-2">
        <span className="text-xs uppercase font-bold text-brutal-lime">
          NOW PLAYING: {genreName || 'GENRE'}
        </span>
        <span className="bg-brutal-pink text-brutal-white px-1.5 py-0.5 text-[10px] font-bold uppercase">
          {source}
        </span>
      </div>

      {/* Track Info + Album Cover */}
      <div className="flex items-center gap-3">
        {currentTrack.cover_url && (
          <img
            src={currentTrack.cover_url}
            alt={currentTrack.album || currentTrack.name}
            className="w-14 h-14 object-cover border-2 border-brutal-lime shrink-0"
          />
        )}
        <div className="min-w-0 flex-1">
          <h3 className="text-base font-bold text-brutal-lime uppercase truncate">
            {currentTrack.name}
          </h3>
          <p className="text-xs text-brutal-white opacity-85 truncate">
            {currentTrack.artists.join(', ')}
          </p>
          <p className="text-[10px] text-brutal-white opacity-55 mt-0.5">
            TRACK {currentTrackIndex + 1} / {tracks.length}
            {currentTrack.album ? ` · ${currentTrack.album}` : ''}
          </p>
        </div>
      </div>

      {/* Audio Element (no crossOrigin="anonymous" so Deezer CDN MP3s play without CORS blocks) */}
      <audio
        ref={audioRef}
        src={currentTrack.preview_url}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 30)}
        onPause={() => setIsPlaying(false)}
        onPlay={() => setIsPlaying(true)}
        onEnded={() => handleNext()}
      />

      {/* Seekable Progress Bar */}
      <div className="space-y-1">
        <div className="w-full h-2.5 bg-brutal-white/20 border-2 border-brutal-white overflow-hidden">
          <div
            className="h-full bg-brutal-lime transition-all duration-100"
            style={{ width: `${duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0}%` }}
          />
        </div>
        <div className="flex justify-between text-[10px] opacity-65">
          <span>{formatSec(currentTime)}</span>
          <span>{formatSec(duration)}</span>
        </div>
      </div>

      {/* Controls */}
      <div className="flex items-center justify-center gap-3">
        <button
          type="button"
          onClick={handlePrevious}
          className="border-2 border-brutal-white p-2 hover:bg-brutal-lime hover:text-brutal-black hover:border-brutal-lime transition-colors cursor-pointer"
          title="Previous track"
        >
          <SkipBack size={18} />
        </button>

        <button
          type="button"
          onClick={() => void handlePlayPause()}
          className="border-2 border-brutal-lime p-3 bg-brutal-lime text-brutal-black hover:bg-brutal-pink hover:text-brutal-white hover:border-brutal-pink transition-colors cursor-pointer"
          title={isPlaying ? 'Pause' : 'Play'}
        >
          {isPlaying ? <Pause size={22} /> : <Play size={22} />}
        </button>

        <button
          type="button"
          onClick={handleNext}
          className="border-2 border-brutal-white p-2 hover:bg-brutal-lime hover:text-brutal-black hover:border-brutal-lime transition-colors cursor-pointer"
          title="Next track"
        >
          <SkipForward size={18} />
        </button>

        <a
          href={deezerHref}
          target="_blank"
          rel="noopener noreferrer"
          className="border-2 border-brutal-white p-2 hover:bg-brutal-lime hover:text-brutal-black hover:border-brutal-lime transition-colors inline-flex items-center"
          title="Open on Deezer"
        >
          <ExternalLink size={16} />
        </a>
      </div>

      {/* Queue */}
      <div className="pt-3 border-t-2 border-brutal-white/25 space-y-1.5 max-h-36 overflow-y-auto">
        <p className="text-[10px] uppercase font-bold opacity-70 mb-1">QUEUE ({tracks.length}):</p>
        {tracks.map((track, idx) => (
          <button
            type="button"
            key={track.id}
            onClick={() => selectTrack(idx, true)}
            className={`w-full text-left px-2.5 py-1.5 text-xs border-2 transition-colors cursor-pointer ${
              idx === currentTrackIndex
                ? 'bg-brutal-lime text-brutal-black border-brutal-lime font-bold'
                : 'border-brutal-white/25 hover:border-brutal-lime hover:text-brutal-lime'
            }`}
          >
            <div className="truncate">
              {idx + 1}. {track.name}
            </div>
            <div className="text-[10px] opacity-75 truncate">{track.artists.join(', ')}</div>
          </button>
        ))}
      </div>
    </div>
  );
};
