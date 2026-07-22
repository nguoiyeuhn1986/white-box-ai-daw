/**
 * Phase 7.8 — MusicXML artifact structural validation and round-trip comparison.
 */

import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import { isWellFormedXml } from "@/lib/export/musicxml";
import type { MusicXmlExportProjection } from "@/lib/export/musicxml/types";
import { MUSICXML_VERSION } from "@/lib/export/musicxml/xml/constants";
import { validationCheck } from "./checks";
import { normalizeMusicXmlProjection } from "./normalizeMusicXmlProjection";
import {
  parseMusicXmlSubset,
  type ParsedMusicXmlSubset,
} from "./parseMusicXmlSubset";
import type {
  ExportRoundTripReport,
  ExportValidationCheck,
} from "./types";

function pitchKey(
  pitch: { step: string; alter?: number; octave: number } | undefined
): string {
  if (!pitch) return "rest";
  return `${pitch.step}:${pitch.alter ?? 0}:${pitch.octave}`;
}

export function validateMusicXmlStructural(xml: string): {
  readonly checks: readonly ExportValidationCheck[];
  readonly diagnostics: readonly ExportDiagnostic[];
} {
  const checks: ExportValidationCheck[] = [];
  const diagnostics: ExportDiagnostic[] = [];

  checks.push(
    validationCheck({
      id: "musicxml.wellFormed",
      name: "Well-formed XML",
      passed: isWellFormedXml(xml),
      message: isWellFormedXml(xml)
        ? "MusicXML is well-formed"
        : "MusicXML is not well-formed",
    })
  );
  if (!isWellFormedXml(xml)) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_VALIDATION_FORMAT_INVALID,
        "error",
        "MusicXML artifact failed well-formed XML validation",
        []
      )
    );
    return { checks, diagnostics };
  }

  let parsed: ParsedMusicXmlSubset;
  try {
    parsed = parseMusicXmlSubset(xml);
  } catch (error) {
    checks.push(
      validationCheck({
        id: "musicxml.parse",
        name: "Subset parser",
        passed: false,
        message: error instanceof Error ? error.message : "Parse failed",
      })
    );
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_ROUNDTRIP_PARSE_FAILED,
        "error",
        "MusicXML subset parse failed",
        []
      )
    );
    return { checks, diagnostics };
  }

  const versionOk = parsed.version === MUSICXML_VERSION;
  checks.push(
    validationCheck({
      id: "musicxml.version",
      name: "Root version",
      passed: versionOk,
      message: versionOk
        ? `MusicXML version ${parsed.version}`
        : `Unexpected MusicXML version ${parsed.version}`,
      entityIds: [parsed.version],
    })
  );

  const partIds = parsed.parts.map((part) => part.id);
  const uniquePartIds = new Set(partIds);
  checks.push(
    validationCheck({
      id: "musicxml.partIds",
      name: "Unique part IDs",
      passed: uniquePartIds.size === partIds.length,
      message:
        uniquePartIds.size === partIds.length
          ? "Part IDs are unique"
          : "Duplicate part IDs detected",
    })
  );

  const partListOk =
    parsed.partListIds.length === partIds.length &&
    parsed.partListIds.every((id) => partIds.includes(id));
  checks.push(
    validationCheck({
      id: "musicxml.partList",
      name: "Part-list consistency",
      passed: partListOk,
      message: partListOk
        ? "Part-list matches serialized parts"
        : "Part-list is inconsistent with part content",
    })
  );

  for (const part of parsed.parts) {
    const numbers = part.measures.map((measure) => measure.number);
    const ordered = [...numbers].sort((a, b) => Number(a) - Number(b));
    checks.push(
      validationCheck({
        id: `musicxml.measureOrder.${part.id}`,
        name: "Measure ordering",
        passed: numbers.join(",") === ordered.join(","),
        message: `Part ${part.id} measures are ordered`,
        entityIds: [part.id],
      })
    );

    let runningDuration = 0;
    let divisions = part.measures[0]?.divisions;
    for (const measure of part.measures) {
      if (measure.divisions !== undefined) divisions = measure.divisions;
      if (divisions !== undefined && divisions <= 0) {
        checks.push(
          validationCheck({
            id: `musicxml.divisions.${part.id}:${measure.number}`,
            name: "Valid divisions",
            passed: false,
            message: `Invalid divisions in measure ${measure.number}`,
            entityIds: [part.id, measure.number],
          })
        );
      }
      for (const note of measure.notes) {
        if (note.voice !== undefined && note.voice < 1) {
          checks.push(
            validationCheck({
              id: `musicxml.voice.${part.id}:${measure.number}`,
              name: "Voice mapping",
              passed: false,
              message: "Voice must be >= 1",
              entityIds: [part.id, measure.number],
            })
          );
        }
        if (note.staff !== undefined && note.staff < 1) {
          checks.push(
            validationCheck({
              id: `musicxml.staff.${part.id}:${measure.number}`,
              name: "Staff mapping",
              passed: false,
              message: "Staff must be >= 1",
              entityIds: [part.id, measure.number],
            })
          );
        }
        runningDuration += note.duration;
      }
    }
    void runningDuration;
  }

  return { checks, diagnostics };
}

