/**
 * Phase 7.9 — Bounded export job executor with queue and cancellation.
 */

import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import { createExportArtifactCleanupRegistry } from "./cleanup";
import { createExportCancellationToken } from "./cancellation";
import { createExportJobId } from "./identity";
import { exportJobProgress } from "./progress";
import { runExportJobPipeline } from "./runExportJobPipeline";
import {
  DEFAULT_STALE_SOURCE_POLICY,
  evaluateStaleQueuedJob,
} from "./staleSourcePolicy";
import type {
  ExportJob,
  ExportJobExecutor,
  ExportJobExecutorOptions,
  ExportJobListener,
  ExportJobRuntimeSnapshot,
  ExportJobSubmitInput,
  Unsubscribe,
} from "./types";
import type { ExportJobId } from "./identity";

type MutableExportJob = {
  id: ExportJobId;
  request: ExportJob["request"];
  status: ExportJob["status"];
  progress: ExportJob["progress"];
  diagnostics: ExportDiagnostic[];
  sourceRevision: number;
  snapshotId?: string;
  result?: ExportJob["result"];
  submittedAt: number;
  startedAt?: number;
  completedAt?: number;
};

function freezeJob(job: MutableExportJob): ExportJobRuntimeSnapshot {
  return Object.freeze({
    ...job,
    diagnostics: Object.freeze([...job.diagnostics]),
  });
}

