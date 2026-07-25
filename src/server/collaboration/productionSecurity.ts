/**
 * Phase 10.9 — Production security hardening for collaboration services.
 */

import {
  deepFreezeCanonical,
  parseCollaborationFrame,
  stableJsonStringify,
  utf8ByteLength,
} from "@/lib/collaboration";
import {
  createCollaborationFixedWindowRateLimiter,
  validateCollaborationRequestOrigin,
  type CollaborationRateLimiter,
} from "./security";

export const DEFAULT_COLLABORATION_MAX_PENDING_HANDSHAKES = 256 as const;
export const DEFAULT_COLLABORATION_MAX_BOUNDED_CACHE_SIZE = 4_096 as const;
export const DEFAULT_COLLABORATION_MAX_MESSAGE_QUEUE_SIZE = 1_024 as const;
export const DEFAULT_COLLABORATION_MAX_REPLAY_CACHE_SIZE = 4_096 as const;
export const DEFAULT_COLLABORATION_MAX_CLOCK_SKEW_MS = 60_000 as const;

export const DEFAULT_COLLABORATION_HANDSHAKE_RATE_LIMITS = Object.freeze({
  perAccount: { limit: 30, windowMs: 60_000 },
  perProject: { limit: 120, windowMs: 60_000 },
  perIp: { limit: 60, windowMs: 60_000 },
});

const JWT_LIKE =
  /eyj[a-z0-9_-]*\.[a-z0-9._-]+\.[a-z0-9._-]+/gi;
const CONNECTION_STRING =
  /(postgresql?:\/\/|redis:\/\/|mongodb:\/\/)[^\s]+/gi;
const COOKIE_PAIR = /(?:^|;\s*)([^=;\s]+)=([^;]*)/g;
const AUTHORIZATION_VALUE = /^(Bearer|Basic)\s+.+/i;

export type CollaborationProductionSecurityPolicy = Readonly<{
  maxPendingHandshakes: number;
  maxBoundedCacheSize: number;
  maxMessageQueueSize: number;
  maxReplayCacheSize: number;
  maxClockSkewMs: number;
  handshakeRateLimits: Readonly<{
    perAccount: Readonly<{ limit: number; windowMs: number }>;
    perProject: Readonly<{ limit: number; windowMs: number }>;
    perIp: Readonly<{ limit: number; windowMs: number }>;
  }>;
}>;

export type CollaborationNormalizedTrustedHeaders = Readonly<{
  clientIp?: string;
  origin?: string;
  authorization?: string;
  cookie?: string;
}>;

export type CollaborationHandshakeRateLimitResult = Readonly<{
  allowed: boolean;
  scope: "account" | "project" | "ip" | "pending" | "none";
  retryAfterMs: number;
}>;

export type CollaborationClockSkewResult = Readonly<{
  allowed: boolean;
  skewMs: number;
}>;

export type CollaborationReplayPolicyResult = Readonly<{
  allowed: boolean;
  duplicate: boolean;
}>;

export type CollaborationMalformedFrameResult = Readonly<{
  accepted: boolean;
  code: string;
}>;

export type CollaborationProductionReadinessCheck = Readonly<{
  id: string;
  passed: boolean;
}>;

export type CollaborationProductionReadiness = Readonly<{
  ready: boolean;
  checks: readonly CollaborationProductionReadinessCheck[];
}>;

export function createCollaborationProductionSecurityPolicy(
  overrides: Partial<CollaborationProductionSecurityPolicy> = {}
): CollaborationProductionSecurityPolicy {
  return Object.freeze({
    maxPendingHandshakes:
      overrides.maxPendingHandshakes ??
      DEFAULT_COLLABORATION_MAX_PENDING_HANDSHAKES,
    maxBoundedCacheSize:
      overrides.maxBoundedCacheSize ?? DEFAULT_COLLABORATION_MAX_BOUNDED_CACHE_SIZE,
    maxMessageQueueSize:
      overrides.maxMessageQueueSize ?? DEFAULT_COLLABORATION_MAX_MESSAGE_QUEUE_SIZE,
    maxReplayCacheSize:
      overrides.maxReplayCacheSize ?? DEFAULT_COLLABORATION_MAX_REPLAY_CACHE_SIZE,
    maxClockSkewMs:
      overrides.maxClockSkewMs ?? DEFAULT_COLLABORATION_MAX_CLOCK_SKEW_MS,
    handshakeRateLimits:
      overrides.handshakeRateLimits ?? DEFAULT_COLLABORATION_HANDSHAKE_RATE_LIMITS,
  });
}

export function enforceCollaborationStrictOriginAllowlist(input: {
  origin: string | null | undefined;
  allowedOrigins: readonly string[];
}): Readonly<{ allowed: boolean; normalizedOrigin?: string }> {
  if (!input.origin) {
    return Object.freeze({ allowed: false });
  }
  let normalizedOrigin: string;
  try {
    normalizedOrigin = new URL(input.origin).origin;
  } catch {
    return Object.freeze({ allowed: false });
  }
  const allowed = validateCollaborationRequestOrigin({
    origin: normalizedOrigin,
    allowedOrigins: input.allowedOrigins,
  });
  return Object.freeze(
    allowed ? { allowed: true, normalizedOrigin } : { allowed: false }
  );
}

