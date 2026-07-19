import { contentHash } from "@/lib/orchestralScore/id/hashIds";
import type { Note } from "@/types/music";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import type { EngravedSystemPlan } from "@/lib/engraving/engravedSystemPlan";
import type { RenderScoreEvent } from "@/lib/engraving/orchestralRenderModel";
import type { PageMargins } from "@/lib/engraving/pageViewLayout";

export type PitchDisplayMode = "concert" | "written";

/** Accept legacy `"transposed"` when parsing persisted / older cache keys. */
function normalizeCachePitchMode(
  mode: string | undefined
): PitchDisplayMode | null {
  if (mode === "concert") return "concert";
  if (mode === "written" || mode === "transposed") return "written";
  return null;
}

/**
 * Explicit key material for one orchestral system artifact.
 * All fields are already-hashed or primitive — never store DOM/VexFlow objects.
 */
export type SystemRenderCacheKeyParts = {
  systemId: string;
  contentHash: string;
  layoutHash: string;
  /** Hash of score-event state that can affect this system's engraving. */
  scoreEventState: string;
  width: number;
  pitchMode: PitchDisplayMode;
};

/** Deterministic string key used by SystemRenderCache. */
export type SystemRenderCacheKey = string;

export type SystemContentHashInput = {
  systemId: string;
  measureIndices: readonly number[];
  /** Notes already scoped (or will be filtered) to the system measure range. */
  notes: readonly Note[];
  measureBeats: number;
  /**
   * Resolved Full Score staff placement per note id (Phase 2F.2E).
   * Staff assignment moves must change content hash even when pitch is unchanged.
   */
  staffIdByNoteId?: Readonly<Record<string, string>>;
  /** Phase 2F.3 — voice ownership affecting multi-voice engraving. */
  voiceIdByNoteId?: Readonly<Record<string, string>>;
  /** Phase 2F.3E — explicit cross-staff display placement. */
  displayStaffIdByNoteId?: Readonly<Record<string, string>>;
  /** Phase 2F.3F — explicit cross-staff beam membership. */
  beamGroupIdByNoteId?: Readonly<Record<string, string>>;
  /** Stem policy / beam stem direction when geometry can change. */
  stemPolicyByNoteId?: Readonly<Record<string, string>>;
  /** Phase 2F.4G — tie membership + placement. */
  tieIdByNoteId?: Readonly<Record<string, string>>;
  /** Phase 2F.4G — slur membership + placement. */
  slurIdByNoteId?: Readonly<Record<string, string>>;
  /** Phase 2F.4G — tuplet membership + ratio/display. */
  tupletIdByNoteId?: Readonly<Record<string, string>>;
  /** Phase 2F.4G — same-staff beam override membership + mode. */
  beamOverrideIdByNoteId?: Readonly<Record<string, string>>;
  /**
   * Phase 2F.5G — note-bound articulation stack
   * (sorted kind:placement:id joined by `;`).
   */
  articulationStampByNoteId?: Readonly<Record<string, string>>;
  /**
   * Phase 2F.5C — staff-positioned dynamics scoped to this system
   * (staffId|measureId|pos|kind|placement|id), sorted.
   */
  dynamicMarkStamps?: readonly string[];
  /**
   * Phase 2F.5D/G — explicit hairpins scoped to this system
   * (staffId|startMeasure|startPos|endMeasure|endPos|kind|placement|id|startOrder|endOrder), sorted.
   */
  hairpinMarkStamps?: readonly string[];
  /**
   * Phase 2F.5E — expression/technique text scoped to this system
   * (staffId|measureId|pos|category|style|placement|text|id), sorted.
   */
  expressionTextStamps?: readonly string[];
  /**
   * Phase 2F.6G — explicit pedal spans scoped to this system, sorted.
   */
  pedalMarkStamps?: readonly string[];
  /**
   * Phase 2F.6G — explicit ottava spans scoped to this system, sorted.
   */
  ottavaMarkStamps?: readonly string[];
  /** Phase 2F.6G — note-bound tremolo stack per note id. */
  tremoloStampByNoteId?: Readonly<Record<string, string>>;
  /** Phase 2F.6G — note-bound arpeggio stack per note id. */
  arpeggioStampByNoteId?: Readonly<Record<string, string>>;
  /** Phase 2F.6G — glissando endpoint stamps per note id. */
  glissandoStampByNoteId?: Readonly<Record<string, string>>;
};

