/**
 * Phase 7.9 — Export Center runtime store (not canonical score persistence).
 */

import {
  getDefaultExportJobExecutor,
  type ExportJobId,
  type ExportJobRuntimeSnapshot,
} from "@/lib/export/jobs";
import type { ScoreExportFormat, ScoreExportScope } from "@/lib/export/types";
import type { PublicationMetadataOverrides } from "@/lib/export/publicationPackage";
import type { PartDefinitionId } from "@/lib/instrumentTopology/partDefinitionTypes";
import type { ExportDiagnostic } from "@/lib/export/diagnostics";
import {
  loadExportPreferences,
  mergeExportPreferences,
} from "./exportPreferencesStorage";
import type { ExportCenterSnapshot, ExportCenterStep, ExportSurfaceMode } from "./types";

const preferences = loadExportPreferences();

const SERVER_SNAPSHOT: ExportCenterSnapshot = {
  open: false,
  step: "format",
  surfaceMode: preferences.lastSurfaceMode ?? "fullScore",
  format: preferences.lastFormat ?? "pdf",
  scope: { type: "fullScore" },
  metadataOverrides: Object.freeze({}),
  warningsAcknowledged: false,
  activeJobId: null,
  sourceRevision: null,
  activePartDefinitionId: null,
  diagnostics: Object.freeze([]),
  destinationFilenameHint: "score-export",
};

let snapshot: ExportCenterSnapshot = { ...SERVER_SNAPSHOT };
const listeners = new Set<() => void>();
let executorUnsubscribe: (() => void) | undefined;

function emit() {
  listeners.forEach((listener) => listener());
}

function rebuild(partial: Partial<ExportCenterSnapshot>) {
  snapshot = { ...snapshot, ...partial };
  emit();
}

function ensureExecutorSubscription() {
  if (executorUnsubscribe) return;
  executorUnsubscribe = getDefaultExportJobExecutor().subscribe((job) => {
    if (snapshot.activeJobId !== job.id) return;
    rebuild({
      diagnostics: job.diagnostics,
      step:
        job.status === "completed" || job.status === "failed" || job.status === "cancelled"
          ? "result"
          : "progress",
    });
  });
}

export function subscribeExportCenter(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getExportCenterSnapshot(): ExportCenterSnapshot {
  return snapshot;
}

export function getExportCenterServerSnapshot(): ExportCenterSnapshot {
  return SERVER_SNAPSHOT;
}

export function openExportCenter(input?: {
  surfaceMode?: ExportSurfaceMode;
  format?: ScoreExportFormat;
}): void {
  ensureExecutorSubscription();
  rebuild({
    open: true,
    step: "format",
    surfaceMode: input?.surfaceMode ?? snapshot.surfaceMode,
    format: input?.format ?? snapshot.format,
    diagnostics: Object.freeze([]),
    warningsAcknowledged: false,
  });
}

export function closeExportCenter(): void {
  rebuild({ open: false, step: "format", activeJobId: null });
}

export function setExportCenterStep(step: ExportCenterStep): void {
  rebuild({ step });
}

export function setExportSurfaceMode(surfaceMode: ExportSurfaceMode): void {
  mergeExportPreferences({ lastSurfaceMode: surfaceMode });
  rebuild({ surfaceMode });
}

export function setExportFormat(format: ScoreExportFormat): void {
  mergeExportPreferences({ lastFormat: format });
  rebuild({ format });
}

export function setExportScope(scope: ScoreExportScope): void {
  rebuild({ scope });
}

export function setExportMetadataOverrides(
  metadataOverrides: PublicationMetadataOverrides
): void {
  rebuild({ metadataOverrides: Object.freeze({ ...metadataOverrides }) });
}

export function acknowledgeExportWarnings(): void {
  rebuild({ warningsAcknowledged: true });
}

export function setExportDestinationFilenameHint(filenameHint: string): void {
  rebuild({ destinationFilenameHint: filenameHint });
}

export function bindExportCenterContext(input: {
  sourceRevision: number;
  activePartDefinitionId: PartDefinitionId | null;
}): void {
  rebuild({
    sourceRevision: input.sourceRevision,
    activePartDefinitionId: input.activePartDefinitionId,
  });
}

export function setExportCenterDiagnostics(diagnostics: readonly ExportDiagnostic[]): void {
  rebuild({ diagnostics: Object.freeze([...diagnostics]) });
}

export function attachActiveExportJob(jobId: ExportJobId): void {
  rebuild({ activeJobId: jobId, step: "progress", diagnostics: Object.freeze([]) });
}

export function getActiveExportJobSnapshot(): ExportJobRuntimeSnapshot | undefined {
  if (!snapshot.activeJobId) return undefined;
  return getDefaultExportJobExecutor().getSnapshot(snapshot.activeJobId);
}

export function resetExportCenterForTests(): void {
  snapshot = { ...SERVER_SNAPSHOT };
  listeners.clear();
  executorUnsubscribe?.();
  executorUnsubscribe = undefined;
}
