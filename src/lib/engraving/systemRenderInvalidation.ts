import { contentHash } from "@/lib/orchestralScore/id/hashIds";
import type { Note } from "@/types/music";
import type { MeasureDefinition } from "@/types/scoreTimeline";
import type { StaffId } from "@/types/orchestralScore";
import type { EngravedSystemPlan } from "@/lib/engraving/engravedSystemPlan";
import type {
  OrchestralRenderModel,
  RenderScoreEvent,
} from "@/lib/engraving/orchestralRenderModel";
import type { PageMargins } from "@/lib/engraving/pageViewLayout";
import type { SystemRenderCache } from "@/lib/engraving/systemRenderCache";
import {
  buildScoreEventStateHash,
  buildSystemContentHash,
  buildSystemLayoutHash,
  buildSystemRenderCacheKey,
  type PitchDisplayMode,
  type SystemRenderCacheKey,
  type SystemRenderCacheKeyParts,
} from "@/lib/engraving/systemRenderCacheKey";
import type { SystemEngravingMetaMaps } from "@/lib/engraving/systemEngravingMeta";
import {
  emptySystemEngravingMetaMaps,
  filterDynamicStampsForSystem,
  filterHairpinStampsForSystem,
  filterExpressionTextStampsForSystem,
  filterPedalStampsForSystem,
  filterOttavaStampsForSystem,
} from "@/lib/engraving/systemEngravingMeta";

export type SystemInvalidationReason =
  | "notes"
  | "key"
  | "meter"
  | "width"
  | "layout"
  | "score-events"
  | "pitch-mode"
  | "system-removed"
  | "system-added"
  | "unknown";

export type SystemRenderFingerprint = SystemRenderCacheKeyParts & {
  cacheKey: SystemRenderCacheKey;
};

/** Snapshot of score+layout state used for incremental invalidation. */
export type ScoreRenderEpoch = {
  width: number;
  pitchMode: PitchDisplayMode;
  /** CSS zoom — tracked for zoom-only reuse; never part of cache keys. */
  zoom: number;
  notesStamp: string;
  keyStamp: string;
  meterStamp: string;
  scoreEventsRevision: string;
  systems: SystemRenderFingerprint[];
};

export type SystemCacheInvalidationPlan = {
  /** True when only zoom changed — reuse every cached artifact. */
  zoomOnly: boolean;
  /** Correctness-first: drop the entire cache. */
  clearAll: boolean;
  /** System ids whose cached artifacts must be dropped. */
  invalidateSystemIds: string[];
  /** System ids whose fingerprints are unchanged and may be reused. */
  reusableSystemIds: string[];
  reasons: SystemInvalidationReason[];
};

export type BuildScoreRenderEpochInput = {
  systemPlans: readonly EngravedSystemPlan[];
  model: OrchestralRenderModel;
  notesByStaff: Map<StaffId, Note[]>;
  documentMeasures: MeasureDefinition[];
  layoutWidth: number;
  zoom: number;
  pageMargins?: Partial<PageMargins>;
  timeSignature?: string;
  /** Optional explicit document scoreEventsRevision. */
  scoreEventsRevision?: string;
  measureBeats?: number;
  /** Phase 2F.3G — voice / placement / beam meta for content hashing. */
  engravingMeta?: SystemEngravingMetaMaps;
};

function flattenNotes(notesByStaff: Map<StaffId, Note[]>): Note[] {
  const notes: Note[] = [];
  for (const list of notesByStaff.values()) {
    notes.push(...list);
  }
  return notes;
}

/** Map note id → resolved Full Score staff id from the staff bucketing. */
export function staffIdByNoteIdFromNotesByStaff(
  notesByStaff: Map<StaffId, Note[]>
): Record<string, string> {
  const map: Record<string, string> = {};
  for (const [staffId, notes] of notesByStaff) {
    for (const note of notes) {
      map[note.id] = staffId;
    }
  }
  return map;
}

function measureBeatsFromTimeSignature(timeSignature: string | undefined): number {
  if (!timeSignature) return 4;
  const [numerator] = timeSignature.split("/").map(Number);
  return Number.isFinite(numerator) && numerator > 0 ? numerator : 4;
}

