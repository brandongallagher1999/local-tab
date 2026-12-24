import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import * as alphaTab from '@coderline/alphatab';
import type { AudioMode, SheetTheme, SyncPointData, TrackInfo } from '../types';
import { startWebAudioCountIn, type CountInController } from '../utils/countIn';

const TRACK_COLORS = [
  '#38bdf8',
  '#f59e0b',
  '#22c55e',
  '#a78bfa',
  '#fb7185',
  '#2dd4bf',
  '#f97316',
  '#60a5fa',
];

export interface TabViewerHandle {
  togglePlay: () => void;
  stop: () => void;
  seek: (timeMs: number) => void;
  seekRelative: (deltaMs: number) => void;
  selectTrack: (index: number) => void;
  setTrackMute: (index: number, muted: boolean) => void;
  setTrackSolo: (index: number, solo: boolean) => void;
  setTrackVolume: (index: number, volume: number) => void;
  setSpeed: (speed: number) => void;
  setCountIn: (enabled: boolean) => void;
  setMetronome: (enabled: boolean) => void;
  setLoop: (enabled: boolean) => void;
  setMasterVolume: (volume: number) => void;
  getCurrentTimeMs: () => number;
  getBarStartsMs: () => number[];
  getCurrentBarIndex: () => number;
}

interface TabViewerProps {
  sourceKey: string;
  alphaTex?: string;
  tabBytes?: Uint8Array | null;
  audioBytes?: Uint8Array | null;
  audioOffsetMs: number;
  syncPoints?: SyncPointData[];
  audioMode: AudioMode;
  sheetTheme: SheetTheme;
  showStandardNotation?: boolean;
  speed: number;
  countInEnabled: boolean;
  metronomeEnabled: boolean;
  loopEnabled: boolean;
  masterVolume: number;
  onScoreLoaded: (info: {
    tracks: TrackInfo[];
    activeTrackIndex: number;
    bpm: number;
    hasBackingTrack: boolean;
  }) => void;
  onPlayerReadyChange: (ready: boolean) => void;
  onPlayStateChange: (playing: boolean) => void;
  onPositionChange: (currentTimeMs: number, endTimeMs: number) => void;
  onError: (message: string) => void;
}

function applyThemeResources(settings: alphaTab.Settings, theme: SheetTheme) {
  const res = settings.display.resources;
  if (theme === 'dark') {
    res.mainGlyphColor = new alphaTab.model.Color(232, 238, 247, 255);
    res.secondaryGlyphColor = new alphaTab.model.Color(168, 180, 198, 140);
    res.scoreInfoColor = new alphaTab.model.Color(238, 242, 247, 255);
    res.staffLineColor = new alphaTab.model.Color(74, 86, 108, 255);
    res.barSeparatorColor = new alphaTab.model.Color(92, 106, 130, 255);
    res.barNumberColor = new alphaTab.model.Color(56, 189, 248, 255);
  } else {
    res.mainGlyphColor = new alphaTab.model.Color(18, 22, 29, 255);
    res.secondaryGlyphColor = new alphaTab.model.Color(18, 22, 29, 110);
    res.scoreInfoColor = new alphaTab.model.Color(18, 22, 29, 255);
    res.staffLineColor = new alphaTab.model.Color(165, 165, 165, 255);
    res.barSeparatorColor = new alphaTab.model.Color(34, 34, 34, 255);
    res.barNumberColor = new alphaTab.model.Color(2, 132, 199, 255);
  }
}

function computeBarStartsMs(score: alphaTab.model.Score): number[] {
  let bpm = score.tempo || 120;
  let ms = 0;
  const starts: number[] = [];
  for (let i = 0; i < score.masterBars.length; i++) {
    const mb = score.masterBars[i];
    if (mb.tempoAutomation?.value) {
      bpm = mb.tempoAutomation.value;
    }
    starts.push(ms);
    const beats = mb.timeSignatureNumerator * (4 / mb.timeSignatureDenominator);
    ms += beats * (60000 / bpm);
  }
  return starts;
}

