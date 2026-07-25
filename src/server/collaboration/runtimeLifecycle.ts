/**
 * Phase 10.6 — Collaboration runtime lifecycle adapter.
 *
 * Start/stop is idempotent. This module intentionally does not register
 * process signal handlers; callers wire shutdown explicitly.
 */

export type CollaborationRuntimeLifecycle = Readonly<{
  start: () => Promise<void>;
  stop: () => Promise<void>;
  isRunning: () => boolean;
}>;

export function createCollaborationRuntimeLifecycle(input: {
  onStart?: () => Promise<void> | void;
  onStop?: () => Promise<void> | void;
}): CollaborationRuntimeLifecycle {
  let running = false;
  let startPromise: Promise<void> | null = null;
  let stopPromise: Promise<void> | null = null;

  const start = async () => {
    if (running) return;
    if (startPromise) {
      await startPromise;
      return;
    }
    startPromise = (async () => {
      await input.onStart?.();
      running = true;
    })();
    try {
      await startPromise;
    } finally {
      startPromise = null;
    }
  };

  const stop = async () => {
    if (!running) return;
    if (stopPromise) {
      await stopPromise;
      return;
    }
    stopPromise = (async () => {
      await input.onStop?.();
      running = false;
    })();
    try {
      await stopPromise;
    } finally {
      stopPromise = null;
    }
  };

  return Object.freeze({
    start,
    stop,
    isRunning: () => running,
  });
}
