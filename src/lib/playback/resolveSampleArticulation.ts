/**
 * Phase 6.5 — Resolve interpreted performance state to sample articulation activation.
 *
 * Data-driven, deterministic, backend-neutral. Never mutates notation semantics.
 */

import type { ArticulationKind } from "@/types/expressiveMarks";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";
import type { InterpretedNoteParameters } from "./interpretationTypes";
import type {
  PlaybackArticulationStateSelector,
  ResolveSampleArticulationResult,
  SampleArticulationMap,
  SampleArticulationMapEntry,
  SampleLibraryDescriptor,
  SampleLibraryInstrumentDescriptor,
  SampleLibraryRegistry,
} from "./sampleLibraryTypes";
import { resolveSampleLibraryAssignment } from "./validateSampleLibrary";

function selectorFromInterpretedNote(
  note: InterpretedNoteParameters
): PlaybackArticulationStateSelector {
  return Object.freeze({
    articulations: Object.freeze([...note.articulations]),
    preferredCapability: inferPreferredCapability(note),
    category: inferCategory(note.articulations),
    legatoFromPrevious: note.tiedFromPrevious || note.legatoFromPrevious,
    legatoToNext: note.legatoToNext || note.tiedToNext,
    techniqueTags: Object.freeze([...note.techniqueTags]),
  });
}

function inferPreferredCapability(note: InterpretedNoteParameters): string | undefined {
  if (note.articulations.includes("staccato") || note.articulations.includes("staccatissimo")) {
    return "detached";
  }
  if (note.articulations.includes("marcato")) return "marcato";
  if (note.articulations.includes("accent")) return "accent";
  if (note.legatoToNext || note.tiedToNext) return "sustain";
  return undefined;
}

function inferCategory(
  articulations: readonly ArticulationKind[]
): PlaybackArticulationStateSelector["category"] {
  if (articulations.includes("marcato")) return "marcato";
  if (articulations.includes("staccato")) return "staccato";
  if (articulations.includes("staccatissimo")) return "staccatissimo";
  if (articulations.includes("tenuto")) return "tenuto";
  if (articulations.includes("accent")) return "accent";
  if (articulations.includes("fermata")) return "fermata";
  return "normal";
}

function entryMatchesSelector(
  entry: SampleArticulationMapEntry,
  selector: PlaybackArticulationStateSelector
): boolean {
  const state = entry.semanticState;
  if (state.category && state.category !== selector.category) return false;
  if (
    state.preferredCapability &&
    selector.preferredCapability &&
    state.preferredCapability !== selector.preferredCapability
  ) {
    return false;
  }
  if (state.legatoFromPrevious && !selector.legatoFromPrevious) return false;
  if (state.legatoToNext && !selector.legatoToNext) return false;
  if (state.articulations?.length) {
    const needed = state.articulations.every((a) =>
      selector.articulations?.includes(a)
    );
    if (!needed) return false;
  }
  if (state.techniqueTags?.length) {
    const tagsOk = state.techniqueTags.every((t) =>
      selector.techniqueTags?.includes(t)
    );
    if (!tagsOk) return false;
  }
  return true;
}

function sortEntriesDeterministic(
  entries: readonly SampleArticulationMapEntry[]
): SampleArticulationMapEntry[] {
  return [...entries].sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return String(a.id).localeCompare(String(b.id));
  });
}

function findSustainEntry(
  map: SampleArticulationMap
): SampleArticulationMapEntry | undefined {
  return sortEntriesDeterministic(map.entries).find(
    (e) =>
      e.semanticState.category === "normal" ||
      e.semanticState.preferredCapability === "sustain"
  );
}

function findShortEntry(
  map: SampleArticulationMap
): SampleArticulationMapEntry | undefined {
  return sortEntriesDeterministic(map.entries).find(
    (e) =>
      e.semanticState.category === "staccato" ||
      e.semanticState.preferredCapability === "detached"
  );
}

function findNearestEntry(
  map: SampleArticulationMap,
  selector: PlaybackArticulationStateSelector
): SampleArticulationMapEntry | undefined {
  const scored = sortEntriesDeterministic(map.entries).map((entry) => {
    let score = entry.priority;
    if (
      entry.semanticState.category &&
      entry.semanticState.category === selector.category
    ) {
      score += 100;
    }
    if (
      entry.semanticState.preferredCapability &&
      entry.semanticState.preferredCapability === selector.preferredCapability
    ) {
      score += 50;
    }
    return { entry, score };
  });
  scored.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return String(a.entry.id).localeCompare(String(b.entry.id));
  });
  return scored[0]?.entry;
}

function buildResolved(
  instrument: SampleLibraryInstrumentDescriptor,
  library: SampleLibraryDescriptor,
  entry: SampleArticulationMapEntry,
  note: InterpretedNoteParameters,
  exactMatch: boolean,
  fallbackUsed: boolean
): ResolveSampleArticulationResult["resolved"] {
  return Object.freeze({
    libraryId: library.id,
    libraryInstrumentId: instrument.id,
    mapEntryId: entry.id,
    activation: entry.activation,
    release: entry.release,
    exactMatch,
    fallbackUsed,
    presetReference: instrument.presetReference,
    dynamicIntent: Object.freeze({
      musicalExpression: note.expression,
      controllerIntent: instrument.dynamicControl,
      expressionIntent: instrument.expressionControl,
      mixerGainSeparate: true as const,
    }),
  });
}

