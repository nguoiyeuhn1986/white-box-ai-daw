/**
 * Phase 6.7 — Quarantine registry for crash-tolerant plugin scanning.
 */

import type { AudioPluginDescriptorId } from "./identity";

export type PluginQuarantineRegistry = {
  has(descriptorId: AudioPluginDescriptorId): boolean;
  add(descriptorId: AudioPluginDescriptorId, reason: string): PluginQuarantineRegistry;
  entries(): ReadonlyMap<AudioPluginDescriptorId, string>;
};

export function createPluginQuarantineRegistry(
  initial?: ReadonlyMap<AudioPluginDescriptorId, string>
): PluginQuarantineRegistry {
  const map = new Map(initial ?? []);

  return Object.freeze({
    has(descriptorId: AudioPluginDescriptorId) {
      return map.has(descriptorId);
    },
    add(descriptorId: AudioPluginDescriptorId, reason: string) {
      const next = new Map(map);
      next.set(descriptorId, reason);
      return createPluginQuarantineRegistry(next);
    },
    entries() {
      return Object.freeze(new Map(map));
    },
  });
}