function headerValue(
  headers: Readonly<Record<string, string | string[] | undefined>>,
  name: string
): string | undefined {
  const value = headers[name.toLowerCase()] ?? headers[name];
  if (Array.isArray(value)) return value[0];
  return value;
}

export function normalizeCollaborationTrustedProxyHeaders(input: {
  headers: Readonly<Record<string, string | string[] | undefined>>;
  trustedProxyHops: number;
}): CollaborationNormalizedTrustedHeaders {
  const origin = headerValue(input.headers, "origin");
  const authorization = headerValue(input.headers, "authorization");
  const cookie = headerValue(input.headers, "cookie");
  if (input.trustedProxyHops < 1) {
    return Object.freeze({
      ...(origin ? { origin } : {}),
      ...(authorization ? { authorization: authorization.trim() } : {}),
      ...(cookie ? { cookie } : {}),
    });
  }
  const forwardedFor = headerValue(input.headers, "x-forwarded-for");
  const forwardedParts =
    forwardedFor
      ?.split(",")
      .map((part) => part.trim())
      .filter(Boolean) ?? [];
  const clientIp =
    forwardedParts.length > 0
      ? forwardedParts[
          Math.max(0, forwardedParts.length - input.trustedProxyHops - 1)
        ]
      : undefined;
  return Object.freeze({
    ...(clientIp ? { clientIp } : {}),
    ...(origin ? { origin } : {}),
    ...(authorization ? { authorization: authorization.trim() } : {}),
    ...(cookie ? { cookie } : {}),
  });
}

export function redactCollaborationProductionSecurityValue(
  value: string
): string {
  return value
    .replace(JWT_LIKE, "[REDACTED-JWT]")
    .replace(CONNECTION_STRING, "[REDACTED-CONNECTION-STRING]")
    .replace(AUTHORIZATION_VALUE, "[REDACTED-AUTHORIZATION]")
    .replace(COOKIE_PAIR, (_match, key: string) => `${key}=[REDACTED-COOKIE]`);
}

export function redactCollaborationProductionSecurityRecord(
  value: Readonly<Record<string, unknown>>
): Readonly<Record<string, string | number | boolean | null>> {
  const result: Record<string, string | number | boolean | null> = {};
  for (const [key, item] of Object.entries(value)) {
    if (item === null || typeof item === "boolean" || typeof item === "number") {
      result[key] = item;
      continue;
    }
    if (typeof item === "string") {
      result[key] = redactCollaborationProductionSecurityValue(item).slice(0, 256);
      continue;
    }
  }
  return deepFreezeCanonical(result);
}

export function createBoundedCollaborationCache<T>(maxSize: number) {
  if (!Number.isSafeInteger(maxSize) || maxSize < 1) {
    throw new TypeError("maxSize must be a positive integer");
  }
  const entries = new Map<string, T>();
  return Object.freeze({
    get(key: string) {
      return entries.get(key);
    },
    set(key: string, value: T) {
      if (entries.has(key)) entries.delete(key);
      entries.set(key, value);
      while (entries.size > maxSize) {
        const oldest = entries.keys().next().value;
        if (oldest === undefined) break;
        entries.delete(oldest);
      }
    },
    size() {
      return entries.size;
    },
  });
}

export function createBoundedCollaborationMessageQueue<T>(maxSize: number) {
  if (!Number.isSafeInteger(maxSize) || maxSize < 1) {
    throw new TypeError("maxSize must be a positive integer");
  }
  const queue: T[] = [];
  return Object.freeze({
    enqueue(value: T) {
      queue.push(value);
      while (queue.length > maxSize) queue.shift();
    },
    drain() {
      const drained = queue.splice(0, queue.length);
      return Object.freeze(drained);
    },
    size() {
      return queue.length;
    },
  });
}

export function createBoundedCollaborationHandshakeRegistry(maxPending: number) {
  if (!Number.isSafeInteger(maxPending) || maxPending < 1) {
    throw new TypeError("maxPending must be a positive integer");
  }
  const pending = new Map<string, number>();
  return Object.freeze({
    begin(connectionId: string, nowUnixMs: number) {
      if (pending.size >= maxPending) {
        return Object.freeze({ allowed: false as const, reason: "pending_capacity" });
      }
      pending.set(connectionId, nowUnixMs);
      return Object.freeze({ allowed: true as const });
    },
    complete(connectionId: string) {
      pending.delete(connectionId);
    },
    pendingCount() {
      return pending.size;
    },
  });
}

