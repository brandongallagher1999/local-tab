import { useEffect, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  ExternalLink,
  FileMusic,
  PlaySquare,
  RefreshCw,
  Search,
  X,
} from 'lucide-react';
import type {
  DownloadProgressEvent,
  SongMeta,
  SongsterrSearchResult,
  ToolStatus,
  YouTubeLookupResult,
} from '../types';

interface AddSongModalProps {
  initialUrl?: string;
  autoStartDownload?: boolean;
  toolStatus: ToolStatus | null;
  onRefreshTools: () => void;
  onSongSaved: (song: SongMeta) => void;
  onSongReady: (song: SongMeta) => void;
  onClose: () => void;
}

export function AddSongModal({
  initialUrl = '',
  autoStartDownload = false,
  toolStatus,
  onRefreshTools,
  onSongSaved,
  onSongReady,
  onClose,
}: AddSongModalProps) {
  const [urlInput, setUrlInput] = useState(initialUrl);
  const [lookupLoading, setLookupLoading] = useState(false);
  const [lookup, setLookup] = useState<YouTubeLookupResult | null>(null);
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [error, setError] = useState<string | null>(null);

  const [downloading, setDownloading] = useState(false);
  const [progress, setProgress] = useState<DownloadProgressEvent | null>(null);
  const [createdSong, setCreatedSong] = useState<SongMeta | null>(null);

  const [songsterrQuery, setSongsterrQuery] = useState('');
  const [songsterrLoading, setSongsterrLoading] = useState(false);
  const [songsterrResults, setSongsterrResults] = useState<SongsterrSearchResult[]>([]);
  const [selectedSongsterr, setSelectedSongsterr] = useState<SongsterrSearchResult | null>(null);
  const [isDraggingTab, setIsDraggingTab] = useState(false);

  const autoStartedRef = useRef<string | null>(null);
  const initialLookupRef = useRef<string | null>(null);

  useEffect(() => {
    const unsubscribe = window.localTab.onDownloadProgress((evt) => {
      setProgress(evt);
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    const trimmed = initialUrl.trim();
    if (trimmed && initialLookupRef.current !== trimmed) {
      initialLookupRef.current = trimmed;
      void handleLookup(trimmed);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialUrl]);

  // Automatically start MP3 download once metadata & tool status are ready
  useEffect(() => {
    if (!autoStartDownload || !lookup || downloading) return;
    if (lookup.cachedSong?.audioFile) return;
    if (!toolStatus?.ytDlp.installed) return;
    if (autoStartedRef.current === lookup.videoId) return;
    autoStartedRef.current = lookup.videoId;
    void handleDownloadAudio(lookup);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStartDownload, lookup, toolStatus, downloading]);

  const handleLookup = async (overrideUrl?: string) => {
    const target = (overrideUrl ?? urlInput).trim();
    if (!target) return;
    setError(null);
    setLookupLoading(true);
    setCreatedSong(null);
    setProgress(null);

    try {
      const result = await window.localTab.lookupYouTube(target);
      setLookup(result);
      setTitle(result.title);
      setArtist(result.artist);
      if (result.cachedSong) {
        setCreatedSong(result.cachedSong);
      }
      const q = `${result.artist !== 'Unknown Artist' ? result.artist : ''} ${result.title}`.trim();
      setSongsterrQuery(q);
      void handleSongsterrSearch(q);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to look up YouTube URL.');
    } finally {
      setLookupLoading(false);
    }
  };

  const handleSongsterrSearch = async (overrideQuery?: string) => {
    const q = (overrideQuery ?? songsterrQuery).trim();
    if (!q) return;
    setSongsterrLoading(true);
    try {
      const results = await window.localTab.searchSongsterr(q);
      setSongsterrResults(results);
    } catch {
      setSongsterrResults([]);
    } finally {
      setSongsterrLoading(false);
    }
  };

  const handleDownloadAudio = async (targetLookup?: YouTubeLookupResult) => {
    const active = targetLookup ?? lookup;
    if (!active) return;
    setError(null);
    setDownloading(true);
    try {
      const song = await window.localTab.downloadYouTubeAudio({
        youtubeUrl: active.url,
        title: (targetLookup ? active.title : title.trim()) || active.title,
        artist: (targetLookup ? active.artist : artist.trim()) || active.artist,
        songsterrUrl: selectedSongsterr?.url,
        songsterrId: selectedSongsterr?.id,
      });
      setCreatedSong(song);
      onSongSaved(song);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to download audio.');
    } finally {
      setDownloading(false);
    }
  };

  const handleAttachTab = async () => {
    const targetId = createdSong?.id ?? lookup?.videoId;
    if (targetId) {
      const updated = await window.localTab.importTabFile(targetId);
      if (updated) {
        if (lookup && !updated.youtubeId) {
          const patched = await window.localTab.updateSongMeta(updated.id, {
            title: title.trim() || lookup.title,
            artist: artist.trim() || lookup.artist,
          });
          setCreatedSong(patched);
          onSongSaved(patched);
        } else {
          setCreatedSong(updated);
          onSongSaved(updated);
        }
      }
      return;
    }
    const created = await window.localTab.importTabFile();
    if (created) {
      onSongReady(created);
      onClose();
    }
  };

  const handleModalDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setIsDraggingTab(false);
    const file = Array.from(e.dataTransfer.files).find((f) =>
      /\.(gp|gp3|gp4|gp5|gpx|gp7|gp8|xml|musicxml|mxl|atex|alphatex)$/i.test(f.name)
    );
    if (!file) return;
    const bytes = new Uint8Array(await file.arrayBuffer());
    const targetId = createdSong?.id ?? lookup?.videoId ?? null;
    const saved = await window.localTab.saveTabBytes(targetId, file.name, bytes);
    setCreatedSong(saved);
    onSongSaved(saved);
  };

  const handleAttachLocalAudio = async () => {
    if (!createdSong) return;
    const updated = await window.localTab.importAudioFile(createdSong.id);
    if (updated) {
      setCreatedSong(updated);
    }
  };

  const ytDlpMissing = toolStatus && !toolStatus.ytDlp.installed;
  const ffmpegMissing = toolStatus && !toolStatus.ffmpeg.installed;

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={isDraggingTab ? { borderColor: 'var(--accent)' } : undefined}
        onClick={(e) => e.stopPropagation()}
        onDragOver={(e) => {
          e.preventDefault();
          if (!isDraggingTab) setIsDraggingTab(true);
        }}
        onDragLeave={() => setIsDraggingTab(false)}
        onDrop={(e) => void handleModalDrop(e)}
      >
        <div className="modal-header">
          <h2>Add Song (YouTube + .gp Tab)</h2>
          <button type="button" className="btn btn-ghost btn-icon" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-body">
          {/* Step 1: YouTube URL */}
          <div>
            <label className="field-label">1. YouTube URL</label>
            <div className="input-row">
              <input
                type="text"
                className="text-input"
                value={urlInput}
                onChange={(e) => setUrlInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleLookup();
                }}
                placeholder="https://www.youtube.com/watch?v=hTWKbfoikeg"
                autoFocus
              />
              <button
                type="button"
                className="btn btn-primary"
                disabled={lookupLoading || !urlInput.trim()}
                onClick={() => void handleLookup()}
              >
                <PlaySquare size={14} />
                {lookupLoading ? 'Checking...' : 'Check'}
              </button>
            </div>
          </div>

          {error && <div className="status-banner error">{error}</div>}

          {(ytDlpMissing || ffmpegMissing) && (
            <div className="status-banner warn">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <div>
                  <strong>Local audio tools needed for MP3 download:</strong>{' '}
                  {ytDlpMissing && 'yt-dlp'}
                  {ytDlpMissing && ffmpegMissing && ' & '}
                  {ffmpegMissing && 'ffmpeg'} not detected.
                  <div className="mono" style={{ marginTop: 4, fontSize: 11.5 }}>
                    brew install yt-dlp ffmpeg
                  </div>
                </div>
                <button type="button" className="btn btn-secondary" onClick={onRefreshTools}>
                  <RefreshCw size={12} />
                  Re-check
                </button>
              </div>
            </div>
          )}

          {/* Cached or Preview */}
          {lookup && (
            <div className="card-box">
              <div className="preview-row">
                <img src={lookup.thumbnailUrl} alt="" className="preview-thumb" />
                <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                  <input
                    type="text"
                    className="text-input"
                    style={{ padding: '5px 8px', fontWeight: 600 }}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    placeholder="Song title"
                  />
                  <input
                    type="text"
                    className="text-input"
                    style={{ padding: '5px 8px', fontSize: 12 }}
                    value={artist}
                    onChange={(e) => setArtist(e.target.value)}
                    placeholder="Artist"
                  />
                </div>
              </div>

              {(createdSong || lookup.cachedSong) && (
                <div className="status-banner ok" style={{ marginTop: 10, display: 'flex', alignItems: 'center', gap: 6 }}>
                  <CheckCircle2 size={14} />
                  <span>
                    Saved locally in <span className="mono">~/LocalTab/library/{(createdSong ?? lookup.cachedSong)!.id}</span> (
                    {(createdSong ?? lookup.cachedSong)!.audioFile ? 'audio ✓' : 'no audio'},{' '}
                    {(createdSong ?? lookup.cachedSong)!.tabFile ? 'tab ✓' : 'no tab'}).
                  </span>
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={downloading || Boolean(ytDlpMissing)}
                  onClick={() => void handleDownloadAudio()}
                >
                  <Download size={14} />
                  {downloading
                    ? 'Downloading...'
                    : createdSong?.audioFile
                    ? 'Re-download MP3'
                    : 'Download MP3'}
                </button>
                {createdSong && (
                  <button type="button" className="btn btn-secondary" onClick={() => void handleAttachLocalAudio()}>
                    Import Local Audio
                  </button>
                )}
                <button type="button" className="btn btn-secondary" onClick={() => void handleAttachTab()}>
                  <FileMusic size={14} />
                  {createdSong?.tabFile ? 'Replace .gp Tab' : 'Attach .gp Tab'}
                </button>
              </div>

              {progress && (
                <div style={{ marginTop: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5, color: 'var(--text-secondary)' }}>
                    <span>{progress.message}</span>
                    <span className="mono">{progress.percent}%</span>
                  </div>
                  <div className="progress-track">
                    <div className="progress-fill" style={{ width: `${progress.percent}%` }} />
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Step 2: Find Tab on Songsterr */}
          <div>
            <label className="field-label">2. Match Songsterr Tab Reference (open to download .gp, then attach)</label>
            <div className="input-row">
              <input
                type="text"
                className="text-input"
                value={songsterrQuery}
                onChange={(e) => setSongsterrQuery(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleSongsterrSearch();
                }}
                placeholder="Search artist or song title on Songsterr..."
              />
              <button
                type="button"
                className="btn btn-secondary"
                disabled={songsterrLoading || !songsterrQuery.trim()}
                onClick={() => void handleSongsterrSearch()}
              >
                <Search size={14} />
                {songsterrLoading ? 'Searching...' : 'Search'}
              </button>
            </div>

            {songsterrResults.length > 0 && (
              <div className="songsterr-list">
                {songsterrResults.map((item) => {
                  const selected = selectedSongsterr?.id === item.id;
                  return (
                    <div
                      key={item.id}
                      className="songsterr-item"
                      style={selected ? { borderColor: 'var(--accent)', background: 'var(--accent-soft)' } : undefined}
                    >
                      <div className="songsterr-item-meta">
                        <div className="songsterr-item-title">{item.title}</div>
                        <div className="songsterr-item-artist">
                          {item.artist} · #{item.id}
                        </div>
                      </div>
                      <div style={{ display: 'flex', gap: 5, flexShrink: 0 }}>
                        <button
                          type="button"
                          className={`btn ${selected ? 'btn-primary' : 'btn-secondary'}`}
                          style={{ padding: '4px 8px', fontSize: 11.5 }}
                          onClick={async () => {
                            setSelectedSongsterr(item);
                            if (createdSong) {
                              const updated = await window.localTab.updateSongMeta(createdSong.id, {
                                songsterrUrl: item.url,
                                songsterrId: item.id,
                              });
                              setCreatedSong(updated);
                            }
                          }}
                        >
                          {selected ? 'Linked' : 'Link'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-ghost"
                          style={{ padding: '4px 6px' }}
                          onClick={() => void window.localTab.openExternal(item.url)}
                          title="Open on Songsterr in browser"
                        >
                          <ExternalLink size={13} />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        <div className="modal-footer">
          {!createdSong && (
            <button type="button" className="btn btn-secondary" onClick={() => void handleAttachTab()}>
              <FileMusic size={14} />
              Import Standalone .gp File
            </button>
          )}
          <button type="button" className="btn btn-ghost" onClick={onClose}>
            Cancel
          </button>
          {createdSong && (
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                onSongReady(createdSong);
                onClose();
              }}
            >
              Open in LocalTab
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
