/**
 * Phase 6.8 — Offline audio render pipeline orchestrator.
 */

import type { InstrumentDefinition, InstrumentId } from "@/types/orchestralScore";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  sortPlaybackDiagnostics,
  type PlaybackDiagnostic,
} from "./diagnostics";
import {
  projectionHasBlockingErrors,
  validatePlaybackProjection,
} from "./validatePlaybackProjection";
import type { PlaybackInterpretation } from "./interpretationTypes";
import type { PlaybackProjection } from "./types";
import type { PlaybackRoutingGraph } from "./routingGraphTypes";
import type { SampleLibraryRegistry } from "./sampleLibraryTypes";
import { findLibraryInstrumentForCanonicalId } from "./builtinMockSampleLibrary";
import { resolveSampleArticulation } from "./resolveSampleArticulation";
import type { PlaybackTempoMap } from "./tempoMapTypes";
import { scorePositionToSeconds } from "./timeConversion";
import {
  buildOfflineSchedulePlan,
  commandsForRoutingTarget,
  uniqueRoutingTargetsFromCommands,
} from "./offlineScheduler";
import type { OfflineRenderBackend } from "./offlineRenderBackendTypes";
import {
  collectStemPeaks,
  mixOfflineTargetBuffers,
  mergeCollectedPeaks,
} from "./offlineMixerGraph";
import {
  analyzeStereoBuffer,
  applyPeakNormalization,
  createSilentStereoBuffer,
  findSilenceTailFrames,
  mergeClippingCounts,
  type StereoPcmBuffer,
} from "./pcmBufferTypes";
import { encodeStereoBufferToWav } from "./wavEncoder";
import { validateOfflineRenderBuffer } from "./validateOfflineRenderOutput";
import { buildOfflineAudioRenderManifest } from "./offlineRenderManifest";
import type {
  OfflineRenderFileWriter,
  OfflineRenderFileWriteRequest,
} from "./offlineFileWriter";
import type {
  OfflineAudioRenderRequest,
  OfflineRenderCancellationToken,
  OfflineRenderOutputFile,
  OfflineRenderPeakMonitoring,
  OfflineRenderPipelineResult,
  OfflineRenderProgress,
  OfflineRenderTailPolicy,
} from "./offlineRenderTypes";
import type { PlaybackRoutingTargetId } from "./identity";

export const DEFAULT_OFFLINE_BLOCK_SIZE = 4096;

export type OfflineRenderPipelineInput = {
  readonly request: OfflineAudioRenderRequest;
  readonly projection: PlaybackProjection;
  readonly interpretation: PlaybackInterpretation;
  readonly tempoMap: PlaybackTempoMap;
  readonly routingGraph: PlaybackRoutingGraph;
  readonly routingTargets: Readonly<Record<string, PlaybackRoutingTargetId>>;
  readonly instruments: readonly InstrumentDefinition[];
  readonly sampleRegistry: SampleLibraryRegistry;
  readonly backend: OfflineRenderBackend;
  readonly fileWriter?: OfflineRenderFileWriter;
  readonly writeRequest?: OfflineRenderFileWriteRequest;
  readonly masterGainDb?: number;
  readonly blockSize?: number;
  readonly onProgress?: (progress: OfflineRenderProgress) => void;
  readonly cancellation?: OfflineRenderCancellationToken;
};

function reportProgress(
  onProgress: OfflineRenderPipelineInput["onProgress"],
  progress: OfflineRenderProgress
): void {
  onProgress?.(progress);
}

function resolveRangeSeconds(input: {
  request: OfflineAudioRenderRequest;
  tempoMap: PlaybackTempoMap;
}): { startSeconds: number; endSeconds: number } {
  return {
    startSeconds: scorePositionToSeconds(
      input.tempoMap,
      input.request.range.startOffset
    ),
    endSeconds: scorePositionToSeconds(
      input.tempoMap,
      input.request.range.endOffset
    ),
  };
}

function resolveCanonicalInstrumentId(
  instruments: readonly InstrumentDefinition[],
  instrumentId: string
): string {
  const definition = instruments.find(
    (inst) => String(inst.id) === String(instrumentId)
  );
  return definition?.templateKey ?? instrumentId;
}

