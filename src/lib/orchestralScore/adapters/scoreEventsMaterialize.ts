import type { ScoreEventsState } from "@/types/scoreEvents";
import type {
  ClefScoreEvent,
  KeySignaturePayload,
  ScoreEvent,
  TempoScoreEvent,
  TimeSignatureScoreEvent,
  RehearsalMarkScoreEvent,
} from "@/types/scoreEventsScoped";
import type { OrchestralScoreDocument, StaffId } from "@/types/orchestralScore";
import { asScoreEventId, asStaffId } from "@/types/orchestralScore";
import type { ScoreTimeline } from "@/types/scoreTimeline";
import { contentHash } from "@/lib/orchestralScore/id/hashIds";
import { keyModeFromStoreKey } from "@/lib/scoreEvents";
import { migrateLegacyEventPosition } from "@/lib/orchestralScore/migration/effectiveMeterMap";

const KEY_FIFTHS: Record<string, number> = {
  C: 0,
  G: 1,
  D: 2,
  A: 3,
  E: 4,
  B: 5,
  "F#": 6,
  F: -1,
  Bb: -2,
  Eb: -3,
  Ab: -4,
  Db: -5,
  Gb: -6,
  Am: 0,
  Em: 1,
  Dm: 2,
  Bm: 3,
  "F#m": 4,
  "C#m": 5,
  "G#m": 6,
  Fm: -1,
  Cm: -2,
  Gm: -3,
};

function keyToFifths(key: string): number {
  const root = key.replace(/m$/, "");
  return KEY_FIFTHS[key] ?? KEY_FIFTHS[root] ?? 0;
}

function defaultStaffId(document: Pick<OrchestralScoreDocument, "staves">): StaffId {
  return document.staves[0]?.id ?? ("staff-fallback" as StaffId);
}

function nowIso(): string {
  return new Date().toISOString();
}

export function hashLegacyScoreEvents(events: ScoreEventsState): string {
  return contentHash(events);
}

export function materializeScopedScoreEvents(
  scoreEvents: ScoreEventsState,
  timeline: ScoreTimeline,
  defaultStaff: StaffId
): ScoreEvent[] {
  const ts = nowIso();
  const materialized: ScoreEvent[] = [];

  for (const event of scoreEvents.tempoEvents) {
    const pos = migrateLegacyEventPosition(
      event.position.measureId,
      event.position.beat,
      timeline
    );
    materialized.push({
      id: asScoreEventId(event.id),
      type: "tempo",
      scope: "global",
      position: pos,
      payload: { bpm: event.bpm, text: event.text },
      createdAt: ts,
      updatedAt: ts,
    } satisfies TempoScoreEvent);
  }

  for (const event of scoreEvents.keySignatureEvents) {
    const pos = migrateLegacyEventPosition(
      event.position.measureId,
      event.position.beat,
      timeline
    );
    const mode = event.mode ?? keyModeFromStoreKey(event.key);
    const payload: KeySignaturePayload = {
      key: event.key,
      fifths: keyToFifths(event.key),
      mode,
    };
    materialized.push({
      id: asScoreEventId(event.id),
      type: "keySignature",
      scope: "global",
      position: pos,
      payload,
      createdAt: ts,
      updatedAt: ts,
    });
  }

  for (const event of scoreEvents.timeSignatureEvents) {
    const pos = migrateLegacyEventPosition(
      event.position.measureId,
      event.position.beat,
      timeline
    );
    materialized.push({
      id: asScoreEventId(event.id),
      type: "timeSignature",
      scope: "global",
      position: pos,
      payload: {
        numerator: event.numerator,
        denominator: event.denominator,
      },
      createdAt: ts,
      updatedAt: ts,
    } satisfies TimeSignatureScoreEvent);
  }

  for (const event of scoreEvents.clefEvents) {
    const pos = migrateLegacyEventPosition(
      event.position.measureId,
      event.position.beat,
      timeline
    );
    materialized.push({
      id: asScoreEventId(event.id),
      type: "clef",
      scope: "staff",
      staffId: event.staffId
        ? asStaffId(event.staffId)
        : defaultStaff,
      position: pos,
      payload: {
        clef: event.clef as ClefScoreEvent["payload"]["clef"],
      },
      createdAt: ts,
      updatedAt: ts,
    } satisfies ClefScoreEvent);
  }

  for (const event of scoreEvents.rehearsalMarkEvents) {
    const pos = migrateLegacyEventPosition(
      event.position.measureId,
      event.position.beat,
      timeline
    );
    materialized.push({
      id: asScoreEventId(event.id),
      type: "rehearsalMark",
      scope: "global",
      position: pos,
      payload: { label: event.label },
      createdAt: ts,
      updatedAt: ts,
    } satisfies RehearsalMarkScoreEvent);
  }

  return materialized;
}

export function regenerateDocumentScoreEventsIfNeeded(
  document: OrchestralScoreDocument,
  legacyEvents: ScoreEventsState,
  timeline: ScoreTimeline
): OrchestralScoreDocument {
  const revision = hashLegacyScoreEvents(legacyEvents);
  const defaultStaff = defaultStaffId(document);
  const rematerialized = materializeScopedScoreEvents(
    legacyEvents,
    timeline,
    defaultStaff
  );

  if (document.scoreEventsRevision === revision) {
    // Guard against corrupt revision matches where measure-0 key/tempo/meter
    // still diverge from legacy score events (toolbar vs renderer desync).
    const docKey = rematerialized.find((e) => e.type === "keySignature");
    const existingKey = document.scoreEvents.find((e) => e.type === "keySignature");
    const docTempo = rematerialized.find((e) => e.type === "tempo");
    const existingTempo = document.scoreEvents.find((e) => e.type === "tempo");
    const docMeter = rematerialized.find((e) => e.type === "timeSignature");
    const existingMeter = document.scoreEvents.find((e) => e.type === "timeSignature");
    const sameKey =
      (docKey?.type === "keySignature" ? docKey.payload.key : undefined) ===
      (existingKey?.type === "keySignature" ? existingKey.payload.key : undefined);
    const sameTempo =
      (docTempo?.type === "tempo" ? docTempo.payload.bpm : undefined) ===
      (existingTempo?.type === "tempo" ? existingTempo.payload.bpm : undefined);
    const sameMeter =
      (docMeter?.type === "timeSignature"
        ? `${docMeter.payload.numerator}/${docMeter.payload.denominator}`
        : undefined) ===
      (existingMeter?.type === "timeSignature"
        ? `${existingMeter.payload.numerator}/${existingMeter.payload.denominator}`
        : undefined);
    if (sameKey && sameTempo && sameMeter) {
      return document;
    }
  }

  return {
    ...document,
    scoreEvents: rematerialized,
    scoreEventsRevision: revision,
  };
}
