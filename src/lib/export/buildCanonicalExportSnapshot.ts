/**
 * Phase 7.1 — Build immutable canonical export snapshots.
 */

import type { PartDefinition } from "@/lib/instrumentTopology/partDefinitionTypes";
import {
  buildDefaultPartDefinitions,
  resolvePartStaffSet,
  type PartCatalogDocument,
} from "@/lib/instrumentTopology/resolvePartDefinition";
import type {
  InstrumentDefinition,
  InstrumentId,
  MeasureId,
  NoteId,
  OrchestralScoreDocument,
} from "@/types/orchestralScore";
import type { Note, Tracks, TrackFamily } from "@/types/music";
import { computeExportSourceFingerprint } from "./computeExportSourceFingerprint";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "./diagnostics";
import { derivedExportSnapshotId } from "./identity";
import { normalizeScoreExportRequest } from "./normalizeScoreExportRequest";
import { resolveExportScope } from "./resolveExportScope";
import { validateScoreExportRequest } from "./validateScoreExportRequest";
import { validateCanonicalExportSnapshot } from "./validateCanonicalExportSnapshot";
import type {
  BuildCanonicalExportSnapshotInput,
  BuildCanonicalExportSnapshotResult,
  CanonicalExportSnapshot,
  ExportDocumentInput,
  ExportEngravingDirectiveSnapshot,
  ExportGenerationProvenanceSnapshot,
  ExportInstrumentSnapshot,
  ExportMeasureSnapshot,
  ExportNoteSnapshot,
  ExportNotationSnapshot,
  ExportOrchestralSemanticSnapshot,
  ExportPartDefinitionSnapshot,
  ExportScoreMetadataSnapshot,
  ExportTimelineSnapshot,
  ResolvedExportScope,
  ScoreExportRequest,
} from "./types";

const TRACK_FAMILIES: readonly TrackFamily[] = Object.freeze([
  "strings",
  "woodwinds",
  "brass",
  "percussion",
]);

function catalogParts(document: OrchestralScoreDocument): PartDefinition[] {
  if (document.partDefinitions?.length) {
    return [...document.partDefinitions];
  }
  const catalog: PartCatalogDocument = {
    instruments: document.instruments,
    staves: document.staves,
    instrumentDoublings: document.instrumentDoublings,
    partDefinitions: document.partDefinitions,
    layoutProfiles: document.layoutProfiles,
  };
  return buildDefaultPartDefinitions(catalog);
}

function freezeClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function mapInstrument(inst: InstrumentDefinition): ExportInstrumentSnapshot {
  return Object.freeze({
    id: inst.id,
    templateKey: inst.templateKey,
    displayName: inst.displayName,
    shortName: inst.shortName,
    family: inst.family,
    scoreOrder: inst.scoreOrder,
    visible: inst.visible,
    legacyTrackId: inst.legacyTrackId,
  });
}

function mapPart(
  part: PartDefinition,
  staves: OrchestralScoreDocument["staves"]
): ExportPartDefinitionSnapshot {
  const staffIds = resolvePartStaffSet({ part, staves });
  return Object.freeze({
    id: part.id,
    name: part.name,
    shortName: part.shortName,
    instrumentIds: Object.freeze([...part.instrumentIds]),
    staffIds: Object.freeze([...staffIds]),
    pitchMode: part.pitchMode,
    layoutProfileId: String(part.layoutProfileId),
    ordering: part.ordering,
    cuePolicy: Object.freeze({
      enabled: part.cuePolicy.enabled,
      showLabels: part.cuePolicy.showLabels,
    }),
    multimeasureRestPolicy: Object.freeze({
      enabled: part.multimeasureRestPolicy.enabled,
    }),
    instrumentChangePolicy: Object.freeze({
      showLabels: part.instrumentChangePolicy.showLabels,
      showCautionary: part.instrumentChangePolicy.showCautionary,
    }),
  });
}

function resolveInstrumentIdForNote(
  note: Note,
  document: OrchestralScoreDocument
): InstrumentId | null {
  const match = document.instruments.find(
    (inst) =>
      String(inst.id) === note.instrument ||
      inst.legacyTrackId === note.instrument ||
      inst.templateKey === note.instrument
  );
  return match?.id ?? null;
}

