/**
 * Phase 6.7 — Built-in deterministic mock VST3 descriptors for tests.
 *
 * No filesystem paths, no native SDK, no score coupling.
 */

import { derivedAudioPluginDescriptorId } from "./descriptorId";
import type { AudioPluginDescriptor } from "./types";

const MOCK_SYNTH_CLASS_ID = "A1B2C3D4-E5F6-7890-ABCD-EF1234567890";
const MOCK_SAMPLER_CLASS_ID = "B2C3D4E5-F6A7-8901-BCDE-F12345678901";

export const MOCK_VST3_SYNTH: AudioPluginDescriptor = Object.freeze({
  id: derivedAudioPluginDescriptorId({
    format: "vst3",
    vendor: "WhiteBox",
    name: "MockSynth",
    classId: MOCK_SYNTH_CLASS_ID,
  }),
  format: "vst3",
  vendor: "WhiteBox",
  name: "MockSynth",
  version: "1.0.0",
  classId: MOCK_SYNTH_CLASS_ID,
  category: "Instrument|Synth",
  audioInputs: Object.freeze([]),
  audioOutputs: Object.freeze([Object.freeze({ name: "Main", channelCount: 2 })]),
  eventInputs: Object.freeze([
    Object.freeze({ name: "EventIn", supportsMidi: true }),
  ]),
  reportedLatencySamples: 0,
});

export const MOCK_VST3_SAMPLER: AudioPluginDescriptor = Object.freeze({
  id: derivedAudioPluginDescriptorId({
    format: "vst3",
    vendor: "WhiteBox",
    name: "MockSampler",
    classId: MOCK_SAMPLER_CLASS_ID,
  }),
  format: "vst3",
  vendor: "WhiteBox",
  name: "MockSampler",
  version: "1.0.0",
  classId: MOCK_SAMPLER_CLASS_ID,
  category: "Instrument|Sampler",
  audioInputs: Object.freeze([]),
  audioOutputs: Object.freeze([Object.freeze({ name: "Main", channelCount: 2 })]),
  eventInputs: Object.freeze([
    Object.freeze({ name: "EventIn", supportsMidi: true }),
  ]),
  reportedLatencySamples: 128,
});

export const BUILTIN_MOCK_VST3_DESCRIPTORS: readonly AudioPluginDescriptor[] =
  Object.freeze([MOCK_VST3_SYNTH, MOCK_VST3_SAMPLER]);

/** Descriptor ID that simulates a crash during scan. */
export const MOCK_CRASHING_VST3_DESCRIPTOR_ID = derivedAudioPluginDescriptorId({
  format: "vst3",
  vendor: "WhiteBox",
  name: "CrashPlugin",
  classId: "DEADBEEF-0000-0000-0000-000000000001",
});
