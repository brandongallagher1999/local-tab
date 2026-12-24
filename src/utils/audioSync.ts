import type * as alphaTab from '@coderline/alphatab';
import type { SyncPointData } from '../types';

export interface BeatAnchor {
  startFrac: number; // 0..1 within master bar duration
  endFrac: number; // 0..1 within master bar duration
  onNotesX: number; // exact X coordinate in .at-surface pixels
  endX: number; // X coordinate where next beat (or bar end) begins
}

export interface BarTimelineEntry {
  barIndex: number;
  startAudioMs: number;
  endAudioMs: number;
  x: number;
  y: number;
  w: number;
  h: number;
  beats: BeatAnchor[];
}

export interface CursorPosition {
  bar: BarTimelineEntry;
  beatX: number;
  audioMs: number;
}

/** Computes exact nominal bar start timestamps (in ms) from score tempo automations. */
export function computeBarStartsMs(score: alphaTab.model.Score): {
  barStartsMs: number[];
  totalDurationMs: number;
} {
  let bpm = score.tempo || 120;
  let ms = 0;
  const barStartsMs: number[] = [];
  for (let i = 0; i < score.masterBars.length; i++) {
    const mb = score.masterBars[i];
    if (mb.tempoAutomation?.value) {
      bpm = mb.tempoAutomation.value;
    }
    barStartsMs.push(ms);
    const beats = mb.timeSignatureNumerator * (4 / mb.timeSignatureDenominator);
    ms += beats * (60000 / bpm);
  }
  return { barStartsMs, totalDurationMs: ms };
}

/**
 * Maps every master bar to its exact real MP3 audio timestamp using the song's
 * sync points (linearly interpolated between anchors). Pure and stateless.
 */
export function mapBarsToAudioTimes(
  barStartsMs: number[],
  totalScoreMs: number,
  audioDurationMs: number,
  audioOffsetMs: number,
  syncPoints?: SyncPointData[]
): Array<{ startAudioMs: number; endAudioMs: number }> {
  const numBars = barStartsMs.length;
  if (numBars === 0) return [];

  const safeAudioDur = audioDurationMs > 0 ? audioDurationMs : totalScoreMs + Math.max(0, audioOffsetMs);

  // Build normalized, strictly increasing anchor list in (barIndex, audioMs) space.
  const anchors: Array<{ scoreMs: number; audioMs: number }> = [];
  if (syncPoints && syncPoints.length > 0) {
    const sorted = [...syncPoints]
      .filter((p) => p.barIndex >= 0 && p.barIndex < numBars)
      .sort((a, b) => a.barIndex - b.barIndex);
    let lastBar = -1;
    let lastMs = -1;
    for (const p of sorted) {
      const ms = Math.max(0, p.millisecondOffset);
      if (p.barIndex <= lastBar || ms <= lastMs) continue;
      anchors.push({ scoreMs: barStartsMs[p.barIndex], audioMs: ms });
      lastBar = p.barIndex;
      lastMs = ms;
    }
  }

  if (anchors.length === 0) {
    anchors.push({ scoreMs: 0, audioMs: Math.max(0, audioOffsetMs) });
  } else if (anchors[0].scoreMs > 0) {
    const firstMs = Math.max(0, audioOffsetMs);
    if (firstMs < anchors[0].audioMs) {
      anchors.unshift({ scoreMs: 0, audioMs: firstMs });
    }
  }

  const lastAnchor = anchors[anchors.length - 1];
  if (lastAnchor.scoreMs < totalScoreMs && safeAudioDur > lastAnchor.audioMs) {
    anchors.push({ scoreMs: totalScoreMs, audioMs: safeAudioDur });
  }

  const mapScoreMsToAudio = (scoreMs: number): number => {
    if (anchors.length === 1) {
      return anchors[0].audioMs + (scoreMs - anchors[0].scoreMs);
    }
    if (scoreMs <= anchors[0].scoreMs) {
      return anchors[0].audioMs + (scoreMs - anchors[0].scoreMs);
    }
    for (let i = 0; i < anchors.length - 1; i++) {
      const a = anchors[i];
      const b = anchors[i + 1];
      if (scoreMs <= b.scoreMs) {
        const span = Math.max(1, b.scoreMs - a.scoreMs);
        const frac = (scoreMs - a.scoreMs) / span;
        return a.audioMs + frac * (b.audioMs - a.audioMs);
      }
    }
    const last = anchors[anchors.length - 1];
    return last.audioMs + (scoreMs - last.scoreMs);
  };

  const out: Array<{ startAudioMs: number; endAudioMs: number }> = [];
  for (let i = 0; i < numBars; i++) {
    const startAudioMs = mapScoreMsToAudio(barStartsMs[i]);
    const endScoreMs = i + 1 < numBars ? barStartsMs[i + 1] : totalScoreMs;
    const endAudioMs = Math.max(startAudioMs + 1, mapScoreMsToAudio(endScoreMs));
    out.push({ startAudioMs, endAudioMs });
  }
  return out;
}

