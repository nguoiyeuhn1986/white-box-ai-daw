/**
 * Phase 7.5 — Derive per-part scoped export snapshot views.
 * Never copies notes, measures, or score events.
 */

import type { PartDefinitionId } from "@/lib/instrumentTopology/partDefinitionTypes";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import type {
  CanonicalExportSnapshot,
  ExportInstrumentSnapshot,
  ExportNotationSnapshot,
  ExportOrchestralSemanticSnapshot,
  ExportPartDefinitionSnapshot,
  ResolvedExportScope,
} from "@/lib/export/types";

function freezeClone<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function findPart(
  snapshot: CanonicalExportSnapshot,
  partDefinitionId: PartDefinitionId
): ExportPartDefinitionSnapshot | undefined {
  return snapshot.parts.find(
    (part) => String(part.id) === String(partDefinitionId)
  );
}

function uniqueSorted<T extends string>(values: readonly T[]): readonly T[] {
  return Object.freeze([...new Set(values.map(String))].sort() as T[]);
}

export function derivePartScopedSnapshot(input: {
  snapshot: CanonicalExportSnapshot;
  partDefinitionId: PartDefinitionId;
}): {
  readonly scoped: CanonicalExportSnapshot | null;
  readonly diagnostics: readonly ExportDiagnostic[];
} {
  const diagnostics: ExportDiagnostic[] = [];
  const part = findPart(input.snapshot, input.partDefinitionId);
  if (!part) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_PART_NOT_FOUND,
        "error",
        "Part definition not found in export snapshot",
        [String(input.partDefinitionId)]
      )
    );
    return { scoped: null, diagnostics: sortExportDiagnostics(diagnostics) };
  }

  const instrumentIds = uniqueSorted(part.instrumentIds);
  const staffIds = uniqueSorted(part.staffIds);
  const instrumentFilter = new Set(instrumentIds.map(String));
  const staffFilter = new Set(staffIds.map(String));
  const layoutProfileIds = uniqueSorted([part.layoutProfileId]);

  const instruments = input.snapshot.instruments.filter((inst) =>
    instrumentFilter.has(String(inst.id))
  ) as ExportInstrumentSnapshot[];

  const notes = input.snapshot.notation.notes.filter((note) =>
    instrumentFilter.has(String(note.instrumentId))
  );

  const staves = input.snapshot.orchestralSemantics.staves.filter((staff) =>
    staffFilter.has(String(staff.id))
  );

  const orchestralSemantics: ExportOrchestralSemanticSnapshot = Object.freeze({
    groups: Object.freeze(
      input.snapshot.orchestralSemantics.groups.filter((group) =>
        group.staffIds.some((id) => staffFilter.has(String(id)))
      )
    ),
    staves: Object.freeze(staves),
    staffTrackMappings: Object.freeze(
      input.snapshot.orchestralSemantics.staffTrackMappings.filter(
        (mapping) =>
          instrumentFilter.has(String(mapping.instrumentId)) &&
          staffFilter.has(String(mapping.staffId))
      )
    ),
    divisiStructures: input.snapshot.orchestralSemantics.divisiStructures
      ? Object.freeze(
          freezeClone(input.snapshot.orchestralSemantics.divisiStructures)
        )
      : undefined,
    instrumentDoublings: input.snapshot.orchestralSemantics.instrumentDoublings
      ? Object.freeze(
          input.snapshot.orchestralSemantics.instrumentDoublings.filter((d) =>
            instrumentFilter.has(String(d.projectInstrumentId))
          )
        )
      : undefined,
    instrumentChanges: input.snapshot.orchestralSemantics.instrumentChanges
      ? Object.freeze(
          input.snapshot.orchestralSemantics.instrumentChanges.filter((event) =>
            instrumentFilter.has(String(event.projectInstrumentId))
          )
        )
      : undefined,
    cueDirectives: input.snapshot.orchestralSemantics.cueDirectives
      ? Object.freeze(
          input.snapshot.orchestralSemantics.cueDirectives.filter(
            (directive) =>
              instrumentFilter.has(String(directive.destinationInstrumentId)) ||
              (directive.destinationPartId &&
                String(directive.destinationPartId) === String(part.id))
          )
        )
      : undefined,
    condensingGroups: input.snapshot.orchestralSemantics.condensingGroups
      ? Object.freeze(freezeClone(input.snapshot.orchestralSemantics.condensingGroups))
      : undefined,
    percussionMaps: input.snapshot.orchestralSemantics.percussionMaps
      ? Object.freeze(
          input.snapshot.orchestralSemantics.percussionMaps.filter((map) =>
            instrumentFilter.has(String(map.instrumentId))
          )
        )
      : undefined,
    instrumentTranspositionPolicies:
      input.snapshot.orchestralSemantics.instrumentTranspositionPolicies
        ? Object.freeze(
            input.snapshot.orchestralSemantics.instrumentTranspositionPolicies.filter(
              (record) => instrumentFilter.has(String(record.instrumentId))
            )
          )
        : undefined,
    staffClefPolicies: input.snapshot.orchestralSemantics.staffClefPolicies
      ? Object.freeze(
          input.snapshot.orchestralSemantics.staffClefPolicies.filter((record) =>
            staffFilter.has(String(record.staffId))
          )
        )
      : undefined,
    staffTypePolicies: input.snapshot.orchestralSemantics.staffTypePolicies
      ? Object.freeze(
          input.snapshot.orchestralSemantics.staffTypePolicies.filter((record) =>
            staffFilter.has(String(record.staffId))
          )
        )
      : undefined,
  });

  const notation: ExportNotationSnapshot = Object.freeze({
    notes: Object.freeze(notes),
    ties: input.snapshot.notation.ties
      ? Object.freeze(freezeClone(input.snapshot.notation.ties))
      : undefined,
    slurs: input.snapshot.notation.slurs
      ? Object.freeze(freezeClone(input.snapshot.notation.slurs))
      : undefined,
    tuplets: input.snapshot.notation.tuplets
      ? Object.freeze(freezeClone(input.snapshot.notation.tuplets))
      : undefined,
    beamOverrides: input.snapshot.notation.beamOverrides
      ? Object.freeze(freezeClone(input.snapshot.notation.beamOverrides))
      : undefined,
    expressiveMarks: input.snapshot.notation.expressiveMarks
      ? Object.freeze(freezeClone(input.snapshot.notation.expressiveMarks))
      : undefined,
    performanceMarks: input.snapshot.notation.performanceMarks
      ? Object.freeze(freezeClone(input.snapshot.notation.performanceMarks))
      : undefined,
    noteRouting: Object.freeze(freezeClone(input.snapshot.notation.noteRouting)),
    voiceRouting: input.snapshot.notation.voiceRouting
      ? Object.freeze(freezeClone(input.snapshot.notation.voiceRouting))
      : undefined,
    crossStaffPlacements: input.snapshot.notation.crossStaffPlacements
      ? Object.freeze(freezeClone(input.snapshot.notation.crossStaffPlacements))
      : undefined,
    crossStaffBeams: input.snapshot.notation.crossStaffBeams
      ? Object.freeze(freezeClone(input.snapshot.notation.crossStaffBeams))
      : undefined,
  });

  const engravingDirectives = Object.freeze({
    layoutProfiles: Object.freeze(
      input.snapshot.engravingDirectives.layoutProfiles.filter((profile) =>
        layoutProfileIds.includes(String(profile.id))
      )
    ),
    engravingDirectives: Object.freeze(
      input.snapshot.engravingDirectives.engravingDirectives.filter((directive) =>
        layoutProfileIds.includes(String(directive.layoutProfileId))
      )
    ),
    pageTemplates: Object.freeze([...input.snapshot.engravingDirectives.pageTemplates]),
    layoutSettings: Object.freeze(
      freezeClone(input.snapshot.engravingDirectives.layoutSettings)
    ),
  });

  const scope: ResolvedExportScope = Object.freeze({
    requestScope: Object.freeze({
      type: "currentPart" as const,
      partDefinitionId: part.id,
    }),
    surface: "currentPart",
    instrumentIds,
    staffIds,
    partDefinitionIds: Object.freeze([part.id]) as readonly PartDefinitionId[],
    measureIds: input.snapshot.scope.measureIds,
    layoutProfileIds,
  });

  const scoped: CanonicalExportSnapshot = Object.freeze({
    id: input.snapshot.id,
    documentId: input.snapshot.documentId,
    sourceRevision: input.snapshot.sourceRevision,
    sourceFingerprint: input.snapshot.sourceFingerprint,
    createdFromRequestId: input.snapshot.createdFromRequestId,
    scope,
    metadata: input.snapshot.metadata,
    timeline: input.snapshot.timeline,
    instruments: Object.freeze(instruments),
    parts: Object.freeze([part]),
    measures: input.snapshot.measures,
    notation,
    scoreEvents: input.snapshot.scoreEvents,
    orchestralSemantics,
    engravingDirectives,
    generationProvenance: input.snapshot.generationProvenance,
  });

  return { scoped, diagnostics: sortExportDiagnostics(diagnostics) };
}
