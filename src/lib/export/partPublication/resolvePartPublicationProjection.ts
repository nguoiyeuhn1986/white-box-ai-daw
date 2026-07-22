/**
 * Phase 7.5 — Resolve derived part publication projections.
 */

import { resolvePageTemplateForProfile } from "@/lib/engravingLayoutEditing";
import { isForceCombineRangeSafe, resolveMultimeasureRestsForProfile } from "@/lib/engravingLayoutEditing/resolveMultimeasureRests";
import type { LayoutProfileId } from "@/types/orchestralScore";
import {
  resolveCueProjection,
  type CueProjectedNote,
} from "@/lib/instrumentTopology/resolveCueProjection";
import type { PartDefinitionId } from "@/lib/instrumentTopology/partDefinitionTypes";
import type { Tracks } from "@/types/music";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import type { CanonicalExportSnapshot } from "@/lib/export/types";
import { derivePartScopedSnapshot } from "./derivePartScopedSnapshot";
import type {
  PartPublicationCueProjection,
  PartPublicationInstrumentChangeLabel,
  PartPublicationProjection,
} from "./types";

function resolveDoublingSequence(
  snapshot: CanonicalExportSnapshot,
  instrumentIds: readonly string[]
): string[] {
  const doublings = snapshot.orchestralSemantics.instrumentDoublings ?? [];
  const sequence: string[] = [];
  for (const instrumentId of instrumentIds) {
    const doubling = doublings.find(
      (entry) => String(entry.projectInstrumentId) === String(instrumentId)
    );
    if (doubling) {
      sequence.push(
        ...doubling.availableRegistryInstrumentIds.map((id) => String(id))
      );
    } else {
      sequence.push(String(instrumentId));
    }
  }
  return [...new Set(sequence)];
}

function resolveInstrumentChangeLabels(input: {
  snapshot: CanonicalExportSnapshot;
  partDefinitionId: PartDefinitionId;
  showLabels: boolean;
}): PartPublicationInstrumentChangeLabel[] {
  if (!input.showLabels) return [];
  const changes =
    input.snapshot.orchestralSemantics.instrumentChanges?.filter((event) =>
      input.snapshot.parts
        .find((part) => String(part.id) === String(input.partDefinitionId))
        ?.instrumentIds.some(
          (instrumentId) => String(instrumentId) === String(event.projectInstrumentId)
        )
    ) ?? [];
  return changes.map((event) => ({
    eventId: String(event.id),
    measureId: String(event.measureId),
    label:
      event.displayPolicy?.label?.trim() ||
      event.displayText?.trim() ||
      String(event.toRegistryInstrumentId),
  }));
}

function resolveCueProjections(input: {
  snapshot: CanonicalExportSnapshot;
  scoped: CanonicalExportSnapshot;
  tracks?: Tracks;
  cueEnabled: boolean;
  pitchDisplay: "written" | "concert";
}): {
  projections: PartPublicationCueProjection[];
  diagnostics: ExportDiagnostic[];
} {
  const diagnostics: ExportDiagnostic[] = [];
  if (!input.cueEnabled) {
    return { projections: [], diagnostics };
  }
  const directives = input.scoped.orchestralSemantics.cueDirectives ?? [];
  if (!directives.length) {
    return { projections: [], diagnostics };
  }
  if (!input.tracks) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_CUE_UNRESOLVED,
        "warning",
        "Cue projection requires source tracks",
        []
      )
    );
    return { projections: [], diagnostics };
  }

  const instrumentsById = new Map(
    input.snapshot.instruments.map((inst) => [String(inst.id), inst] as const)
  );
  const timelineMeasures = input.snapshot.measures.map((measure) => ({
    id: measure.id,
    order: measure.order,
    implicit: measure.implicit,
    timeSignature: measure.timeSignature,
  }));
  const measureOrder = new Map(
    timelineMeasures.map((measure) => [String(measure.id), measure.order] as const)
  );

  const projections: PartPublicationCueProjection[] = [];
  for (const directive of directives) {
    const destinationInstrument = instrumentsById.get(
      String(directive.destinationInstrumentId)
    );
    const sourceInstrument = instrumentsById.get(
      String(directive.source.instrumentId)
    );
    if (!destinationInstrument || !sourceInstrument) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.PUBLICATION_CUE_UNRESOLVED,
          "error",
          "Cue directive references missing instrument",
          [String(directive.id)]
        )
      );
      continue;
    }

    const resolved = resolveCueProjection({
      tracks: input.tracks,
      noteRouting: input.scoped.notation.noteRouting,
      cueDirective: directive,
      destinationContext: {
        destinationInstrument: destinationInstrument as never,
        sourceInstrument: sourceInstrument as never,
        pitchMode: input.pitchDisplay,
        measureBeats: 4,
        measureOrder,
        timelineMeasures,
      },
    });

    if (resolved.notes.length === 0) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.PUBLICATION_CUE_STALE,
          "error",
          "Cue source content is missing or stale",
          [String(directive.id)]
        )
      );
    }

    projections.push({
      cueDirectiveId: String(directive.id),
      label: resolved.label,
      notes: resolved.notes as readonly CueProjectedNote[],
      valid: resolved.valid && resolved.notes.length > 0,
      sourceNoteIds: Object.freeze(resolved.notes.map((note) => note.sourceNoteId)),
      diagnostics: Object.freeze([...resolved.diagnostics]),
    });
  }

  return { projections, diagnostics };
}