function applyScoreSyncPoints(
  score: alphaTab.model.Score,
  offsetMs: number,
  syncPoints?: SyncPointData[]
) {
  if (!score.masterBars || score.masterBars.length === 0) return;
  for (const mb of score.masterBars) {
    mb.syncPoints = undefined;
  }

  const normalized: SyncPointData[] = [];
  if (syncPoints && syncPoints.length > 0) {
    const sorted = [...syncPoints]
      .filter((p) => p.barIndex >= 0 && p.barIndex < score.masterBars.length)
      .sort((a, b) => a.barIndex - b.barIndex);
    let lastBar = -1;
    let lastMs = -1;
    for (const p of sorted) {
      const ms = Math.max(0, Math.round(p.millisecondOffset));
      if (p.barIndex <= lastBar || ms <= lastMs) continue;
      normalized.push({ barIndex: p.barIndex, millisecondOffset: ms });
      lastBar = p.barIndex;
      lastMs = ms;
    }
  }

  if (normalized.length === 0) {
    normalized.push({ barIndex: 0, millisecondOffset: Math.max(0, Math.round(offsetMs)) });
  } else if (normalized[0].barIndex !== 0) {
    const bar0Ms = Math.max(0, Math.round(offsetMs));
    if (bar0Ms < normalized[0].millisecondOffset) {
      normalized.unshift({ barIndex: 0, millisecondOffset: bar0Ms });
    }
  }

  for (const pt of normalized) {
    const bar = score.masterBars[pt.barIndex];
    const auto = new alphaTab.model.Automation();
    auto.type = alphaTab.model.AutomationType.SyncPoint;
    auto.ratioPosition = 0;
    const data = new alphaTab.model.SyncPointData();
    data.barOccurence = 0;
    data.millisecondOffset = pt.millisecondOffset;
    auto.syncPointValue = data;
    bar.syncPoints = [auto];
  }
}

function resolveStaveProfile(
  track: alphaTab.model.Track | undefined,
  showStandardNotation: boolean
): alphaTab.StaveProfile {
  if (track && (track.isPercussion || !track.staves[0]?.showTablature)) {
    return alphaTab.StaveProfile.Score;
  }
  return showStandardNotation ? alphaTab.StaveProfile.ScoreTab : alphaTab.StaveProfile.Tab;
}