function collectNotes(
  tracks: Tracks,
  document: OrchestralScoreDocument,
  scope: ResolvedExportScope,
  includeHiddenStaves: boolean
): ExportNoteSnapshot[] {
  const allowedInstruments = new Set(scope.instrumentIds.map(String));
  const allowedStaves = new Set(scope.staffIds.map(String));
  const notes: ExportNoteSnapshot[] = [];

  for (const family of TRACK_FAMILIES) {
    for (const note of tracks[family]) {
      const instrumentId = resolveInstrumentIdForNote(note, document);
      if (!instrumentId) continue;
      if (!allowedInstruments.has(String(instrumentId))) continue;

      const staffIdsForInstrument = document.staves
        .filter((staff) => String(staff.instrumentId) === String(instrumentId))
        .map((staff) => String(staff.id));
      if (
        scope.staffIds.length > 0 &&
        staffIdsForInstrument.length > 0 &&
        !staffIdsForInstrument.some((staffId) => allowedStaves.has(staffId))
      ) {
        continue;
      }

      const instrument = document.instruments.find(
        (inst) => String(inst.id) === String(instrumentId)
      );
      if (!includeHiddenStaves && instrument && !instrument.visible) continue;

      notes.push(
        Object.freeze({
          id: note.id as NoteId,
          pitch: note.pitch,
          duration: note.duration,
          velocity: note.velocity,
          time: note.time,
          instrumentId,
          trackFamily: family,
          staffClef: note.staffClef,
          percussionSoundId: note.percussionSoundId
            ? String(note.percussionSoundId)
            : undefined,
        })
      );
    }
  }

  return notes.sort((a, b) => String(a.id).localeCompare(String(b.id)));
}

function buildMeasures(
  document: OrchestralScoreDocument,
  measureIds: readonly MeasureId[]
): ExportMeasureSnapshot[] {
  const allowed = new Set(measureIds.map(String));
  return [...document.timeline.measures]
    .filter((measure) => allowed.has(String(measure.id)))
    .sort((a, b) => a.order - b.order || String(a.id).localeCompare(String(b.id)))
    .map((measure) =>
      Object.freeze({
        id: measure.id,
        order: measure.order,
        implicit: measure.implicit,
        timeSignature: measure.timeSignature
          ? Object.freeze({ ...measure.timeSignature })
          : undefined,
      })
    );
}

function buildTimeline(
  document: OrchestralScoreDocument,
  measures: readonly ExportMeasureSnapshot[]
): ExportTimelineSnapshot {
  return Object.freeze({
    measures: Object.freeze([...measures]),
    retiredMeasureIds: Object.freeze(
      [...document.retiredMeasureIds].sort((a, b) => String(a).localeCompare(String(b)))
    ),
  });
}

function buildMetadata(
  source: ExportDocumentInput,
  request: ScoreExportRequest
): ExportScoreMetadataSnapshot {
  return Object.freeze({
    title: source.document.title,
    composer: source.document.composer,
    documentId: request.documentId,
    timeSignature: source.timeSignature,
    tempoWord: source.tempoWord,
    globalTempo: source.globalTempo,
    globalKey: source.globalKey,
  });
}

