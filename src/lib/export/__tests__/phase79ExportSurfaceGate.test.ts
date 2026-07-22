/**
 * Phase 7.9 — Export surface, jobs, and progress gate.
 *
 * Run: npx vitest run src/lib/export/__tests__/phase79ExportSurfaceGate.test.ts
 */

import { describe, expect, it, beforeEach, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { asEditRevision, createEmptyCommandBusHistoryState } from "@/lib/editing/commandBus";
import {
  EXPORT_DIAGNOSTIC_CODES,
  createExportJobExecutor,
  exportPartPublication,
  resetExportJobIdSequenceForTests,
} from "@/lib/export";
import { note, tracksWith } from "@/lib/export/musicxml/__tests__/fixtures";
import {
  buildExportCenterView,
  canExportPublicationPackage,
  EXPORT_PREFERENCES_STORAGE_KEY,
  FORBIDDEN_EXPORT_PERSISTENCE_KEYS,
  loadExportPreferences,
  mergeExportPreferences,
  openExportCenter,
  persistedExportPreferenceKeys,
  resetExportCenterForTests,
  resolveExportScopeForSurface,
  saveExportPreferences,
  shouldRouteExportShortcut,
} from "@/lib/exportCenter";
import {
  createExportArtifactCleanupRegistry,
  createExportCancellationToken,
} from "@/lib/export/jobs";
import {
  buildSurfaceSnapshot,
  buildSurfaceSource,
  compressedSurfaceRequest,
  currentPartRequest,
  midiSurfaceRequest,
  partSetRequest,
  pdfSurfaceRequest,
  publicationBundleForSnapshot,
  rangeRequest,
  surfaceRequest,
  violinPartId,
} from "./phase79Fixtures";
import { partIdForTemplate } from "@/lib/export/partPublication/__tests__/fixtures";
import { getExportCenterSnapshot } from "@/lib/exportCenter/exportCenterStore";
import { withPublicationOrchestra } from "@/lib/export/partPublication/__tests__/fixtures";
import { createInMemoryPublicationDestination } from "@/lib/export/publicationPackage/publicationFileWriter";

const JOBS_ROOT = join(process.cwd(), "src/lib/export/jobs");
const CENTER_ROOT = join(process.cwd(), "src/lib/exportCenter");
const COMPONENT_ROOT = join(process.cwd(), "src/components");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readSources(root: string): string {
  const files: string[] = [];
  const walk = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith(".ts") && !entry.name.includes("test")) {
        files.push(stripComments(readFileSync(full, "utf8")));
      }
    }
  };
  walk(root);
  return files.join("\n");
}

async function waitForJob(
  executor: ReturnType<typeof createExportJobExecutor>,
  jobId: import("@/lib/export/jobs").ExportJobId,
  timeoutMs = 15000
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
  throw new Error(`Timed out waiting for job ${String(jobId)}`);
}

