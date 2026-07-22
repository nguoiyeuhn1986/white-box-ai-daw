/**
 * Phase 7.9 — Export job cancellation tokens.
 */

export type ExportCancellationToken = {
  readonly cancelled: boolean;
  cancel(): void;
};

export function createExportCancellationToken(): ExportCancellationToken {
  let cancelled = false;
  return Object.freeze({
    get cancelled() {
      return cancelled;
    },
    cancel() {
      cancelled = true;
    },
  });
}

export function throwIfExportCancelled(token: ExportCancellationToken): void {
  if (token.cancelled) {
    throw new ExportJobCancelledError();
  }
}

export class ExportJobCancelledError extends Error {
  constructor() {
    super("Export job cancelled");
    this.name = "ExportJobCancelledError";
  }
}
