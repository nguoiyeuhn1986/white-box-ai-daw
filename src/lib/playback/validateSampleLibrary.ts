/**
 * Phase 6.5 — Sample library registry and assignment validation.
 *
 * Pure validation — no filesystem scanning or backend objects.
 */

import type { InstrumentId } from "@/types/orchestralScore";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";
import type {
  SampleArticulationMap,
  SampleLibraryInstrumentAssignment,
  SampleLibraryRegistry,
} from "./sampleLibraryTypes";

function isValidController(value: number | undefined): boolean {
  return value === undefined || (Number.isInteger(value) && value >= 0 && value <= 127);
}

export function validateSampleLibraryRegistry(
  registry: SampleLibraryRegistry
): readonly PlaybackDiagnostic[] {
  const diagnostics: PlaybackDiagnostic[] = [];

  for (const library of Object.values(registry.libraries)) {
    if (!library.id || !library.vendor || !library.name) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_LIBRARY_NOT_FOUND,
          "error",
          "Library descriptor missing required fields",
          [String(library.id)]
        )
      );
    }
    for (const instrument of library.instruments) {
      validateInstrumentDescriptor(instrument, library.id, diagnostics);
    }
  }

  for (const map of Object.values(registry.articulationMaps)) {
    validateArticulationMap(map, registry, diagnostics);
  }

  for (const assignment of registry.assignments) {
    validateAssignment(assignment, registry, diagnostics);
  }

  return diagnostics;
}

function validateInstrumentDescriptor(
  instrument: import("./sampleLibraryTypes").SampleLibraryInstrumentDescriptor,
  libraryId: string,
  diagnostics: PlaybackDiagnostic[]
): void {
  if (!instrument.presetReference.reference) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_PRESET_REFERENCE_INVALID,
        "error",
        "Preset reference is empty",
        [String(instrument.id)]
      )
    );
  }
  if (
    instrument.dynamicControl.kind === "controlChange" &&
    !isValidController(instrument.dynamicControl.controller)
  ) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_DYNAMIC_MAPPING_INVALID,
        "error",
        "Dynamic controlChange controller out of range",
        [String(instrument.id)]
      )
    );
  }
  if (instrument.canonicalInstrumentCandidates.length === 0) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_INSTRUMENT_INCOMPATIBLE,
        "warning",
        "Library instrument has no canonical candidates",
        [String(instrument.id), libraryId]
      )
    );
  }
}

function validateArticulationMap(
  map: SampleArticulationMap,
  registry: SampleLibraryRegistry,
  diagnostics: PlaybackDiagnostic[]
): void {
  const seenPriorities = new Map<number, string>();
  for (const entry of map.entries) {
    if (entry.priority < 0 || entry.priority > 1000) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_ARTICULATION_UNSUPPORTED,
          "warning",
          "Articulation map entry priority out of expected range",
          [String(entry.id)]
        )
      );
    }
    const existing = seenPriorities.get(entry.priority);
    if (existing && existing !== String(entry.id)) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_ARTICULATION_UNSUPPORTED,
          "info",
          "Articulation entries share priority — precedence resolved deterministically by id",
          [String(entry.id), existing]
        )
      );
    }
    seenPriorities.set(entry.priority, String(entry.id));

    if (
      entry.activation.kind === "controlChange" &&
      !isValidController(entry.activation.controller)
    ) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_DYNAMIC_MAPPING_INVALID,
          "error",
          "Activation controlChange controller out of range",
          [String(entry.id)]
        )
      );
    }
  }

  const instrumentExists = Object.values(registry.libraries).some((lib) =>
    lib.instruments.some(
      (inst) => String(inst.id) === String(map.sampleLibraryInstrumentId)
    )
  );
  if (!instrumentExists) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_INSTRUMENT_NOT_FOUND,
        "error",
        "Articulation map references missing library instrument",
        [String(map.id), String(map.sampleLibraryInstrumentId)]
      )
    );
  }
}

function validateAssignment(
  assignment: SampleLibraryInstrumentAssignment,
  registry: SampleLibraryRegistry,
  diagnostics: PlaybackDiagnostic[]
): void {
  if (!assignment.enabled) return;

  const library = registry.libraries[String(assignment.libraryId)];
  if (!library) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_LIBRARY_NOT_FOUND,
        "error",
        `Assignment references missing library "${String(assignment.libraryId)}"`,
        [String(assignment.id)]
      )
    );
    return;
  }

  const instrument = library.instruments.find(
    (inst) => String(inst.id) === String(assignment.libraryInstrumentId)
  );
  if (!instrument) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_INSTRUMENT_NOT_FOUND,
        "error",
        "Assignment references missing library instrument",
        [String(assignment.id), String(assignment.libraryInstrumentId)]
      )
    );
  } else if (
    !instrument.canonicalInstrumentCandidates.some(
      (id) => String(id) === String(assignment.instrumentId)
    )
  ) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_INSTRUMENT_INCOMPATIBLE,
        "error",
        "Assignment instrumentId incompatible with library instrument candidates",
        [String(assignment.instrumentId), String(instrument.id)]
      )
    );
  }

  if (!registry.articulationMaps[String(assignment.articulationMapId)]) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_ARTICULATION_MAP_MISSING,
        "error",
        "Assignment references missing articulation map",
        [String(assignment.id), String(assignment.articulationMapId)]
      )
    );
  }
}

export function sampleLibraryRegistryIsValid(
  registry: SampleLibraryRegistry
): boolean {
  return !validateSampleLibraryRegistry(registry).some((d) => d.severity === "error");
}

export function resolveSampleLibraryAssignment(input: {
  registry: SampleLibraryRegistry;
  instrumentId: InstrumentId;
  registryInstrumentId?: string;
}): {
  assignment?: SampleLibraryInstrumentAssignment;
  diagnostics: readonly PlaybackDiagnostic[];
} {
  const diagnostics: PlaybackDiagnostic[] = [];
  const matches = input.registry.assignments.filter(
    (a) => String(a.instrumentId) === String(input.instrumentId)
  );

  if (matches.length === 0) {
    const library = Object.values(input.registry.libraries)[0];
    if (!library) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_LIBRARY_NOT_FOUND,
          "warning",
          "No sample library registered",
          [String(input.instrumentId)]
        )
      );
      return { diagnostics };
    }
    const instrument = library.instruments.find((inst) =>
      inst.canonicalInstrumentCandidates.some(
        (id) =>
          String(id) === String(input.instrumentId) ||
          String(id) === String(input.registryInstrumentId)
      )
    );
    if (!instrument) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_INSTRUMENT_NOT_FOUND,
          "warning",
          "No library instrument matches canonical metadata",
          [String(input.instrumentId), String(input.registryInstrumentId ?? "")]
        )
      );
      return { diagnostics };
    }
    const map = Object.values(input.registry.articulationMaps).find(
      (m) => String(m.sampleLibraryInstrumentId) === String(instrument.id)
    );
    if (!map) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_ARTICULATION_MAP_MISSING,
          "warning",
          "No articulation map for matched library instrument",
          [String(instrument.id)]
        )
      );
    }
    return { diagnostics };
  }

  const enabled = matches.filter((a) => a.enabled);
  if (enabled.length === 0) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_ASSIGNMENT_DISABLED,
        "info",
        "Sample assignment exists but is disabled",
        [String(input.instrumentId)]
      )
    );
    return { diagnostics };
  }

  const chosen = [...enabled].sort((a, b) =>
    String(a.id).localeCompare(String(b.id))
  )[0]!;
  return { assignment: chosen, diagnostics };
}
