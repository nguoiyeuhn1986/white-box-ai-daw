/**
 * Phase 11.9 — Rehearsal security, rate limiting, and replay protection.
 */

import { deepFreezeCanonical } from "@/lib/collaboration";
import {
  createCollaborationFixedWindowRateLimiter,
  redactCollaborationOperationalMetadata,
  type CollaborationRateLimiter,
} from "../security";

export type RehearsalFrameSecurityCategory =
  | "clockPing"
  | "join"
  | "readiness"
  | "control";

export type RehearsalSecurityPolicy = Readonly<{
  clockPing: Readonly<{ limit: number; windowMs: number }>;
  join: Readonly<{ limit: number; windowMs: number }>;
  readiness: Readonly<{ limit: number; windowMs: number }>;
  control: Readonly<{ limit: number; windowMs: number }>;
  maxDedupeCacheSize: number;
  maxTimingCacheSize: number;
}>;

export const DEFAULT_REHEARSAL_SECURITY_POLICY: RehearsalSecurityPolicy =
  Object.freeze({
    clockPing: Object.freeze({ limit: 120, windowMs: 60_000 }),
    join: Object.freeze({ limit: 12, windowMs: 60_000 }),
    readiness: Object.freeze({ limit: 60, windowMs: 60_000 }),
    control: Object.freeze({ limit: 30, windowMs: 60_000 }),
    maxDedupeCacheSize: 4_096,
    maxTimingCacheSize: 2_048,
  });

export type RehearsalSecurityDiagnosticCode =
  | "RATE_LIMITED"
  | "REPLAYED_COMMAND"
  | "SEQUENCE_CONFLICT"
  | "STALE_LEASE"
  | "OPERATION_FORK";

export type RehearsalSecurityDiagnostic = Readonly<{
  code: RehearsalSecurityDiagnosticCode;
  category: RehearsalFrameSecurityCategory | "control";
  sessionId?: string;
  retryable: boolean;
}>;

export type RehearsalSecurityDecision =
  | Readonly<{ allowed: true }>
  | Readonly<{
      allowed: false;
      code: RehearsalSecurityDiagnosticCode;
      message: string;
      retryable: boolean;
      diagnostic: RehearsalSecurityDiagnostic;
    }>;

export type RehearsalSecurityCoordinator = Readonly<{
  evaluateRateLimit(input: {
    category: RehearsalFrameSecurityCategory;
    key: string;
    nowUnixMs: number;
  }): RehearsalSecurityDecision;
  evaluateControlRequest(input: {
    sessionId: string;
    commandId: string;
    controlSequence: number;
    leaseGeneration: number;
    activeLeaseGeneration: number;
    lastControlSequence: number;
    fingerprint: string;
    existingFingerprint?: string;
    alreadyReceived: boolean;
  }): RehearsalSecurityDecision;
  rememberControlReceipt(input: {
    sessionId: string;
    commandId: string;
    fingerprint: string;
    nowUnixMs: number;
  }): void;
  rememberClockPing(input: {
    sessionId: string;
    participantKey: string;
    nowUnixMs: number;
  }): boolean;
  prune(nowUnixMs: number): Readonly<{
    rateLimitWindows: number;
    dedupeEntries: number;
    timingEntries: number;
  }>;
}>;

const CONTENT_FREE_DIAGNOSTIC_KEYS = new Set([
  "code",
  "category",
  "sessionId",
  "retryable",
]);

function deny(
  code: RehearsalSecurityDiagnosticCode,
  category: RehearsalFrameSecurityCategory | "control",
  message: string,
  retryable: boolean,
  sessionId?: string
): RehearsalSecurityDecision {
  return deepFreezeCanonical({
    allowed: false,
    code,
    message,
    retryable,
    diagnostic: deepFreezeCanonical({
      code,
      category,
      retryable,
      ...(sessionId ? { sessionId } : {}),
    }),
  });
}

function createBoundedStringCache(maxSize: number) {
  const entries = new Map<string, number>();
  return {
    remember(key: string, nowUnixMs: number): boolean {
      if (entries.has(key)) return false;
      if (entries.size >= maxSize) {
        const oldest = entries.keys().next().value;
        if (oldest) entries.delete(oldest);
      }
      entries.set(key, nowUnixMs);
      return true;
    },
    prune(nowUnixMs: number, ttlMs: number): number {
      let removed = 0;
      for (const [key, seenAt] of entries) {
        if (seenAt + ttlMs <= nowUnixMs) {
          entries.delete(key);
          removed += 1;
        }
      }
      return removed;
    },
    size() {
      return entries.size;
    },
  };
}