export function resolvePartPublicationProjection(input: {
  snapshot: CanonicalExportSnapshot;
  partDefinitionId: PartDefinitionId;
  tracks?: Tracks;
  pitchDisplayOverride?: "written" | "concert";
}): {
  readonly projection: PartPublicationProjection | null;
  readonly diagnostics: readonly ExportDiagnostic[];
} {
  const diagnostics: ExportDiagnostic[] = [];
  const derived = derivePartScopedSnapshot({
    snapshot: input.snapshot,
    partDefinitionId: input.partDefinitionId,
  });
  diagnostics.push(...derived.diagnostics);
  if (!derived.scoped) {
    return { projection: null, diagnostics: sortExportDiagnostics(diagnostics) };
  }

  const part = derived.scoped.parts[0]!;
  const pitchDisplay =
    input.pitchDisplayOverride ?? part.pitchMode ?? "written";
  const layoutProfile =
    derived.scoped.engravingDirectives.layoutProfiles.find(
      (profile) => String(profile.id) === String(part.layoutProfileId)
    ) ?? null;

  if (!layoutProfile) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_LAYOUT_PROFILE_MISSING,
        "error",
        "Part layout profile is missing",
        [String(part.id), String(part.layoutProfileId)]
      )
    );
  }

  const pageTemplate =
    (layoutProfile
      ? resolvePageTemplateForProfile({
          layoutProfileId: part.layoutProfileId as LayoutProfileId,
          layoutProfiles: derived.scoped.engravingDirectives.layoutProfiles,
          pageTemplates: derived.scoped.engravingDirectives.pageTemplates,
        })
      : null) ??
    derived.scoped.engravingDirectives.pageTemplates[0] ??
    null;

  const mmrState = {
    timeline: {
      measures: derived.scoped.measures.map((measure) => ({
        id: measure.id,
        order: measure.order,
        implicit: measure.implicit,
        timeSignature: measure.timeSignature,
      })),
    },
    engravingDirectives: derived.scoped.engravingDirectives.engravingDirectives,
    layoutProfiles: derived.scoped.engravingDirectives.layoutProfiles,
    noteRouting: derived.scoped.notation.noteRouting,
    scoreEvents: derived.scoped.scoreEvents,
    scoreTopology: {
      instruments: derived.scoped.instruments.map((instrument) => ({
        id: instrument.id,
        family: instrument.family,
      })),
      staves: derived.scoped.orchestralSemantics.staves.map((staff) => ({
        id: staff.id,
        instrumentId: staff.instrumentId,
        staffIndex: staff.staffIndex,
      })),
      instrumentChanges: derived.scoped.orchestralSemantics.instrumentChanges,
    },
    performanceMarks: derived.scoped.notation.performanceMarks,
    expressiveMarks: derived.scoped.notation.expressiveMarks,
  };

  const mmr = resolveMultimeasureRestsForProfile({
    state: mmrState,
    layoutProfileId: part.layoutProfileId as LayoutProfileId,
  });

  if (part.multimeasureRestPolicy.enabled) {
    for (const group of mmr.groups) {
      const safety = isForceCombineRangeSafe({
        state: mmrState,
        layoutProfileId: part.layoutProfileId as LayoutProfileId,
        startMeasureId: group.startMeasureId,
        endMeasureId: group.endMeasureId,
      });
      if (!safety.safe) {
        diagnostics.push(
          exportDiagnostic(
            EXPORT_DIAGNOSTIC_CODES.PUBLICATION_MMR_BARRIER_UNRESOLVED,
            "error",
            "Multimeasure-rest group crosses an unresolved barrier",
            [
              String(part.id),
              String(group.startMeasureId),
              String(group.endMeasureId),
              ...safety.reasons,
            ]
          )
        );
      }
    }
  }

  const cue = resolveCueProjections({
    snapshot: input.snapshot,
    scoped: derived.scoped,
    tracks: input.tracks,
    cueEnabled: part.cuePolicy.enabled,
    pitchDisplay,
  });
  diagnostics.push(...cue.diagnostics);

  const instrumentChangeLabels = resolveInstrumentChangeLabels({
    snapshot: input.snapshot,
    partDefinitionId: part.id,
    showLabels: part.instrumentChangePolicy.showLabels,
  });

  if (
    part.instrumentChangePolicy.showLabels &&
    (derived.scoped.orchestralSemantics.instrumentChanges?.length ?? 0) > 0 &&
    instrumentChangeLabels.some((label) => !label.label.trim())
  ) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_INSTRUMENT_CHANGE_LABEL_MISSING,
        "error",
        "Instrument change is missing a display label",
        [String(part.id)]
      )
    );
  }

  const percussionMaps =
    derived.scoped.orchestralSemantics.percussionMaps?.filter((map) =>
      part.instrumentIds.some(
        (instrumentId) => String(instrumentId) === String(map.instrumentId)
      )
    ) ?? [];

  for (const instrumentId of part.instrumentIds) {
    const instrument = derived.scoped.instruments.find(
      (entry) => String(entry.id) === String(instrumentId)
    );
    if (!instrument) {
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.PUBLICATION_PART_MISSING_INSTRUMENT,
          "error",
          "Part references a missing instrument",
          [String(part.id), String(instrumentId)]
        )
      );
    }
    if (instrument?.family === "percussion") {
      const map = percussionMaps.find(
        (entry) => String(entry.instrumentId) === String(instrumentId)
      );
      if (!map) {
        diagnostics.push(
          exportDiagnostic(
            EXPORT_DIAGNOSTIC_CODES.PUBLICATION_PERCUSSION_MAP_MISSING,
            "error",
            "Percussion part is missing a percussion map",
            [String(part.id), String(instrumentId)]
          )
        );
      }
    }
  }

  const projection: PartPublicationProjection = Object.freeze({
    partDefinitionId: part.id,
    exportSnapshotId: input.snapshot.id,
    name: part.name,
    shortName: part.shortName ?? part.name,
    instrumentIds: Object.freeze([...part.instrumentIds]),
    staffIds: Object.freeze([...part.staffIds]),
    playerDoublingSequence: Object.freeze(
      resolveDoublingSequence(derived.scoped, part.instrumentIds.map(String))
    ),
    instrumentChanges: Object.freeze(
      derived.scoped.orchestralSemantics.instrumentChanges
        ? [...derived.scoped.orchestralSemantics.instrumentChanges]
        : []
    ),
    pitchMode: part.pitchMode,
    pitchDisplay,
    layoutProfileId: String(part.layoutProfileId),
    multimeasureRestPolicyEnabled: part.multimeasureRestPolicy.enabled,
    multimeasureRestGroups: Object.freeze(
      part.multimeasureRestPolicy.enabled ? [...mmr.groups] : []
    ),
    cueProjections: Object.freeze(cue.projections),
    headersFooters: Object.freeze(pageTemplate?.headerFooterSlots ?? []),
    pageNumberingStart: pageTemplate?.firstPagePolicy?.pageNumberingStart,
    percussionMaps: Object.freeze([...percussionMaps]),
    instrumentChangeLabels: Object.freeze(instrumentChangeLabels),
    canonicalNoteReferences: Object.freeze(
      derived.scoped.notation.notes.map((note) => String(note.id))
    ),
    canonicalOnly: true,
  });

  return {
    projection,
    diagnostics: sortExportDiagnostics(diagnostics),
  };
}