export function createExportJobExecutor(
  options: ExportJobExecutorOptions = {}
): ExportJobExecutor {
  const maxConcurrentJobs = options.maxConcurrentJobs ?? 2;
  const maxQueueSize = options.maxQueueSize ?? 16;
  const runOnSubmit = options.runOnSubmit ?? true;

  const jobs = new Map<ExportJobId, MutableExportJob>();
  const listeners = new Set<ExportJobListener>();
  const cancellationTokens = new Map<ExportJobId, ReturnType<typeof createExportCancellationToken>>();
  const cleanupRegistries = new Map<ExportJobId, ReturnType<typeof createExportArtifactCleanupRegistry>>();
  const activeJobIds = new Set<ExportJobId>();
  const pendingQueue: ExportJobId[] = [];
  const runningCount = { value: 0 };

  function emit(job: MutableExportJob) {
    const snapshot = freezeJob(job);
    jobs.set(job.id, { ...job, diagnostics: [...job.diagnostics] });
    for (const listener of listeners) listener(snapshot);
  }

  function updateJob(
    jobId: ExportJobId,
    partial: Partial<MutableExportJob>
  ): MutableExportJob {
    const current = jobs.get(jobId);
    if (!current) {
      throw new Error(`Unknown export job ${String(jobId)}`);
    }
    const next = { ...current, ...partial };
    jobs.set(jobId, next);
    emit(next);
    return next;
  }

  async function executeJob(jobId: ExportJobId, submit: ExportJobSubmitInput) {
    if (activeJobIds.has(jobId)) return;
    activeJobIds.add(jobId);
    runningCount.value += 1;

    const cancellation = createExportCancellationToken();
    cancellationTokens.set(jobId, cancellation);
    const cleanup = createExportArtifactCleanupRegistry();
    cleanupRegistries.set(jobId, cleanup);

    updateJob(jobId, {
      status: "snapshotting",
      startedAt: Date.now(),
      progress: exportJobProgress({
        stage: "snapshotting",
        message: "Starting export",
      }),
    });

    const result = await runExportJobPipeline({
      jobId,
      submit,
      hooks: {
        cancellation,
        onProgress: (progress) => {
          updateJob(jobId, {
            status: progress.stage,
            progress,
          });
        },
        registerIncompleteArtifact: (path) => cleanup.register(path),
        unregisterArtifact: (path) => cleanup.unregister(path),
        onBytesWritten: (bytes) => {
          const current = jobs.get(jobId);
          if (!current) return;
          updateJob(jobId, {
            progress: exportJobProgress({
              ...current.progress,
              bytesWritten: bytes,
            }),
          });
        },
      },
    });

    const terminalStatus =
      result.status === "completed"
        ? "completed"
        : result.status === "cancelled"
          ? "cancelled"
          : "failed";

    if (result.status === "cancelled") {
      cleanup.cleanupIncomplete();
    }

    updateJob(jobId, {
      status: terminalStatus,
      result,
      completedAt: Date.now(),
      diagnostics: [...sortExportDiagnostics([
        ...(jobs.get(jobId)?.diagnostics ?? []),
        ...result.diagnostics,
      ])],
      snapshotId: result.status === "completed" ? String(result.snapshotId) : undefined,
      progress: exportJobProgress({
        stage: terminalStatus,
        message:
          result.status === "completed"
            ? "Export completed"
            : result.status === "cancelled"
              ? "Export cancelled"
              : "Export failed",
      }),
    });

    cancellationTokens.delete(jobId);
    cleanupRegistries.delete(jobId);
    activeJobIds.delete(jobId);
    runningCount.value = Math.max(0, runningCount.value - 1);
    drainQueue();
  }

  function drainQueue() {
    while (runningCount.value < maxConcurrentJobs && pendingQueue.length > 0) {
      const nextId = pendingQueue.shift();
      if (!nextId) return;
      const job = jobs.get(nextId);
      if (!job || job.status !== "queued") continue;
      const submit = queuedSubmits.get(nextId);
      if (!submit) continue;
      void executeJob(nextId, submit);
    }
  }

  const queuedSubmits = new Map<ExportJobId, ExportJobSubmitInput>();

  return {
    async submit(input) {
      const stale = evaluateStaleQueuedJob({
        request: input.request,
        source: input.source,
        policy: input.staleSourcePolicy ?? DEFAULT_STALE_SOURCE_POLICY,
      });
      if (!stale.allowed) {
        const jobId = createExportJobId();
        const job: MutableExportJob = {
          id: jobId,
          request: input.request,
          status: "failed",
          progress: exportJobProgress({
            stage: "failed",
            message: "Stale source revision",
          }),
          diagnostics: [...stale.diagnostics],
          sourceRevision: input.source.scoreRevision,
          submittedAt: Date.now(),
          completedAt: Date.now(),
          result: Object.freeze({
            status: "rejected",
            requestId: input.request.id,
            diagnostics: stale.diagnostics,
          }),
        };
        jobs.set(jobId, job);
        emit(job);
        return jobId;
      }

      if (pendingQueue.length + runningCount.value >= maxQueueSize) {
        const jobId = createExportJobId();
        const job: MutableExportJob = {
          id: jobId,
          request: input.request,
          status: "failed",
          progress: exportJobProgress({
            stage: "failed",
            message: "Export queue saturated",
          }),
          diagnostics: [
            exportDiagnostic(
              EXPORT_DIAGNOSTIC_CODES.EXPORT_JOB_QUEUE_SATURATED,
              "error",
              "Export job queue is full",
              []
            ),
          ],
          sourceRevision: input.source.scoreRevision,
          submittedAt: Date.now(),
          completedAt: Date.now(),
          result: Object.freeze({
            status: "failed",
            requestId: input.request.id,
            diagnostics: [
              exportDiagnostic(
                EXPORT_DIAGNOSTIC_CODES.EXPORT_JOB_QUEUE_SATURATED,
                "error",
                "Export job queue is full",
                []
              ),
            ],
          }),
        };
        jobs.set(jobId, job);
        emit(job);
        return jobId;
      }

      const jobId = createExportJobId();
      const job: MutableExportJob = {
        id: jobId,
        request: input.request,
        status: "queued",
        progress: exportJobProgress({
          stage: "queued",
          message: "Queued for export",
        }),
        diagnostics: [],
        sourceRevision: input.source.scoreRevision,
        submittedAt: Date.now(),
      };
      jobs.set(jobId, job);
      queuedSubmits.set(jobId, input);
      pendingQueue.push(jobId);
      emit(job);

      if (runOnSubmit) {
        drainQueue();
      }
      return jobId;
    },

    async cancel(jobId) {
      const token = cancellationTokens.get(jobId);
      token?.cancel();
      const cleanup = cleanupRegistries.get(jobId);
      cleanup?.cleanupIncomplete();
      const job = jobs.get(jobId);
      if (!job) return;
      if (job.status === "queued") {
        const index = pendingQueue.indexOf(jobId);
        if (index >= 0) pendingQueue.splice(index, 1);
        queuedSubmits.delete(jobId);
        updateJob(jobId, {
          status: "cancelled",
          completedAt: Date.now(),
          progress: exportJobProgress({
            stage: "cancelled",
            message: "Export cancelled before start",
          }),
          result: Object.freeze({
            status: "cancelled",
            requestId: job.request.id,
            diagnostics: [
              exportDiagnostic(
                EXPORT_DIAGNOSTIC_CODES.EXPORT_JOB_CANCELLED,
                "warning",
                "Export cancelled",
                [String(jobId)]
              ),
            ],
          }),
        });
      }
    },

    async retry(_jobId, input) {
      return this.submit(input);
    },

    getSnapshot(jobId) {
      const job = jobs.get(jobId);
      return job ? freezeJob(job) : undefined;
    },

    listSnapshots() {
      return Object.freeze(
        [...jobs.values()]
          .sort((a, b) => a.submittedAt - b.submittedAt)
          .map((job) => freezeJob(job))
      );
    },

    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

let defaultExecutor: ExportJobExecutor | undefined;

export function getDefaultExportJobExecutor(): ExportJobExecutor {
  if (!defaultExecutor) {
    defaultExecutor = createExportJobExecutor();
  }
  return defaultExecutor;
}

export function resetDefaultExportJobExecutorForTests(): void {
  defaultExecutor = undefined;
}