function lookupRegistryInstrumentId(
  registry: SampleLibraryRegistry,
  instruments: readonly InstrumentDefinition[],
  instrumentId: string
): string {
  const canonicalId = resolveCanonicalInstrumentId(instruments, instrumentId);
  for (const library of Object.values(registry.libraries)) {
    const inst = findLibraryInstrumentForCanonicalId(
      library,
      canonicalId,
      instrumentId
    );
    if (inst) {
      return String(inst.canonicalInstrumentCandidates[0] ?? canonicalId);
    }
  }
  return canonicalId;
}

function buildSampleResolutions(input: {
  interpretation: PlaybackInterpretation;
  sampleRegistry: SampleLibraryRegistry;
  instruments: readonly InstrumentDefinition[];
}): Record<string, ReturnType<typeof resolveSampleArticulation>> {
  const resolutions: Record<string, ReturnType<typeof resolveSampleArticulation>> = {};
  for (const event of input.interpretation.events) {
    resolutions[String(event.sourceNoteId)] = resolveSampleArticulation({
      registry: input.sampleRegistry,
      note: event,
      registryInstrumentId: lookupRegistryInstrumentId(
        input.sampleRegistry,
        input.instruments,
        event.instrumentId
      ),
    });
  }
  return resolutions;
}

function validatePluginAvailability(
  sampleResolutions: Record<string, ReturnType<typeof resolveSampleArticulation>>
): PlaybackDiagnostic[] {
  const diagnostics: PlaybackDiagnostic[] = [];
  for (const [noteId, resolution] of Object.entries(sampleResolutions)) {
    if (!resolution.resolved) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_PLUGIN_UNAVAILABLE,
          "error",
          "Required sample/plugin assignment unavailable for offline render",
          [noteId]
        )
      );
    }
  }
  return diagnostics;
}

function renderTargetBuffer(input: {
  backend: OfflineRenderBackend;
  scheduleCommands: ReturnType<typeof buildOfflineSchedulePlan>["commands"];
  routingTargetId: PlaybackRoutingTargetId;
  frameCount: number;
  sampleRate: number;
  rangeStartSeconds: number;
  blockSize: number;
  cancellation?: OfflineRenderCancellationToken;
  onBlockRendered?: (completedFrames: number) => void;
}): {
  buffer: StereoPcmBuffer;
  peak: { left: number; right: number };
  clippingCount: number;
} {
  const targetCommands = commandsForRoutingTarget(
    input.scheduleCommands,
    input.routingTargetId
  );
  const buffer = createSilentStereoBuffer({
    frameCount: input.frameCount,
    sampleRate: input.sampleRate,
  });
  let peak = { left: 0, right: 0 };
  let clippingCount = 0;

  for (let blockStart = 0; blockStart < input.frameCount; blockStart += input.blockSize) {
    if (input.cancellation?.cancelled) break;
    const blockFrameCount = Math.min(input.blockSize, input.frameCount - blockStart);
    const block = input.backend.renderBlock({
      commands: targetCommands,
      routingTargetId: input.routingTargetId,
      blockStartFrame: blockStart,
      blockFrameCount,
      sampleRate: input.sampleRate,
      rangeStartSeconds: input.rangeStartSeconds,
    });
    for (let i = 0; i < blockFrameCount; i++) {
      buffer.left[blockStart + i] = block.left[i] ?? 0;
      buffer.right[blockStart + i] = block.right[i] ?? 0;
    }
    peak = mergeCollectedPeaks(peak, { left: block.peakLeft, right: block.peakRight });
    clippingCount = mergeClippingCounts(clippingCount, block.clippingCount);
    input.onBlockRendered?.(blockStart + blockFrameCount);
  }

  return { buffer, peak, clippingCount };
}

