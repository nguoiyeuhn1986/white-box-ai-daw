/**
 * Phase 7.3 — Tempo, meter, and key meta-event projection.
 */

import type { CanonicalExportSnapshot } from "@/lib/export/types";
import { buildEffectiveMeterMap } from "@/lib/orchestralScore/migration/effectiveMeterMap";
import {
  legacyGlobalMeasureBeats,
  legacyMeasureBeats,
} from "@/lib/orchestralScore/position/measureDuration";
import { getEffectiveKeyAt, getEffectiveTempoAt } from "@/lib/scoreEvents";
import { keyToFifths } from "@/lib/export/musicxml/pitch";
import { beatNumberToTicks } from "./ppq";
import type {
  MidiKeySignatureMetaEvent,
  MidiTempoMetaEvent,
  MidiTimeSignatureMetaEvent,
} from "./types";

function denominatorPowerOfTwo(denominator: number): number {
  const map: Record<number, number> = {
    1: 0,
    2: 1,
    4: 2,
    8: 3,
    16: 4,
    32: 5,
    64: 6,
  };
  return map[denominator] ?? 2;
}

export function buildTempoMetaEvents(
  snapshot: CanonicalExportSnapshot,
  ticksPerQuarter: number
): MidiTempoMetaEvent[] {
  const events: MidiTempoMetaEvent[] = [];
  const seen = new Set<number>();
  let cumulativeBeat = 0;
  const meterMap = buildEffectiveMeterMap(
    { measures: snapshot.measures.map((m) => ({ ...m, id: m.id })) },
    snapshot.scoreEvents,
    snapshot.metadata.timeSignature
  );

  for (const measure of snapshot.measures) {
    const tempo = getEffectiveTempoAt(
      snapshot.scoreEvents,
      measure.order,
      0,
      snapshot.metadata.globalTempo
    );
    if (typeof tempo.bpm === "number" && Number.isFinite(tempo.bpm)) {
      const tick = beatNumberToTicks(cumulativeBeat, ticksPerQuarter).ticks;
      if (!seen.has(tick)) {
        seen.add(tick);
        events.push({
          tick,
          microsecondsPerQuarter: Math.round(60_000_000 / tempo.bpm),
          bpm: tempo.bpm,
        });
      }
    }
    const ts =
      meterMap.get(measure.id) ??
      ({ numerator: 4, denominator: 4 } as const);
    cumulativeBeat += legacyMeasureBeats(ts);
  }

  if (events.length === 0) {
    const bpm = snapshot.metadata.globalTempo;
    events.push({
      tick: 0,
      microsecondsPerQuarter: Math.round(60_000_000 / bpm),
      bpm,
    });
  }

  return events.sort((a, b) => a.tick - b.tick || a.bpm! - b.bpm!);
}

export function buildTimeSignatureMetaEvents(
  snapshot: CanonicalExportSnapshot,
  ticksPerQuarter: number
): MidiTimeSignatureMetaEvent[] {
  const events: MidiTimeSignatureMetaEvent[] = [];
  const seen = new Set<string>();
  let cumulativeBeat = 0;
  const meterMap = buildEffectiveMeterMap(
    { measures: snapshot.measures.map((m) => ({ ...m, id: m.id })) },
    snapshot.scoreEvents,
    snapshot.metadata.timeSignature
  );

  for (const measure of snapshot.measures) {
    const ts =
      meterMap.get(measure.id) ??
      ({ numerator: 4, denominator: 4 } as const);
    const signatureKey = `${ts.numerator}/${ts.denominator}`;
    if (!seen.has(signatureKey) || measure.order === 0) {
      const tick = beatNumberToTicks(cumulativeBeat, ticksPerQuarter).ticks;
      events.push({
        tick,
        numerator: ts.numerator,
        denominator: denominatorPowerOfTwo(ts.denominator),
        clocksPerClick: 24,
        thirtySecondsPerQuarter: 8,
      });
      seen.add(signatureKey);
    }
    cumulativeBeat += legacyMeasureBeats(ts);
  }

  if (events.length === 0) {
    const fallback = snapshot.metadata.timeSignature;
    const [num, den] = fallback.split("/").map((v) => Number(v) || 4);
    events.push({
      tick: 0,
      numerator: num,
      denominator: denominatorPowerOfTwo(den),
      clocksPerClick: 24,
      thirtySecondsPerQuarter: 8,
    });
  }

  return events.sort((a, b) => a.tick - b.tick);
}

export function buildKeySignatureMetaEvents(
  snapshot: CanonicalExportSnapshot,
  ticksPerQuarter: number
): MidiKeySignatureMetaEvent[] {
  const events: MidiKeySignatureMetaEvent[] = [];
  const seen = new Set<string>();
  let cumulativeBeat = 0;
  const meterMap = buildEffectiveMeterMap(
    { measures: snapshot.measures.map((m) => ({ ...m, id: m.id })) },
    snapshot.scoreEvents,
    snapshot.metadata.timeSignature
  );

  for (const measure of snapshot.measures) {
    const key = getEffectiveKeyAt(
      snapshot.scoreEvents,
      measure.order,
      0,
      snapshot.metadata.globalKey
    );
    const fifths = key.fifths ?? keyToFifths(key.key);
    const mode = key.mode === "minor" ? "minor" : "major";
    const signatureKey = `${fifths}:${mode}`;
    if (!seen.has(signatureKey) || measure.order === 0) {
      const tick = beatNumberToTicks(cumulativeBeat, ticksPerQuarter).ticks;
      events.push({ tick, fifths, mode });
      seen.add(signatureKey);
    }
    const ts =
      meterMap.get(measure.id) ??
      ({ numerator: 4, denominator: 4 } as const);
    cumulativeBeat += legacyMeasureBeats(ts);
  }

  return events.sort((a, b) => a.tick - b.tick);
}

export function scoreEndBeat(snapshot: CanonicalExportSnapshot): number {
  let cumulative = 0;
  const meterMap = buildEffectiveMeterMap(
    { measures: snapshot.measures.map((m) => ({ ...m, id: m.id })) },
    snapshot.scoreEvents,
    snapshot.metadata.timeSignature
  );
  for (const measure of snapshot.measures) {
    const ts =
      meterMap.get(measure.id) ??
      ({ numerator: 4, denominator: 4 } as const);
    cumulative += legacyMeasureBeats(ts);
  }
  return cumulative || legacyGlobalMeasureBeats(snapshot.metadata.timeSignature);
}
