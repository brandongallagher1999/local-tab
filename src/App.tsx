import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ExternalLink, FileMusic, Music, Sparkles, Upload } from 'lucide-react';
import { AddSongModal } from './components/AddSongModal';
import { LibraryDrawer } from './components/LibraryDrawer';
import { TabViewer, type TabViewerHandle } from './components/TabViewer';
import { TopBar } from './components/TopBar';
import { TrackSidebar } from './components/TrackSidebar';
import { TransportBar } from './components/TransportBar';
import { useKeyboardShortcuts } from './hooks/useKeyboardShortcuts';
import { DEMO_ALPHATEX, DEMO_SONG_ID, DEMO_SONG_META } from './sampleSong';
import type { AudioMode, SheetTheme, SongMeta, ToolStatus, TrackInfo } from './types';

const TAB_EXT_REGEX = /\.(gp|gp3|gp4|gp5|gpx|gp7|gp8|xml|musicxml|mxl|atex|alphatex)$/i;
const AUDIO_EXT_REGEX = /\.(mp3|wav|m4a|ogg|flac|aac|opus|webm)$/i;

export default function App() {
  const viewerRef = useRef<TabViewerHandle>(null);

  const [songs, setSongs] = useState<SongMeta[]>([]);
  const [activeSong, setActiveSong] = useState<SongMeta>(DEMO_SONG_META);
  const [tabBytes, setTabBytes] = useState<Uint8Array | null>(null);
  const [audioBytes, setAudioBytes] = useState<Uint8Array | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);

  const [toolStatus, setToolStatus] = useState<ToolStatus | null>(null);
  const [isLibraryOpen, setIsLibraryOpen] = useState(true);
  const [sheetTheme, setSheetTheme] = useState<SheetTheme>('light');
  const [showStandardNotation, setShowStandardNotation] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addModalInitialUrl, setAddModalInitialUrl] = useState<string | undefined>(undefined);
  const [addModalAutoStart, setAddModalAutoStart] = useState(false);

  const [tracks, setTracks] = useState<TrackInfo[]>([]);
  const [activeTrackIndex, setActiveTrackIndex] = useState(0);
  const [bpm, setBpm] = useState(0);
  const [hasBackingTrack, setHasBackingTrack] = useState(false);
  const [audioMode, setAudioMode] = useState<AudioMode>('synth');

  const [isReady, setIsReady] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTimeMs, setCurrentTimeMs] = useState(0);
  const [endTimeMs, setEndTimeMs] = useState(0);
  const [speed, setSpeed] = useState(1.0);
  const [countInEnabled, setCountInEnabled] = useState(true);
  const [metronomeEnabled, setMetronomeEnabled] = useState(false);
  const [loopEnabled, setLoopEnabled] = useState(false);
  const [masterVolume, setMasterVolume] = useState(0.9);

  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const [isAutoSyncing, setIsAutoSyncing] = useState(false);
  const autoSyncedSongIdsRef = useRef<Set<string>>(new Set());
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const isDemo = activeSong.id === DEMO_SONG_ID;
  const hasTabData = isDemo || Boolean(tabBytes);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3200);
  }, []);

  const refreshLibrary = useCallback(async () => {
    const list = await window.localTab.listSongs();
    setSongs(list);
    return list;
  }, []);

  const refreshTools = useCallback(async () => {
    const status = await window.localTab.getToolStatus();
    setToolStatus(status);
  }, []);

  const loadSongIntoPlayer = useCallback(
    async (song: SongMeta) => {
      setActiveSong(song);
      setIsPlaying(false);
      setCurrentTimeMs(0);
      setEndTimeMs(0);
      setTracks([]);
      setActiveTrackIndex(0);

      if (song.id === DEMO_SONG_ID) {
        setTabBytes(null);
        setAudioBytes(null);
        setAudioUrl(null);
        setHasBackingTrack(false);
        setAudioMode('synth');
        return;
      }

      try {
        const [tBytes, aBytes, aUrl] = await Promise.all([
          song.tabFile ? window.localTab.readSongTabBytes(song.id) : Promise.resolve(null),
          song.audioFile ? window.localTab.readSongAudioBytes(song.id) : Promise.resolve(null),
          song.audioFile ? window.localTab.getSongAudioUrl(song.id) : Promise.resolve(null),
        ]);

        setTabBytes(tBytes);
        setAudioBytes(aBytes);
        setAudioUrl(aUrl);
        setHasBackingTrack(Boolean(aBytes && aBytes.byteLength > 0));
        setAudioMode(aBytes && aBytes.byteLength > 0 ? 'backingTrack' : 'synth');

        await window.localTab.updateSongMeta(song.id, {
          lastPlayedAt: new Date().toISOString(),
        });
        void refreshLibrary();
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Failed to load song files.');
      }
    },
    [refreshLibrary, showToast]
  );

  // Initial load: restore most recently played/saved song automatically
  useEffect(() => {
    void refreshTools();
    void refreshLibrary().then((list) => {
      if (list.length > 0) {
        void loadSongIntoPlayer(list[0]);
      }
    });
  }, [refreshLibrary, refreshTools, loadSongIntoPlayer]);

  // Listen for completed background downloads so library stays up to date even if modal closes
  useEffect(() => {
    return window.localTab.onDownloadProgress((evt) => {
      if (evt.stage === 'done') {
        void refreshLibrary().then((list) => {
          const finished = list.find((s) => s.id === evt.songId);
          if (finished) {
            showToast(`Saved "${finished.title}" to local library.`);
          }
        });
      }
    });
  }, [refreshLibrary, showToast]);

  const handleQuickLookup = useCallback(
    async (url: string) => {
      try {
        const lookup = await window.localTab.lookupYouTube(url);
        if (lookup.cachedSong?.audioFile) {
          await loadSongIntoPlayer(lookup.cachedSong);
          showToast(`Loaded "${lookup.cachedSong.title}" from local cache.`);
          return;
        }
        setAddModalInitialUrl(url);
        setAddModalAutoStart(true);
        setAddModalOpen(true);
      } catch (err) {
        showToast(err instanceof Error ? err.message : 'Invalid YouTube URL.');
      }
    },
    [loadSongIntoPlayer, showToast]
  );

  const handleImportStandaloneTab = useCallback(async () => {
    const imported = await window.localTab.importTabFile();
    if (!imported) return;
    await refreshLibrary();
    await loadSongIntoPlayer(imported);
    showToast(`Imported "${imported.title}" to LocalTab library.`);
  }, [loadSongIntoPlayer, refreshLibrary, showToast]);

  const handleAttachTabToActive = useCallback(async () => {
    if (isDemo) {
      await handleImportStandaloneTab();
      return;
    }
    const updated = await window.localTab.importTabFile(activeSong.id);
    if (!updated) return;
    await refreshLibrary();
    await loadSongIntoPlayer(updated);
    showToast(`Attached ${updated.tabFile} to "${updated.title}".`);
  }, [activeSong.id, handleImportStandaloneTab, isDemo, loadSongIntoPlayer, refreshLibrary, showToast]);

  const handleAttachAudioToActive = useCallback(async () => {
    if (isDemo) return;
    const updated = await window.localTab.importAudioFile(activeSong.id);
    if (!updated) return;
    await refreshLibrary();
    await loadSongIntoPlayer(updated);
    showToast(`Attached ${updated.audioFile} to "${updated.title}".`);
  }, [activeSong.id, isDemo, loadSongIntoPlayer, refreshLibrary, showToast]);

  const handleDeleteSong = useCallback(
    async (songId: string) => {
      await window.localTab.deleteSong(songId);
      const updated = await refreshLibrary();
      if (activeSong.id === songId) {
        const next = updated[0] ?? DEMO_SONG_META;
        await loadSongIntoPlayer(next);
      }
      showToast('Removed song from local library.');
    },
    [activeSong.id, loadSongIntoPlayer, refreshLibrary, showToast]
  );

  const handleAdjustOffset = useCallback(
    async (nextOffset: number) => {
      const clamped = Math.max(0, Math.round(nextOffset));
      setActiveSong((prev) => ({ ...prev, audioOffsetMs: clamped, syncPoints: undefined }));
      if (!isDemo) {
        const updated = await window.localTab.updateSongMeta(activeSong.id, {
          audioOffsetMs: clamped,
          syncPoints: undefined,
        });
        setSongs((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      }
    },
    [activeSong.id, isDemo]
  );

  const handleAutoSync = useCallback(async () => {
    if (isDemo || !hasBackingTrack || isAutoSyncing) return;
    const barStartsMs = viewerRef.current?.getBarStartsMs() ?? [];
    if (barStartsMs.length === 0) return;
    setIsAutoSyncing(true);
    try {
      const updated = await window.localTab.autoSyncSong(activeSong.id, barStartsMs);
      setActiveSong(updated);
      setSongs((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
      showToast(`Auto-synced ${updated.syncPoints?.length ?? 0} bar anchors to MP3 (bar 1 @ ${updated.audioOffsetMs} ms).`);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Auto-sync failed.');
    } finally {
      setIsAutoSyncing(false);
    }
  }, [activeSong.id, hasBackingTrack, isAutoSyncing, isDemo, showToast]);

  const handlePinBarHere = useCallback(async () => {
    if (isDemo || !hasBackingTrack) return;
    const barIndex = viewerRef.current?.getCurrentBarIndex() ?? 0;
    const audioMs = Math.max(0, Math.round(viewerRef.current?.getCurrentTimeMs() ?? 0));
    const existing = activeSong.syncPoints ?? [{ barIndex: 0, millisecondOffset: activeSong.audioOffsetMs }];
    const merged = existing
      .filter((p) => p.barIndex !== barIndex && !(p.barIndex < barIndex && p.millisecondOffset >= audioMs) && !(p.barIndex > barIndex && p.millisecondOffset <= audioMs))
      .concat([{ barIndex, millisecondOffset: audioMs }])
      .sort((a, b) => a.barIndex - b.barIndex);
    const nextOffset = barIndex === 0 ? audioMs : activeSong.audioOffsetMs;
    const updated = await window.localTab.updateSongMeta(activeSong.id, {
      audioOffsetMs: nextOffset,
      syncPoints: merged,
    });
    setActiveSong(updated);
    setSongs((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    showToast(`Pinned bar ${barIndex + 1} to ${audioMs} ms (${merged.length} sync pts).`);
  }, [activeSong.audioOffsetMs, activeSong.id, activeSong.syncPoints, hasBackingTrack, isDemo, showToast]);

  const handleTrackMute = useCallback((index: number) => {
    setTracks((prev) => {
      const next = prev.map((t) => (t.index === index ? { ...t, isMuted: !t.isMuted } : t));
      const changed = next.find((t) => t.index === index);
      if (changed) viewerRef.current?.setTrackMute(index, changed.isMuted);
      return next;
    });
  }, []);

  const handleTrackSolo = useCallback((index: number) => {
    setTracks((prev) => {
      const next = prev.map((t) => (t.index === index ? { ...t, isSolo: !t.isSolo } : t));
      const changed = next.find((t) => t.index === index);
      if (changed) viewerRef.current?.setTrackSolo(index, changed.isSolo);
      return next;
    });
  }, []);

  const handleTrackVolume = useCallback((index: number, volume: number) => {
    setTracks((prev) => prev.map((t) => (t.index === index ? { ...t, volume } : t)));
    viewerRef.current?.setTrackVolume(index, volume);
  }, []);

  const handleSelectTrack = useCallback((index: number) => {
    setActiveTrackIndex(index);
    viewerRef.current?.selectTrack(index);
  }, []);

  // Drag & drop .gp or .mp3 files anywhere on the stage
  const handleDrop = useCallback(
    async (e: React.DragEvent) => {
      e.preventDefault();
      setIsDraggingOver(false);
      const files = Array.from(e.dataTransfer.files);
      if (files.length === 0) return;

      for (const file of files) {
        if (TAB_EXT_REGEX.test(file.name)) {
          const bytes = new Uint8Array(await file.arrayBuffer());
          const saved = await window.localTab.saveTabBytes(
            isDemo ? null : activeSong.id,
            file.name,
            bytes
          );
          await refreshLibrary();
          await loadSongIntoPlayer(saved);
          showToast(`Loaded tab: ${file.name}`);
        } else if (AUDIO_EXT_REGEX.test(file.name)) {
          if (isDemo) {
            showToast('Open or create a song first to attach an MP3 file.');
            return;
          }
          const bytes = new Uint8Array(await file.arrayBuffer());
          const saved = await window.localTab.saveAudioBytes(activeSong.id, file.name, bytes);
          await refreshLibrary();
          await loadSongIntoPlayer(saved);
          showToast(`Attached audio: ${file.name}`);
        }
      }
    },
    [activeSong.id, isDemo, loadSongIntoPlayer, refreshLibrary, showToast]
  );

  useKeyboardShortcuts({
    disabled: addModalOpen || !hasTabData,
    onTogglePlay: () => viewerRef.current?.togglePlay(),
    onStop: () => viewerRef.current?.stop(),
    onToggleCountIn: () => {
      setCountInEnabled((v) => {
        showToast(!v ? 'Count-in enabled (1 bar)' : 'Count-in disabled');
        return !v;
      });
    },
    onToggleMetronome: () => {
      setMetronomeEnabled((v) => {
        showToast(!v ? 'Metronome click ON' : 'Metronome click OFF');
        return !v;
      });
    },
    onToggleLoop: () => {
      setLoopEnabled((v) => {
        showToast(!v ? 'Loop enabled (drag on tab to select range)' : 'Loop disabled');
        return !v;
      });
    },
    onSeekRelative: (delta) => viewerRef.current?.seekRelative(delta),
    onAdjustSpeed: (delta) => {
      setSpeed((prev) => {
        const next = Math.min(1.5, Math.max(0.25, Math.round((prev + delta) * 100) / 100));
        showToast(`Speed: ${Math.round(next * 100)}%`);
        return next;
      });
    },
  });

  const handleFindTabForActive = useCallback(() => {
    const query = `${activeSong.artist !== 'Unknown Artist' ? activeSong.artist : ''} ${activeSong.title}`.trim();
    const searchUrl = `https://www.songsterr.com/a/wa/search?pattern=${encodeURIComponent(query)}`;
    void window.localTab.openExternal(searchUrl);
  }, [activeSong.artist, activeSong.title]);

  return (
    <div
      className="app-shell"
      onDragOver={(e) => {
        e.preventDefault();
        if (!isDraggingOver) setIsDraggingOver(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setIsDraggingOver(false);
      }}
      onDrop={(e) => void handleDrop(e)}
    >
      <TopBar
        onQuickLookup={(url) => void handleQuickLookup(url)}
        onOpenAddModal={(initialUrl) => {
          setAddModalInitialUrl(initialUrl);
          setAddModalAutoStart(Boolean(initialUrl));
          setAddModalOpen(true);
        }}
        onImportTab={() => void handleImportStandaloneTab()}
        isLibraryOpen={isLibraryOpen}
        onToggleLibrary={() => setIsLibraryOpen((v) => !v)}
        sheetTheme={sheetTheme}
        onToggleSheetTheme={() => setSheetTheme((t) => (t === 'light' ? 'dark' : 'light'))}
        songCount={songs.length}
      />

      <main className="workspace">
        <TrackSidebar
          song={activeSong}
          isDemo={isDemo}
          tracks={tracks}
          activeTrackIndex={activeTrackIndex}
          onSelectTrack={handleSelectTrack}
          onToggleMute={handleTrackMute}
          onToggleSolo={handleTrackSolo}
          onChangeVolume={handleTrackVolume}
          onAttachTab={() => void handleAttachTabToActive()}
          onAttachAudio={() => void handleAttachAudioToActive()}
          onRevealFolder={() => void window.localTab.revealLibraryFolder(activeSong.id)}
          onOpenExternal={(url) => void window.localTab.openExternal(url)}
          onSearchSongsterr={handleFindTabForActive}
        />

        <section className="tab-stage">
          {/* Stage Toolbar (MP3 Sync + Tab/Notation toggle) */}
          {hasTabData && (
            <div className="stage-toolbar">
              <div className="sync-group">
                <div className="segmented" title="Show tablature only (Songsterr style) or include standard notation">
                  <button
                    type="button"
                    className={!showStandardNotation ? 'active' : ''}
                    onClick={() => setShowStandardNotation(false)}
                  >
                    Tab Only
                  </button>
                  <button
                    type="button"
                    className={showStandardNotation ? 'active' : ''}
                    onClick={() => setShowStandardNotation(true)}
                  >
                    + Notes
                  </button>
                </div>
                {!isDemo && hasBackingTrack && (
                  <>
                    <span className="badge ok">
                      <Music size={10} />
                      {activeSong.syncPoints && activeSong.syncPoints.length > 1
                        ? `Synced · ${activeSong.syncPoints.length} pts`
                        : 'MP3 Synced'}
                    </span>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ padding: '4px 9px', fontSize: 11.5 }}
                      disabled={isAutoSyncing}
                      onClick={() => void handleAutoSync()}
                      title="Analyze MP3 drum/chord onsets and lock every bar to the real recording tempo"
                    >
                      <Sparkles size={12} />
                      {isAutoSyncing ? 'Syncing...' : 'Auto-Sync'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      style={{ padding: '4px 9px', fontSize: 11.5 }}
                      onClick={() => void handlePinBarHere()}
                      title="Pin the current bar to the exact current MP3 timestamp"
                    >
                      Pin Bar
                    </button>
                    <div className="offset-control" title="Adjust where tab beat 1 starts inside the MP3">
                      <span style={{ color: 'var(--text-muted)', paddingRight: 4 }}>Offset</span>
                      <button type="button" onClick={() => void handleAdjustOffset(activeSong.audioOffsetMs - 100)}>
                        -100
                      </button>
                      <button type="button" onClick={() => void handleAdjustOffset(activeSong.audioOffsetMs - 20)}>
                        -20
                      </button>
                      <span className="offset-value">{activeSong.audioOffsetMs} ms</span>
                      <button type="button" onClick={() => void handleAdjustOffset(activeSong.audioOffsetMs + 20)}>
                        +20
                      </button>
                      <button type="button" onClick={() => void handleAdjustOffset(activeSong.audioOffsetMs + 100)}>
                        +100
                      </button>
                    </div>
                  </>
                )}
              </div>
              <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                Space: Play/Pause · C: Count-in · M: Click · L: Loop
              </span>
            </div>
          )}

          {hasTabData ? (
            <TabViewer
              ref={viewerRef}
              sourceKey={activeSong.id + (activeSong.tabFile ?? '')}
              alphaTex={isDemo ? DEMO_ALPHATEX : undefined}
              tabBytes={isDemo ? undefined : tabBytes}
              audioBytes={isDemo ? undefined : audioBytes}
              audioOffsetMs={activeSong.audioOffsetMs}
              syncPoints={activeSong.syncPoints}
              audioMode={audioMode}
              sheetTheme={sheetTheme}
              showStandardNotation={showStandardNotation}
              speed={speed}
              countInEnabled={countInEnabled}
              metronomeEnabled={metronomeEnabled}
              loopEnabled={loopEnabled}
              masterVolume={masterVolume}
              onScoreLoaded={({ tracks: loadedTracks, activeTrackIndex: idx, bpm: loadedBpm, hasBackingTrack: bt }) => {
                setTracks(loadedTracks);
                setActiveTrackIndex(idx);
                setBpm(loadedBpm);
                setHasBackingTrack(bt);
                // Automatically align unsynced songs once on first load using ffmpeg onset tracking.
                if (
                  !isDemo &&
                  bt &&
                  activeSong.audioOffsetMs === 0 &&
                  (!activeSong.syncPoints || activeSong.syncPoints.length <= 1) &&
                  !autoSyncedSongIdsRef.current.has(activeSong.id)
                ) {
                  autoSyncedSongIdsRef.current.add(activeSong.id);
                  window.setTimeout(() => {
                    void handleAutoSync();
                  }, 150);
                }
              }}
              onPlayerReadyChange={setIsReady}
              onPlayStateChange={setIsPlaying}
              onPositionChange={(cur, end) => {
                setCurrentTimeMs(cur);
                setEndTimeMs(end);
              }}
              onError={(msg) => showToast(msg)}
            />
          ) : (
            <div className="empty-tab-state">
              <div className="empty-tab-card">
                <FileMusic size={34} color="var(--accent)" />
                <h2>Attach a Guitar Pro (.gp) Tab</h2>
                <p>
                  {activeSong.audioFile
                    ? `Audio (${activeSong.audioFile}) is ready locally for "${activeSong.title}". Drop a .gp, .gp5, .gpx, or .gp8 tab file here to follow along with synced playback.`
                    : `Drop a Guitar Pro file (.gp, .gp5, .gpx, .gp8) or MusicXML file onto this window to start practicing.`}
                </p>

                {audioUrl && (
                  <audio
                    controls
                    src={audioUrl}
                    style={{ width: '100%', marginBottom: 16 }}
                  />
                )}

                <div className="empty-actions">
                  <button type="button" className="btn btn-primary" onClick={() => void handleAttachTabToActive()}>
                    <Upload size={14} />
                    Choose .gp Tab File
                  </button>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() =>
                      activeSong.songsterrUrl
                        ? void window.localTab.openExternal(activeSong.songsterrUrl)
                        : handleFindTabForActive()
                    }
                  >
                    <ExternalLink size={14} />
                    {activeSong.songsterrUrl ? 'Open on Songsterr' : 'Search Songsterr'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {isDraggingOver && (
            <div className="drop-overlay">
              <Upload size={32} color="var(--accent)" />
              <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--text-primary)' }}>
                Drop .gp Tab or .mp3 Audio
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                Saved directly into your local LocalTab library folder
              </div>
            </div>
          )}
        </section>

        {isLibraryOpen && (
          <LibraryDrawer
            songs={songs}
            activeSongId={activeSong.id}
            onSelectSong={(song) => void loadSongIntoPlayer(song)}
            onDeleteSong={(id) => void handleDeleteSong(id)}
            onOpenAddModal={() => {
              setAddModalInitialUrl(undefined);
              setAddModalAutoStart(false);
              setAddModalOpen(true);
            }}
            onRevealLibrary={() => void window.localTab.revealLibraryFolder()}
            onClose={() => setIsLibraryOpen(false)}
          />
        )}
      </main>

      <TransportBar
        isReady={hasTabData && isReady}
        isPlaying={isPlaying}
        currentTimeMs={currentTimeMs}
        endTimeMs={endTimeMs}
        bpm={bpm}
        speed={speed}
        countInEnabled={countInEnabled}
        metronomeEnabled={metronomeEnabled}
        loopEnabled={loopEnabled}
        masterVolume={masterVolume}
        audioMode={audioMode}
        hasBackingTrack={hasBackingTrack}
        onTogglePlay={() => viewerRef.current?.togglePlay()}
        onStop={() => viewerRef.current?.stop()}
        onSeek={(ms) => viewerRef.current?.seek(ms)}
        onChangeSpeed={setSpeed}
        onToggleCountIn={() => setCountInEnabled((v) => !v)}
        onToggleMetronome={() => setMetronomeEnabled((v) => !v)}
        onToggleLoop={() => setLoopEnabled((v) => !v)}
        onChangeVolume={setMasterVolume}
        onChangeAudioMode={setAudioMode}
      />

      {addModalOpen && (
        <AddSongModal
          initialUrl={addModalInitialUrl}
          autoStartDownload={addModalAutoStart}
          toolStatus={toolStatus}
          onRefreshTools={() => void refreshTools()}
          onSongSaved={(song) => {
            void refreshLibrary();
            if (activeSong.id === song.id) {
              void loadSongIntoPlayer(song);
            }
          }}
          onSongReady={(song) => {
            void refreshLibrary();
            void loadSongIntoPlayer(song);
          }}
          onClose={() => {
            setAddModalOpen(false);
            setAddModalInitialUrl(undefined);
            setAddModalAutoStart(false);
          }}
        />
      )}

      {toast && <div className="toast">{toast}</div>}
    </div>
  );
}
