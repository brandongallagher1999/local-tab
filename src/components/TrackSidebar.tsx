import { ExternalLink, FileMusic, FolderOpen, Music, Volume2, VolumeX } from 'lucide-react';
import type { SongMeta, TrackInfo } from '../types';

interface TrackSidebarProps {
  song: SongMeta;
  isDemo: boolean;
  tracks: TrackInfo[];
  activeTrackIndex: number;
  onSelectTrack: (index: number) => void;
  onToggleMute: (index: number) => void;
  onToggleSolo: (index: number) => void;
  onChangeVolume: (index: number, volume: number) => void;
  onAttachTab: () => void;
  onAttachAudio: () => void;
  onRevealFolder: () => void;
  onOpenExternal: (url: string) => void;
  onSearchSongsterr: () => void;
}

export function TrackSidebar({
  song,
  isDemo,
  tracks,
  activeTrackIndex,
  onSelectTrack,
  onToggleMute,
  onToggleSolo,
  onChangeVolume,
  onAttachTab,
  onAttachAudio,
  onRevealFolder,
  onOpenExternal,
  onSearchSongsterr,
}: TrackSidebarProps) {
  return (
    <aside className="track-sidebar">
      <div className="sidebar-section song-header-card">
        <div className="sidebar-heading">
          <span>Now Playing</span>
          {!isDemo && (
            <button type="button" className="btn-ghost" style={{ padding: 2 }} onClick={onRevealFolder} title="Show song folder">
              <FolderOpen size={13} />
            </button>
          )}
        </div>
        <h1 className="song-title" title={song.title}>
          {song.title}
        </h1>
        <p className="song-artist" title={song.artist}>
          {song.artist}
        </p>

        <div className="badge-row">
          {isDemo ? (
            <span className="badge accent">Built-in Demo</span>
          ) : (
            <>
              <span className={`badge ${song.tabFile ? 'ok' : 'warn'}`}>
                <FileMusic size={10} />
                {song.tabFile ? song.tabFile : 'No .gp'}
              </span>
              <span className={`badge ${song.audioFile ? 'ok' : ''}`}>
                <Music size={10} />
                {song.audioFile ? song.audioFile : 'No .mp3'}
              </span>
            </>
          )}
        </div>

        {!isDemo && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5, marginTop: 10 }}>
            <div style={{ display: 'flex', gap: 5 }}>
              <button type="button" className="btn btn-secondary" style={{ flex: 1, fontSize: 11.5 }} onClick={onAttachTab}>
                {song.tabFile ? 'Replace .gp' : 'Attach .gp'}
              </button>
              <button type="button" className="btn btn-secondary" style={{ flex: 1, fontSize: 11.5 }} onClick={onAttachAudio}>
                {song.audioFile ? 'Replace MP3' : 'Attach MP3'}
              </button>
            </div>
            <div style={{ display: 'flex', gap: 5 }}>
              {song.songsterrUrl ? (
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ flex: 1, fontSize: 11.5, border: '1px solid var(--border)' }}
                  onClick={() => onOpenExternal(song.songsterrUrl!)}
                >
                  <ExternalLink size={11} />
                  Songsterr
                </button>
              ) : (
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ flex: 1, fontSize: 11.5, border: '1px solid var(--border)' }}
                  onClick={onSearchSongsterr}
                >
                  <ExternalLink size={11} />
                  Find Tab
                </button>
              )}
              {song.youtubeUrl && (
                <button
                  type="button"
                  className="btn btn-ghost"
                  style={{ flex: 1, fontSize: 11.5, border: '1px solid var(--border)' }}
                  onClick={() => onOpenExternal(song.youtubeUrl!)}
                >
                  <ExternalLink size={11} />
                  YouTube
                </button>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="sidebar-section" style={{ borderBottom: 'none', paddingBottom: 4 }}>
        <div className="sidebar-heading" style={{ marginBottom: 0 }}>
          <span>Tracks ({tracks.length})</span>
          <span style={{ fontSize: 10, fontWeight: 500 }}>M / S</span>
        </div>
      </div>

      <div className="track-list">
        {tracks.length === 0 ? (
          <div style={{ padding: '12px 6px', color: 'var(--text-muted)', fontSize: 12 }}>
            Attach a Guitar Pro (.gp) file to view and mix tracks.
          </div>
        ) : (
          tracks.map((track) => {
            const isActive = track.index === activeTrackIndex;
            return (
              <div key={track.index} className={`track-item ${isActive ? 'active' : ''}`}>
                <div className="track-item-top" onClick={() => onSelectTrack(track.index)}>
                  <span className="track-dot" style={{ background: track.color }} />
                  <span className="track-name" title={track.name}>
                    {track.name}
                  </span>
                </div>
                <div className="track-controls">
                  <button
                    type="button"
                    className={`pill-btn ${track.isMuted ? 'mute-on' : ''}`}
                    onClick={() => onToggleMute(track.index)}
                    title={track.isMuted ? 'Unmute track' : 'Mute track'}
                  >
                    M
                  </button>
                  <button
                    type="button"
                    className={`pill-btn ${track.isSolo ? 'solo-on' : ''}`}
                    onClick={() => onToggleSolo(track.index)}
                    title={track.isSolo ? 'Unsolo track' : 'Solo track'}
                  >
                    S
                  </button>
                  {track.isMuted ? (
                    <VolumeX size={12} color="var(--text-muted)" />
                  ) : (
                    <Volume2 size={12} color="var(--text-muted)" />
                  )}
                  <input
                    type="range"
                    min={0}
                    max={1}
                    step={0.05}
                    value={track.volume}
                    onChange={(e) => onChangeVolume(track.index, Number(e.target.value))}
                    className="track-vol"
                    aria-label={`${track.name} volume`}
                  />
                </div>
              </div>
            );
          })
        )}
      </div>
    </aside>
  );
}