export function resolveSampleArticulation(input: {
  registry: SampleLibraryRegistry;
  note: InterpretedNoteParameters;
  registryInstrumentId?: string;
  articulationMap?: SampleArticulationMap;
  libraryInstrument?: SampleLibraryInstrumentDescriptor;
  library?: SampleLibraryDescriptor;
}): ResolveSampleArticulationResult {
  const diagnostics: PlaybackDiagnostic[] = [];
  const selector = selectorFromInterpretedNote(input.note);

  let library = input.library;
  let libraryInstrument = input.libraryInstrument;
  let articulationMap = input.articulationMap;

  const assignmentResult = resolveSampleLibraryAssignment({
    registry: input.registry,
    instrumentId: input.note.instrumentId as import("@/types/orchestralScore").InstrumentId,
    registryInstrumentId: input.registryInstrumentId,
  });
  diagnostics.push(...assignmentResult.diagnostics);

  if (assignmentResult.assignment) {
    if (!assignmentResult.assignment.enabled) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_ASSIGNMENT_DISABLED,
          "info",
          "Sample assignment disabled",
          [String(assignmentResult.assignment.id)]
        )
      );
      return Object.freeze({ diagnostics });
    }
    library =
      library ??
      input.registry.libraries[String(assignmentResult.assignment.libraryId)];
    libraryInstrument =
      libraryInstrument ??
      library?.instruments.find(
        (i) => String(i.id) === String(assignmentResult.assignment!.libraryInstrumentId)
      );
    articulationMap =
      articulationMap ??
      input.registry.articulationMaps[
        String(assignmentResult.assignment.articulationMapId)
      ];
  }

  if (!library) {
    library = Object.values(input.registry.libraries)[0];
  }
  if (!library) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_LIBRARY_NOT_FOUND,
        "error",
        "No sample library available",
        []
      )
    );
    return Object.freeze({ diagnostics });
  }

  if (!libraryInstrument) {
    libraryInstrument = library.instruments.find((inst) =>
      inst.canonicalInstrumentCandidates.some(
        (id) =>
          String(id) === String(input.note.instrumentId) ||
          String(id) === String(input.registryInstrumentId)
      )
    );
  }

  if (!libraryInstrument) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_INSTRUMENT_NOT_FOUND,
        "error",
        "No compatible library instrument",
        [String(input.note.instrumentId)]
      )
    );
    return Object.freeze({ diagnostics });
  }

  if (!articulationMap) {
    articulationMap = Object.values(input.registry.articulationMaps).find(
      (m) => String(m.sampleLibraryInstrumentId) === String(libraryInstrument!.id)
    );
  }

  if (!articulationMap) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_ARTICULATION_MAP_MISSING,
        "error",
        "No articulation map for library instrument",
        [String(libraryInstrument.id)]
      )
    );
    return Object.freeze({ diagnostics });
  }

  const exact = sortEntriesDeterministic(articulationMap.entries).find((entry) =>
    entryMatchesSelector(entry, selector)
  );

  if (exact) {
    return Object.freeze({
      resolved: buildResolved(
        libraryInstrument,
        library,
        exact,
        input.note,
        true,
        false
      ),
      diagnostics,
    });
  }

  return applyFallbackPolicy({
    map: articulationMap,
    selector,
    library,
    libraryInstrument,
    note: input.note,
    diagnostics,
  });
}

function applyFallbackPolicy(input: {
  map: SampleArticulationMap;
  selector: PlaybackArticulationStateSelector;
  library: SampleLibraryDescriptor;
  libraryInstrument: SampleLibraryInstrumentDescriptor;
  note: InterpretedNoteParameters;
  diagnostics: PlaybackDiagnostic[];
}): ResolveSampleArticulationResult {
  const policy = input.map.fallbackPolicy;
  let fallbackEntry: SampleArticulationMapEntry | undefined;

  switch (policy) {
    case "reject":
      input.diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_ARTICULATION_UNSUPPORTED,
          "warning",
          "Articulation unsupported — reject policy",
          [String(input.note.sourceNoteId)]
        )
      );
      return Object.freeze({ diagnostics: input.diagnostics });
    case "sustainFallback":
      fallbackEntry = findSustainEntry(input.map);
      break;
    case "shortFallback":
      fallbackEntry = findShortEntry(input.map);
      break;
    case "nearestSupported":
      fallbackEntry = findNearestEntry(input.map, input.selector);
      break;
    default:
      input.diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_ARTICULATION_UNSUPPORTED,
          "error",
          "Unknown fallback policy",
          [policy]
        )
      );
      return Object.freeze({ diagnostics: input.diagnostics });
  }

  if (!fallbackEntry) {
    input.diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_ARTICULATION_UNSUPPORTED,
        "error",
        "Fallback policy could not resolve an entry",
        [String(input.map.id), policy]
      )
    );
    return Object.freeze({ diagnostics: input.diagnostics });
  }

  input.diagnostics.push(
    playbackDiagnostic(
      PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_ARTICULATION_FALLBACK_USED,
      "info",
      `Articulation fallback "${policy}" used`,
      [String(fallbackEntry.id), String(input.note.sourceNoteId)]
    )
  );

  return Object.freeze({
    resolved: buildResolved(
      input.libraryInstrument,
      input.library,
      fallbackEntry,
      input.note,
      false,
      true
    ),
    diagnostics: Object.freeze(input.diagnostics),
  });
}

export function sampleResolutionIsDeterministic(
  a: ResolveSampleArticulationResult,
  b: ResolveSampleArticulationResult
): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