export function compareMusicXmlRoundTrip(input: {
  projection: MusicXmlExportProjection;
  xml: string;
}): ExportRoundTripReport {
  const checks: ExportValidationCheck[] = [];
  const capabilityDowngrades: ExportRoundTripReport["capabilityDowngrades"] = [];
  const diagnostics: ExportDiagnostic[] = [];

  let parsed: ParsedMusicXmlSubset;
  try {
    parsed = parseMusicXmlSubset(input.xml);
  } catch {
    return Object.freeze({
      status: "mismatch",
      checks: Object.freeze([
        validationCheck({
          id: "musicxml.roundTrip.parse",
          name: "Round-trip parse",
          passed: false,
          message: "Failed to parse exported MusicXML",
        }),
      ]),
      capabilityDowngrades: Object.freeze([]),
    });
  }

  const expected = normalizeMusicXmlProjection(input.projection);

  if (expected.parts.length !== parsed.parts.length) {
    checks.push(
      validationCheck({
        id: "musicxml.roundTrip.partCount",
        name: "Part count",
        passed: false,
        message: `Part count mismatch: expected ${expected.parts.length}, parsed ${parsed.parts.length}`,
      })
    );
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_ROUNDTRIP_MEASURE_MISMATCH,
        "error",
        "MusicXML round-trip part count mismatch",
        []
      )
    );
  }

  for (const expectedPart of expected.parts) {
    const actualPart = parsed.parts.find((part) => part.id === expectedPart.id);
    if (!actualPart) continue;
    if (expectedPart.measures.length !== actualPart.measures.length) {
      checks.push(
        validationCheck({
          id: `musicxml.roundTrip.measures.${expectedPart.id}`,
          name: "Measure count",
          passed: false,
          message: `Measure count mismatch in part ${expectedPart.id}`,
          entityIds: [expectedPart.id],
        })
      );
      diagnostics.push(
        exportDiagnostic(
          EXPORT_DIAGNOSTIC_CODES.EXPORT_ROUNDTRIP_MEASURE_MISMATCH,
          "error",
          "MusicXML round-trip measure count mismatch",
          [expectedPart.id]
        )
      );
    }

    for (let i = 0; i < Math.min(expectedPart.measures.length, actualPart.measures.length); i += 1) {
      const expectedMeasure = expectedPart.measures[i]!;
      const actualMeasure = actualPart.measures[i]!;
      if (expectedMeasure.number !== actualMeasure.number) {
        checks.push(
          validationCheck({
            id: `musicxml.roundTrip.measureNumber.${expectedPart.id}:${i}`,
            name: "Measure number",
            passed: false,
            message: `Measure number mismatch at index ${i}`,
            entityIds: [expectedPart.id, String(i)],
          })
        );
      }
      if (expectedMeasure.notes.length !== actualMeasure.notes.length) {
        checks.push(
          validationCheck({
            id: `musicxml.roundTrip.noteCount.${expectedPart.id}:${expectedMeasure.number}`,
            name: "Note count",
            passed: false,
            message: `Note count mismatch in measure ${expectedMeasure.number}`,
            entityIds: [expectedPart.id, expectedMeasure.number],
          })
        );
        diagnostics.push(
          exportDiagnostic(
            EXPORT_DIAGNOSTIC_CODES.EXPORT_ROUNDTRIP_NOTE_MISMATCH,
            "error",
            "MusicXML round-trip note count mismatch",
            [expectedPart.id, expectedMeasure.number]
          )
        );
      }

      for (let n = 0; n < Math.min(expectedMeasure.notes.length, actualMeasure.notes.length); n += 1) {
        const expectedNote = expectedMeasure.notes[n]!;
        const actualNote = actualMeasure.notes[n]!;
        if (expectedNote.duration !== actualNote.duration) {
          checks.push(
            validationCheck({
              id: `musicxml.roundTrip.duration.${expectedPart.id}:${expectedMeasure.number}:${n}`,
              name: "Note duration",
              passed: false,
              message: "Duration mismatch",
              entityIds: [expectedPart.id, expectedMeasure.number, String(n)],
            })
          );
          diagnostics.push(
            exportDiagnostic(
              EXPORT_DIAGNOSTIC_CODES.EXPORT_ROUNDTRIP_DURATION_MISMATCH,
              "error",
              "MusicXML round-trip duration mismatch",
              [expectedPart.id, expectedMeasure.number, String(n)]
            )
          );
        }
        if (pitchKey(expectedNote.pitch) !== pitchKey(actualNote.pitch)) {
          checks.push(
            validationCheck({
              id: `musicxml.roundTrip.pitch.${expectedPart.id}:${expectedMeasure.number}:${n}`,
              name: "Pitch spelling",
              passed: false,
              message: "Pitch mismatch",
              entityIds: [expectedPart.id, expectedMeasure.number, String(n)],
            })
          );
          diagnostics.push(
            exportDiagnostic(
              EXPORT_DIAGNOSTIC_CODES.EXPORT_ROUNDTRIP_PITCH_MISMATCH,
              "error",
              "MusicXML round-trip pitch mismatch",
              [expectedPart.id, expectedMeasure.number, String(n)]
            )
          );
        }
        const expectedTies = [...expectedNote.ties].sort().join(",");
        const actualTies = [...actualNote.ties].sort().join(",");
        const expectedSlurs = [...expectedNote.slurs].sort().join(",");
        const actualSlurs = [...actualNote.slurs].sort().join(",");
        if (expectedTies !== actualTies || expectedSlurs !== actualSlurs) {
          checks.push(
            validationCheck({
              id: `musicxml.roundTrip.relations.${expectedPart.id}:${expectedMeasure.number}:${n}`,
              name: "Relations",
              passed: false,
              message: "Tie/slur mismatch",
              entityIds: [expectedPart.id, expectedMeasure.number, String(n)],
            })
          );
          diagnostics.push(
            exportDiagnostic(
              EXPORT_DIAGNOSTIC_CODES.EXPORT_ROUNDTRIP_RELATION_MISMATCH,
              "error",
              "MusicXML round-trip relation mismatch",
              [expectedPart.id, expectedMeasure.number, String(n)]
            )
          );
        }
      }
    }
  }

  if (checks.length === 0) {
    checks.push(
      validationCheck({
        id: "musicxml.roundTrip.semantics",
        name: "Semantic round-trip",
        passed: true,
        message: "Exported MusicXML matches supported projection subset",
      })
    );
  }

  void diagnostics;
  const status = checks.some((check) => !check.passed)
    ? "mismatch"
    : capabilityDowngrades.length > 0
      ? "warnings"
      : "matched";

  return Object.freeze({
    status,
    checks: Object.freeze(checks),
    capabilityDowngrades: Object.freeze(capabilityDowngrades),
  });
}

export function validateMusicXmlArtifact(input: {
  bytes: Uint8Array;
  projection?: MusicXmlExportProjection;
}): {
  readonly structuralChecks: readonly ExportValidationCheck[];
  readonly semanticChecks: readonly ExportValidationCheck[];
  readonly roundTrip?: ExportRoundTripReport;
  readonly diagnostics: readonly ExportDiagnostic[];
} {
  const xml = new TextDecoder().decode(input.bytes);
  const structural = validateMusicXmlStructural(xml);
  const semanticChecks: ExportValidationCheck[] = [];
  const diagnostics = [...structural.diagnostics];

  const roundTrip = input.projection
    ? compareMusicXmlRoundTrip({ projection: input.projection, xml })
    : undefined;

  return {
    structuralChecks: structural.checks,
    semanticChecks,
    roundTrip,
    diagnostics: sortExportDiagnostics(diagnostics),
  };
}