function buildOrchestralSemantics(
  document: OrchestralScoreDocument,
  scope: ResolvedExportScope
): ExportOrchestralSemanticSnapshot {
  const instrumentFilter = new Set(scope.instrumentIds.map(String));
  const staves = document.staves
    .filter((staff) => instrumentFilter.has(String(staff.instrumentId)))
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));

  return Object.freeze({
    groups: Object.freeze(freezeClone(document.groups)),
    staves: Object.freeze(staves),
    staffTrackMappings: Object.freeze(
      [...document.staffTrackMappings]
        .filter((mapping) => instrumentFilter.has(String(mapping.instrumentId)))
        .sort((a, b) => String(a.staffId).localeCompare(String(b.staffId)))
    ),
    divisiStructures: document.divisiStructures
      ? Object.freeze(freezeClone(document.divisiStructures))
      : undefined,
    instrumentDoublings: document.instrumentDoublings
      ? Object.freeze(freezeClone(document.instrumentDoublings))
      : undefined,
    instrumentChanges: document.instrumentChanges
      ? Object.freeze(freezeClone(document.instrumentChanges))
      : undefined,
    cueDirectives: document.cueDirectives
      ? Object.freeze(freezeClone(document.cueDirectives))
      : undefined,
    condensingGroups: document.condensingGroups
      ? Object.freeze(freezeClone(document.condensingGroups))
      : undefined,
    percussionMaps: document.percussionMaps
      ? Object.freeze(freezeClone(document.percussionMaps))
      : undefined,
    instrumentTranspositionPolicies: document.instrumentTranspositionPolicies
      ? Object.freeze(freezeClone(document.instrumentTranspositionPolicies))
      : undefined,
    staffClefPolicies: document.staffClefPolicies
      ? Object.freeze(freezeClone(document.staffClefPolicies))
      : undefined,
    staffTypePolicies: document.staffTypePolicies
      ? Object.freeze(freezeClone(document.staffTypePolicies))
      : undefined,
  });
}

function buildEngravingDirectives(
  document: OrchestralScoreDocument,
  scope: ResolvedExportScope
): ExportEngravingDirectiveSnapshot {
  const profileIds = new Set(scope.layoutProfileIds.map(String));
  const layoutProfiles = (document.layoutProfiles ?? [])
    .filter((profile) => profileIds.has(String(profile.id)) || profile.enabled)
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));

  const engravingDirectives = (document.engravingDirectives ?? [])
    .filter((directive) => {
      const profileId = String(directive.layoutProfileId);
      return (
        profileIds.has(profileId) ||
        layoutProfiles.some((profile) => String(profile.id) === profileId)
      );
    })
    .sort((a, b) => String(a.id).localeCompare(String(b.id)));

  return Object.freeze({
    layoutProfiles: Object.freeze(freezeClone(layoutProfiles)),
    engravingDirectives: Object.freeze(freezeClone(engravingDirectives)),
    pageTemplates: Object.freeze(freezeClone(document.pageTemplates ?? [])),
    layoutSettings: Object.freeze(freezeClone(document.layoutSettings)),
  });
}

function buildNotation(
  source: ExportDocumentInput,
  scope: ResolvedExportScope,
  request: ScoreExportRequest
): ExportNotationSnapshot {
  const document = source.document;
  return Object.freeze({
    notes: Object.freeze(
      collectNotes(
        source.tracks,
        document,
        scope,
        request.options.includeHiddenStaves ?? false
      )
    ),
    ties: document.ties ? Object.freeze(freezeClone(document.ties)) : undefined,
    slurs: document.slurs ? Object.freeze(freezeClone(document.slurs)) : undefined,
    tuplets: document.tuplets ? Object.freeze(freezeClone(document.tuplets)) : undefined,
    beamOverrides: document.beamOverrides
      ? Object.freeze(freezeClone(document.beamOverrides))
      : undefined,
    expressiveMarks: document.expressiveMarks
      ? Object.freeze(freezeClone(document.expressiveMarks))
      : undefined,
    performanceMarks: document.performanceMarks
      ? Object.freeze(freezeClone(document.performanceMarks))
      : undefined,
    noteRouting: Object.freeze(freezeClone(document.noteRouting)),
    voiceRouting: document.voiceRouting
      ? Object.freeze(freezeClone(document.voiceRouting))
      : undefined,
    crossStaffPlacements: document.crossStaffPlacements
      ? Object.freeze(freezeClone(document.crossStaffPlacements))
      : undefined,
    crossStaffBeams: document.crossStaffBeams
      ? Object.freeze(freezeClone(document.crossStaffBeams))
      : undefined,
  });
}

function buildGenerationProvenance(
  source: ExportDocumentInput,
  notation: ExportNotationSnapshot,
  request: ScoreExportRequest
): ExportGenerationProvenanceSnapshot | undefined {
  if (!request.options.includeGenerationProvenance || !source.generationProvenance) {
    return undefined;
  }
  const scoped: Record<string, import("@/lib/fullScoreGeneration/applyTypes").AppliedGenerationProvenance> =
    {};
  for (const note of notation.notes) {
    const provenance = source.generationProvenance[String(note.id)];
    if (provenance) scoped[String(note.id)] = provenance;
  }
  return Object.freeze({
    byNoteId: Object.freeze(scoped),
  });
}