export type SystemLayoutHashInput = {
  engraved: Pick<
    EngravedSystemPlan,
    | "systemId"
    | "systemIndex"
    | "measureIndices"
    | "measureIds"
    | "staffLayout"
    | "contentHeight"
    | "topPadding"
    | "bottomPadding"
    | "isFirstSystemInScore"
  >;
  pageMargins?: Partial<PageMargins>;
  documentMeasures?: readonly Pick<
    MeasureDefinition,
    "id" | "order" | "timeSignature" | "systemBreakBefore" | "pageBreakBefore"
  >[];
};

export type ScoreEventStateHashInput = {
  /** Score events that may affect engraving for this system. */
  scoreEvents: readonly RenderScoreEvent[];
  /** Optional document-level revision stamp when available. */
  scoreEventsRevision?: string;
  measureIndices?: readonly number[];
};

/** Stable projection of a note for content hashing (ignores object identity). */
function noteFingerprint(
  note: Note,
  meta?: {
    staffId?: string | null;
    voiceId?: string | null;
    displayStaffId?: string | null;
    beamGroupId?: string | null;
    stemPolicy?: string | null;
    tieId?: string | null;
    slurId?: string | null;
    tupletId?: string | null;
    beamOverrideId?: string | null;
    articulationStamp?: string | null;
    tremoloStamp?: string | null;
    arpeggioStamp?: string | null;
    glissandoStamp?: string | null;
  }
) {
  return {
    id: note.id,
    pitch: note.pitch,
    duration: note.duration,
    velocity: note.velocity,
    time: note.time,
    instrument: note.instrument,
    track: note.track ?? null,
    staffClef: note.staffClef ?? null,
    staffId: meta?.staffId ?? null,
    voiceId: meta?.voiceId ?? null,
    displayStaffId: meta?.displayStaffId ?? null,
    beamGroupId: meta?.beamGroupId ?? null,
    stemPolicy: meta?.stemPolicy ?? null,
    tieId: meta?.tieId ?? null,
    slurId: meta?.slurId ?? null,
    tupletId: meta?.tupletId ?? null,
    beamOverrideId: meta?.beamOverrideId ?? null,
    articulationStamp: meta?.articulationStamp ?? null,
    tremoloStamp: meta?.tremoloStamp ?? null,
    arpeggioStamp: meta?.arpeggioStamp ?? null,
    glissandoStamp: meta?.glissandoStamp ?? null,
    writtenDuration: note.writtenDuration ?? null,
    dotted: note.dotted ?? false,
    dynamic: note.dynamic ?? null,
    accent: note.accent ?? false,
    percussionSoundId: note.percussionSoundId
      ? String(note.percussionSoundId)
      : null,
    percussionNotehead: note.percussionNotehead ?? null,
  };
}

function noteInSystemMeasures(
  note: Note,
  measureIndices: ReadonlySet<number>,
  measureBeats: number
): boolean {
  if (!(measureBeats > 0)) return false;
  const measureIndex = Math.floor(note.time / measureBeats);
  return measureIndices.has(measureIndex);
}

