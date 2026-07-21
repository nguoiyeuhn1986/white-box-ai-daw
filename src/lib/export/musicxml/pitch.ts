/**
 * Phase 7.2 — Pitch spelling and transposition projection for MusicXML.
 */

import type { Transposition } from "@/types/orchestralScore";
import type { InstrumentTranspositionPolicyRecord } from "@/lib/instrumentTopology/staffPolicyTypes";
import {
  parsePitchSpelling,
  writtenPitchStringFromConcert,
  type ParsedPitchSpelling,
} from "@/lib/orchestralScore/transposition/pitchDisplay";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import type { MusicXmlPitchProjection, MusicXmlTransposeProjection } from "./types";

export function transpositionFromPolicy(
  policy?: InstrumentTranspositionPolicyRecord
): Transposition | undefined {
  const interval = policy?.policy.concertToWrittenInterval;
  if (!interval) return undefined;
  return {
    direction: "writtenToConcert",
    chromaticSemitones: interval.chromaticSemitones,
    diatonicSteps: interval.diatonicSteps,
    displayName: policy.policy.displayName ?? "transposing",
    keySignatureFifthsOffset: policy.policy.keySignatureFifthsOffset ?? 0,
    displayOctaveShift: policy.policy.octaveDisplacement as
      | -2
      | -1
      | 0
      | 1
      | 2
      | undefined,
  };
}

function alterFromAccidental(
  accidental: ParsedPitchSpelling["accidental"]
): number | undefined {
  switch (accidental) {
    case "bb":
      return -2;
    case "b":
      return -1;
    case "":
      return undefined;
    case "#":
      return 1;
    case "##":
      return 2;
    default:
      return undefined;
  }
}

export function pitchProjectionFromSpelling(
  pitch: string
): { pitch: MusicXmlPitchProjection; diagnostics: ExportDiagnostic[] } {
  const parsed = parsePitchSpelling(pitch);
  if (!parsed) {
    return {
      pitch: { kind: "pitched", step: "C", octave: 4 },
      diagnostics: [
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.MUSICXML_PITCH_SPELLING_INVALID,
          "error",
          `Invalid pitch spelling: ${pitch}`,
          []
        ),
      ],
    };
  }
  const alter = alterFromAccidental(parsed.accidental);
  return {
    pitch: {
      kind: "pitched",
      step: parsed.step,
      ...(alter !== undefined ? { alter } : {}),
      octave: parsed.octave,
    },
    diagnostics: [],
  };
}

export function resolveExportPitch(
  storedPitch: string,
  options: {
    pitchDisplay: "concert" | "written";
    transposition?: Transposition;
    policy?: InstrumentTranspositionPolicyRecord;
  }
): { pitch: string; diagnostics: ExportDiagnostic[] } {
  const diagnostics: ExportDiagnostic[] = [];
  const transposition =
    options.transposition ?? transpositionFromPolicy(options.policy);
  if (options.pitchDisplay === "concert" || !transposition) {
    return { pitch: storedPitch, diagnostics };
  }
  const written = writtenPitchStringFromConcert(storedPitch, transposition);
  if (!written) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.MUSICXML_TRANSPOSITION_INVALID,
        "error",
        `Cannot derive written pitch from concert pitch ${storedPitch}`,
        []
      )
    );
    return { pitch: storedPitch, diagnostics };
  }
  return { pitch: written, diagnostics };
}

export function transposeProjectionFromTransposition(
  transposition?: Transposition,
  policy?: InstrumentTranspositionPolicyRecord
): MusicXmlTransposeProjection | undefined {
  if (!transposition && !policy?.policy.concertToWrittenInterval) return undefined;
  if (policy?.policy.concertToWrittenInterval) {
    const interval = policy.policy.concertToWrittenInterval;
    return {
      chromatic: interval.chromaticSemitones,
      diatonic: interval.diatonicSteps,
      ...(policy.policy.octaveDisplacement
        ? { octaveChange: policy.policy.octaveDisplacement }
        : {}),
    };
  }
  if (!transposition) return undefined;
  return {
    chromatic: transposition.chromaticSemitones,
    diatonic: transposition.diatonicSteps,
    ...(transposition.displayOctaveShift
      ? { octaveChange: transposition.displayOctaveShift }
      : {}),
  };
}

export function keyToFifths(key: string): number {
  const root = key.replace(/m$/i, "");
  const map: Record<string, number> = {
    C: 0,
    G: 1,
    D: 2,
    A: 3,
    E: 4,
    B: 5,
    "F#": 6,
    "C#": 7,
    F: -1,
    Bb: -2,
    Eb: -3,
    Ab: -4,
    Db: -5,
    Gb: -6,
    Cb: -7,
  };
  return map[root] ?? 0;
}

export function clefToMusicXml(
  clef: string
): { sign: string; line?: number } {
  switch (clef) {
    case "bass":
      return { sign: "F", line: 4 };
    case "alto":
      return { sign: "C", line: 3 };
    case "tenor":
      return { sign: "C", line: 4 };
    case "percussion":
      return { sign: "percussion" };
    default:
      return { sign: "G", line: 2 };
  }
}
