import React, { useState, useEffect } from 'react';
import { Music, Loader } from 'lucide-react';
import { apiService, type Track } from '../lib/api';
import { MusicPlayer } from './MusicPlayer';

interface GenreMusicPlayerProps {
  genreId: string;
  genreName: string;
}

export const GenreMusicPlayer: React.FC<GenreMusicPlayerProps> = ({ genreId, genreName }) => {
  const [tracks, setTracks] = useState<Track[]>([]);
  const [source, setSource] = useState<string>('deezer');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const loadTracks = async () => {
      try {
        setLoading(true);
        setError(null);
        const data = await apiService.getGenreTracks(genreId, 12);
        if (!active) return;

        if (!data.tracks.length) {
          setError('No preview tracks available for this genre');
          setTracks([]);
        } else {
          setTracks(data.tracks);
          setSource(data.source);
        }
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : 'Failed to load tracks');
        setTracks([]);
      } finally {
        if (active) setLoading(false);
      }
    };

    if (genreId) {
      void loadTracks();
    }
    return () => {
      active = false;
    };
  }, [genreId]);

  if (loading) {
    return (
      <div className="brutal-border bg-brutal-black p-6 text-brutal-white font-mono flex items-center justify-center gap-3 min-h-48">
        <Loader size={20} className="animate-spin text-brutal-lime" />
        <span>LOADING {genreName.toUpperCase()}...</span>
      </div>
    );
  }

  if (error || tracks.length === 0) {
    return (
      <div className="brutal-border bg-brutal-black p-6 text-brutal-white font-mono space-y-2">
        <div className="flex items-center gap-2 text-brutal-lime">
          <Music size={20} />
          <span className="uppercase font-bold">{genreName}</span>
        </div>
        <p className="text-sm text-brutal-orange">{error || 'No tracks found'}</p>
      </div>
    );
  }

  return <MusicPlayer tracks={tracks} genreName={genreName} source={source} />;
};
