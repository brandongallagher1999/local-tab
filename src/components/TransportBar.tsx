import { useEffect, useRef, useState } from 'react';
import {
  Disc3,
  Pause,
  Play,
  Repeat,
  SkipBack,
  Square,
  Timer,
  Volume2,
  VolumeX,
} from 'lucide-react';
import type { AudioMode } from '../types';

interface TransportBarProps {
  isReady: boolean;
  isPlaying: boolean;
  currentTimeMs: number;
  endTimeMs: number;
  bpm: number;
  speed: number;
  countInEnabled: boolean;
  metronomeEnabled: boolean;
  loopEnabled: boolean;
  masterVolume: number;
  audioMode: AudioMode;
  hasBackingTrack: boolean;
  onTogglePlay: () => void;
  onStop: () => void;
  onSeek: (timeMs: number) => void;
  onChangeSpeed: (speed: number) => void;
  onToggleCountIn: () => void;
  onToggleMetronome: () => void;
  onToggleLoop: () => void;
  onChangeVolume: (vol: number) => void;
  onChangeAudioMode: (mode: AudioMode) => void;
}

const SPEED_OPTIONS = [0.25, 0.4, 0.5, 0.6, 0.7, 0.75, 0.8, 0.85, 0.9, 1.0, 1.1, 1.25, 1.5];