export const TabViewer = forwardRef<TabViewerHandle, TabViewerProps>(function TabViewer(
  {
    sourceKey,
    alphaTex,
    tabBytes,
    audioBytes,
    audioOffsetMs,
    syncPoints,
    audioMode,
    sheetTheme,
    showStandardNotation = false,
    speed,
    countInEnabled,
    metronomeEnabled,
    loopEnabled,
    masterVolume,
    onScoreLoaded,
    onPlayerReadyChange,
    onPlayStateChange,
    onPositionChange,
    onError,
  },
  ref
) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const surfaceRef = useRef<HTMLDivElement>(null);
  const apiRef = useRef<alphaTab.AlphaTabApi | null>(null);
  const scoreRef = useRef<alphaTab.model.Score | null>(null);
  const currentTimeRef = useRef(0);
  const lastAudioModeRef = useRef<AudioMode>(audioMode);
  const isPlayingRef = useRef(false);
  const countInCtrlRef = useRef<CountInController | null>(null);
  const pendingPauseRestoreRef = useRef<number | null>(null);
  const pendingRenderRestoreRef = useRef<{ timeMs: number; wasPlaying: boolean } | null>(null);
  const lastSeekGuardRef = useRef<{ wallMs: number; until: number } | null>(null);
  const pendingScrollTimerRef = useRef<number | null>(null);
  const prevSpeedRef = useRef(speed);
  const propsRef = useRef({
    audioMode,
    countInEnabled,
    speed,
    masterVolume,
    showStandardNotation,
  });
  propsRef.current = { audioMode, countInEnabled, speed, masterVolume, showStandardNotation };

  const [isRendering, setIsRendering] = useState(false);
  const [countInBeat, setCountInBeat] = useState<{ beat: number; total: number } | null>(null);

  const getBackingTrackAudioMs = (): number | null => {
    const audioEl = document.querySelector('audio');
    if (!audioEl || !Number.isFinite(audioEl.currentTime)) return null;
    return audioEl.currentTime * 1000;
  };

  const snapCursorTransition = () => {
    const beatCursor = surfaceRef.current?.querySelector('.at-cursor-beat') as HTMLElement | null;
    if (beatCursor) {
      beatCursor.style.transition = 'none';
    }
  };

  /** Convert real song time (independent of playbackSpeed) to alphaTab wall time. */
  const songMsToWallMs = (songMs: number): number => {
    const spd = Math.max(0.1, propsRef.current.speed);
    return Math.max(0, songMs) / spd;
  };

  /** Convert alphaTab wall time back to real song time (independent of playbackSpeed). */
  const wallMsToSongMs = (wallMs: number): number => {
    const spd = Math.max(0.1, propsRef.current.speed);
    return Math.max(0, wallMs) * spd;
  };

  const scheduleScrollToCursor = (api: alphaTab.AlphaTabApi) => {
    if (pendingScrollTimerRef.current !== null) {
      window.clearTimeout(pendingScrollTimerRef.current);
    }
    // Wait briefly for alphaTab's internal beginInvoke() to place .at-cursor-beat, then scroll directly
    // so large jumps always land on the exact target measure with upcoming bars visible below.
    pendingScrollTimerRef.current = window.setTimeout(() => {
      pendingScrollTimerRef.current = null;
      if (apiRef.current !== api) return;
      const vp = viewportRef.current;
      const bc = surfaceRef.current?.querySelector('.at-cursor-beat') as HTMLElement | null;
      if (vp && bc) {
        const vpRect = vp.getBoundingClientRect();
        const bcRect = bc.getBoundingClientRect();
        if (bcRect.height > 2) {
          const targetTop = vp.scrollTop + (bcRect.top - vpRect.top) - vp.clientHeight * 0.28;
          vp.scrollTop = Math.max(0, targetTop);
          return;
        }
      }
      api.scrollToCursor();
    }, 60);
  };

  const seekWallMs = (wallMs: number) => {
    const api = apiRef.current;
    if (!api) return;
    const clamped = Math.max(0, wallMs);
    pendingRenderRestoreRef.current = null;
    pendingPauseRestoreRef.current = null;
    currentTimeRef.current = clamped;
    lastSeekGuardRef.current = { wallMs: clamped, until: Date.now() + 260 };
    snapCursorTransition();
    api.timePosition = clamped;
    scheduleScrollToCursor(api);
  };

  const cancelCountIn = () => {
    if (countInCtrlRef.current) {
      countInCtrlRef.current.cancel();
      countInCtrlRef.current = null;
    }
    setCountInBeat(null);
  };

  const applyEffectiveCountIn = (api: alphaTab.AlphaTabApi, enabled: boolean) => {
    // alphaTab 1.9 BackingTrackPlayer hangs in fillMidiEventQueueToEndTime if built-in countInVolume > 0.
    // Backing-track mode uses our Web Audio count-in instead.
    const isBacking = api.settings.player.playerMode === alphaTab.PlayerMode.EnabledBackingTrack;
    api.countInVolume = isBacking ? 0 : enabled ? 1.0 : 0;
  };

  const callbacksRef = useRef({
    onScoreLoaded,
    onPlayerReadyChange,
    onPlayStateChange,
    onPositionChange,
    onError,
  });
  callbacksRef.current = {
    onScoreLoaded,
    onPlayerReadyChange,
    onPlayStateChange,
    onPositionChange,
    onError,
  };

  useImperativeHandle(ref, () => ({
    togglePlay() {
      const api = apiRef.current;
      if (!api) return;
      if (countInCtrlRef.current) {
        cancelCountIn();
        return;
      }
      const isBacking = api.settings.player.playerMode === alphaTab.PlayerMode.EnabledBackingTrack;
      if (isPlayingRef.current) {
        // alphaTab 1.9's _onPlayerStateChanged rewinds tickPosition to the start of the current beat/rest on pause.
        // Snapshot the exact timestamp first so pausing never jumps the MP3 backwards.
        pendingPauseRestoreRef.current = currentTimeRef.current;
        api.pause();
        return;
      }
      if (isBacking && propsRef.current.countInEnabled) {
        api.countInVolume = 0;
        const score = scoreRef.current;
        const baseBpm = score?.masterBars[0]?.tempoAutomation?.value ?? score?.tempo ?? 120;
        const beats = score?.masterBars[0]?.timeSignatureNumerator ?? 4;
        countInCtrlRef.current = startWebAudioCountIn({
          bpm: baseBpm * propsRef.current.speed,
          beats,
          volume: propsRef.current.masterVolume,
          onBeat: (beat, total) => setCountInBeat({ beat, total }),
          onComplete: () => {
            countInCtrlRef.current = null;
            setCountInBeat(null);
            if (apiRef.current) {
              apiRef.current.countInVolume = 0;
              apiRef.current.play();
            }
          },
        });
        return;
      }
      api.play();
    },
    stop() {
      cancelCountIn();
      pendingPauseRestoreRef.current = null;
      lastSeekGuardRef.current = null;
      currentTimeRef.current = 0;
      const api = apiRef.current;
      if (!api) return;
      snapCursorTransition();
      api.stop();
    },
    seek(songTimeMs: number) {
      seekWallMs(songMsToWallMs(songTimeMs));
    },
    seekRelative(deltaSongMs: number) {
      const curSongMs = wallMsToSongMs(currentTimeRef.current);
      seekWallMs(songMsToWallMs(curSongMs + deltaSongMs));
    },
    selectTrack(index: number) {
      const api = apiRef.current;
      const score = scoreRef.current;
      if (!api || !score) return;
      const track = score.tracks[index];
      if (!track) return;
      pendingRenderRestoreRef.current = {
        timeMs: currentTimeRef.current,
        wasPlaying: isPlayingRef.current,
      };
      api.settings.display.staveProfile = resolveStaveProfile(track, propsRef.current.showStandardNotation);
      api.updateSettings();
      api.renderTracks([track]);
    },
    setTrackMute(index: number, muted: boolean) {
      const api = apiRef.current;
      const score = scoreRef.current;
      if (!api || !score) return;
      const track = score.tracks[index];
      if (track) api.changeTrackMute([track], muted);
    },
    setTrackSolo(index: number, solo: boolean) {
      const api = apiRef.current;
      const score = scoreRef.current;
      if (!api || !score) return;
      const track = score.tracks[index];
      if (track) api.changeTrackSolo([track], solo);
    },
    setTrackVolume(index: number, volume: number) {
      const api = apiRef.current;
      const score = scoreRef.current;
      if (!api || !score) return;
      const track = score.tracks[index];
      if (track) api.changeTrackVolume([track], volume);
    },
    setSpeed(nextSpeed: number) {
      const api = apiRef.current;
      if (api) api.playbackSpeed = nextSpeed;
    },
    setCountIn(enabled: boolean) {
      const api = apiRef.current;
      if (api) applyEffectiveCountIn(api, enabled);
    },
    setMetronome(enabled: boolean) {
      const api = apiRef.current;
      if (api) api.metronomeVolume = enabled ? 1.0 : 0;
    },
    setLoop(enabled: boolean) {
      const api = apiRef.current;
      if (api) api.isLooping = enabled;
    },
    setMasterVolume(volume: number) {
      const api = apiRef.current;
      if (api) api.masterVolume = volume;
    },
    getCurrentTimeMs() {
      const api = apiRef.current;
      if (api?.settings.player.playerMode === alphaTab.PlayerMode.EnabledBackingTrack) {
        const audioMs = getBackingTrackAudioMs();
        if (audioMs !== null) return audioMs;
      }
      return wallMsToSongMs(currentTimeRef.current);
    },
    getBarStartsMs() {
      const score = scoreRef.current;
      return score ? computeBarStartsMs(score) : [];
    },
    getCurrentBarIndex() {
      const score = scoreRef.current;
      if (!score) return 0;
      const starts = computeBarStartsMs(score);
      const songMs = wallMsToSongMs(currentTimeRef.current);
      let idx = 0;
      for (let i = 0; i < starts.length; i++) {
        if (starts[i] <= songMs) idx = i;
        else break;
      }
      return idx;
    },
  }));

  // Initialize alphaTab once
  useEffect(() => {
    const surface = surfaceRef.current;
    const viewport = viewportRef.current;
    if (!surface || !viewport) return;

    const settings = new alphaTab.Settings();
    settings.core.engine = 'svg';
    settings.core.fontDirectory = './font/';
    settings.core.useWorkers = true;
    settings.display.layoutMode = alphaTab.LayoutMode.Page;
    settings.display.staveProfile = showStandardNotation
      ? alphaTab.StaveProfile.ScoreTab
      : alphaTab.StaveProfile.Tab;
    settings.display.scale = 1.05;
    settings.display.stretchForce = 0.9;
    settings.display.padding = [20, 20, 20, 20];
    settings.player.enablePlayer = true;
    settings.player.enableCursor = true;
    settings.player.enableAnimatedBeatCursor = true;
    settings.player.enableElementHighlighting = true;
    settings.player.enableUserInteraction = true;
    settings.player.soundFont = './soundfont/sonivox.sf2';
    settings.player.scrollElement = viewport;
    settings.player.scrollMode = alphaTab.ScrollMode.Continuous;
    settings.player.scrollOffsetY = -72;
    settings.player.playerMode = alphaTab.PlayerMode.EnabledAutomatic;

    applyThemeResources(settings, sheetTheme);

    const api = new alphaTab.AlphaTabApi(surface, settings);
    apiRef.current = api;

    api.renderStarted.on(() => setIsRendering(true));
    api.renderFinished.on(() => {
      setIsRendering(false);
      const pending = pendingRenderRestoreRef.current;
      if (pending) {
        pendingRenderRestoreRef.current = null;
        if (pending.wasPlaying) {
          scheduleScrollToCursor(api);
        } else {
          // Use currentTimeRef (latest user position) rather than a stale snapshot from before render started.
          const restoreMs = currentTimeRef.current;
          snapCursorTransition();
          api.timePosition = restoreMs;
          scheduleScrollToCursor(api);
        }
      }
    });

    api.playerReady.on(() => {
      callbacksRef.current.onPlayerReadyChange(true);
    });

    api.playerStateChanged.on((args) => {
      const playing = args.state === alphaTab.synth.PlayerState.Playing;
      isPlayingRef.current = playing;

      if (!playing && !args.stopped) {
        // Undo alphaTab 1.9's automatic rewind to the start of the current beat/rest on pause.
        const savedMs = pendingPauseRestoreRef.current;
        pendingPauseRestoreRef.current = null;
        if (savedMs !== null && savedMs >= 0) {
          currentTimeRef.current = savedMs;
          api.timePosition = savedMs;
        }
      } else {
        pendingPauseRestoreRef.current = null;
      }

      callbacksRef.current.onPlayStateChange(playing);
    });

    api.playerPositionChanged.on((args) => {
      // Ignore the single transient rewind event emitted by alphaTab during pause restoration.
      if (pendingPauseRestoreRef.current !== null && !isPlayingRef.current) {
        return;
      }
      // Ignore stale in-flight ticks from before an async MP3 seek settles.
      const guard = lastSeekGuardRef.current;
      if (guard && !args.isSeek) {
        if (Date.now() < guard.until) {
          if (Math.abs(args.currentTime - guard.wallMs) > 600) {
            return;
          }
          lastSeekGuardRef.current = null;
        } else {
          lastSeekGuardRef.current = null;
        }
      } else if (args.isSeek) {
        snapCursorTransition();
        scheduleScrollToCursor(api);
      }
      currentTimeRef.current = args.currentTime;
      // Report speed-normalized real song time so 1:00 on the slider is always 1:00 in the song.
      callbacksRef.current.onPositionChange(
        wallMsToSongMs(args.currentTime),
        wallMsToSongMs(args.endTime)
      );
    });

    api.beatMouseUp.on(() => {
      // When user clicks directly on a beat in the tab, clear any stale seek/render guards and snap the cursor cleanly.
      lastSeekGuardRef.current = null;
      pendingPauseRestoreRef.current = null;
      pendingRenderRestoreRef.current = null;
      snapCursorTransition();
    });

    api.scoreLoaded.on((score) => {
      scoreRef.current = score;
      const tracks: TrackInfo[] = score.tracks.map((track, idx) => ({
        index: idx,
        name: track.name || `Track ${idx + 1}`,
        shortName: track.shortName || track.name || `T${idx + 1}`,
        program: track.playbackInfo?.program ?? 0,
        isPercussion: track.isPercussion,
        isMuted: track.playbackInfo?.isMute ?? false,
        isSolo: track.playbackInfo?.isSolo ?? false,
        volume: (track.playbackInfo?.volume ?? 15) / 16,
        color: TRACK_COLORS[idx % TRACK_COLORS.length],
      }));
      const firstTempo = score.masterBars[0]?.tempoAutomation?.value ?? score.tempo ?? 0;
      const hasBackingTrack = Boolean(score.backingTrack?.rawAudioFile?.byteLength);
      callbacksRef.current.onScoreLoaded({
        tracks,
        activeTrackIndex: 0,
        bpm: firstTempo,
        hasBackingTrack,
      });
    });

    api.error.on((err) => {
      setIsRendering(false);
      callbacksRef.current.onError(err instanceof Error ? err.message : String(err));
    });

    return () => {
      cancelCountIn();
      if (pendingScrollTimerRef.current !== null) {
        window.clearTimeout(pendingScrollTimerRef.current);
        pendingScrollTimerRef.current = null;
      }
      api.destroy();
      apiRef.current = null;
      scoreRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load score when source changes
  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    if (!alphaTex && !tabBytes) return;

    try {
      setIsRendering(true);
      callbacksRef.current.onPlayerReadyChange(false);
      currentTimeRef.current = 0;

      const parseSettings = new alphaTab.Settings();
      let score: alphaTab.model.Score;

      if (tabBytes) {
        score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(tabBytes, parseSettings);
      } else {
        const importer = new alphaTab.importer.AlphaTexImporter();
        importer.initFromString(alphaTex!, parseSettings);
        score = importer.readScore();
      }

      const hasExternalAudio = Boolean(audioBytes && audioBytes.byteLength > 0);
      if (hasExternalAudio && audioBytes) {
        const backing = new alphaTab.model.BackingTrack();
        backing.rawAudioFile = audioBytes;
        score.backingTrack = backing;
        applyScoreSyncPoints(score, audioOffsetMs, syncPoints);
      }

      const hasAnyBacking = Boolean(score.backingTrack?.rawAudioFile?.byteLength);
      api.settings.player.playerMode =
        hasAnyBacking && audioMode === 'backingTrack'
          ? alphaTab.PlayerMode.EnabledBackingTrack
          : alphaTab.PlayerMode.EnabledSynthesizer;
      lastAudioModeRef.current = hasAnyBacking ? audioMode : 'synth';

      api.settings.display.staveProfile = resolveStaveProfile(score.tracks[0], showStandardNotation);
      api.updateSettings();
      api.renderScore(score, [0]);

      cancelCountIn();
      api.playbackSpeed = speed;
      applyEffectiveCountIn(api, countInEnabled);
      api.metronomeVolume = metronomeEnabled ? 1.0 : 0;
      api.isLooping = loopEnabled;
      api.masterVolume = masterVolume;
    } catch (err) {
      setIsRendering(false);
      callbacksRef.current.onError(
        err instanceof Error ? `Failed to parse tab file: ${err.message}` : 'Failed to parse tab file.'
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey, alphaTex, tabBytes, audioBytes]);

  // Apply theme changes live
  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    applyThemeResources(api.settings, sheetTheme);
    api.updateSettings();
    if (scoreRef.current) {
      api.render();
    }
  }, [sheetTheme]);

  // Apply notation profile toggle live
  useEffect(() => {
    const api = apiRef.current;
    const score = scoreRef.current;
    if (!api || !score) return;
    const activeTrack = api.tracks?.[0] ?? score.tracks[0];
    const nextProfile = resolveStaveProfile(activeTrack, showStandardNotation);
    if (api.settings.display.staveProfile !== nextProfile) {
      api.settings.display.staveProfile = nextProfile;
      api.updateSettings();
      api.render();
    }
  }, [showStandardNotation]);

  // Apply audio offset / multi-point sync updates live
  useEffect(() => {
    const api = apiRef.current;
    const score = scoreRef.current;
    if (!api || !score || !score.backingTrack?.rawAudioFile?.byteLength) return;
    applyScoreSyncPoints(score, audioOffsetMs, syncPoints);
    api.updateSyncPoints();
  }, [audioOffsetMs, syncPoints]);

  // Switch between MP3 backing track and Synth live
  useEffect(() => {
    const api = apiRef.current;
    const score = scoreRef.current;
    if (!api || !score) return;
    if (lastAudioModeRef.current === audioMode) return;
    lastAudioModeRef.current = audioMode;

    const resumeTime = currentTimeRef.current;
    const hasBacking = Boolean(score.backingTrack?.rawAudioFile?.byteLength);
    cancelCountIn();
    pendingPauseRestoreRef.current = null;
    pendingRenderRestoreRef.current = { timeMs: resumeTime, wasPlaying: false };
    api.stop();
    api.settings.player.playerMode =
      hasBacking && audioMode === 'backingTrack'
        ? alphaTab.PlayerMode.EnabledBackingTrack
        : alphaTab.PlayerMode.EnabledSynthesizer;
    applyEffectiveCountIn(api, countInEnabled);
    api.updateSettings();
    api.renderScore(score, [0]);
  }, [audioMode]);

  // Sync scalar player controls
  useEffect(() => {
    const api = apiRef.current;
    const oldSpeed = prevSpeedRef.current;
    prevSpeedRef.current = speed;
    if (!api) return;
    const prevSongMs = currentTimeRef.current * Math.max(0.1, oldSpeed);
    api.playbackSpeed = speed;
    // Update currentTimeRef to match alphaTab's rescaled wall clock for the new speed.
    currentTimeRef.current = prevSongMs / Math.max(0.1, speed);
  }, [speed]);

  useEffect(() => {
    const api = apiRef.current;
    if (api) applyEffectiveCountIn(api, countInEnabled);
  }, [countInEnabled]);

  useEffect(() => {
    const api = apiRef.current;
    if (api) api.metronomeVolume = metronomeEnabled ? 1.0 : 0;
  }, [metronomeEnabled]);

  useEffect(() => {
    const api = apiRef.current;
    if (api) api.isLooping = loopEnabled;
  }, [loopEnabled]);

  useEffect(() => {
    const api = apiRef.current;
    if (api) api.masterVolume = masterVolume;
  }, [masterVolume]);

  return (
    <div ref={viewportRef} className={`tab-viewport theme-${sheetTheme}`}>
      {isRendering && <div className="loading-pill">Rendering tablature...</div>}
      {countInBeat && (
        <div className="countin-overlay">
          Count-In: {countInBeat.beat} / {countInBeat.total}
        </div>
      )}
      <div className="tab-paper">
        <div ref={surfaceRef} />
      </div>
    </div>
  );
});
