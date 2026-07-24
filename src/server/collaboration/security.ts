/**
 * Phase 9.9 — Small, deterministic server security primitives.
 */

import { deepFreezeCanonical } from "@/lib/collaboration";

export type CollaborationRateLimitDecision = Readonly<{
  allowed: boolean;
  remaining: number;
  retryAfterMs: number;
}>;

export type CollaborationRateLimiter = Readonly<{
  consume(input: {
    key: string;
    nowUnixMs: number;
    limit: number;
    windowMs: number;
  }): CollaborationRateLimitDecision;
  prune(nowUnixMs: number): number;
}>;

export function createCollaborationFixedWindowRateLimiter(): CollaborationRateLimiter {
  const windows = new Map<
    string,
    { windowStartedAtUnixMs: number; windowMs: number; count: number }
  >();
  return {
    consume(input) {
      if (
        !input.key ||
        !Number.isSafeInteger(input.nowUnixMs) ||
        input.nowUnixMs < 0 ||
        !Number.isSafeInteger(input.limit) ||
        input.limit < 1 ||
        !Number.isSafeInteger(input.windowMs) ||
        input.windowMs < 1
      ) {
        throw new TypeError("Invalid collaboration rate-limit input");
      }
      const current = windows.get(input.key);
      const expired =
        !current ||
        current.windowMs !== input.windowMs ||
        input.nowUnixMs - current.windowStartedAtUnixMs >= input.windowMs;
      const window = expired
        ? {
            windowStartedAtUnixMs: input.nowUnixMs,
            windowMs: input.windowMs,
            count: 0,
          }
        : current;
      if (window.count >= input.limit) {
        return deepFreezeCanonical({
          allowed: false,
          remaining: 0,
          retryAfterMs: Math.max(
            1,
            input.windowMs -
              (input.nowUnixMs - window.windowStartedAtUnixMs)
          ),
        });
      }
      window.count += 1;
      windows.set(input.key, window);
      return deepFreezeCanonical({
        allowed: true,
        remaining: input.limit - window.count,
        retryAfterMs: 0,
      });
    },
    prune(nowUnixMs) {
      let removed = 0;
      for (const [key, window] of windows) {
        if (
          window.windowStartedAtUnixMs + window.windowMs <=
          nowUnixMs
        ) {
          windows.delete(key);
          removed += 1;
        }
      }
      return removed;
    },
  };
}

export function validateCollaborationRequestOrigin(input: {
  origin: string | null | undefined;
  allowedOrigins: readonly string[];
}): boolean {
  if (!input.origin) return false;
  let normalized: string;
  try {
    normalized = new URL(input.origin).origin;
  } catch {
    return false;
  }
  return input.allowedOrigins.some((candidate) => {
    try {
      return new URL(candidate).origin === normalized;
    } catch {
      return false;
    }
  });
}

const SENSITIVE_KEY =
  /(token|authorization|cookie|password|secret|credential|score|notation|payload)/i;

export function redactCollaborationOperationalMetadata(
  value: Readonly<Record<string, unknown>>
): Readonly<Record<string, string | number | boolean | null>> {
  const result: Record<string, string | number | boolean | null> = {};
  for (const [key, item] of Object.entries(value)) {
    if (SENSITIVE_KEY.test(key)) {
      result[key] = "[REDACTED]";
      continue;
    }
    if (
      item === null ||
      typeof item === "string" ||
      typeof item === "number" ||
      typeof item === "boolean"
    ) {
      result[key] =
        typeof item === "string" ? item.slice(0, 256) : item;
    }
  }
  return deepFreezeCanonical(result);
}

export function sanitizeCollaborationCloseReason(reason: string): string {
  return reason
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 120);
}