export function createRehearsalSecurityCoordinator(input?: {
  policy?: Partial<RehearsalSecurityPolicy>;
  rateLimiter?: CollaborationRateLimiter;
}): RehearsalSecurityCoordinator {
  const policy = deepFreezeCanonical({
    ...DEFAULT_REHEARSAL_SECURITY_POLICY,
    ...(input?.policy ?? {}),
  });
  const rateLimiter =
    input?.rateLimiter ?? createCollaborationFixedWindowRateLimiter();
  const commandDedupe = createBoundedStringCache(policy.maxDedupeCacheSize);
  const clockTiming = createBoundedStringCache(policy.maxTimingCacheSize);

  const limiterFor = (category: RehearsalFrameSecurityCategory) => {
    switch (category) {
      case "clockPing":
        return policy.clockPing;
      case "join":
        return policy.join;
      case "readiness":
        return policy.readiness;
      case "control":
        return policy.control;
      default:
        return policy.control;
    }
  };

  return Object.freeze({
    evaluateRateLimit({ category, key, nowUnixMs }) {
      const window = limiterFor(category);
      const decision = rateLimiter.consume({
        key: `${category}:${key}`,
        nowUnixMs,
        limit: window.limit,
        windowMs: window.windowMs,
      });
      if (!decision.allowed) {
        return deny(
          "RATE_LIMITED",
          category,
          `Rehearsal ${category} rate limit exceeded`,
          true
        );
      }
      return deepFreezeCanonical({ allowed: true });
    },

    evaluateControlRequest(request) {
      if (request.activeLeaseGeneration !== request.leaseGeneration) {
        return deny(
          "STALE_LEASE",
          "control",
          "Conductor lease generation is stale",
          false,
          request.sessionId
        );
      }
      if (request.alreadyReceived) {
        if (
          request.existingFingerprint &&
          request.existingFingerprint !== request.fingerprint
        ) {
          return deny(
            "OPERATION_FORK",
            "control",
            "Rehearsal command identifier was reused with different payload",
            false,
            request.sessionId
          );
        }
        return deepFreezeCanonical({ allowed: true });
      }
      if (request.controlSequence <= request.lastControlSequence) {
        return deny(
          "REPLAYED_COMMAND",
          "control",
          "Rehearsal control sequence was replayed",
          false,
          request.sessionId
        );
      }
      if (request.controlSequence !== request.lastControlSequence + 1) {
        return deny(
          "SEQUENCE_CONFLICT",
          "control",
          "Rehearsal control sequence must increase monotonically",
          false,
          request.sessionId
        );
      }
      const dedupeKey = `${request.sessionId}:${request.commandId}`;
      if (!commandDedupe.remember(dedupeKey, Date.now())) {
        return deny(
          "REPLAYED_COMMAND",
          "control",
          "Rehearsal command identifier was replayed",
          false,
          request.sessionId
        );
      }
      return deepFreezeCanonical({ allowed: true });
    },

    rememberControlReceipt({ sessionId, commandId, fingerprint, nowUnixMs }) {
      commandDedupe.remember(`${sessionId}:${commandId}:${fingerprint}`, nowUnixMs);
    },

    rememberClockPing({ sessionId, participantKey, nowUnixMs }) {
      return clockTiming.remember(`${sessionId}:${participantKey}`, nowUnixMs);
    },

    prune(nowUnixMs) {
      return deepFreezeCanonical({
        rateLimitWindows: rateLimiter.prune(nowUnixMs),
        dedupeEntries: commandDedupe.prune(nowUnixMs, 3_600_000),
        timingEntries: clockTiming.prune(nowUnixMs, 300_000),
      });
    },
  });
}

export function redactRehearsalSessionPayloadForLogs(
  value: Readonly<Record<string, unknown>>
): Readonly<Record<string, string | number | boolean | null>> {
  return redactCollaborationOperationalMetadata(value);
}

export function rehearsalSecurityDiagnosticIsContentFree(
  diagnostic: RehearsalSecurityDiagnostic
): boolean {
  for (const key of Object.keys(diagnostic)) {
    if (!CONTENT_FREE_DIAGNOSTIC_KEYS.has(key)) return false;
  }
  return true;
}
