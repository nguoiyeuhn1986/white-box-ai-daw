/**
 * Phase 7.9 — Export job runtime contracts.
 */

import type { PublicationBundleRequest } from "@/lib/export/publicationPackage";
import type { PublicationPreflightPolicy } from "@/lib/export/publicationPreflight";
import type { ExportDiagnostic } from "@/lib/export/diagnostics";
import type {
  ExportDocumentInput,
  ExportJobResult,
  ScoreExportRequest,
} from "@/lib/export/types";
import type { Tracks } from "@/types/music";
import type { ExportJobId } from "./identity";
import type { ExportCancellationToken } from "./cancellation";
import type { StaleSourcePolicy } from "./staleSourcePolicy";

export type ExportJobStatus =
  | "queued"
  | "snapshotting"
  | "projecting"
  | "validating"
  | "serializing"
  | "writing"
  | "completed"
  | "cancelled"
  | "failed";

export type ExportJobProgress = {
  readonly stage: ExportJobStatus;
  readonly message: string;
  readonly completedUnits?: number;
  readonly totalUnits?: number;
  readonly unitLabel?: string;
  readonly bytesWritten?: number;
};

export type ExportWarningPolicy = {
  readonly requireConfirmation: boolean;
  readonly acknowledged: boolean;
};

export type ExportJob = {
  readonly id: ExportJobId;
  readonly request: ScoreExportRequest;
  readonly status: ExportJobStatus;
  readonly progress: ExportJobProgress;
  readonly diagnostics: readonly ExportDiagnostic[];
  readonly sourceRevision: number;
  readonly snapshotId?: string;
  readonly result?: ExportJobResult;
  readonly submittedAt: number;
  readonly startedAt?: number;
  readonly completedAt?: number;
};

export type ExportJobRuntimeSnapshot = Readonly<ExportJob>;

export type ExportJobSubmitInput = {
  readonly request: ScoreExportRequest;
  readonly source: ExportDocumentInput;
  readonly tracks?: Tracks;
  readonly publicationBundle?: PublicationBundleRequest;
  readonly preflightPolicy?: PublicationPreflightPolicy;
  readonly warningPolicy?: ExportWarningPolicy;
  readonly staleSourcePolicy?: StaleSourcePolicy;
};

export type ExportJobListener = (snapshot: ExportJobRuntimeSnapshot) => void;

export type Unsubscribe = () => void;

export interface ExportJobExecutor {
  submit(input: ExportJobSubmitInput): Promise<ExportJobId>;
  cancel(jobId: ExportJobId): Promise<void>;
  retry(jobId: ExportJobId, input: ExportJobSubmitInput): Promise<ExportJobId>;
  getSnapshot(jobId: ExportJobId): ExportJobRuntimeSnapshot | undefined;
  listSnapshots(): readonly ExportJobRuntimeSnapshot[];
  subscribe(listener: ExportJobListener): Unsubscribe;
}

export type ExportJobExecutorOptions = {
  readonly maxConcurrentJobs?: number;
  readonly maxQueueSize?: number;
  readonly runOnSubmit?: boolean;
};

export type ExportJobPipelineHooks = {
  readonly cancellation: ExportCancellationToken;
  readonly onProgress: (progress: ExportJobProgress) => void;
  readonly registerIncompleteArtifact: (relativePath: string) => void;
  readonly unregisterArtifact: (relativePath: string) => void;
  readonly onBytesWritten: (bytes: number) => void;
};
