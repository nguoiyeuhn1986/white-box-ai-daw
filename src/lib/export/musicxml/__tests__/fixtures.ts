/**
 * Phase 7.2 — MusicXML export test harness.
 */

import { createNote, emptyTracks, type Note, type Tracks } from "@/types/music";
import { asProjectId } from "@/types/orchestralScore";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { emptyExpressiveMarkState } from "@/types/expressiveMarks";
import { emptyPerformanceMarkState } from "@/types/performanceMarks";
import {
  asExportRequestId,
  buildCanonicalExportSnapshot,
  normalizeScoreExportRequest,
  type CanonicalExportSnapshot,
  type ExportDocumentInput,
  type ScoreExportRequest,
} from "@/lib/export";
import {
  exportMusicXmlFromSnapshot,
  projectMusicXmlExport,
  serializeMusicXmlString,
} from "@/lib/export/musicxml";

type MutableExportInput = {
  document: ExportDocumentInput["document"];
  tracks: ExportDocumentInput["tracks"];
  scoreEvents: ExportDocumentInput["scoreEvents"];
  scoreRevision: number;
  timeSignature: string;
  globalTempo: number;
  globalKey: string;
};

export function baseMusicXmlRequest(
  overrides: Partial<ScoreExportRequest> = {}
): ScoreExportRequest {
  return normalizeScoreExportRequest({
    id: asExportRequestId("export-req-72"),
    documentId: overrides.documentId ?? "phase72-export",
    expectedRevision: 1,
    format: "musicxml",
    scope: { type: "fullScore" },
    options: { pitchDisplay: "written" },
    destination: { kind: "memory" },
    ...overrides,
  });
}

export function buildExportInput(options: {
  tracks?: Tracks;
  documentId?: string;
  timeSignature?: string;
  globalKey?: string;
  globalTempo?: number;
  mutate?: (input: MutableExportInput) => void;
}): ExportDocumentInput {
  const tracks = options.tracks ?? emptyTracks();
  const migrated = migrateLegacyToPersistedProject({
    tracks,
    scoreEvents: migrateDefaultsToScoreEvents({
      tempo: options.globalTempo ?? 120,
      key: options.globalKey ?? "C",
      timeSignature: options.timeSignature ?? "4/4",
    }),
    timeSignature: options.timeSignature ?? "4/4",
    projectId: asProjectId(options.documentId ?? "phase72-export"),
  });
  const doc = migrated.project.orchestralDocument!;
  doc.expressiveMarks = emptyExpressiveMarkState();
  doc.performanceMarks = emptyPerformanceMarkState();
  const draft: MutableExportInput = {
    document: doc,
    tracks,
    scoreEvents: migrated.project.scoreEvents,
    scoreRevision: 1,
    timeSignature: options.timeSignature ?? "4/4",
    globalTempo: options.globalTempo ?? 120,
    globalKey: options.globalKey ?? "C",
  };
  options.mutate?.(draft);
  return Object.freeze(draft);
}

export function buildSnapshot(
  options: Parameters<typeof buildExportInput>[0] = {},
  request: ScoreExportRequest = baseMusicXmlRequest({
    documentId: options.documentId ?? "phase72-export",
  })
): CanonicalExportSnapshot {
  const source = buildExportInput(options);
  const built = buildCanonicalExportSnapshot({ source, request });
  if (!built.snapshot) {
    throw new Error(
      `Snapshot build failed: ${built.diagnostics.map((d) => d.message).join("; ")}`
    );
  }
  return built.snapshot;
}

export async function exportXml(
  options: Parameters<typeof buildExportInput>[0] = {},
  request?: ScoreExportRequest
) {
  const source = buildExportInput(options);
  const req =
    request ??
    baseMusicXmlRequest({ documentId: options.documentId ?? "phase72-export" });
  const built = buildCanonicalExportSnapshot({ source, request: req });
  const exported = await exportMusicXmlFromSnapshot(built.snapshot!, req);
  return {
    source,
    snapshot: built.snapshot!,
    projection: exported.projection,
    xml: exported.artifact
      ? new TextDecoder().decode(exported.artifact.bytes)
      : exported.projection
        ? serializeMusicXmlString(exported.projection)
        : "",
    diagnostics: exported.diagnostics,
  };
}

export function note(
  partial: Partial<Note> & Pick<Note, "id" | "pitch" | "time" | "instrument" | "track">
): Note {
  return createNote({
    duration: 1,
    velocity: 80,
    ...partial,
  });
}

export function tracksWith(...notes: Note[]): Tracks {
  const tracks = emptyTracks();
  for (const n of notes) {
    const family = n.track ?? "strings";
    tracks[family].push(n);
  }
  return tracks;
}

export function projectOnly(
  options: Parameters<typeof buildExportInput>[0] = {},
  request?: ScoreExportRequest
) {
  const snapshot = buildSnapshot(options, request);
  const req =
    request ??
    baseMusicXmlRequest({ documentId: options.documentId ?? "phase72-export" });
  return projectMusicXmlExport(snapshot, req);
}