function encodeOutputFiles(input: {
  request: OfflineAudioRenderRequest;
  mixed: ReturnType<typeof mixOfflineTargetBuffers>;
  backend: OfflineRenderBackend;
  valid: boolean;
}): {
  files: OfflineRenderOutputFile[];
  diagnostics: PlaybackDiagnostic[];
  normalizationGainLinear: number;
  clippingCount: number;
} {
  const diagnostics: PlaybackDiagnostic[] = [];
  const files: OfflineRenderOutputFile[] = [];
  const capabilities = input.backend.getCapabilities();
  const { output } = input.request;
  let normalizationGainLinear = 1;
  let clippingCount = 0;

  const pushFile = (
    role: OfflineRenderOutputFile["role"],
    stemId: string,
    buffer: StereoPcmBuffer
  ) => {
    const analysis = analyzeStereoBuffer(buffer);
    clippingCount = mergeClippingCounts(clippingCount, analysis.clippingCount);
    const outputBuffer = {
      ...buffer,
      left: buffer.left.slice(),
      right: buffer.right.slice(),
    };
    if (output.normalize === "peak") {
      normalizationGainLinear = applyPeakNormalization(outputBuffer);
    }
    files.push(
      Object.freeze({
        role,
        stemId,
        format: "wav",
        data: encodeStereoBufferToWav({ buffer: outputBuffer, bitDepth: output.bitDepth }),
        frameCount: outputBuffer.frameCount,
        sampleRate: output.sampleRate,
        bitDepth: output.bitDepth,
        channels: 2,
        valid: input.valid,
      })
    );
  };

  if (!capabilities.supportedFormats.includes(output.format)) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_FORMAT_UNSUPPORTED,
        "error",
        `Format ${output.format} is not supported by backend`,
        []
      )
    );
    return {
      files: Object.freeze(files),
      diagnostics,
      normalizationGainLinear,
      clippingCount,
    };
  }

  pushFile("master", "master", input.mixed.master);

  if (output.stemPolicy === "masterOnly") {
    return { files: Object.freeze(files), diagnostics, normalizationGainLinear, clippingCount };
  }

  if (!capabilities.supportsStems) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_STEM_UNSUPPORTED,
        "warning",
        "Backend does not support stem output; master only written",
        [output.stemPolicy]
      )
    );
    return { files: Object.freeze(files), diagnostics, normalizationGainLinear, clippingCount };
  }

  if (!capabilities.supportedStemPolicies.includes(output.stemPolicy)) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_STEM_UNSUPPORTED,
        "warning",
        `Stem policy ${output.stemPolicy} not supported by backend`,
        [output.stemPolicy]
      )
    );
    return { files: Object.freeze(files), diagnostics, normalizationGainLinear, clippingCount };
  }

  if (output.stemPolicy === "familyStems") {
    for (const [family, buffer] of Object.entries(input.mixed.familyStems)) {
      pushFile("familyStem", family, buffer);
    }
  }
  if (output.stemPolicy === "instrumentStems") {
    for (const [instrumentId, buffer] of Object.entries(input.mixed.instrumentStems)) {
      pushFile("instrumentStem", instrumentId, buffer);
    }
  }

  return { files: Object.freeze(files), diagnostics, normalizationGainLinear, clippingCount };
}

function trimUntilSilenceTail(
  mixed: ReturnType<typeof mixOfflineTargetBuffers>,
  input: {
    tailPolicy: OfflineRenderTailPolicy;
    rangeEndFrame: number;
    sampleRate: number;
  }
): { mixed: ReturnType<typeof mixOfflineTargetBuffers>; diagnostics: PlaybackDiagnostic[] } {
  if (input.tailPolicy.mode !== "untilSilence") {
    return { mixed, diagnostics: [] };
  }
  const tail = findSilenceTailFrames(mixed.master, {
    rangeEndFrame: input.rangeEndFrame,
    thresholdLinear: input.tailPolicy.thresholdLinear,
    requiredQuietFrames: Math.ceil(
      input.tailPolicy.requiredQuietSeconds * input.sampleRate
    ),
    maximumTailFrames: Math.ceil(
      input.tailPolicy.maximumTailSeconds * input.sampleRate
    ),
  });
  const diagnostics: PlaybackDiagnostic[] = [];
  if (tail.timedOut) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_TAIL_TIMEOUT,
        "warning",
        "Until-silence tail reached maximum duration",
        []
      )
    );
  }
  const frameCount = input.rangeEndFrame + tail.tailFrames;
  const trim = (buffer: StereoPcmBuffer): StereoPcmBuffer =>
    Object.freeze({
      left: buffer.left.slice(0, frameCount),
      right: buffer.right.slice(0, frameCount),
      frameCount,
      sampleRate: buffer.sampleRate,
    });
  return {
    mixed: Object.freeze({
      master: trim(mixed.master),
      familyStems: Object.freeze(
        Object.fromEntries(
          Object.entries(mixed.familyStems).map(([key, buffer]) => [key, trim(buffer)])
        )
      ),
      instrumentStems: Object.freeze(
        Object.fromEntries(
          Object.entries(mixed.instrumentStems).map(([key, buffer]) => [key, trim(buffer)])
        )
      ),
    }),
    diagnostics,
  };
}