function formatTime(ms: number): string {
  const safeMs = Math.max(0, Number.isFinite(ms) ? ms : 0);
  const totalSec = Math.floor(safeMs / 1000);
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${String(sec).padStart(2, '0')}`;
}

export function TransportBar({
  isReady,
  isPlaying,
  currentTimeMs,
  endTimeMs,
  bpm,
  speed,
  countInEnabled,
  metronomeEnabled,
  loopEnabled,
  masterVolume,
  audioMode,
  hasBackingTrack,
  onTogglePlay,
  onStop,
  onSeek,
  onChangeSpeed,
  onToggleCountIn,
  onToggleMetronome,
  onToggleLoop,
  onChangeVolume,
  onChangeAudioMode,
}: TransportBarProps) {
  const effectiveBpm = bpm > 0 ? Math.round(bpm * speed) : 0;
  const [dragMs, setDragMs] = useState<number | null>(null);
  const dragValueRef = useRef<number | null>(null);
  const isDraggingRef = useRef(false);
  const displayTimeMs = dragMs ?? currentTimeMs;
  const safeEndMs = Math.max(1, endTimeMs);

  const commitSeek = (value: number) => {
    isDraggingRef.current = false;
    dragValueRef.current = null;
    setDragMs(null);
    onSeek(value);
  };

  useEffect(() => {
    const handleGlobalPointerUp = () => {
      if (!isDraggingRef.current) return;
      const val = dragValueRef.current;
      isDraggingRef.current = false;
      dragValueRef.current = null;
      setDragMs(null);
      if (val !== null) {
        onSeek(val);
      }
    };
    window.addEventListener('pointerup', handleGlobalPointerUp);
    window.addEventListener('pointercancel', handleGlobalPointerUp);
    return () => {
      window.removeEventListener('pointerup', handleGlobalPointerUp);
      window.removeEventListener('pointercancel', handleGlobalPointerUp);
    };
  }, [onSeek]);

  return (
    <footer className="transport-bar">
      <div className="timeline-row">
        <span className="time-code">{formatTime(displayTimeMs)}</span>
        <input
          type="range"
          min={0}
          max={safeEndMs}
          value={Math.min(displayTimeMs, safeEndMs)}
          disabled={!isReady}
          onPointerDown={() => {
            isDraggingRef.current = true;
            dragValueRef.current = currentTimeMs;
            setDragMs(currentTimeMs);
          }}
          onChange={(e) => {
            const val = Number(e.target.value);
            if (isDraggingRef.current) {
              dragValueRef.current = val;
              setDragMs(val);
            } else {
              onSeek(val);
            }
          }}
          onPointerUp={(e) => commitSeek(Number((e.target as HTMLInputElement).value))}
          onPointerCancel={() => {
            isDraggingRef.current = false;
            dragValueRef.current = null;
            setDragMs(null);
          }}
          className="timeline-slider"
          aria-label="Playback position"
        />
        <span className="time-code right">{formatTime(endTimeMs)}</span>
      </div>

      <div className="transport-controls">
        <div className="transport-left">
          <button
            type="button"
            className={`toggle-chip ${countInEnabled ? 'active-amber' : ''}`}
            onClick={onToggleCountIn}
            disabled={!isReady}
            title="Toggle 1-bar count-in before playback (C)"
          >
            <Timer size={13} />
            Count-In
          </button>
          <button
            type="button"
            className={`toggle-chip ${metronomeEnabled ? 'active-amber' : ''}`}
            onClick={onToggleMetronome}
            disabled={!isReady}
            title="Toggle metronome clicks (M)"
          >
            <Disc3 size={13} />
            Click
          </button>
          <button
            type="button"
            className={`toggle-chip ${loopEnabled ? 'active' : ''}`}
            onClick={onToggleLoop}
            disabled={!isReady}
            title="Toggle loop playback (L)"
          >
            <Repeat size={13} />
            Loop
          </button>
        </div>

        <div className="transport-center">
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={() => onSeek(0)}
            disabled={!isReady}
            title="Restart from beginning"
          >
            <SkipBack size={17} />
          </button>
          <button
            type="button"
            className="play-btn"
            onClick={onTogglePlay}
            disabled={!isReady}
            title={isPlaying ? 'Pause (Space)' : 'Play (Space)'}
          >
            {isPlaying ? <Pause size={19} fill="currentColor" /> : <Play size={19} fill="currentColor" style={{ marginLeft: 2 }} />}
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            onClick={onStop}
            disabled={!isReady}
            title="Stop (Esc)"
          >
            <Square size={14} fill="currentColor" />
          </button>
        </div>

        <div className="transport-right">
          {effectiveBpm > 0 && (
            <span className="badge mono" title="Effective tempo (BPM × speed)">
              {effectiveBpm} BPM
            </span>
          )}

          <select
            className="speed-select"
            value={speed}
            onChange={(e) => onChangeSpeed(Number(e.target.value))}
            disabled={!isReady}
            title="Playback speed (- / +)"
            aria-label="Playback speed"
          >
            {SPEED_OPTIONS.includes(speed) ? null : (
              <option value={speed}>{Math.round(speed * 100)}%</option>
            )}
            {SPEED_OPTIONS.map((opt) => (
              <option key={opt} value={opt}>
                {Math.round(opt * 100)}%
              </option>
            ))}
          </select>

          {hasBackingTrack && (
            <div className="segmented" title="Switch between original MP3 and GP Synth">
              <button
                type="button"
                className={audioMode === 'backingTrack' ? 'active' : ''}
                onClick={() => onChangeAudioMode('backingTrack')}
              >
                MP3
              </button>
              <button
                type="button"
                className={audioMode === 'synth' ? 'active' : ''}
                onClick={() => onChangeAudioMode('synth')}
              >
                Synth
              </button>
            </div>
          )}

          <div className="volume-group">
            <button
              type="button"
              className="btn btn-ghost btn-icon"
              style={{ width: 26, height: 26 }}
              onClick={() => onChangeVolume(masterVolume > 0 ? 0 : 0.9)}
              title={masterVolume > 0 ? 'Mute audio' : 'Unmute audio'}
            >
              {masterVolume === 0 ? <VolumeX size={15} /> : <Volume2 size={15} />}
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={masterVolume}
              onChange={(e) => onChangeVolume(Number(e.target.value))}
              className="volume-slider"
              aria-label="Master volume"
            />
          </div>
        </div>
      </div>
    </footer>
  );
}