/** Hash musical content for one system (notes in its measure span). */
export function buildSystemContentHash(input: SystemContentHashInput): string {
  const measureSet = new Set(input.measureIndices);
  const notes = input.notes
    .filter((note) => noteInSystemMeasures(note, measureSet, input.measureBeats))
    .map((note) =>
      noteFingerprint(note, {
        staffId: input.staffIdByNoteId?.[note.id] ?? null,
        voiceId: input.voiceIdByNoteId?.[note.id] ?? null,
        displayStaffId: input.displayStaffIdByNoteId?.[note.id] ?? null,
        beamGroupId: input.beamGroupIdByNoteId?.[note.id] ?? null,
        stemPolicy: input.stemPolicyByNoteId?.[note.id] ?? null,
        tieId: input.tieIdByNoteId?.[note.id] ?? null,
        slurId: input.slurIdByNoteId?.[note.id] ?? null,
        tupletId: input.tupletIdByNoteId?.[note.id] ?? null,
        beamOverrideId: input.beamOverrideIdByNoteId?.[note.id] ?? null,
        articulationStamp:
          input.articulationStampByNoteId?.[note.id] ?? null,
        tremoloStamp: input.tremoloStampByNoteId?.[note.id] ?? null,
        arpeggioStamp: input.arpeggioStampByNoteId?.[note.id] ?? null,
        glissandoStamp: input.glissandoStampByNoteId?.[note.id] ?? null,
      })
    )
    .sort((a, b) => {
      if (a.time !== b.time) return a.time - b.time;
      if (a.id !== b.id) return a.id < b.id ? -1 : 1;
      return 0;
    });

  return contentHash({
    kind: "system-content-v4",
    systemId: input.systemId,
    measureIndices: [...input.measureIndices],
    measureBeats: input.measureBeats,
    notes,
    dynamicMarkStamps: [...(input.dynamicMarkStamps ?? [])].sort(),
    hairpinMarkStamps: [...(input.hairpinMarkStamps ?? [])].sort(),
    expressionTextStamps: [...(input.expressionTextStamps ?? [])].sort(),
    pedalMarkStamps: [...(input.pedalMarkStamps ?? [])].sort(),
    ottavaMarkStamps: [...(input.ottavaMarkStamps ?? [])].sort(),
  });
}

/** Hash layout geometry / staff plan that affects system SVG shape. */
export function buildSystemLayoutHash(input: SystemLayoutHashInput): string {
  const { engraved } = input;
  return contentHash({
    kind: "system-layout",
    systemId: engraved.systemId,
    systemIndex: engraved.systemIndex,
    measureIndices: engraved.measureIndices,
    measureIds: engraved.measureIds,
    contentHeight: engraved.contentHeight,
    topPadding: engraved.topPadding,
    bottomPadding: engraved.bottomPadding,
    isFirstSystemInScore: engraved.isFirstSystemInScore,
    staffLayout: {
      systemIndex: engraved.staffLayout.systemIndex,
      nameKind: engraved.staffLayout.nameKind,
      staves: engraved.staffLayout.staves.map((staff) => ({
        staffId: staff.staffId,
        instrumentId: staff.instrumentId,
        staffIndex: staff.staffIndex,
        scoreOrder: staff.scoreOrder,
        systemStaffIndex: staff.systemStaffIndex,
        clef: staff.clef,
        label: staff.label,
        labelKind: staff.labelKind,
        family: staff.family,
        role: staff.role,
        isFirstStaffOfInstrument: staff.isFirstStaffOfInstrument,
        isLastStaffOfInstrument: staff.isLastStaffOfInstrument,
        isPairedStaff: staff.isPairedStaff,
        pairedStaffId: staff.pairedStaffId ?? null,
      })),
      connectors: engraved.staffLayout.connectors.map((connector) => ({
        groupId: connector.groupId,
        kind: connector.kind,
        startSystemStaffIndex: connector.startSystemStaffIndex,
        endSystemStaffIndex: connector.endSystemStaffIndex,
        staffIds: connector.staffIds,
        isContiguous: connector.isContiguous,
      })),
      groupBarlineSpans: engraved.staffLayout.groupBarlineSpans.map((span) => ({
        groupId: span.groupId,
        startSystemStaffIndex: span.startSystemStaffIndex,
        endSystemStaffIndex: span.endSystemStaffIndex,
        staffIds: span.staffIds,
      })),
    },
    pageMargins: input.pageMargins ?? null,
    documentMeasures: (input.documentMeasures ?? [])
      .filter(
        (measure) =>
          engraved.measureIds.includes(measure.id) ||
          engraved.measureIndices.includes(measure.order)
      )
      .map((measure) => ({
        id: measure.id,
        order: measure.order,
        timeSignature: measure.timeSignature ?? null,
        systemBreakBefore: measure.systemBreakBefore ?? false,
        pageBreakBefore: measure.pageBreakBefore ?? false,
      })),
  });
}

