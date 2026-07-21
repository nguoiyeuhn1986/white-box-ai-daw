/**
 * Phase 6.8 — Offline render manifest builder.
 *
 * Does not embed the complete score document.
 */

import type { PlaybackDiagnostic } from "./diagnostics";
import type {
  OfflineAudioRenderManifest,
  OfflineAudioRenderRequest,
  OfflineRenderOutputFile,
  OfflineRenderPluginReference,
} from "./offlineRenderTypes";

export function buildOfflineAudioRenderManifest(input: {
  request: OfflineAudioRenderRequest;
  durationSeconds: number;
  backendDescriptor: string;
  pluginDescriptors: readonly OfflineRenderPluginReference[];
  outputFiles: readonly OfflineRenderOutputFile[];
  diagnostics: readonly PlaybackDiagnostic[];
  latencyCompensationSeconds: number;
}): OfflineAudioRenderManifest {
  return Object.freeze({
    requestId: input.request.id,
    documentId: input.request.documentId,
    sourceRevision: input.request.sourceRevision,
    sourceFingerprint: input.request.sourceFingerprint,
    playbackConfigurationId: input.request.playbackConfigurationId,
    sampleRate: input.request.output.sampleRate,
    bitDepth: input.request.output.bitDepth,
    durationSeconds: input.durationSeconds,
    backendDescriptor: input.backendDescriptor,
    pluginDescriptors: Object.freeze([...input.pluginDescriptors]),
    outputFiles: Object.freeze(
      input.outputFiles.map((file) =>
        Object.freeze({
          ...file,
          data: file.valid ? file.data : new Uint8Array(0),
        })
      )
    ),
    diagnostics: Object.freeze([...input.diagnostics]),
    latencyCompensationSeconds: input.latencyCompensationSeconds,
    deterministicRandomSeed: input.request.deterministicRandomSeed,
  });
}
