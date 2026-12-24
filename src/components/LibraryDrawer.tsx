import { useMemo, useState } from 'react';
import { FileMusic, FolderOpen, Music, Plus, Trash2, X } from 'lucide-react';
import type { SongMeta } from '../types';
import { DEMO_SONG_ID, DEMO_SONG_META } from '../sampleSong';

interface LibraryDrawerProps {
  songs: SongMeta[];
  activeSongId: string;
  onSelectSong: (song: SongMeta) => void;
  onDeleteSong: (songId: string) => void;
  onOpenAddModal: () => void;
  onRevealLibrary: () => void;
  onClose: () => void;
}

export function LibraryDrawer({
  songs,
  activeSongId,
  onSelectSong,
  onDeleteSong,
  onOpenAddModal,
  onRevealLibrary,
  onClose,
}: LibraryDrawerProps) {
  const [query, setQuery] = useState('');

  const filteredSongs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return songs;
    return songs.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.artist.toLowerCase().includes(q) ||
        (s.youtubeId && s.youtubeId.toLowerCase().includes(q))
    );
  }, [songs, query]);

  return (
    <aside className="library-drawer">
      <div className="drawer-header">
        <h3>Local Library ({songs.length})</h3>
        <div style={{ display: 'flex', gap: 4 }}>
          <button type="button" className="btn btn-ghost btn-icon" style={{ width: 28, height: 28 }} onClick={onRevealLibrary} title="Open library folder in Finder">
            <FolderOpen size={14} />
          </button>
          <button type="button" className="btn btn-ghost btn-icon" style={{ width: 28, height: 28 }} onClick={onOpenAddModal} title="Add song">
            <Plus size={14} />
          </button>
          <button type="button" className="btn btn-ghost btn-icon" style={{ width: 28, height: 28 }} onClick={onClose} title="Close library">
            <X size={14} />
          </button>
        </div>
      </div>

      <div className="drawer-search">
        <input
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search title, artist, or video ID..."
        />
      </div>

      <div className="library-list">
        {filteredSongs.map((song) => (
          <div
            key={song.id}
            className={`library-item ${activeSongId === song.id ? 'active' : ''}`}
            onClick={() => onSelectSong(song)}
          >
            <div className="library-item-title">{song.title}</div>
            <div className="library-item-artist">{song.artist}</div>
            <div className="library-item-footer">
              <div className="badge-row">
                <span className={`badge ${song.tabFile ? 'ok' : 'warn'}`}>
                  <FileMusic size={9} />
                  GP
                </span>
                <span className={`badge ${song.audioFile ? 'ok' : ''}`}>
                  <Music size={9} />
                  MP3
                </span>
              </div>
              <button
                type="button"
                className="btn-ghost"
                style={{ padding: 3, borderRadius: 4 }}
                onClick={(e) => {
                  e.stopPropagation();
                  onDeleteSong(song.id);
                }}
                title="Remove from local library"
              >
                <Trash2 size={13} color="var(--text-muted)" />
              </button>
            </div>
          </div>
        ))}

        {filteredSongs.length === 0 && (
          <div style={{ padding: '18px 12px', textAlign: 'center', color: 'var(--text-muted)', fontSize: 12 }}>
            {songs.length === 0
              ? 'No local songs yet. Paste a YouTube URL or import a .gp tab file.'
              : 'No songs match your search.'}
          </div>
        )}

        <div style={{ borderTop: '1px solid var(--border)', marginTop: 6, paddingTop: 8 }}>
          <div className="sidebar-heading" style={{ paddingLeft: 4 }}>
            <span>Built-in Sample</span>
          </div>
          <div
            className={`library-item ${activeSongId === DEMO_SONG_ID ? 'active' : ''}`}
            onClick={() => onSelectSong(DEMO_SONG_META)}
          >
            <div className="library-item-title">{DEMO_SONG_META.title}</div>
            <div className="library-item-artist">{DEMO_SONG_META.artist}</div>
            <div className="badge-row">
              <span className="badge accent">Guitar · Bass · Drums</span>
            </div>
          </div>
        </div>
      </div>
    </aside>
  );
}
