/**
 * Phase 6.4 — Bounded routing graph parameter limits.
 */

export const ROUTING_GAIN_DB_MIN = -96;
export const ROUTING_GAIN_DB_MAX = 24;
export const ROUTING_PAN_MIN = -1;
export const ROUTING_PAN_MAX = 1;
export const ROUTING_SEND_LEVEL_DB_MIN = -96;
export const ROUTING_SEND_LEVEL_DB_MAX = 12;

export function isGainDbInRange(value: number): boolean {
  return (
    Number.isFinite(value) &&
    value >= ROUTING_GAIN_DB_MIN &&
    value <= ROUTING_GAIN_DB_MAX
  );
}

export function isPanInRange(value: number): boolean {
  return (
    Number.isFinite(value) &&
    value >= ROUTING_PAN_MIN &&
    value <= ROUTING_PAN_MAX
  );
}

export function isSendLevelDbInRange(value: number): boolean {
  return (
    Number.isFinite(value) &&
    value >= ROUTING_SEND_LEVEL_DB_MIN &&
    value <= ROUTING_SEND_LEVEL_DB_MAX
  );
}