export function createCollaborationHandshakeRateLimiter(input?: {
  limiter?: CollaborationRateLimiter;
  policy?: CollaborationProductionSecurityPolicy;
}) {
  const limiter =
    input?.limiter ?? createCollaborationFixedWindowRateLimiter();
  const policy =
    input?.policy ?? createCollaborationProductionSecurityPolicy();

  return Object.freeze({
    evaluate(inputEval: {
      nowUnixMs: number;
      accountId?: string;
      projectId?: string;
      clientIp?: string;
    }): CollaborationHandshakeRateLimitResult {
      const scopes: Array<{
        scope: "account" | "project" | "ip";
        key: string;
        limit: number;
        windowMs: number;
      }> = [];
      if (inputEval.accountId) {
        scopes.push({
          scope: "account",
          key: `handshake:account:${inputEval.accountId}`,
          ...policy.handshakeRateLimits.perAccount,
        });
      }
      if (inputEval.projectId) {
        scopes.push({
          scope: "project",
          key: `handshake:project:${inputEval.projectId}`,
          ...policy.handshakeRateLimits.perProject,
        });
      }
      if (inputEval.clientIp) {
        scopes.push({
          scope: "ip",
          key: `handshake:ip:${inputEval.clientIp}`,
          ...policy.handshakeRateLimits.perIp,
        });
      }
      for (const scope of scopes) {
        const decision = limiter.consume({
          key: scope.key,
          nowUnixMs: inputEval.nowUnixMs,
          limit: scope.limit,
          windowMs: scope.windowMs,
        });
        if (!decision.allowed) {
          return Object.freeze({
            allowed: false,
            scope: scope.scope,
            retryAfterMs: decision.retryAfterMs,
          });
        }
      }
      return Object.freeze({ allowed: true, scope: "none", retryAfterMs: 0 });
    },
  });
}

export function evaluateCollaborationClockSkew(input: {
  clientTimestampUnixMs: number;
  serverNowUnixMs: number;
  maxSkewMs?: number;
}): CollaborationClockSkewResult {
  const maxSkewMs = input.maxSkewMs ?? DEFAULT_COLLABORATION_MAX_CLOCK_SKEW_MS;
  const skewMs = Math.abs(input.clientTimestampUnixMs - input.serverNowUnixMs);
  return Object.freeze({
    allowed: skewMs <= maxSkewMs,
    skewMs,
  });
}

export function createCollaborationReplayPolicy(maxCacheSize?: number) {
  const cache = createBoundedCollaborationCache<boolean>(
    maxCacheSize ?? DEFAULT_COLLABORATION_MAX_REPLAY_CACHE_SIZE
  );
  return Object.freeze({
    evaluate(eventId: string): CollaborationReplayPolicyResult {
      if (cache.get(eventId)) {
        return Object.freeze({ allowed: false, duplicate: true });
      }
      cache.set(eventId, true);
      return Object.freeze({ allowed: true, duplicate: false });
    },
    size() {
      return cache.size();
    },
  });
}

export function rejectMalformedCollaborationFrame(
  serializedFrame: string,
  maxFrameBytes: number
): CollaborationMalformedFrameResult {
  if (utf8ByteLength(serializedFrame) > maxFrameBytes) {
    return Object.freeze({
      accepted: false,
      code: "FRAME_TOO_LARGE",
    });
  }
  const parsed = parseCollaborationFrame(serializedFrame, maxFrameBytes);
  if (!parsed.ok) {
    return Object.freeze({
      accepted: false,
      code: parsed.diagnostics[0]?.code ?? "FRAME_INVALID",
    });
  }
  return Object.freeze({ accepted: true, code: "FRAME_OK" });
}

export function evaluateCollaborationProductionReadiness(input: {
  schemaCompatible: boolean;
  authKeysUsable: boolean;
  signingKeysUsable: boolean;
  repositoryReachable: boolean;
  fanoutSubscriptionReady: boolean;
  recoverySmokePassed: boolean;
}): CollaborationProductionReadiness {
  const checks = Object.freeze([
    Object.freeze({
      id: "schema.compatible",
      passed: input.schemaCompatible,
    }),
    Object.freeze({
      id: "auth.keys.usable",
      passed: input.authKeysUsable,
    }),
    Object.freeze({
      id: "signing.keys.usable",
      passed: input.signingKeysUsable,
    }),
    Object.freeze({
      id: "repository.reachable",
      passed: input.repositoryReachable,
    }),
    Object.freeze({
      id: "fanout.subscription.ready",
      passed: input.fanoutSubscriptionReady,
    }),
    Object.freeze({
      id: "recovery.smoke.passed",
      passed: input.recoverySmokePassed,
    }),
  ]);
  return deepFreezeCanonical({
    ready: checks.every((check) => check.passed),
    checks,
  });
}

export function scanCollaborationProductionSecurityProjection(
  value: unknown
): readonly string[] {
  const serialized = stableJsonStringify(value).toLowerCase();
  const forbidden = [
    "postgresql://",
    "redis://",
    "bearer ",
    "set-cookie",
    "eyj",
    "private_key",
    "public_key",
    "invitation_token",
    "notationpayload",
    "scorepayload",
  ];
  const issues: string[] = [];
  for (const token of forbidden) {
    if (serialized.includes(token)) {
      issues.push(`Forbidden production security content detected: ${token}`);
    }
  }
  return Object.freeze(issues);
}
