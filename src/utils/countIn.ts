let sharedAudioCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  try {
    if (!sharedAudioCtx) {
      sharedAudioCtx = new AudioContext();
    }
    if (sharedAudioCtx.state === 'suspended') {
      void sharedAudioCtx.resume();
    }
    return sharedAudioCtx;
  } catch {
    return null;
  }
}

function playClick(ctx: AudioContext | null, accent: boolean, volume: number) {
  if (!ctx || volume <= 0) return;
  const now = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();

  osc.type = 'triangle';
  osc.frequency.setValueAtTime(accent ? 1100 : 820, now);

  const peak = Math.min(1, Math.max(0.05, volume)) * (accent ? 0.35 : 0.24);
  gain.gain.setValueAtTime(0.0001, now);
  gain.gain.exponentialRampToValueAtTime(peak, now + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.075);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(now);
  osc.stop(now + 0.085);
}

export interface CountInController {
  cancel: () => void;
}

/**
 * Plays a crisp Web Audio count-in before starting backing track playback.
 * Works around alphaTab 1.9's BackingTrackPlayer bug where enabling built-in
 * countInVolume enters an infinite loop inside fillMidiEventQueueToEndTime.
 */
export function startWebAudioCountIn(options: {
  bpm: number;
  beats: number;
  volume: number;
  onBeat: (beat: number, total: number) => void;
  onComplete: () => void;
}): CountInController {
  const safeBpm = options.bpm > 20 && options.bpm < 400 ? options.bpm : 120;
  const totalBeats = Math.max(1, Math.min(12, Math.round(options.beats || 4)));
  const intervalMs = 60000 / safeBpm;
  const ctx = getAudioContext();

  let cancelled = false;
  const timers: number[] = [];

  for (let i = 0; i < totalBeats; i++) {
    const t = window.setTimeout(() => {
      if (cancelled) return;
      playClick(ctx, i === 0, options.volume);
      options.onBeat(i + 1, totalBeats);
    }, Math.round(i * intervalMs));
    timers.push(t);
  }

  const doneTimer = window.setTimeout(() => {
    if (cancelled) return;
    options.onComplete();
  }, Math.round(totalBeats * intervalMs));
  timers.push(doneTimer);

  return {
    cancel() {
      cancelled = true;
      for (const t of timers) {
        window.clearTimeout(t);
      }
    },
  };
}