export async function runOfflineAudioRenderPipeline(
  input: OfflineRenderPipelineInput
): Promise<OfflineRenderPipelineResult> {
  const diagnostics: PlaybackDiagnostic[] = [];
  const blockSize = input.blockSize ?? DEFAULT_OFFLINE_BLOCK_SIZE;
  const latency = input.backend.getLatency();

  reportProgress(input.onProgress, {
    completedFrames: 0,
    totalFrames: 0,
    peakLeft: 0,
    peakRight: 0,
    state: "preparing",
  });

  if (input.request.sourceFingerprint !== input.projection.sourceFingerprint) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_SOURCE_STALE,
        "error",
        "Offline render source fingerprint is stale",
        [input.request.documentId]
      )
    );
    return finalizeResult(input, "failed", [], diagnostics, 0, 0, emptyPeakMonitoring(), latency);
  }

  if (input.request.sourceRevision !== input.projection.sourceRevision) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_SOURCE_STALE,
        "error",
        "Offline render source revision is stale",
        [String(input.request.sourceRevision), String(input.projection.sourceRevision)]
      )
    );
    return finalizeResult(input, "failed", [], diagnostics, 0, 0, emptyPeakMonitoring(), latency);
  }

  if (projectionHasBlockingErrors(validatePlaybackProjection(input.projection))) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_PROJECTION_INVALID,
        "error",
        "Playback projection has blocking errors",
        [String(input.request.playbackProjectionId)]
      )
    );
    return finalizeResult(input, "failed", [], diagnostics, 0, 0, emptyPeakMonitoring(), latency);
  }

  const sampleResolutions = buildSampleResolutions({
    interpretation: input.interpretation,
    sampleRegistry: input.sampleRegistry,
    instruments: input.instruments,
  });
  diagnostics.push(...validatePluginAvailability(sampleResolutions));
  if (
    diagnostics.some((d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_PLUGIN_UNAVAILABLE)
  ) {
    return finalizeResult(input, "failed", [], diagnostics, 0, 0, emptyPeakMonitoring(), latency);
  }

  if (input.cancellation?.cancelled) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_CANCELLED,
        "info",
        "Offline render cancelled before rendering began",
        [String(input.request.id)]
      )
    );
    await input.backend.dispose();
    return finalizeResult(
      input,
      "cancelled",
      [],
      diagnostics,
      0,
      0,
      emptyPeakMonitoring(),
      latency
    );
  }

  const { startSeconds, endSeconds } = resolveRangeSeconds({
    request: input.request,
    tempoMap: input.tempoMap,
  });

  const schedule = buildOfflineSchedulePlan({
    events: input.interpretation.events,
    tempoMap: input.tempoMap,
    routingTargets: input.routingTargets,
    sampleResolutions,
    rangeStartSeconds: startSeconds,
    rangeEndSeconds: endSeconds,
    tailPolicy: input.request.tailPolicy,
    latency,
  });
  diagnostics.push(...schedule.diagnostics);

  if (
    schedule.diagnostics.some(
      (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_RANGE_INVALID
    )
  ) {
    return finalizeResult(input, "failed", [], diagnostics, 0, 0, emptyPeakMonitoring(), latency);
  }

  const rangeStartFrame = Math.floor(schedule.rangeStartSeconds * input.request.output.sampleRate);
  const rangeEndFrame = Math.ceil(schedule.rangeEndSeconds * input.request.output.sampleRate);
  let totalFrames = Math.max(
    0,
    Math.ceil(schedule.renderEndSeconds * input.request.output.sampleRate) - rangeStartFrame
  );

  await input.backend.prepare({
    sampleRate: input.request.output.sampleRate,
    blockSize,
    deterministicRandomSeed: input.request.deterministicRandomSeed,
  });

  const backendReady =
    "prepared" in input.backend
      ? Boolean((input.backend as { prepared: boolean }).prepared)
      : true;
  if (!backendReady || input.backend.getDescriptor().includes("unavailable")) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_BACKEND_UNAVAILABLE,
        "error",
        "Offline render backend is not prepared",
        []
      )
    );
    await input.backend.dispose();
    return finalizeResult(input, "failed", [], diagnostics, 0, totalFrames, emptyPeakMonitoring(), latency);
  }

  const routingTargets = uniqueRoutingTargetsFromCommands(schedule.commands);
  const targetBuffers: Record<
    string,
    {
      buffer: StereoPcmBuffer;
      instrumentId: InstrumentId;
      instrumentFamily: import("@/types/orchestralScore").InstrumentFamily;
    }
  > = {};

  let completedFrames = 0;
  let masterPeak = { left: 0, right: 0 };
  let clippingCount = 0;

  reportProgress(input.onProgress, {
    completedFrames: 0,
    totalFrames,
    peakLeft: 0,
    peakRight: 0,
    state: "rendering",
  });

  for (const routingTargetId of routingTargets) {
    if (input.cancellation?.cancelled) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_CANCELLED,
          "info",
          "Offline render cancelled during target rendering",
          [String(input.request.id)]
        )
      );
      await input.backend.stop();
      await input.backend.dispose();
      if (input.fileWriter && input.writeRequest) {
        await input.fileWriter.disposeIncomplete([]);
      }
      return finalizeResult(
        input,
        "cancelled",
        [],
        diagnostics,
        completedFrames,
        totalFrames,
        emptyPeakMonitoring(),
        latency
      );
    }

    const instrumentId = schedule.commands.find(
      (c) => c.ref && String(c.ref.routingTargetId) === String(routingTargetId)
    )?.ref?.instrumentId;
    if (!instrumentId) continue;

    const rendered = renderTargetBuffer({
      backend: input.backend,
      scheduleCommands: schedule.commands,
      routingTargetId,
      frameCount: totalFrames,
      sampleRate: input.request.output.sampleRate,
      rangeStartSeconds: schedule.rangeStartSeconds,
      blockSize,
      cancellation: input.cancellation,
      onBlockRendered: (frames) => {
        completedFrames = frames;
        reportProgress(input.onProgress, {
          completedFrames,
          totalFrames,
          peakLeft: masterPeak.left,
          peakRight: masterPeak.right,
          state: "rendering",
        });
      },
    });
    masterPeak = mergeCollectedPeaks(masterPeak, rendered.peak);
    clippingCount = mergeClippingCounts(clippingCount, rendered.clippingCount);
    targetBuffers[String(routingTargetId)] = {
      buffer: rendered.buffer,
      instrumentId,
      instrumentFamily:
        input.instruments.find((inst) => String(inst.id) === String(instrumentId))
          ?.family ?? "strings",
    };
  }

  let mixed = mixOfflineTargetBuffers({
    graph: input.routingGraph,
    masterGainDb: input.masterGainDb,
    targetBuffers,
    stemPolicy: input.request.output.stemPolicy,
  });

  const trimmed = trimUntilSilenceTail(mixed, {
    tailPolicy: input.request.tailPolicy,
    rangeEndFrame: rangeEndFrame - rangeStartFrame,
    sampleRate: input.request.output.sampleRate,
  });
  mixed = trimmed.mixed;
  diagnostics.push(...trimmed.diagnostics);
  totalFrames = mixed.master.frameCount;

  const peaks = collectStemPeaks(mixed);
  const masterAnalysis = analyzeStereoBuffer(mixed.master);
  clippingCount = mergeClippingCounts(clippingCount, masterAnalysis.clippingCount);
  if (clippingCount > 0) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_CLIPPING,
        "warning",
        `Offline render detected ${clippingCount} clipped samples`,
        [String(clippingCount)]
      )
    );
  }

  const peakMonitoring: OfflineRenderPeakMonitoring = Object.freeze({
    peakLeft: peaks.master.left,
    peakRight: peaks.master.right,
    clippingCount,
    normalizationGainLinear: 1,
    stemPeaks: Object.freeze({ ...peaks.stemPeaks }),
  });

  reportProgress(input.onProgress, {
    completedFrames: totalFrames,
    totalFrames,
    peakLeft: peakMonitoring.peakLeft,
    peakRight: peakMonitoring.peakRight,
    state: "finalizing",
  });

  diagnostics.push(
    ...validateOfflineRenderBuffer({
      buffer: mixed.master,
      expectedFrameCount: totalFrames,
      expectedSampleRate: input.request.output.sampleRate,
    })
  );

  if (
    diagnostics.some(
      (d) =>
        d.severity === "error" &&
        d.code === PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_OUTPUT_INVALID
    )
  ) {
    await input.backend.dispose();
    return finalizeResult(
      input,
      "failed",
      [],
      diagnostics,
      completedFrames,
      totalFrames,
      peakMonitoring,
      latency
    );
  }

  const encoded = encodeOutputFiles({
    request: input.request,
    mixed,
    backend: input.backend,
    valid: true,
  });
  diagnostics.push(...encoded.diagnostics);
  const peakWithNormalization: OfflineRenderPeakMonitoring = Object.freeze({
    ...peakMonitoring,
    normalizationGainLinear: encoded.normalizationGainLinear,
  });

  let files = encoded.files;
  if (input.fileWriter && input.writeRequest) {
    const writeDiagnostics = input.fileWriter.validateDestination(input.writeRequest);
    diagnostics.push(...writeDiagnostics);
    if (writeDiagnostics.some((d) => d.severity === "error")) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_WRITE_FAILED,
          "error",
          "Offline render file write validation failed",
          []
        )
      );
      await input.backend.dispose();
      return finalizeResult(
        input,
        "failed",
        markFilesInvalid(files),
        diagnostics,
        completedFrames,
        totalFrames,
        peakWithNormalization,
        latency
      );
    }
    const writeResult = await input.fileWriter.writeFiles({
      ...input.writeRequest,
      files,
    });
    diagnostics.push(...writeResult.diagnostics);
    if (writeResult.diagnostics.some((d) => d.severity === "error")) {
      await input.fileWriter.disposeIncomplete(
        writeResult.written.map((record) => record.path)
      );
      await input.backend.dispose();
      return finalizeResult(
        input,
        "failed",
        markFilesInvalid(files),
        diagnostics,
        completedFrames,
        totalFrames,
        peakWithNormalization,
        latency
      );
    }
  }

  await input.backend.dispose();

  reportProgress(input.onProgress, {
    completedFrames: totalFrames,
    totalFrames,
    peakLeft: peakWithNormalization.peakLeft,
    peakRight: peakWithNormalization.peakRight,
    state: "completed",
  });

  return finalizeResult(
    input,
    "complete",
    files,
    diagnostics,
    totalFrames,
    totalFrames,
    peakWithNormalization,
    latency
  );
}

