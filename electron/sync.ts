import fs from 'node:fs';
import { spawn } from 'node:child_process';
import { getSong, getSongFilePath, updateSongMeta } from './library';
import type { SongMeta, SyncPointData } from './types';

function findFfmpeg(): string | undefined {
  for (const dir of ['/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/bin']) {
    const candidate = `${dir}/ffmpeg`;
    try {
      if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
        return candidate;
      }
    } catch {
      // ignore
    }
  }
  return undefined;
}

async function decodePcmMono(audioPath: string, sampleRate = 11025): Promise<Float32Array> {
  const ffmpeg = findFfmpeg();
  if (!ffmpeg) {
    throw new Error('ffmpeg is required for Auto-Sync. Install with: brew install ffmpeg');
  }

  return new Promise<Float32Array>((resolve, reject) => {
    const child = spawn(ffmpeg, [
      '-v',
      'error',
      '-i',
      audioPath,
      '-ac',
      '1',
      '-ar',
      String(sampleRate),
      '-f',
      's16le',
      '-',
    ]);

    const chunks: Buffer[] = [];
    let stderr = '';
    child.stdout.on('data', (c: Buffer) => chunks.push(c));
    child.stderr.on('data', (c: Buffer) => {
      stderr += c.toString('utf-8');
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (code !== 0) {
        reject(new Error(`ffmpeg decode failed (${code}): ${stderr.slice(-300)}`));
        return;
      }
      const buf = Buffer.concat(chunks);
      const count = Math.floor(buf.byteLength / 2);
      const out = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        out[i] = buf.readInt16LE(i * 2) / 32768;
      }
      resolve(out);
    });
  });
}

function computeOnsetEnvelope(samples: Float32Array, sampleRate: number, hopSec = 0.01): Float32Array {
  const hop = Math.round(sampleRate * hopSec);
  const win = Math.round(sampleRate * 0.025);
  const frames = Math.max(1, Math.floor((samples.length - win) / hop));
  const energy = new Float32Array(frames);

  for (let i = 0; i < frames; i++) {
    const start = i * hop;
    let sumSq = 0;
    for (let j = 0; j < win; j++) {
      const s = samples[start + j];
      sumSq += s * s;
    }
    energy[i] = Math.log1p(Math.sqrt(sumSq / win) * 40);
  }

  // Positive first-order difference gives crisp drum/chord attack peaks
  const onset = new Float32Array(frames);
  let maxVal = 0;
  for (let i = 1; i < frames; i++) {
    const diff = energy[i] - energy[i - 1];
    if (diff > 0) {
      onset[i] = diff;
      if (diff > maxVal) maxVal = diff;
    }
  }
  if (maxVal > 0) {
    for (let i = 0; i < frames; i++) {
      onset[i] /= maxVal;
    }
  }
  return onset;
}

function findFirstMusicalOnsetMs(samples: Float32Array, onset: Float32Array, sampleRate: number, hopSec: number): number {
  const hop = Math.round(sampleRate * hopSec);
  const frames = onset.length;

  // Compute global RMS median-ish threshold for sustained music start
  let peakRms = 0;
  const rms = new Float32Array(frames);
  for (let i = 0; i < frames; i++) {
    const start = i * hop;
    let sumSq = 0;
    const end = Math.min(samples.length, start + hop);
    for (let j = start; j < end; j++) {
      sumSq += samples[j] * samples[j];
    }
    const v = Math.sqrt(sumSq / Math.max(1, end - start));
    rms[i] = v;
    if (v > peakRms) peakRms = v;
  }

  const threshold = Math.max(0.012, peakRms * 0.08);
  for (let i = 0; i < frames; i++) {
    if (rms[i] >= threshold) {
      // Snap backwards slightly (up to 40ms) to the sharpest attack peak
      const from = Math.max(0, i - 4);
      let best = i;
      for (let k = from; k <= Math.min(frames - 1, i + 4); k++) {
        if (onset[k] > onset[best]) best = k;
      }
      return Math.round(best * hopSec * 1000);
    }
  }
  return 0;
}

/**
 * Aligns a Guitar Pro score's bar start times to the real MP3 audio using
 * a dynamic-programming onset tracker that handles live-drummer tempo drift.
 */
