/**
 * Phase 6.9 — Playback surface mutation and import allowlists.
 */

import {
  PLAYBACK_CONFIG_COMMAND_TYPES,
  playbackConfigCommandExcludedFromEditAllowlist,
} from "./playbackConfigCommands";
import {
  PLAYBACK_RUNTIME_COMMAND_TYPES,
  playbackRuntimeCommandExcludedFromEditAllowlist,
} from "./runtimeCommands";

export const PLAYBACK_SURFACE_UI_FILES = Object.freeze([
  "src/components/playback/PlaybackTransportBar.tsx",
  "src/components/playback/PlaybackMixerPanel.tsx",
  "src/components/playback/PlaybackInspectorSection.tsx",
  "src/components/playback/AudioSettingsDialog.tsx",
  "src/components/playback/OfflineRenderDialog.tsx",
  "src/components/playback/PlaybackDiagnosticsPanel.tsx",
  "src/hooks/usePlaybackSurfaceKeyboard.ts",
] as const);

export const PLAYBACK_SURFACE_ADAPTER_FILES = Object.freeze([
  "src/lib/playback/playbackSurfaceAdapter.ts",
  "src/lib/playback/playbackSurfaceStore.ts",
  "src/lib/playback/playbackSurfacePersistence.ts",
  "src/lib/playback/playbackSurfaceDiagnostics.ts",
  "src/lib/playback/playbackKeyboardPolicy.ts",
  "src/lib/playback/playbackFollowPlayhead.ts",
  "src/lib/playback/playbackSurfacePolicy.ts",
] as const);

export const PLAYBACK_SURFACE_FORBIDDEN_UI_IMPORTS = Object.freeze([
  "tickRealtimeScheduler",
  "runOfflineAudioRenderPipeline",
  "buildPlaybackScheduleItems",
  "panicRealtimeScheduler",
  "dispatchPlaybackConfigCommand",
  "dispatchPlaybackRuntimeCommand",
] as const);

export function playbackSurfaceExcludedFromEditAllowlist(
  editAllowlist: readonly string[]
): boolean {
  return (
    playbackRuntimeCommandExcludedFromEditAllowlist(editAllowlist) &&
    playbackConfigCommandExcludedFromEditAllowlist(editAllowlist)
  );
}

export function listPlaybackSurfaceRuntimeCommands(): readonly string[] {
  return PLAYBACK_RUNTIME_COMMAND_TYPES;
}

export function listPlaybackSurfaceConfigCommands(): readonly string[] {
  return PLAYBACK_CONFIG_COMMAND_TYPES;
}