export function buildCanonicalExportSnapshot(
  input: BuildCanonicalExportSnapshotInput
): BuildCanonicalExportSnapshotResult {
  const diagnostics: ExportDiagnostic[] = [];
  const request = normalizeScoreExportRequest(input.request);

  diagnostics.push(...validateScoreExportRequest(request));
  if (diagnostics.some((d) => d.severity === "error")) {
    return { snapshot: null, diagnostics: sortExportDiagnostics(diagnostics) };
  }

  if (String(input.source.document.id) !== request.documentId) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_REQUEST_INVALID,
        "error",
        "Request documentId does not match source document",
        [request.documentId, String(input.source.document.id)]
      )
    );
    return { snapshot: null, diagnostics: sortExportDiagnostics(diagnostics) };
  }

  if (input.source.scoreRevision !== request.expectedRevision) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_SOURCE_REVISION_STALE,
        "error",
        `Expected revision ${request.expectedRevision}, source is ${input.source.scoreRevision}`,
        [String(request.expectedRevision), String(input.source.scoreRevision)]
      )
    );
    return { snapshot: null, diagnostics: sortExportDiagnostics(diagnostics) };
  }

  const resolved = resolveExportScope({ source: input.source, request });
  diagnostics.push(...resolved.diagnostics);
  if (!resolved.scope || diagnostics.some((d) => d.severity === "error")) {
    return { snapshot: null, diagnostics: sortExportDiagnostics(diagnostics) };
  }

  const scope = resolved.scope;
  const document = input.source.document;
  const measures = buildMeasures(document, scope.measureIds);
  const timeline = buildTimeline(document, measures);
  const metadata = buildMetadata(input.source, request);
  const instruments = document.instruments
    .filter((inst) => scope.instrumentIds.some((id) => String(id) === String(inst.id)))
    .sort((a, b) => a.scoreOrder - b.scoreOrder || String(a.id).localeCompare(String(b.id)))
    .map(mapInstrument);
  const parts = catalogParts(document)
    .filter((part) => scope.partDefinitionIds.some((id) => String(id) === String(part.id)))
    .sort((a, b) => a.ordering - b.ordering || String(a.id).localeCompare(String(b.id)))
    .map((part) => mapPart(part, document.staves));

  const notation = buildNotation(input.source, scope, request);
  const orchestralSemantics = buildOrchestralSemantics(document, scope);
  const engravingDirectives = buildEngravingDirectives(document, scope);
  const generationProvenance = buildGenerationProvenance(
    input.source,
    notation,
    request
  );

  const sourceFingerprint = computeExportSourceFingerprint({
    documentId: request.documentId,
    scoreRevision: input.source.scoreRevision,
    scope: request.scope,
    options: request.options,
    resolvedScope: scope,
    metadata,
    timeline,
    scoreEvents: freezeClone(input.source.scoreEvents),
    notation,
    instruments,
    parts,
    orchestralSemantics,
    engravingDirectives,
    generationProvenance,
  });

  const snapshot: CanonicalExportSnapshot = Object.freeze({
    id: derivedExportSnapshotId(
      request.documentId,
      input.source.scoreRevision,
      sourceFingerprint,
      request.id
    ),
    documentId: request.documentId,
    sourceRevision: input.source.scoreRevision,
    sourceFingerprint,
    createdFromRequestId: request.id,
    scope,
    metadata,
    timeline,
    instruments: Object.freeze(instruments),
    parts: Object.freeze(parts),
    measures: Object.freeze([...measures]),
    notation,
    scoreEvents: Object.freeze(freezeClone(input.source.scoreEvents)),
    orchestralSemantics,
    engravingDirectives,
    generationProvenance,
  });

  diagnostics.push(...validateCanonicalExportSnapshot(snapshot));
  if (diagnostics.some((d) => d.severity === "error")) {
    return { snapshot: null, diagnostics: sortExportDiagnostics(diagnostics) };
  }

  return {
    snapshot,
    diagnostics: sortExportDiagnostics(diagnostics),
  };
}