/**
 * Builds a complete, stateless visual timeline directly from alphaTab's rendered BoundsLookup.
 * Guarantees pixel-accurate cursor placement for every bar and beat regardless of seeks, pauses,
 * speed changes, or instrument switches.
 */
export function buildBarTimeline(
  score: alphaTab.model.Score,
  boundsLookup: alphaTab.rendering.BoundsLookup | null,
  audioDurationMs: number,
  audioOffsetMs: number,
  syncPoints?: SyncPointData[]
): BarTimelineEntry[] {
  if (!boundsLookup) return [];
  const { barStartsMs, totalDurationMs } = computeBarStartsMs(score);
  const mappedTimes = mapBarsToAudioTimes(
    barStartsMs,
    totalDurationMs,
    audioDurationMs,
    audioOffsetMs,
    syncPoints
  );

  const entries: BarTimelineEntry[] = [];
  for (let i = 0; i < score.masterBars.length; i++) {
    const mb = score.masterBars[i];
    const mbBounds = boundsLookup.findMasterBar(mb);
    if (!mbBounds) continue;

    const vb = mbBounds.visualBounds;
    const barDurationTicks = Math.max(1, mb.calculateDuration());

    // Prefer the first rendered BarBounds inside this MasterBarBounds (matches the active track).
    const barBounds = mbBounds.bars?.[0];
    const beats: BeatAnchor[] = [];

    if (barBounds && barBounds.beats && barBounds.beats.length > 0) {
      // Collect primary voice beats sorted by playbackStart, deduplicating identical start positions.
      const rawBeats = [...barBounds.beats]
        .filter((bb) => bb.beat)
        .sort((a, b) => a.beat.playbackStart - b.beat.playbackStart);

      const deduped: Array<{ startFrac: number; onNotesX: number }> = [];
      for (const bb of rawBeats) {
        const startFrac = Math.max(0, Math.min(1, bb.beat.playbackStart / barDurationTicks));
        const prev = deduped[deduped.length - 1];
        if (prev && Math.abs(prev.startFrac - startFrac) < 0.002) {
          continue;
        }
        deduped.push({ startFrac, onNotesX: bb.onNotesX });
      }

      const barRightX = vb.x + vb.w;
      for (let b = 0; b < deduped.length; b++) {
        const cur = deduped[b];
        const next = deduped[b + 1];
        beats.push({
          startFrac: cur.startFrac,
          endFrac: next ? next.startFrac : 1,
          onNotesX: cur.onNotesX,
          endX: next ? Math.max(cur.onNotesX, next.onNotesX) : Math.max(cur.onNotesX, barRightX - 4),
        });
      }
    }

    entries.push({
      barIndex: i,
      startAudioMs: mappedTimes[i].startAudioMs,
      endAudioMs: mappedTimes[i].endAudioMs,
      x: vb.x,
      y: vb.y,
      w: vb.w,
      h: vb.h,
      beats,
    });
  }

  return entries;
}

/** O(log N) stateless lookup from real MP3 audioMs -> exact bar & interpolated beat X pixel. */
export function lookupCursorAtAudioMs(
  timeline: BarTimelineEntry[],
  audioMs: number
): CursorPosition | null {
  if (timeline.length === 0) return null;

  let lo = 0;
  let hi = timeline.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (timeline[mid].startAudioMs <= audioMs) lo = mid;
    else hi = mid - 1;
  }

  const bar = timeline[lo];
  const barDur = Math.max(1, bar.endAudioMs - bar.startAudioMs);
  const barFrac = Math.max(0, Math.min(1, (audioMs - bar.startAudioMs) / barDur));

  if (bar.beats.length === 0) {
    return {
      bar,
      beatX: bar.x + barFrac * bar.w,
      audioMs,
    };
  }

  let beatIdx = 0;
  for (let i = 0; i < bar.beats.length; i++) {
    if (bar.beats[i].startFrac <= barFrac) beatIdx = i;
    else break;
  }

  const beat = bar.beats[beatIdx];
  const beatSpan = Math.max(0.0001, beat.endFrac - beat.startFrac);
  const localFrac = Math.max(0, Math.min(1, (barFrac - beat.startFrac) / beatSpan));
  const beatX = beat.onNotesX + localFrac * (beat.endX - beat.onNotesX);

  return { bar, beatX, audioMs };
}

/** Maps a clicked beat inside a master bar directly to its exact MP3 audio timestamp. */
export function beatToAudioMs(
  timeline: BarTimelineEntry[],
  masterBarIndex: number,
  playbackStartTicks: number,
  barDurationTicks: number
): number | null {
  const entry = timeline.find((e) => e.barIndex === masterBarIndex);
  if (!entry) return null;
  const frac = Math.max(0, Math.min(1, playbackStartTicks / Math.max(1, barDurationTicks)));
  return entry.startAudioMs + frac * (entry.endAudioMs - entry.startAudioMs);
}