/** Hash score-event state that can change clefs/key/time/tempo on a system. */
export function buildScoreEventStateHash(
  input: ScoreEventStateHashInput
): string {
  const events = input.scoreEvents
    .map((entry) => {
      const event = entry.event;
      return {
        id: event.id,
        type: event.type,
        scope: event.scope,
        positionMeasureId: event.position.measureId,
        positionOffset: event.position.offset,
        effectiveAtMeasureId: entry.effectiveAtMeasureId,
        targetStaffId: entry.targetStaffId ?? null,
        staffId:
          event.type === "clef" || event.type === "staffMeterContext"
            ? event.staffId
            : null,
        payload: event.payload,
      };
    })
    .sort((a, b) => {
      if (a.id !== b.id) return a.id < b.id ? -1 : 1;
      return 0;
    });

  return contentHash({
    kind: "system-score-events",
    scoreEventsRevision: input.scoreEventsRevision ?? null,
    measureIndices: input.measureIndices ? [...input.measureIndices] : null,
    events,
  });
}

/**
 * Build a deterministic cache key from explicit hashed parts.
 * Same parts always produce the same key string.
 */
export function buildSystemRenderCacheKey(
  parts: SystemRenderCacheKeyParts
): SystemRenderCacheKey {
  const width = Number.isFinite(parts.width) ? Math.round(parts.width) : 0;
  const pitchMode =
    normalizeCachePitchMode(parts.pitchMode) ?? "concert";
  return [
    "sys-art-v1",
    parts.systemId,
    parts.contentHash,
    parts.layoutHash,
    parts.scoreEventState,
    String(width),
    pitchMode,
  ].join("|");
}

/** Convenience: hash inputs then compose the final key. */
export function buildSystemRenderCacheKeyFromInputs(input: {
  systemId: string;
  content: SystemContentHashInput;
  layout: SystemLayoutHashInput;
  scoreEvents: ScoreEventStateHashInput;
  width: number;
  pitchMode: PitchDisplayMode | "transposed";
}): SystemRenderCacheKey {
  return buildSystemRenderCacheKey({
    systemId: input.systemId,
    contentHash: buildSystemContentHash(input.content),
    layoutHash: buildSystemLayoutHash(input.layout),
    scoreEventState: buildScoreEventStateHash(input.scoreEvents),
    width: input.width,
    pitchMode: normalizeCachePitchMode(input.pitchMode) ?? "concert",
  });
}

/** Parse a key built by `buildSystemRenderCacheKey` (best-effort; for tests/debug). */
export function parseSystemRenderCacheKey(
  key: SystemRenderCacheKey
): SystemRenderCacheKeyParts | null {
  const parts = key.split("|");
  if (parts.length !== 7 || parts[0] !== "sys-art-v1") return null;
  const width = Number(parts[5]);
  const pitchMode = normalizeCachePitchMode(parts[6]);
  if (!Number.isFinite(width) || pitchMode === null) return null;
  return {
    systemId: parts[1]!,
    contentHash: parts[2]!,
    layoutHash: parts[3]!,
    scoreEventState: parts[4]!,
    width,
    pitchMode,
  };
}
