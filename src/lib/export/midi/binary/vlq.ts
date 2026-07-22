/**
 * Phase 7.3 — MIDI variable-length quantity encoding.
 */

export function encodeVlq(value: number): readonly number[] {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`Invalid VLQ value: ${value}`);
  }
  if (value === 0) return Object.freeze([0]);
  const bytes: number[] = [];
  let current = value;
  while (current > 0) {
    bytes.unshift(current & 0x7f);
    current >>= 7;
  }
  for (let i = 0; i < bytes.length - 1; i++) {
    bytes[i]! |= 0x80;
  }
  return Object.freeze(bytes);
}

export function decodeVlq(
  bytes: Uint8Array,
  offset = 0
): { value: number; nextOffset: number } {
  let value = 0;
  let index = offset;
  while (index < bytes.length) {
    const byte = bytes[index]!;
    value = (value << 7) | (byte & 0x7f);
    index += 1;
    if ((byte & 0x80) === 0) break;
  }
  if (index > bytes.length) {
    throw new Error("Truncated VLQ");
  }
  return { value, nextOffset: index };
}
