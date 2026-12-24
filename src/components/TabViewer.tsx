import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react';
import * as alphaTab from '@coderline/alphatab';
import type { AudioMode, SheetTheme, SyncPointData, TrackInfo } from '../types';
import {
  beatToAudioMs,
  buildBarTimeline,
  computeBarStartsMs,
  lookupCursorAtAudioMs,
  type BarTimelineEntry,
} from '../utils/audioSync';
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
  const audioRef = useRef<HTMLAudioElement>(null);
  const blobUrlRef = useRef<string | null>(null);

  const apiRef = useRef<alphaTab.AlphaTabApi | null>(null);
  const scoreRef = useRef<alphaTab.model.Score | null>(null);
  const timelineRef = useRef<BarTimelineEntry[]>([]);
  const lastBarYRef = useRef<number>(-1);
  const lastBarIndexRef = useRef<number>(0);
  const lastUiReportRef = useRef<number>(0);
  const pendingTrackScrollRef = useRef(false);
  const rafIdRef = useRef<number | null>(null);

  // Direct overlay cursor elements injected into .at-surface (MP3 mode)
  const mp3BarElRef = useRef<HTMLDivElement | null>(null);
  const mp3BeatElRef = useRef<HTMLDivElement | null>(null);

  // Synth-mode fallback state
  const synthTimeRef = useRef(0);
  const prevSpeedRef = useRef(speed);
  const isPlayingRef = useRef(false);
  const countInCtrlRef = useRef<CountInController | null>(null);

  const hasExternalAudio = Boolean(audioBytes && audioBytes.byteLength > 0);
  const isMp3Clock = hasExternalAudio && audioMode === 'backingTrack';

  const propsRef = useRef({
    audioMode,
    audioOffsetMs,
    syncPoints,
    countInEnabled,
    speed,
    masterVolume,
    showStandardNotation,
    loopEnabled,
    isMp3Clock,
  });
  propsRef.current = {
    audioMode,
    audioOffsetMs,
    syncPoints,
    countInEnabled,
    speed,
    masterVolume,
    showStandardNotation,
    loopEnabled,
    isMp3Clock,
  };

  const [isRendering, setIsRendering] = useState(false);
  const [countInBeat, setCountInBeat] = useState<{ beat: number; total: number } | null>(null);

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

  const cancelCountIn = () => {
    if (countInCtrlRef.current) {
      countInCtrlRef.current.cancel();
      countInCtrlRef.current = null;
    }
    setCountInBeat(null);
  };

  const ensureMp3CursorElements = (): { barEl: HTMLDivElement; beatEl: HTMLDivElement; offsetX: number; offsetY: number } | null => {
    const barEl = mp3BarElRef.current;
    const beatEl = mp3BeatElRef.current;
    const surface = surfaceRef.current?.querySelector('.at-surface') as HTMLElement | null;
    const host = surfaceRef.current?.parentElement as HTMLElement | null;
    if (!barEl || !beatEl || !surface || !host) return null;
    const surfRect = surface.getBoundingClientRect();
    const hostRect = host.getBoundingClientRect();
    return {
      barEl,
      beatEl,
      offsetX: surfRect.left - hostRect.left,
      offsetY: surfRect.top - hostRect.top,
    };
  };

  const hideMp3CursorElements = () => {
    if (mp3BarElRef.current) mp3BarElRef.current.style.display = 'none';
    if (mp3BeatElRef.current) mp3BeatElRef.current.style.display = 'none';
  };

  const scrollToBarY = (barY: number, barHeight: number, force: boolean) => {
    const vp = viewportRef.current;
    const surface = surfaceRef.current?.querySelector('.at-surface') as HTMLElement | null;
    if (!vp || !surface) return;

    const vpRect = vp.getBoundingClientRect();
    const surfaceRect = surface.getBoundingClientRect();
    const absTop = vp.scrollTop + (surfaceRect.top - vpRect.top) + barY;
    const absBottom = absTop + barHeight;

    const viewTop = vp.scrollTop;
    const viewBottom = viewTop + vp.clientHeight;

    if (force || absTop < viewTop + 40 || absBottom > viewBottom - 90) {
      vp.scrollTop = Math.max(0, absTop - vp.clientHeight * 0.25);
    }
  };

  /**
   * Renders the red playhead & bar highlight directly from the real `<audio>` element's
   * `currentTime`. Completely stateless — immune to seeks, pauses, track switches, and speed changes.
   */
  const renderMp3Cursor = (forceScroll: boolean, forceUiUpdate: boolean) => {
    const audio = audioRef.current;
    if (!audio || !propsRef.current.isMp3Clock) {
      hideMp3CursorElements();
      return;
    }
    const timeline = timelineRef.current;
    if (timeline.length === 0) return;

    const els = ensureMp3CursorElements();
    if (!els) return;

    const audioMs = (Number.isFinite(audio.currentTime) ? audio.currentTime : 0) * 1000;
    const pos = lookupCursorAtAudioMs(timeline, audioMs);
    if (!pos) return;

    const { bar, beatX } = pos;
    const bx = els.offsetX + bar.x;
    const by = els.offsetY + bar.y;
    const px = els.offsetX + beatX - 1.5;

    els.barEl.style.display = 'block';
    els.barEl.style.transform = `translate3d(${bx}px, ${by}px, 0)`;
    els.barEl.style.width = `${bar.w}px`;
    els.barEl.style.height = `${bar.h}px`;

    els.beatEl.style.display = 'block';
    els.beatEl.style.transform = `translate3d(${px}px, ${by}px, 0)`;
    els.beatEl.style.height = `${bar.h}px`;

    lastBarIndexRef.current = bar.barIndex;

    if (forceScroll || (lastBarYRef.current !== -1 && Math.abs(bar.y - lastBarYRef.current) > 4)) {
      scrollToBarY(bar.y, bar.h, forceScroll);
    }
    lastBarYRef.current = bar.y;

    const now = performance.now();
    if (forceUiUpdate || now - lastUiReportRef.current > 60) {
      lastUiReportRef.current = now;
      const durMs =
        Number.isFinite(audio.duration) && audio.duration > 0
          ? audio.duration * 1000
          : timeline[timeline.length - 1]?.endAudioMs ?? 0;
      callbacksRef.current.onPositionChange(audioMs, durMs);
    }
  };

  const rebuildTimeline = (forceScroll = false) => {
    const api = apiRef.current;
    const score = scoreRef.current;
    if (!api || !score) {
      timelineRef.current = [];
      return;
    }
    const audio = audioRef.current;
    const audioDurMs =
      audio && Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration * 1000 : 0;
    timelineRef.current = buildBarTimeline(
      score,
      api.renderer?.boundsLookup ?? null,
      audioDurMs,
      propsRef.current.audioOffsetMs,
      propsRef.current.syncPoints
    );
    if (propsRef.current.isMp3Clock) {
      lastBarYRef.current = -1;
      renderMp3Cursor(forceScroll, true);
      if (audioRef.current && !audioRef.current.paused) {
        startRafLoop();
      }
    }
  };

  const startRafLoop = () => {
    if (rafIdRef.current !== null) return;
    const tick = () => {
      if (!propsRef.current.isMp3Clock) {
        rafIdRef.current = null;
        return;
      }
      renderMp3Cursor(false, false);
      if (audioRef.current && !audioRef.current.paused) {
        rafIdRef.current = window.requestAnimationFrame(tick);
      } else {
        rafIdRef.current = null;
      }
    };
    rafIdRef.current = window.requestAnimationFrame(tick);
  };

  const stopRafLoop = () => {
    if (rafIdRef.current !== null) {
      window.cancelAnimationFrame(rafIdRef.current);
      rafIdRef.current = null;
    }
  };

  const seekAudioMs = (targetAudioMs: number, forceScroll = true) => {
    const audio = audioRef.current;
    if (!audio) return;
    const maxMs = Number.isFinite(audio.duration) && audio.duration > 0 ? audio.duration * 1000 : targetAudioMs;
    const clamped = Math.max(0, Math.min(maxMs, targetAudioMs));
    audio.currentTime = clamped / 1000;
    // Immediately place cursor at the exact requested position (zero waiting for browser decode).
    const timeline = timelineRef.current;
    const els = ensureMp3CursorElements();
    if (timeline.length > 0 && els) {
      const pos = lookupCursorAtAudioMs(timeline, clamped);
      if (pos) {
        const { bar, beatX } = pos;
        const bx = els.offsetX + bar.x;
        const by = els.offsetY + bar.y;
        const px = els.offsetX + beatX - 1.5;
        els.barEl.style.display = 'block';
        els.barEl.style.transform = `translate3d(${bx}px, ${by}px, 0)`;
        els.barEl.style.width = `${bar.w}px`;
        els.barEl.style.height = `${bar.h}px`;
        els.beatEl.style.display = 'block';
        els.beatEl.style.transform = `translate3d(${px}px, ${by}px, 0)`;
        els.beatEl.style.height = `${bar.h}px`;
        lastBarIndexRef.current = bar.barIndex;
        lastBarYRef.current = bar.y;
        if (forceScroll) {
          scrollToBarY(bar.y, bar.h, true);
        }
      }
    }
    callbacksRef.current.onPositionChange(clamped, maxMs);
  };

  useImperativeHandle(ref, () => ({
    togglePlay() {
      if (countInCtrlRef.current) {
        cancelCountIn();
        return;
      }

      if (propsRef.current.isMp3Clock) {
        const audio = audioRef.current;
        if (!audio) return;
        if (!audio.paused) {
          audio.pause();
          stopRafLoop();
          renderMp3Cursor(false, true);
          return;
        }
        const beginPlay = () => {
          audio.playbackRate = propsRef.current.speed;
          audio.preservesPitch = true;
          audio.volume = propsRef.current.masterVolume;
          void audio.play().catch((err) => {
            callbacksRef.current.onError(
              err instanceof Error ? err.message : 'Failed to start MP3 playback.'
            );
          });
        };
        if (propsRef.current.countInEnabled) {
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
              beginPlay();
            },
          });
          return;
        }
        beginPlay();
        return;
      }

      // Synth mode
      const api = apiRef.current;
      if (!api) return;
      api.playPause();
    },
    stop() {
      cancelCountIn();
      if (propsRef.current.isMp3Clock) {
        const audio = audioRef.current;
        if (audio) {
          audio.pause();
          stopRafLoop();
          seekAudioMs(0, true);
        }
        return;
      }
      const api = apiRef.current;
      if (api) {
        synthTimeRef.current = 0;
        api.stop();
      }
    },
    seek(songTimeMs: number) {
      if (propsRef.current.isMp3Clock) {
        seekAudioMs(songTimeMs, true);
        return;
      }
      const api = apiRef.current;
      if (!api) return;
      const wallMs = Math.max(0, songTimeMs) / Math.max(0.1, propsRef.current.speed);
      synthTimeRef.current = wallMs;
      api.timePosition = wallMs;
    },
    seekRelative(deltaSongMs: number) {
      if (propsRef.current.isMp3Clock) {
        const audio = audioRef.current;
        if (!audio) return;
        seekAudioMs(audio.currentTime * 1000 + deltaSongMs, true);
        return;
      }
      const api = apiRef.current;
      if (!api) return;
      const curSongMs = synthTimeRef.current * Math.max(0.1, propsRef.current.speed);
      const wallMs = Math.max(0, curSongMs + deltaSongMs) / Math.max(0.1, propsRef.current.speed);
      synthTimeRef.current = wallMs;
      api.timePosition = wallMs;
    },
    selectTrack(index: number) {
      const api = apiRef.current;
      const score = scoreRef.current;
      if (!api || !score) return;
      const track = score.tracks[index];
      if (!track) return;
      pendingTrackScrollRef.current = true;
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
      if (audioRef.current) {
        audioRef.current.playbackRate = nextSpeed;
        audioRef.current.preservesPitch = true;
      }
      const api = apiRef.current;
      if (api) api.playbackSpeed = nextSpeed;
    },
    setCountIn(enabled: boolean) {
      const api = apiRef.current;
      if (api) {
        api.countInVolume = propsRef.current.isMp3Clock ? 0 : enabled ? 1.0 : 0;
      }
    },
    setMetronome(enabled: boolean) {
      const api = apiRef.current;
      if (api) api.metronomeVolume = enabled ? 1.0 : 0;
    },
    setLoop(enabled: boolean) {
      const api = apiRef.current;
      if (api) api.isLooping = enabled;
      if (audioRef.current) audioRef.current.loop = enabled;
    },
    setMasterVolume(volume: number) {
      if (audioRef.current) audioRef.current.volume = volume;
      const api = apiRef.current;
      if (api) api.masterVolume = volume;
    },
    getCurrentTimeMs() {
      if (propsRef.current.isMp3Clock && audioRef.current) {
        return audioRef.current.currentTime * 1000;
      }
      return synthTimeRef.current * Math.max(0.1, propsRef.current.speed);
    },
    getBarStartsMs() {
      const score = scoreRef.current;
      return score ? computeBarStartsMs(score).barStartsMs : [];
    },
    getCurrentBarIndex() {
      if (propsRef.current.isMp3Clock) {
        return lastBarIndexRef.current;
      }
      const score = scoreRef.current;
      if (!score) return 0;
      const { barStartsMs } = computeBarStartsMs(score);
      const songMs = synthTimeRef.current * Math.max(0.1, propsRef.current.speed);
      let idx = 0;
      for (let i = 0; i < barStartsMs.length; i++) {
        if (barStartsMs[i] <= songMs) idx = i;
        else break;
      }
      return idx;
    },
  }));

  // Initialize alphaTab once (used for rendering + Synth mode playback)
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
    settings.player.playerMode = alphaTab.PlayerMode.EnabledSynthesizer;

    applyThemeResources(settings, sheetTheme);

    const api = new alphaTab.AlphaTabApi(surface, settings);
    apiRef.current = api;

    api.renderStarted.on(() => setIsRendering(true));
    api.renderFinished.on(() => {
      setIsRendering(false);
    });
    // postRenderFinished fires AFTER the worker swaps in the new track's boundsLookup!
    api.renderer.postRenderFinished.on(() => {
      const shouldScroll = pendingTrackScrollRef.current;
      pendingTrackScrollRef.current = false;
      rebuildTimeline(shouldScroll);
    });

    api.playerReady.on(() => {
      if (!propsRef.current.isMp3Clock) {
        callbacksRef.current.onPlayerReadyChange(true);
      }
    });

    api.playerStateChanged.on((args) => {
      if (propsRef.current.isMp3Clock) return;
      const playing = args.state === alphaTab.synth.PlayerState.Playing;
      isPlayingRef.current = playing;
      callbacksRef.current.onPlayStateChange(playing);
    });

    api.playerPositionChanged.on((args) => {
      if (propsRef.current.isMp3Clock) return;
      synthTimeRef.current = args.currentTime;
      const spd = Math.max(0.1, propsRef.current.speed);
      callbacksRef.current.onPositionChange(args.currentTime * spd, args.endTime * spd);
    });

    // Clicking any beat on the tab in MP3 mode seeks our `<audio>` clock directly to that beat!
    api.beatMouseUp.on((beat) => {
      if (!propsRef.current.isMp3Clock || !beat) return;
      const mb = beat.voice?.bar?.masterBar;
      if (!mb) return;
      const targetMs = beatToAudioMs(
        timelineRef.current,
        mb.index,
        beat.playbackStart,
        Math.max(1, mb.calculateDuration())
      );
      if (targetMs !== null) {
        seekAudioMs(targetMs, false);
      }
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
      callbacksRef.current.onScoreLoaded({
        tracks,
        activeTrackIndex: 0,
        bpm: firstTempo,
        hasBackingTrack: Boolean(audioBytes && audioBytes.byteLength > 0),
      });
    });

    api.error.on((err) => {
      setIsRendering(false);
      callbacksRef.current.onError(err instanceof Error ? err.message : String(err));
    });

    return () => {
      cancelCountIn();
      stopRafLoop();
      if (blobUrlRef.current) {
        URL.revokeObjectURL(blobUrlRef.current);
        blobUrlRef.current = null;
      }
      api.destroy();
      apiRef.current = null;
      scoreRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load MP3 into our dedicated `<audio>` element whenever audioBytes change
  useEffect(() => {
    const audio = audioRef.current;
    if (blobUrlRef.current) {
      URL.revokeObjectURL(blobUrlRef.current);
      blobUrlRef.current = null;
    }
    if (!audio) return;

    audio.pause();
    stopRafLoop();
    if (audioBytes && audioBytes.byteLength > 0) {
      const copy = new Uint8Array(audioBytes.byteLength);
      copy.set(audioBytes);
      const blob = new Blob([copy], { type: 'audio/mpeg' });
      const url = URL.createObjectURL(blob);
      blobUrlRef.current = url;
      audio.src = url;
      audio.preload = 'auto';
      audio.playbackRate = speed;
      audio.preservesPitch = true;
      audio.volume = masterVolume;
      audio.loop = loopEnabled;
      audio.load();
    } else {
      audio.removeAttribute('src');
      audio.load();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey, audioBytes]);

  // Load score when source changes
  useEffect(() => {
    const api = apiRef.current;
    if (!api) return;
    if (!alphaTex && !tabBytes) return;

    try {
      cancelCountIn();
      stopRafLoop();
      setIsRendering(true);
      callbacksRef.current.onPlayerReadyChange(false);
      synthTimeRef.current = 0;
      lastBarYRef.current = -1;
      lastBarIndexRef.current = 0;

      const parseSettings = new alphaTab.Settings();
      let score: alphaTab.model.Score;

      if (tabBytes) {
        score = alphaTab.importer.ScoreLoader.loadScoreFromBytes(tabBytes, parseSettings);
      } else {
        const importer = new alphaTab.importer.AlphaTexImporter();
        importer.initFromString(alphaTex!, parseSettings);
        score = importer.readScore();
      }

      // Always keep alphaTab's internal player in Synthesizer mode (never BackingTrackPlayer).
      // MP3 playback is driven directly by our `<audio>` element + stateless BoundsLookup cursor!
      api.settings.player.playerMode = alphaTab.PlayerMode.EnabledSynthesizer;
      api.settings.player.enableSeekToClick = !isMp3Clock;
      api.settings.display.staveProfile = resolveStaveProfile(score.tracks[0], showStandardNotation);
      api.updateSettings();
      api.renderScore(score, [0]);

      api.playbackSpeed = speed;
      api.countInVolume = isMp3Clock ? 0 : countInEnabled ? 1.0 : 0;
      api.metronomeVolume = metronomeEnabled ? 1.0 : 0;
      api.isLooping = loopEnabled;
      api.masterVolume = masterVolume;

      if (isMp3Clock) {
        callbacksRef.current.onPlayerReadyChange(true);
      }
    } catch (err) {
      setIsRendering(false);
      callbacksRef.current.onError(
        err instanceof Error ? `Failed to parse tab file: ${err.message}` : 'Failed to parse tab file.'
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sourceKey, alphaTex, tabBytes, audioBytes]);

  // Toggle cleanly between MP3 clock and Synth mode
  useEffect(() => {
    const api = apiRef.current;
    const audio = audioRef.current;
    cancelCountIn();

    if (api) {
      api.settings.player.enableSeekToClick = !isMp3Clock;
      api.countInVolume = isMp3Clock ? 0 : countInEnabled ? 1.0 : 0;
      api.updateSettings();
    }

    if (isMp3Clock) {
      if (api) api.pause();
      callbacksRef.current.onPlayerReadyChange(true);
      rebuildTimeline();
    } else {
      if (audio) audio.pause();
      stopRafLoop();
      hideMp3CursorElements();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isMp3Clock]);

  // Rebuild timeline immediately whenever syncPoints or audioOffsetMs change
  useEffect(() => {
    rebuildTimeline();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audioOffsetMs, syncPoints]);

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

  // Sync scalar player controls
  useEffect(() => {
    const oldSpeed = prevSpeedRef.current;
    prevSpeedRef.current = speed;
    if (audioRef.current) {
      audioRef.current.playbackRate = speed;
      audioRef.current.preservesPitch = true;
    }
    const api = apiRef.current;
    if (api) {
      const prevSongMs = synthTimeRef.current * Math.max(0.1, oldSpeed);
      api.playbackSpeed = speed;
      synthTimeRef.current = prevSongMs / Math.max(0.1, speed);
    }
  }, [speed]);

  useEffect(() => {
    const api = apiRef.current;
    if (api) api.countInVolume = isMp3Clock ? 0 : countInEnabled ? 1.0 : 0;
  }, [countInEnabled, isMp3Clock]);

  useEffect(() => {
    const api = apiRef.current;
    if (api) api.metronomeVolume = metronomeEnabled ? 1.0 : 0;
  }, [metronomeEnabled]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.loop = loopEnabled;
    const api = apiRef.current;
    if (api) api.isLooping = loopEnabled;
  }, [loopEnabled]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = masterVolume;
    const api = apiRef.current;
    if (api) api.masterVolume = masterVolume;
  }, [masterVolume]);

  return (
    <div
      ref={viewportRef}
      className={`tab-viewport theme-${sheetTheme} ${isMp3Clock ? 'mp3-clock-active' : ''}`}
    >
      <audio
        ref={audioRef}
        style={{ display: 'none' }}
        onLoadedMetadata={() => {
          if (propsRef.current.isMp3Clock) {
            rebuildTimeline();
            renderMp3Cursor(false, true);
          }
        }}
        onPlay={() => {
          if (!propsRef.current.isMp3Clock) return;
          isPlayingRef.current = true;
          callbacksRef.current.onPlayStateChange(true);
          startRafLoop();
        }}
        onPause={() => {
          if (!propsRef.current.isMp3Clock) return;
          isPlayingRef.current = false;
          stopRafLoop();
          callbacksRef.current.onPlayStateChange(false);
          renderMp3Cursor(false, true);
        }}
        onSeeked={() => {
          if (!propsRef.current.isMp3Clock) return;
          renderMp3Cursor(false, true);
        }}
        onTimeUpdate={() => {
          if (!propsRef.current.isMp3Clock) return;
          if (rafIdRef.current === null) {
            renderMp3Cursor(false, false);
            if (audioRef.current && !audioRef.current.paused) {
              startRafLoop();
            }
          }
        }}
        onEnded={() => {
          if (!propsRef.current.isMp3Clock) return;
          isPlayingRef.current = false;
          stopRafLoop();
          callbacksRef.current.onPlayStateChange(false);
          renderMp3Cursor(false, true);
        }}
      />
      {isRendering && <div className="loading-pill">Rendering tablature...</div>}
      {countInBeat && (
        <div className="countin-overlay">
          Count-In: {countInBeat.beat} / {countInBeat.total}
        </div>
      )}
      <div className="tab-paper">
        <div className="at-host" style={{ position: 'relative' }}>
          <div ref={surfaceRef} />
          <div ref={mp3BarElRef} className="lt-cursor-bar" style={{ display: 'none' }} />
          <div ref={mp3BeatElRef} className="lt-cursor-beat" style={{ display: 'none' }} />
        </div>
      </div>
    </div>
  );
});
