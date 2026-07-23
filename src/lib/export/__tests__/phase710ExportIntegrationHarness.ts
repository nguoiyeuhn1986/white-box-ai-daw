/**
 * Phase 7.10 — Shared fixtures and helpers for the export integration gate.
 */

import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  buildCanonicalExportSnapshot,
  serializeCanonicalExportSnapshot,
  type CanonicalExportSnapshot,
  type ExportDocumentInput,
  type ScoreExportRequest,
} from "@/lib/export";
import { createExportJobExecutor, type ExportJobId } from "@/lib/export/jobs";
import { countVisibleStaves } from "@/lib/orchestralScore/templates/symphonyStandard";
import { buildExportDocumentInput } from "@/lib/exportCenter/buildExportDocumentInput";
import {
  buildExportInput,
  note,
  tracksWith,
} from "@/lib/export/musicxml/__tests__/fixtures";
import { withPdfLayout } from "@/lib/export/pdf/__tests__/fixtures";
import { withPublicationOrchestra } from "@/lib/export/partPublication/__tests__/fixtures";
import {
  buildSurfaceSource,
  surfaceRequest,
} from "./phase79Fixtures";

export const INTEGRATION_DOC_ID = "phase710-export-integration";

export const EXPORT_MODULE_ROOT = join(process.cwd(), "src/lib/export");
export const EXPORT_CENTER_ROOT = join(process.cwd(), "src/lib/exportCenter");
export const EXPORT_UI_FILES = [
  "src/components/ExportCenter.tsx",
  "src/components/ExportCenterPanel.tsx",
] as const;

export function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

export function readModuleSources(root: string, excludeTests = true): string {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".ts") && (!excludeTests || !entry.name.includes("test"))) {
        files.push(stripComments(readFileSync(full, "utf8")));
      }
    }
  };
  walk(root);
  return files.join("\n");
}

export function readExportUiSources(): string {
  return EXPORT_UI_FILES.map((file) =>
    stripComments(readFileSync(join(process.cwd(), file), "utf8"))
  ).join("\n");
}

export function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const child of Object.values(value as object)) {
      freezeDeep(child);
    }
  }
  return value;
}

export function buildIntegrationSource(
  options: Parameters<typeof buildExportInput>[0] = {}
): ExportDocumentInput {
  const draft = buildExportInput({
    documentId: INTEGRATION_DOC_ID,
    tracks: tracksWith(
      note({
        id: "int-n1",
        pitch: "C4",
        time: 0,
        instrument: "violin1",
        track: "strings",
      })
    ),
    mutate: (input) => {
      withPublicationOrchestra()(input);
      withPdfLayout()(input as never);
      options.mutate?.(input);
    },
    ...options,
  });
  return buildExportDocumentInput({
    document: draft.document,
    tracks: draft.tracks,
    scoreEvents: draft.scoreEvents,
    scoreRevision: draft.scoreRevision,
    timeSignature: draft.timeSignature,
    globalTempo: draft.globalTempo,
    globalKey: draft.globalKey,
  });
}

export function buildLargeMeasureSource(measureCount = 100): ExportDocumentInput {
  const notes = Array.from({ length: measureCount }, (_, index) =>
    note({
      id: `lm-${index}`,
      pitch: "C4",
      time: index * 4,
      instrument: "violin1",
      track: "strings",
    })
  );
  return buildIntegrationSource({ tracks: tracksWith(...notes) });
}

export function buildSnapshotFromSource(
  source: ExportDocumentInput,
  request: ScoreExportRequest = surfaceRequest({ documentId: INTEGRATION_DOC_ID })
) {
  return buildCanonicalExportSnapshot({ source, request });
}

export async function waitForExportJob(
  executor: ReturnType<typeof createExportJobExecutor>,
  jobId: ExportJobId,
  timeoutMs = 20000
) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const snapshot = executor.getSnapshot(jobId);
    if (
      snapshot &&
      (snapshot.status === "completed" ||
        snapshot.status === "failed" ||
        snapshot.status === "cancelled")
    ) {
      return snapshot;
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error(`Timed out waiting for export job ${String(jobId)}`);
}

export function snapshotJson(snapshot: CanonicalExportSnapshot): string {
  return serializeCanonicalExportSnapshot(snapshot);
}

export {
  buildSurfaceSource,
  countVisibleStaves,
  surfaceRequest,
};