export function alignBarsToAudioOnsets(
  onset: Float32Array,
  hopSec: number,
  barStartsMs: number[],
  initialOffsetMs: number,
  audioDurationMs: number
): SyncPointData[] {
  const numBars = barStartsMs.length;
  if (numBars === 0) return [];

  // Score how strongly a candidate bar time lines up with the onset envelope (downbeat + beats 2/3/4)
  const scoreBar = (tMs: number, barDurMs: number): number => {
    const idx = Math.round(tMs / (hopSec * 1000));
    if (idx < 0 || idx >= onset.length) return -1;

    // Peak onset within ±30ms of candidate downbeat
    let downbeat = 0;
    for (let d = -3; d <= 3; d++) {
      const k = idx + d;
      if (k >= 0 && k < onset.length && onset[k] > downbeat) {
        downbeat = onset[k];
      }
    }

    // Bonus for sub-beats inside this bar (quarters) so we lock onto the real groove
    let subScore = 0;
    for (let b = 1; b <= 3; b++) {
      const subIdx = Math.round((tMs + (barDurMs * b) / 4) / (hopSec * 1000));
      let best = 0;
      for (let d = -2; d <= 2; d++) {
        const k = subIdx + d;
        if (k >= 0 && k < onset.length && onset[k] > best) best = onset[k];
      }
      subScore += best;
    }

    return downbeat * 1.6 + (subScore / 3) * 0.9;
  };

  // DP over cumulative drift offset for each bar relative to (initialOffsetMs + barStartsMs[i])
  // Allow drift up to ±6 seconds, step 20ms, with smooth bar-to-bar velocity penalty.
  const stepMs = 20;
  const maxDriftMs = 6000;
  const numStates = Math.floor((maxDriftMs * 2) / stepMs) + 1;
  const centerIdx = Math.floor(maxDriftMs / stepMs);
  const maxDeltaSteps = 10; // ±200ms tempo flex per bar (~±10% at 117 BPM)

  const dp = new Float32Array(numStates);
  const prevDp = new Float32Array(numStates);
  const backptr = new Int16Array(numBars * numStates);

  // Bar 0 strongly prefers initialOffsetMs
  for (let s = 0; s < numStates; s++) {
    const drift = (s - centerIdx) * stepMs;
    const tMs = initialOffsetMs + barStartsMs[0] + drift;
    const barDur = numBars > 1 ? barStartsMs[1] - barStartsMs[0] : 2000;
    const distPenalty = (drift / 180) * (drift / 180);
    prevDp[s] = scoreBar(tMs, barDur) - distPenalty;
  }

  for (let i = 1; i < numBars; i++) {
    const nominalBarDur =
      i + 1 < numBars ? barStartsMs[i + 1] - barStartsMs[i] : barStartsMs[i] - barStartsMs[i - 1];
    const baseMs = initialOffsetMs + barStartsMs[i];

    for (let s = 0; s < numStates; s++) {
      const drift = (s - centerIdx) * stepMs;
      const tMs = baseMs + drift;
      const localScore = tMs >= 0 && tMs <= audioDurationMs ? scoreBar(tMs, nominalBarDur) : -2;

      let bestPrev = -Infinity;
      let bestK = s;
      const kMin = Math.max(0, s - maxDeltaSteps);
      const kMax = Math.min(numStates - 1, s + maxDeltaSteps);
      for (let k = kMin; k <= kMax; k++) {
        const diff = s - k;
        // Prefer small bar-to-bar tempo drift (quadratic smoothness cost)
        const transPenalty = 0.045 * diff * diff + (Math.abs(s - centerIdx) * 0.0002);
        const cand = prevDp[k] - transPenalty;
        if (cand > bestPrev) {
          bestPrev = cand;
          bestK = k;
        }
      }
      dp[s] = bestPrev + localScore;
      backptr[i * numStates + s] = bestK;
    }
    prevDp.set(dp);
  }

  // Backtrack best drift path
  let bestEnd = centerIdx;
  let bestEndVal = -Infinity;
  for (let s = 0; s < numStates; s++) {
    if (prevDp[s] > bestEndVal) {
      bestEndVal = prevDp[s];
      bestEnd = s;
    }
  }

  const barTimesMs = new Float64Array(numBars);
  let curState = bestEnd;
  for (let i = numBars - 1; i >= 0; i--) {
    const drift = (curState - centerIdx) * stepMs;
    barTimesMs[i] = Math.max(0, Math.min(audioDurationMs, initialOffsetMs + barStartsMs[i] + drift));
    if (i > 0) {
      curState = backptr[i * numStates + curState];
    }
  }

  // Lightly smooth the path (3-bar moving average) so cursor glides naturally without jitter
  const smoothed = new Float64Array(numBars);
  for (let i = 0; i < numBars; i++) {
    if (i === 0 || i === numBars - 1) {
      smoothed[i] = barTimesMs[i];
    } else {
      smoothed[i] = (barTimesMs[i - 1] + barTimesMs[i] * 2 + barTimesMs[i + 1]) / 4;
    }
  }

  // Emit strictly monotonic anchor points every 2 bars (plus bar 0 and last bar)
  const points: SyncPointData[] = [];
  let lastMs = -1;
  for (let i = 0; i < numBars; i++) {
    if (i !== 0 && i !== numBars - 1 && i % 2 !== 0) continue;
    const ms = Math.round(smoothed[i]);
    if (ms <= lastMs) continue;
    points.push({ barIndex: i, millisecondOffset: ms });
    lastMs = ms;
  }

  return points;
}

export async function autoSyncSong(songId: string, barStartsMs: number[]): Promise<SongMeta> {
  const song = getSong(songId);
  if (!song?.audioFile) {
    throw new Error('This song does not have an MP3 audio file attached.');
  }
  const audioPath = getSongFilePath(songId, song.audioFile);
  if (!fs.existsSync(audioPath)) {
    throw new Error('Audio file not found on disk.');
  }

  const sampleRate = 11025;
  const hopSec = 0.01;
  const samples = await decodePcmMono(audioPath, sampleRate);
  const audioDurationMs = (samples.length / sampleRate) * 1000;
  const onset = computeOnsetEnvelope(samples, sampleRate, hopSec);
  const firstOnsetMs = findFirstMusicalOnsetMs(samples, onset, sampleRate, hopSec);

  const syncPoints = alignBarsToAudioOnsets(onset, hopSec, barStartsMs, firstOnsetMs, audioDurationMs);
  const initialOffsetMs = syncPoints[0]?.millisecondOffset ?? firstOnsetMs;

  return updateSongMeta(songId, {
    audioOffsetMs: initialOffsetMs,
    syncPoints,
  });
}
