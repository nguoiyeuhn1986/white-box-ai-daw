/**
 * Phase 6.7 — Derive canonical plugin descriptor IDs (never from filesystem path).
 */

import type { AudioPluginDescriptorId } from "./identity";
import { asAudioPluginDescriptorId } from "./identity";

export function derivedAudioPluginDescriptorId(input: {
  format: "vst3";
  vendor: string;
  name: string;
  classId: string;
}): AudioPluginDescriptorId {
  const normalized = [
    input.format,
    input.vendor.trim().toLowerCase(),
    input.name.trim().toLowerCase(),
    input.classId.trim().toLowerCase(),
  ].join(":");
  return asAudioPluginDescriptorId(normalized);
}