function markFilesInvalid(
  files: readonly OfflineRenderOutputFile[]
): readonly OfflineRenderOutputFile[] {
  return Object.freeze(
    files.map((file) =>
      Object.freeze({
        ...file,
        valid: false,
        data: new Uint8Array(0),
      })
    )
  );
}

function emptyPeakMonitoring(): OfflineRenderPeakMonitoring {
  return Object.freeze({
    peakLeft: 0,
    peakRight: 0,
    clippingCount: 0,
    normalizationGainLinear: 1,
    stemPeaks: Object.freeze({}),
  });
}

function finalizeResult(
  input: OfflineRenderPipelineInput,
  status: OfflineRenderPipelineResult["status"],
  files: readonly OfflineRenderOutputFile[],
  diagnostics: PlaybackDiagnostic[],
  completedFrames: number,
  totalFrames: number,
  peakMonitoring: OfflineRenderPeakMonitoring,
  latency: ReturnType<OfflineRenderBackend["getLatency"]>
): OfflineRenderPipelineResult {
  const sortedDiagnostics = sortPlaybackDiagnostics(diagnostics);
  const durationSeconds =
    totalFrames > 0 ? totalFrames / input.request.output.sampleRate : 0;
  const manifest = buildOfflineAudioRenderManifest({
    request: input.request,
    durationSeconds,
    backendDescriptor: input.backend.getDescriptor(),
    pluginDescriptors: input.backend.getPluginDescriptors(),
    outputFiles: files,
    diagnostics: sortedDiagnostics,
    latencyCompensationSeconds: latency.totalCompensationSeconds,
  });

  if (status === "cancelled" || status === "failed") {
    reportProgress(input.onProgress, {
      completedFrames,
      totalFrames,
      peakLeft: peakMonitoring.peakLeft,
      peakRight: peakMonitoring.peakRight,
      state: status,
    });
  }

  return Object.freeze({
    requestId: input.request.id,
    status,
    files,
    manifest,
    peakMonitoring,
    diagnostics: sortedDiagnostics,
    completedFrames,
    totalFrames,
  });
}
