/**
 * Phase 7.3 — Standard MIDI export test harness.
 */

import {
  asExportRequestId,
  buildCanonicalExportSnapshot,
  exportStandardMidiFromSnapshot,
  normalizeScoreExportRequest,
  projectStandardMidiExport,
  serializeStandardMidiBytes,
  type CanonicalExportSnapshot,
  type ScoreExportRequest,
} from "@/lib/export";
import {
  baseMusicXmlRequest,
  buildExportInput,
  buildSnapshot,
  note,
  tracksWith,
} from "@/lib/export/musicxml/__tests__/fixtures";

export function baseMidiRequest(
  overrides: Partial<ScoreExportRequest> = {}
): ScoreExportRequest {
  return normalizeScoreExportRequest({
    ...baseMusicXmlRequest(),
    id: asExportRequestId("export-req-73"),
    format: "midi",
    options: {
      pitchDisplay: "concert",
      midi: {
        interpretationMode: "notationAccurate",
        trackPolicy: "partDefinition",
      },
    },
    ...overrides,
  });
}

export async function exportMidi(
  options: Parameters<typeof buildExportInput>[0] = {},
  request?: ScoreExportRequest
) {
  const source = buildExportInput(options);
  const req = request ?? baseMidiRequest();
  const built = buildCanonicalExportSnapshot({ source, request: req });
  const exported = await exportStandardMidiFromSnapshot(built.snapshot!, req);
  return {
    source,
    snapshot: built.snapshot!,
    projection: exported.projection,
    bytes: exported.artifact?.bytes ?? new Uint8Array(),
    diagnostics: exported.diagnostics,
  };
}

export function projectMidi(
  options: Parameters<typeof buildExportInput>[0] = {},
  request?: ScoreExportRequest
) {
  const snapshot = buildSnapshot(options, request ?? baseMidiRequest());
  return projectStandardMidiExport(snapshot, request ?? baseMidiRequest());
}

export function serializeMidi(snapshot: CanonicalExportSnapshot, request?: ScoreExportRequest) {
  const projected = projectStandardMidiExport(snapshot, request ?? baseMidiRequest());
  return serializeStandardMidiBytes(projected.projection!);
}

export { note, tracksWith, buildExportInput, buildSnapshot };