function buildNotesStamp(
  notes: readonly Note[],
  staffIdByNoteId?: Readonly<Record<string, string>>,
  engravingMeta?: SystemEngravingMetaMaps
): string {
  const meta = engravingMeta ?? emptySystemEngravingMetaMaps();
  return contentHash({
    kind: "epoch-notes-v3",
    notes: notes
      .map((note) => ({
        id: note.id,
        pitch: note.pitch,
        duration: note.duration,
        time: note.time,
        velocity: note.velocity,
        staffClef: note.staffClef ?? null,
        staffId: staffIdByNoteId?.[note.id] ?? null,
        voiceId: meta.voiceIdByNoteId[note.id] ?? null,
        displayStaffId: meta.displayStaffIdByNoteId[note.id] ?? null,
        beamGroupId: meta.beamGroupIdByNoteId[note.id] ?? null,
        stemPolicy: meta.stemPolicyByNoteId[note.id] ?? null,
        tieId: meta.tieIdByNoteId[note.id] ?? null,
        slurId: meta.slurIdByNoteId[note.id] ?? null,
        tupletId: meta.tupletIdByNoteId[note.id] ?? null,
        beamOverrideId: meta.beamOverrideIdByNoteId[note.id] ?? null,
        writtenDuration: note.writtenDuration ?? null,
        dotted: note.dotted ?? false,
      }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
  });
}

function buildKeyStamp(scoreEvents: readonly RenderScoreEvent[]): string {
  const keys = scoreEvents
    .filter((entry) => entry.event.type === "keySignature")
    .map((entry) => ({
      id: entry.event.id,
      measureId: entry.effectiveAtMeasureId,
      payload: entry.event.payload,
    }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  return contentHash({ kind: "epoch-key", keys });
}

function buildMeterStamp(
  scoreEvents: readonly RenderScoreEvent[],
  documentMeasures: readonly MeasureDefinition[]
): string {
  const meters = scoreEvents
    .filter((entry) => entry.event.type === "timeSignature")
    .map((entry) => ({
      id: entry.event.id,
      measureId: entry.effectiveAtMeasureId,
      payload: entry.event.payload,
    }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const measureMeters = documentMeasures.map((measure) => ({
    id: measure.id,
    order: measure.order,
    timeSignature: measure.timeSignature ?? null,
  }));
  return contentHash({ kind: "epoch-meter", meters, measureMeters });
}

export function buildSystemRenderFingerprint(input: {
  engraved: EngravedSystemPlan;
  notes: readonly Note[];
  measureBeats: number;
  scoreEvents: readonly RenderScoreEvent[];
  scoreEventsRevision?: string;
  width: number;
  pitchMode: PitchDisplayMode;
  pageMargins?: Partial<PageMargins>;
  documentMeasures?: readonly MeasureDefinition[];
  staffIdByNoteId?: Readonly<Record<string, string>>;
  engravingMeta?: SystemEngravingMetaMaps;
}): SystemRenderFingerprint {
  const meta = input.engravingMeta ?? emptySystemEngravingMetaMaps();
  const staffIds = new Set(
    input.engraved.staffLayout.staves.map((staff) => String(staff.staffId))
  );
  const measureIds = new Set(input.engraved.measureIds.map(String));
  const measureOrders = new Set(input.engraved.measureIndices);
  const dynamicMarkStamps = filterDynamicStampsForSystem(
    meta.dynamicMarkStamps,
    staffIds,
    measureIds
  );
  const hairpinMarkStamps = filterHairpinStampsForSystem(
    meta.hairpinMarkStamps,
    staffIds,
    measureIds,
    measureOrders
  );
  const expressionTextStamps = filterExpressionTextStampsForSystem(
    meta.expressionTextStamps,
    staffIds,
    measureIds
  );
  const pedalMarkStamps = filterPedalStampsForSystem(
    meta.pedalMarkStamps,
    staffIds,
    measureIds,
    measureOrders
  );
  const ottavaMarkStamps = filterOttavaStampsForSystem(
    meta.ottavaMarkStamps,
    staffIds,
    measureIds,
    measureOrders
  );
  const contentHashValue = buildSystemContentHash({
    systemId: input.engraved.systemId,
    measureIndices: input.engraved.measureIndices,
    notes: input.notes,
    measureBeats: input.measureBeats,
    staffIdByNoteId: input.staffIdByNoteId,
    voiceIdByNoteId: meta.voiceIdByNoteId,
    displayStaffIdByNoteId: meta.displayStaffIdByNoteId,
    beamGroupIdByNoteId: meta.beamGroupIdByNoteId,
    stemPolicyByNoteId: meta.stemPolicyByNoteId,
    tieIdByNoteId: meta.tieIdByNoteId,
    slurIdByNoteId: meta.slurIdByNoteId,
    tupletIdByNoteId: meta.tupletIdByNoteId,
    beamOverrideIdByNoteId: meta.beamOverrideIdByNoteId,
    articulationStampByNoteId: meta.articulationStampByNoteId,
    dynamicMarkStamps,
    hairpinMarkStamps,
    expressionTextStamps,
    pedalMarkStamps,
    ottavaMarkStamps,
    tremoloStampByNoteId: meta.tremoloStampByNoteId,
    arpeggioStampByNoteId: meta.arpeggioStampByNoteId,
    glissandoStampByNoteId: meta.glissandoStampByNoteId,
  });
  const layoutHash = buildSystemLayoutHash({
    engraved: input.engraved,
    pageMargins: input.pageMargins,
    documentMeasures: input.documentMeasures,
  });
  const scoreEventState = buildScoreEventStateHash({
    scoreEvents: input.scoreEvents,
    scoreEventsRevision: input.scoreEventsRevision,
    measureIndices: input.engraved.measureIndices,
  });
  const parts: SystemRenderCacheKeyParts = {
    systemId: input.engraved.systemId,
    contentHash: contentHashValue,
    layoutHash,
    scoreEventState,
    width: input.width,
    pitchMode: input.pitchMode,
  };
  return {
    ...parts,
    cacheKey: buildSystemRenderCacheKey(parts),
  };
}

/** Build a full epoch snapshot for invalidation planning + cache keys. */
export function buildScoreRenderEpoch(
  input: BuildScoreRenderEpochInput
): ScoreRenderEpoch {
  const notes = flattenNotes(input.notesByStaff);
  const staffIdByNoteId = staffIdByNoteIdFromNotesByStaff(input.notesByStaff);
  const engravingMeta = input.engravingMeta ?? emptySystemEngravingMetaMaps();
  const measureBeats =
    input.measureBeats ??
    measureBeatsFromTimeSignature(input.timeSignature);
  // Do NOT default to model.revision — that couples every routing/staff move
  // into scoreEventState and forces all-system invalidation (Phase 2F.2E).
  const scoreEventsRevision = input.scoreEventsRevision;

  const systems = input.systemPlans.map((engraved) =>
    buildSystemRenderFingerprint({
      engraved,
      notes,
      measureBeats,
      scoreEvents: input.model.scoreEvents,
      scoreEventsRevision,
      width: input.layoutWidth,
      pitchMode: input.model.pitchDisplay,
      pageMargins: input.pageMargins,
      documentMeasures: input.documentMeasures,
      staffIdByNoteId,
      engravingMeta,
    })
  );

  return {
    width: Number.isFinite(input.layoutWidth)
      ? Math.round(input.layoutWidth)
      : 0,
    pitchMode: input.model.pitchDisplay,
    zoom: input.zoom,
    notesStamp: buildNotesStamp(notes, staffIdByNoteId, engravingMeta),
    keyStamp: buildKeyStamp(input.model.scoreEvents),
    meterStamp: buildMeterStamp(input.model.scoreEvents, input.documentMeasures),
    scoreEventsRevision: scoreEventsRevision ?? "",
    systems,
  };
}

function sameFingerprint(
  a: SystemRenderFingerprint,
  b: SystemRenderFingerprint
): boolean {
  return a.cacheKey === b.cacheKey;
}

/**
 * Plan cache invalidation between two epochs.
 * Zoom-only changes reuse everything. Width/pitch-mode force broad invalidation.
 * Note/key/meter changes invalidate only systems whose fingerprints moved when safe;
 * otherwise correctness-first clearAll.
 */
export function planSystemCacheInvalidation(
  prev: ScoreRenderEpoch | null,
  next: ScoreRenderEpoch
): SystemCacheInvalidationPlan {
  if (!prev) {
    return {
      zoomOnly: false,
      clearAll: false,
      invalidateSystemIds: [],
      reusableSystemIds: next.systems.map((system) => system.systemId),
      reasons: [],
    };
  }

  const widthChanged = prev.width !== next.width;
  const pitchChanged = prev.pitchMode !== next.pitchMode;
  const notesChanged = prev.notesStamp !== next.notesStamp;
  const keyChanged = prev.keyStamp !== next.keyStamp;
  const meterChanged = prev.meterStamp !== next.meterStamp;
  const scoreEventsChanged =
    prev.scoreEventsRevision !== next.scoreEventsRevision ||
    keyChanged ||
    meterChanged;

  const engravingUnchanged =
    !widthChanged &&
    !pitchChanged &&
    !notesChanged &&
    !keyChanged &&
    !meterChanged &&
    prev.scoreEventsRevision === next.scoreEventsRevision &&
    prev.systems.length === next.systems.length &&
    prev.systems.every((system, index) => {
      const other = next.systems[index];
      return other !== undefined && sameFingerprint(system, other);
    });

  // Zoom is CSS-only: when engraving fingerprints are unchanged, reuse cache.
  if (engravingUnchanged) {
    return {
      zoomOnly: true,
      clearAll: false,
      invalidateSystemIds: [],
      reusableSystemIds: next.systems.map((system) => system.systemId),
      reasons: [],
    };
  }

  const reasons: SystemInvalidationReason[] = [];
  if (widthChanged) reasons.push("width");
  if (pitchChanged) reasons.push("pitch-mode");
  if (notesChanged) reasons.push("notes");
  if (keyChanged) reasons.push("key");
  if (meterChanged) reasons.push("meter");
  if (
    scoreEventsChanged &&
    !keyChanged &&
    !meterChanged &&
    prev.scoreEventsRevision !== next.scoreEventsRevision
  ) {
    reasons.push("score-events");
  }

  // Width and pitch mode affect every system artifact key → drop all.
  if (widthChanged || pitchChanged) {
    return {
      zoomOnly: false,
      clearAll: true,
      invalidateSystemIds: prev.systems.map((system) => system.systemId),
      reusableSystemIds: [],
      reasons,
    };
  }

  const prevById = new Map(prev.systems.map((system) => [system.systemId, system]));
  const nextById = new Map(next.systems.map((system) => [system.systemId, system]));
  const invalidateSystemIds: string[] = [];
  const reusableSystemIds: string[] = [];

  for (const system of prev.systems) {
    if (!nextById.has(system.systemId)) {
      invalidateSystemIds.push(system.systemId);
      if (!reasons.includes("system-removed")) reasons.push("system-removed");
    }
  }

  for (const system of next.systems) {
    const prior = prevById.get(system.systemId);
    if (!prior) {
      reusableSystemIds.push(system.systemId); // cold system — nothing to drop
      if (!reasons.includes("system-added")) reasons.push("system-added");
      continue;
    }
    if (sameFingerprint(prior, system)) {
      reusableSystemIds.push(system.systemId);
    } else {
      invalidateSystemIds.push(system.systemId);
      if (prior.contentHash !== system.contentHash && !reasons.includes("notes")) {
        reasons.push("notes");
      }
      if (prior.layoutHash !== system.layoutHash && !reasons.includes("layout")) {
        reasons.push("layout");
      }
      if (
        prior.scoreEventState !== system.scoreEventState &&
        !reasons.includes("score-events") &&
        !reasons.includes("key") &&
        !reasons.includes("meter")
      ) {
        reasons.push("score-events");
      }
    }
  }

  // Correctness-first: stamps say musical state changed, but no system hash
  // moved — hashing may have missed a field. Clear everything.
  const stampChanged = notesChanged || keyChanged || meterChanged || scoreEventsChanged;
  if (stampChanged && invalidateSystemIds.length === 0) {
    return {
      zoomOnly: false,
      clearAll: true,
      invalidateSystemIds: prev.systems.map((system) => system.systemId),
      reusableSystemIds: [],
      reasons: reasons.length > 0 ? reasons : ["unknown"],
    };
  }

  return {
    zoomOnly: false,
    clearAll: false,
    invalidateSystemIds: [...new Set(invalidateSystemIds)],
    reusableSystemIds: [...new Set(reusableSystemIds)],
    reasons,
  };
}

/** Apply an invalidation plan to an LRU cache (prune only; never re-render). */
export function applySystemCacheInvalidationPlan(
  cache: SystemRenderCache,
  plan: SystemCacheInvalidationPlan
): void {
  if (plan.zoomOnly) return;
  if (plan.clearAll) {
    cache.clear();
    return;
  }
  if (plan.invalidateSystemIds.length === 0) return;
  cache.invalidateSystemIds(plan.invalidateSystemIds);
}

/** True when a cached artifact key still matches the current fingerprint. */
export function canReuseCachedSystemArtifact(
  fingerprint: SystemRenderFingerprint,
  cachedKey: SystemRenderCacheKey | undefined
): boolean {
  return cachedKey !== undefined && cachedKey === fingerprint.cacheKey;
}