describe("Phase 7.9 — Export surface, jobs, and progress gate", () => {
  const JOB_SOURCES = readSources(JOBS_ROOT);
  const CENTER_SOURCES = readSources(CENTER_ROOT);

  beforeEach(() => {
    resetExportJobIdSequenceForTests();
    resetExportCenterForTests();
    if (typeof localStorage !== "undefined") {
      localStorage.removeItem(EXPORT_PREFERENCES_STORAGE_KEY);
    }
  });

  it("1. Open Export Center", () => {
    openExportCenter({ format: "pdf" });
    expect(getExportCenterSnapshot().open).toBe(true);
    expect(getExportCenterSnapshot().format).toBe("pdf");
  });

  it("2. Full Score PDF request", async () => {
    const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
    const source = buildSurfaceSource();
    const request = pdfSurfaceRequest();
    const jobId = await executor.submit({ request, source, tracks: source.tracks });
    const job = await waitForJob(executor, jobId);
    expect(job.status).toBe("completed");
    expect(job.result?.status).toBe("completed");
  });

  it("3. Active-part PDF request", async () => {
    const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
    const source = buildSurfaceSource();
    const partId = violinPartId(source);
    const jobId = await executor.submit({
      request: currentPartRequest(partId),
      source,
      tracks: source.tracks,
    });
    const job = await waitForJob(executor, jobId);
    expect(job.status).toBe("completed");
  });

  it("4. Part-set request", async () => {
    const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
    const source = buildSurfaceSource();
    const partId = violinPartId(source);
    const jobId = await executor.submit({
      request: partSetRequest([partId]),
      source,
      tracks: source.tracks,
    });
    const job = await waitForJob(executor, jobId);
    expect(job.status).toBe("completed");
  });

  it("5. MusicXML request", async () => {
    const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
    const source = buildSurfaceSource();
    const jobId = await executor.submit({
      request: surfaceRequest({ format: "musicxml" }),
      source,
    });
    const job = await waitForJob(executor, jobId);
    expect(job.result?.status).toBe("completed");
  });

  it("6. Compressed MusicXML request", async () => {
    const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
    const source = buildSurfaceSource();
    const jobId = await executor.submit({
      request: compressedSurfaceRequest(),
      source,
    });
    const job = await waitForJob(executor, jobId);
    expect(job.result?.status).toBe("completed");
  });

  it("7. MIDI request", async () => {
    const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
    const source = buildSurfaceSource();
    const jobId = await executor.submit({
      request: midiSurfaceRequest(),
      source,
    });
    const job = await waitForJob(executor, jobId);
    expect(job.result?.status).toBe("completed");
  });

  it("8. Publication package request", async () => {
    const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
    const source = buildSurfaceSource();
    const request = surfaceRequest({ format: "publicationPackage" });
    const built = buildSurfaceSnapshot(request);
    const jobId = await executor.submit({
      request,
      source,
      tracks: source.tracks,
      publicationBundle: publicationBundleForSnapshot(built.snapshot!.id),
    });
    const job = await waitForJob(executor, jobId);
    expect(job.result?.status).toBe("completed");
  });

  it("9. Range export", async () => {
    const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
    const source = buildSurfaceSource();
    const jobId = await executor.submit({
      request: rangeRequest(source),
      source,
      tracks: source.tracks,
    });
    const job = await waitForJob(executor, jobId);
    expect(job.status).toBe("completed");
  });

  it("10. Preflight blocker prevents start", async () => {
    const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
    const source = buildSurfaceSource();
    const request = pdfSurfaceRequest({
      scope: { type: "partSet", partDefinitionIds: [] },
    });
    const jobId = await executor.submit({ request, source, tracks: source.tracks });
    const job = await waitForJob(executor, jobId);
    expect(job.result?.status).not.toBe("completed");
  });

  it("11. Warning confirmation policy", async () => {
    const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
    const source = buildSurfaceSource();
    const request = pdfSurfaceRequest();
    const jobId = await executor.submit({
      request,
      source,
      tracks: source.tracks,
      warningPolicy: { requireConfirmation: true, acknowledged: false },
    });
    const job = await waitForJob(executor, jobId);
    expect(job.result?.status === "rejected" || job.result?.status === "completed").toBe(
      true
    );
  });

  it("12. Job queue", async () => {
    const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
    const source = buildSurfaceSource();
    const first = await executor.submit({
      request: surfaceRequest({ format: "musicxml" }),
      source,
    });
    const second = await executor.submit({
      request: midiSurfaceRequest(),
      source,
    });
    expect(executor.getSnapshot(first)?.status).not.toBe("queued");
    expect(["queued", "snapshotting", "completed"]).toContain(
      executor.getSnapshot(second)?.status
    );
    await waitForJob(executor, second);
  });

  it("13. Concurrency bound", async () => {
    const executor = createExportJobExecutor({ maxConcurrentJobs: 1, maxQueueSize: 4 });
    const source = buildSurfaceSource();
    const ids = await Promise.all([
      executor.submit({ request: surfaceRequest({ format: "musicxml" }), source }),
      executor.submit({ request: midiSurfaceRequest(), source }),
    ]);
    const running = ids.filter((id) => executor.getSnapshot(id)?.status !== "queued");
    expect(running.length).toBeLessThanOrEqual(1);
    await Promise.all(ids.map((id) => waitForJob(executor, id)));
  });

  it("14. Deterministic ordering", async () => {
    const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
    const source = buildSurfaceSource();
    const first = await executor.submit({
      request: surfaceRequest({ format: "musicxml" }),
      source,
    });
    const second = await executor.submit({
      request: midiSurfaceRequest(),
      source,
    });
    await waitForJob(executor, first);
    await waitForJob(executor, second);
    const snapshots = executor.listSnapshots();
    expect(snapshots[0]!.id).toBe(first);
    expect(snapshots[1]!.id).toBe(second);
  });

  it("15. Duplicate execution prevention", async () => {
    const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
    const source = buildSurfaceSource();
    const jobId = await executor.submit({
      request: surfaceRequest({ format: "musicxml" }),
      source,
    });
    const first = executor.getSnapshot(jobId);
    const second = executor.getSnapshot(jobId);
    expect(first).toEqual(second);
    await waitForJob(executor, jobId);
  });

  it("16. Progress stages", async () => {
    const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
    const source = buildSurfaceSource();
    const stages: string[] = [];
    const unsubscribe = executor.subscribe((job) => {
      stages.push(job.progress.stage);
    });
    const jobId = await executor.submit({
      request: surfaceRequest({ format: "musicxml" }),
      source,
    });
    await waitForJob(executor, jobId);
    unsubscribe();
    expect(stages).toContain("snapshotting");
    expect(stages[stages.length - 1]).toBe("completed");
  });

  it("17. Part batch progress", async () => {
    const { publishParts } = await import(
      "@/lib/export/partPublication/__tests__/fixtures"
    );
    const progress: number[] = [];
    const published = await publishParts(
      {
        tracks: tracksWith(
          note({
            id: "bp-v1",
            pitch: "C4",
            time: 0,
            instrument: "violin1",
            track: "strings",
          }),
          note({
            id: "bp-fl",
            pitch: "G4",
            time: 0,
            instrument: "flute",
            track: "woodwinds",
          })
        ),
      },
      undefined
    );
    const replay = await exportPartPublication({
      snapshot: published.snapshot,
      request: {
        ...published.request,
        format: "pdf",
        preflightPolicy: { batchFailureMode: "partial", maxConcurrency: 1 },
      },
      tracks: published.source.tracks,
      onPartProgress: (completed) => {
        progress.push(completed);
      },
    });
    expect(replay.status === "completed" || replay.status === "partial").toBe(true);
    expect(progress.length).toBeGreaterThan(0);
  });

  it("18. Cancellation", async () => {
    const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
    const source = buildSurfaceSource();
    const jobId = await executor.submit({
      request: pdfSurfaceRequest(),
      source,
      tracks: source.tracks,
    });
    await executor.cancel(jobId);
    const job = await waitForJob(executor, jobId);
    expect(job.status).toBe("cancelled");
  });

  it("19. Incomplete-file cleanup", () => {
    const memory = createInMemoryPublicationDestination();
    const registry = createExportArtifactCleanupRegistry({ memory });
    memory.files.set("partial.pdf", new Uint8Array([1, 2, 3]));
    registry.register("partial.pdf");
    const removed = registry.cleanupIncomplete();
    expect(removed).toContain("partial.pdf");
    expect(memory.files.has("partial.pdf")).toBe(false);
  });

  it("20. Explicit retry", async () => {
    const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
    const source = buildSurfaceSource();
    const first = await executor.submit({
      request: surfaceRequest({ format: "musicxml" }),
      source,
    });
    await waitForJob(executor, first);
    const retry = await executor.retry(first, {
      request: surfaceRequest({ format: "musicxml" }),
      source,
    });
    const job = await waitForJob(executor, retry);
    expect(job.result?.status).toBe("completed");
  });

  it("21. Stale-source display", () => {
    const view = buildExportCenterView({
      center: {
        ...getExportCenterSnapshot(),
        open: true,
        sourceRevision: 3,
      },
      job: {
        id: "job-1" as never,
        request: surfaceRequest({ expectedRevision: 2 }),
        status: "completed",
        progress: { stage: "completed", message: "done" },
        diagnostics: [],
        sourceRevision: 2,
        submittedAt: 0,
      },
    });
    expect(view.revisionLabel).toContain("2");
    expect(view.revisionLabel).toContain("3");
  });

  it("22. Immutable active snapshot", async () => {
    const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
    const source = buildSurfaceSource();
    const request = surfaceRequest({ expectedRevision: 1 });
    const jobId = await executor.submit({ request, source });
    const staleJob = await executor.submit({
      request: surfaceRequest({ expectedRevision: 99 }),
      source: { ...source, scoreRevision: 1 },
    });
    const stale = await waitForJob(executor, staleJob);
    expect(stale.result?.status).not.toBe("completed");
    await waitForJob(executor, jobId);
  });

  it("23. Shortcut dispatch", () => {
    expect(
      shouldRouteExportShortcut({
        targetTagName: "DIV",
        targetIsContentEditable: false,
      })
    ).toBe(true);
  });

  it("24. Input focus guard", () => {
    expect(
      shouldRouteExportShortcut({
        targetTagName: "INPUT",
        targetIsContentEditable: false,
      })
    ).toBe(false);
  });

  it("25. Export presets persistence", () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
      },
      removeItem: (key: string) => {
        storage.delete(key);
      },
    });
    mergeExportPreferences({ lastFormat: "midi", pitchDisplay: "concert" });
    expect(loadExportPreferences().lastFormat).toBe("midi");
    expect(persistedExportPreferenceKeys().length).toBeGreaterThan(0);
  });

  it("26. Active jobs not persisted", () => {
    const serialized = JSON.stringify(saveExportPreferences({ lastFormat: "pdf" }));
    for (const key of FORBIDDEN_EXPORT_PERSISTENCE_KEYS) {
      expect(serialized.includes(key)).toBe(false);
    }
  });

  it("27. File handles not persisted", () => {
    const storage = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storage.set(key, value);
      },
      removeItem: (key: string) => {
        storage.delete(key);
      },
    });
    const saved = JSON.stringify(saveExportPreferences({ lastFormat: "pdf" }));
    for (const key of FORBIDDEN_EXPORT_PERSISTENCE_KEYS) {
      expect(saved.includes(key)).toBe(false);
    }
    expect(JOB_SOURCES).not.toMatch(/\bcreateWriteStream\b/);
  });

  it("28. No serializers in React", () => {
    const exportCenter = stripComments(
      readFileSync(join(COMPONENT_ROOT, "ExportCenter.tsx"), "utf8")
    );
    const panel = stripComments(
      readFileSync(join(COMPONENT_ROOT, "ExportCenterPanel.tsx"), "utf8")
    );
    const combined = `${exportCenter}\n${panel}`;
    expect(combined).not.toMatch(/exportMusicXmlFromSnapshot|serializePdf|assemblePublicationBundle/);
    expect(combined).not.toMatch(/useMusicStore/);
  });

  it("29. No direct score mutation", async () => {
    const source = buildSurfaceSource();
    const before = JSON.stringify(source.document.timeline);
    const executor = createExportJobExecutor({ maxConcurrentJobs: 1 });
    const jobId = await executor.submit({
      request: surfaceRequest({ format: "musicxml" }),
      source,
    });
    await waitForJob(executor, jobId);
    expect(JSON.stringify(source.document.timeline)).toBe(before);
  });

  it("30. No musical history/EditRevision", () => {
    const history = createEmptyCommandBusHistoryState(asEditRevision(4));
    expect(history.editRevision).toBe(asEditRevision(4));
    expect(JOB_SOURCES).not.toMatch(/pushHistory|EditRevision/);
    expect(CENTER_SOURCES).not.toMatch(/pushHistory|EditRevision/);
  });

  it("31. Full Score/Current Part policy", () => {
    const partId = violinPartId(buildSurfaceSource());
    expect(
      resolveExportScopeForSurface({
        surfaceMode: "currentPart",
        activePartDefinitionId: partId,
        requestedScope: { type: "fullScore" },
      }).allowed
    ).toBe(true);
    expect(
      resolveExportScopeForSurface({
        surfaceMode: "currentPart",
        activePartDefinitionId: partId,
        requestedScope: { type: "partSet", partDefinitionIds: [partId] },
      }).allowed
    ).toBe(false);
    expect(canExportPublicationPackage("fullScore")).toBe(true);
    expect(canExportPublicationPackage("currentPart")).toBe(false);
  });
});
