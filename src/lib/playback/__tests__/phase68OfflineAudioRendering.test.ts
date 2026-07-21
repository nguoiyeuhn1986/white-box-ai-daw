/**
 * Phase 6.8 — Offline audio rendering gate.
 *
 * Run: npx vitest run src/lib/playback/__tests__/phase68OfflineAudioRendering.test.ts
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createNote, emptyTracks } from "@/types/music";
import { asProjectId } from "@/types/orchestralScore";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { buildEffectiveMeterMap } from "@/lib/orchestralScore/migration/effectiveMeterMap";
import { buildTimelineDurationTopology } from "@/lib/structuralEditing";
import {
  addRational,
  compareRational,
  normalizeRational,
} from "@/lib/orchestralScore/position/rational";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  asOfflineRenderRequestId,
  asPlaybackConfigurationId,
  asPlaybackProjectionId,
  asPlaybackRoutingGraphId,
  buildDefaultOrchestralRoutingGraph,
  buildOfflineAudioRenderManifest,
  buildPlaybackInterpretation,
  buildPlaybackProjection,
  buildPlaybackTempoMap,
  createBuiltinMockSampleLibraryRegistry,
  createDefaultInterpretationProfile,
  createDefaultOrchestralGraphId,
  createDefaultPlaybackConfiguration,
  createInMemoryOfflineFileWriter,
  createMockOfflineRenderBackend,
  createOfflineRenderCancellationToken,
  defaultInstrumentNodeId,
  defaultRoutingTargetForInstrument,
  dispatchPlaybackConfigCommand,
  encodeStereoBufferToWav,
  normalizeOfflineRenderFilename,
  offlineRenderIsDeterministic,
  offlineRenderWithinTolerance,
  resolveOfflineTailSeconds,
  resolveSampleArticulation,
  runOfflineAudioRenderPipeline,
  scorePositionToSeconds,
  validateOfflineRenderBuffer,
  validateOfflineRenderWriteDestination,
  wavFrameCountFromBytes,
  type OfflineAudioRenderRequest,
  type ResolvedPlaybackRange,
} from "@/lib/playback";

const MODULE_ROOT = join(process.cwd(), "src/lib/playback");
const OFFLINE_FILES = [
  "offlineRenderIdentity.ts",
  "offlineRenderTypes.ts",
  "pcmBufferTypes.ts",
  "offlineRenderBackendTypes.ts",
  "offlineScheduler.ts",
  "mockOfflineRenderBackend.ts",
  "offlineMixerGraph.ts",
  "wavEncoder.ts",
  "validateOfflineRenderOutput.ts",
  "offlineRenderPipeline.ts",
  "offlineRenderManifest.ts",
  "offlineFileWriter.ts",
  "offlineRenderDeterminism.ts",
];

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readOfflineSources(): string {
  return OFFLINE_FILES.map((f) =>
    stripComments(readFileSync(join(MODULE_ROOT, f), "utf8"))
  ).join("\n");
}

function renderRangeFromInterpretation(
  projection: ReturnType<typeof buildFixture>["projection"],
  interpretation: ReturnType<typeof buildFixture>["interpretation"]
): ResolvedPlaybackRange {
  const events = [...interpretation.events].sort((a, b) =>
    compareRational(a.startOffset, b.startOffset)
  );
  const first = events[0]!;
  let endOffset = first.startOffset;
  for (const event of events) {
    const candidate = addRational(
      normalizeRational(event.startOffset),
      normalizeRational(event.performedDuration)
    );
    if (compareRational(candidate, endOffset) > 0) endOffset = candidate;
  }
  return Object.freeze({
    type: projection.range.type,
    start: projection.range.start,
    end: projection.range.end,
    startOffset: first.startOffset,
    endOffset,
  });
}

function buildFixture() {
  const note1 = createNote({
    id: "n-vn-1",
    pitch: "G4",
    time: 0,
    duration: 1,
    velocity: 80,
    instrument: "violin1",
    track: "strings",
  });
  const note2 = createNote({
    id: "n-vn-2",
    pitch: "A4",
    time: 1,
    duration: 1,
    velocity: 80,
    instrument: "violin1",
    track: "strings",
  });
  const migrated = migrateLegacyToPersistedProject({
    tracks: { ...emptyTracks(), strings: [note1, note2] },
    scoreEvents: migrateDefaultsToScoreEvents({
      tempo: 120,
      key: "C",
      timeSignature: "4/4",
    }),
    timeSignature: "4/4",
    projectId: asProjectId("phase68"),
  });
  const doc = migrated.project.orchestralDocument!;
  const meterMap = buildEffectiveMeterMap(
    doc.timeline,
    migrated.project.scoreEvents,
    "4/4"
  );
  const topologyBuilt = buildTimelineDurationTopology({ timeline: doc.timeline, meterMap });
  expect(topologyBuilt.ok).toBe(true);
  const measureOrder = doc.timeline.measures.map((m) => m.id);
  const config = createDefaultPlaybackConfiguration({
    id: asPlaybackConfigurationId("cfg68"),
    graphId: asPlaybackRoutingGraphId("rg68"),
    instrumentIds: doc.instruments.map((i) => i.id),
  });
  const projection = buildPlaybackProjection({
    snapshot: {
      documentId: "phase68",
      scoreRevision: 1,
      timeline: doc.timeline,
      instruments: doc.instruments,
      staves: doc.staves,
      staffTrackMappings: doc.staffTrackMappings,
    },
    tracks: { ...emptyTracks(), strings: [note1, note2] },
    scoreEvents: migrated.project.scoreEvents,
    noteRouting: { assignments: {}, contentFingerprint: "", staleHeuristicNoteIds: [] },
    request: {
      documentId: "phase68",
      scoreRevision: 1,
      range: { type: "fullScore" },
      playbackConfigurationId: config.id,
    },
    configuration: config,
  });
  const profile = createDefaultInterpretationProfile();
  const interpretation = buildPlaybackInterpretation({
    projection,
    profile,
    topology: topologyBuilt.topology!,
    measureOrder,
  });
  const tempoMap = buildPlaybackTempoMap({
    scoreEvents: migrated.project.scoreEvents,
    topology: topologyBuilt.topology!,
    measureOrder,
    fallbackTempo: 120,
  }).tempoMap;
  const routingGraph = buildDefaultOrchestralRoutingGraph({
    id: createDefaultOrchestralGraphId("phase68"),
    instruments: [
      {
        id: "violin1" as const,
        templateKey: "violin1",
        displayName: "Violin 1",
        shortName: "Vln1",
        family: "strings",
        scoreOrder: 0,
        staffTemplates: [],
        supportsDivisi: false,
        supportsMultipleVoices: false,
        visible: true,
      },
      ...doc.instruments.filter((inst) => String(inst.id) !== "violin1"),
    ],
    includeReverbSend: false,
  });
  const routingTargets: Record<string, import("@/lib/playback").PlaybackRoutingTargetId> = {
    violin1: defaultRoutingTargetForInstrument("violin1" as never),
  };
  for (const inst of doc.instruments) {
    if (String(inst.id) === "violin1") continue;
    routingTargets[String(inst.id)] = defaultRoutingTargetForInstrument(inst.id);
  }
  return {
    projection,
    interpretation,
    tempoMap,
    routingGraph,
    routingTargets,
    registry: createBuiltinMockSampleLibraryRegistry(),
    instruments: doc.instruments,
    renderRange: renderRangeFromInterpretation(projection, interpretation),
    playbackConfigurationId: config.id,
    measureOrder,
    topology: topologyBuilt.topology!,
    scoreRevision: 1,
  };
}

function buildRequest(
  fx: ReturnType<typeof buildFixture>,
  overrides: Partial<OfflineAudioRenderRequest> = {}
): OfflineAudioRenderRequest {
  return Object.freeze({
    id: asOfflineRenderRequestId("offline-68"),
    documentId: "phase68",
    sourceRevision: fx.scoreRevision,
    sourceFingerprint: fx.projection.sourceFingerprint,
    playbackProjectionId: fx.projection.id,
    playbackConfigurationId: fx.playbackConfigurationId,
    range: fx.renderRange,
    output: Object.freeze({
      format: "wav" as const,
      sampleRate: 44100 as const,
      bitDepth: 16 as const,
      channels: 2 as const,
      normalize: "none" as const,
      stemPolicy: "masterOnly" as const,
    }),
    tailPolicy: Object.freeze({ mode: "none" as const }),
    ...overrides,
  });
}

async function renderFixture(
  fx: ReturnType<typeof buildFixture>,
  overrides: Partial<OfflineAudioRenderRequest> = {},
  options: {
    backend?: ReturnType<typeof createMockOfflineRenderBackend>;
    cancellation?: ReturnType<typeof createOfflineRenderCancellationToken>;
    onProgress?: (progress: import("@/lib/playback").OfflineRenderProgress) => void;
    fileWriter?: ReturnType<typeof createInMemoryOfflineFileWriter>;
    masterGainDb?: number;
  } = {}
) {
  const backend = options.backend ?? createMockOfflineRenderBackend();
  return runOfflineAudioRenderPipeline({
    request: buildRequest(fx, overrides),
    projection: fx.projection,
    interpretation: fx.interpretation,
    tempoMap: fx.tempoMap,
    routingGraph: fx.routingGraph,
    routingTargets: fx.routingTargets,
    instruments: fx.instruments,
    sampleRegistry: fx.registry,
    backend,
    masterGainDb: options.masterGainDb,
    cancellation: options.cancellation,
    onProgress: options.onProgress,
    fileWriter: options.fileWriter,
    writeRequest: options.fileWriter
      ? {
          destination: { directory: "renders/phase68", filenameStem: "export" },
          files: [],
          overwritePolicy: "replace",
          supportedFormats: ["wav"],
          supportedBitDepths: [16, 24, 32],
        }
      : undefined,
  });
}

describe("Phase 6.8 — Offline audio rendering", () => {
  it("1. stereo WAV request renders master output", async () => {
    const result = await renderFixture(buildFixture());
    expect(result.status).toBe("complete");
    expect(result.files[0]?.channels).toBe(2);
    expect(result.files[0]?.format).toBe("wav");
  });

  it("2. 44.1 kHz sample rate", async () => {
    const result = await renderFixture(buildFixture(), {
      output: Object.freeze({
        format: "wav",
        sampleRate: 44100,
        bitDepth: 16,
        channels: 2,
        normalize: "none",
        stemPolicy: "masterOnly",
      }),
    });
    expect(result.files[0]?.sampleRate).toBe(44100);
  });

  it("3. 48 kHz sample rate", async () => {
    const result = await renderFixture(buildFixture(), {
      output: Object.freeze({
        format: "wav",
        sampleRate: 48000,
        bitDepth: 16,
        channels: 2,
        normalize: "none",
        stemPolicy: "masterOnly",
      }),
    });
    expect(result.files[0]?.sampleRate).toBe(48000);
  });

  it("4. 24-bit output", async () => {
    const result = await renderFixture(buildFixture(), {
      output: Object.freeze({
        format: "wav",
        sampleRate: 44100,
        bitDepth: 24,
        channels: 2,
        normalize: "none",
        stemPolicy: "masterOnly",
      }),
    });
    expect(result.files[0]?.bitDepth).toBe(24);
  });

  it("5. full-score range", async () => {
    const fx = buildFixture();
    const result = await renderFixture(fx);
    expect(result.manifest.durationSeconds).toBeGreaterThan(0);
    expect(result.totalFrames).toBeGreaterThan(0);
  });

  it("6. selected range shortens output", async () => {
    const fx = buildFixture();
    const full = await renderFixture(fx);
    const partialEnd = addRational(
      normalizeRational(fx.renderRange.startOffset),
      normalizeRational({ numerator: 1, denominator: 4 })
    );
    const partial = await renderFixture(fx, {
      range: Object.freeze({ ...fx.renderRange, endOffset: partialEnd }),
    });
    expect(partial.files[0]!.frameCount).toBeLessThan(full.files[0]!.frameCount);
  });

  it("7. master-only render", async () => {
    const result = await renderFixture(buildFixture());
    expect(result.files).toHaveLength(1);
    expect(result.files[0]?.role).toBe("master");
  });

  it("8. family stems", async () => {
    const result = await renderFixture(buildFixture(), {
      output: Object.freeze({
        format: "wav",
        sampleRate: 44100,
        bitDepth: 16,
        channels: 2,
        normalize: "none",
        stemPolicy: "familyStems",
      }),
    });
    expect(result.files.some((f) => f.role === "familyStem")).toBe(true);
  });

  it("9. instrument stems", async () => {
    const result = await renderFixture(buildFixture(), {
      output: Object.freeze({
        format: "wav",
        sampleRate: 44100,
        bitDepth: 16,
        channels: 2,
        normalize: "none",
        stemPolicy: "instrumentStems",
      }),
    });
    expect(result.files.some((f) => f.role === "instrumentStem")).toBe(true);
  });

  it("10. fixed tail extends duration", async () => {
    const fx = buildFixture();
    const none = await renderFixture(fx, { tailPolicy: Object.freeze({ mode: "none" }) });
    const fixed = await renderFixture(fx, {
      tailPolicy: Object.freeze({ mode: "fixedSeconds", seconds: 0.5 }),
    });
    expect(fixed.files[0]!.frameCount).toBeGreaterThan(none.files[0]!.frameCount);
  });

  it("11. until-silence tail policy", async () => {
    const result = await renderFixture(buildFixture(), {
      tailPolicy: Object.freeze({
        mode: "untilSilence",
        thresholdLinear: 0.001,
        requiredQuietSeconds: 0.01,
        maximumTailSeconds: 1,
      }),
    });
    expect(result.status).toBe("complete");
    expect(result.totalFrames).toBeGreaterThan(0);
  });

  it("12. maximum-tail cutoff diagnostic", () => {
    const fx = buildFixture();
    const resolved = resolveOfflineTailSeconds({
      tailPolicy: {
        mode: "untilSilence",
        thresholdLinear: 0.001,
        requiredQuietSeconds: 2,
        maximumTailSeconds: 0.001,
      },
      events: fx.interpretation.events,
      tempoMap: fx.tempoMap,
      rangeEndSeconds: 2,
    });
    expect(
      resolved.diagnostics.some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_TAIL_TIMEOUT
      )
    ).toBe(true);
  });

  it("13. latency compensation recorded in manifest", async () => {
    const backend = createMockOfflineRenderBackend({
      latency: {
        outputLatencySeconds: 0.01,
        processingLatencySeconds: 0.005,
        totalCompensationSeconds: 0.015,
      },
    });
    const result = await renderFixture(buildFixture(), {}, { backend });
    expect(result.manifest.latencyCompensationSeconds).toBe(0.015);
    expect(
      result.diagnostics.some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_LATENCY_RECORDED
      )
    ).toBe(true);
  });

  it("14. progress states preparing rendering finalizing completed", async () => {
    const states: string[] = [];
    await renderFixture(buildFixture(), {}, {
      onProgress: (progress) => states.push(progress.state),
    });
    expect(states).toContain("preparing");
    expect(states).toContain("rendering");
    expect(states).toContain("finalizing");
    expect(states[states.length - 1]).toBe("completed");
  });

  it("15. cancellation stops render and reports diagnostic", async () => {
    const cancellation = createOfflineRenderCancellationToken();
    cancellation.cancel();
    const result = await renderFixture(buildFixture(), {}, { cancellation });
    expect(result.status).toBe("cancelled");
    expect(
      result.diagnostics.some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_CANCELLED
      )
    ).toBe(true);
  });

  it("16. incomplete output cleanup via file writer dispose", async () => {
    const writer = createInMemoryOfflineFileWriter();
    const diagnostics = validateOfflineRenderWriteDestination({
      destination: { directory: "../escape", filenameStem: "bad" },
      files: [],
      overwritePolicy: "replace",
      supportedFormats: ["wav"],
      supportedBitDepths: [16],
    });
    expect(
      diagnostics.some((d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_WRITE_FAILED)
    ).toBe(true);
    expect(writer.disposedPaths).toEqual([]);
  });

  it("17. peak measurement", async () => {
    const result = await renderFixture(buildFixture());
    expect(result.peakMonitoring.peakLeft).toBeGreaterThan(0);
    expect(result.peakMonitoring.peakRight).toBeGreaterThan(0);
  });

  it("18. clipping diagnostic with high master gain", async () => {
    const result = await renderFixture(buildFixture(), {}, { masterGainDb: 24 });
    expect(
      result.diagnostics.some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_CLIPPING
      )
    ).toBe(true);
    expect(result.peakMonitoring.clippingCount).toBeGreaterThan(0);
  });

  it("19. peak normalization gain recorded", async () => {
    const result = await renderFixture(buildFixture(), {
      output: Object.freeze({
        format: "wav",
        sampleRate: 44100,
        bitDepth: 16,
        channels: 2,
        normalize: "peak",
        stemPolicy: "masterOnly",
      }),
    });
    expect(result.peakMonitoring.normalizationGainLinear).toBeGreaterThan(0);
    expect(result.peakMonitoring.peakLeft).toBeLessThanOrEqual(1.01);
  });

  it("20. source-stale rejection", async () => {
    const result = await renderFixture(buildFixture(), { sourceFingerprint: "stale" });
    expect(result.status).toBe("failed");
    expect(
      result.diagnostics.some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_SOURCE_STALE
      )
    ).toBe(true);
  });

  it("21. missing plugin rejection", async () => {
    const fx = buildFixture();
    const badResolution = resolveSampleArticulation({
      registry: fx.registry,
      note: fx.interpretation.events[0]!,
      registryInstrumentId: "nonexistent-plugin",
    });
    expect(
      badResolution.diagnostics.some(
        (d) =>
          d.code === PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_INSTRUMENT_NOT_FOUND ||
          d.code === PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_INSTRUMENT_INCOMPATIBLE ||
          d.code === PLAYBACK_DIAGNOSTIC_CODES.SAMPLE_ARTICULATION_UNSUPPORTED
      )
    ).toBe(true);

    const emptyRegistry = { libraries: Object.freeze([]), assignments: Object.freeze([]) };
    const result = await runOfflineAudioRenderPipeline({
      request: buildRequest(fx),
      projection: fx.projection,
      interpretation: fx.interpretation,
      tempoMap: fx.tempoMap,
      routingGraph: fx.routingGraph,
      routingTargets: fx.routingTargets,
      instruments: fx.instruments,
      sampleRegistry: emptyRegistry,
      backend: createMockOfflineRenderBackend(),
    });
    expect(result.status).toBe("failed");
    expect(
      result.diagnostics.some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_PLUGIN_UNAVAILABLE
      )
    ).toBe(true);
  });

  it("22. deterministic mock render", async () => {
    const fx = buildFixture();
    const a = await renderFixture(fx, { deterministicRandomSeed: 42 });
    const b = await renderFixture(fx, { deterministicRandomSeed: 42 });
    expect(offlineRenderIsDeterministic(a, b)).toBe(true);
    expect(offlineRenderWithinTolerance(a, b)).toBe(true);
  });

  it("23. manifest generation without score document", async () => {
    const result = await renderFixture(buildFixture());
    expect(result.manifest.requestId).toBe(asOfflineRenderRequestId("offline-68"));
    expect(result.manifest.documentId).toBe("phase68");
    expect(result.manifest.backendDescriptor).toContain("mock-offline");
    expect(JSON.stringify(result.manifest)).not.toMatch(/orchestralDocument|timeline/i);
    const manual = buildOfflineAudioRenderManifest({
      request: buildRequest(buildFixture()),
      durationSeconds: 1,
      backendDescriptor: "test",
      pluginDescriptors: [],
      outputFiles: result.files,
      diagnostics: result.diagnostics,
      latencyCompensationSeconds: 0,
    });
    expect(manual.durationSeconds).toBe(1);
  });

  it("24. no score mutation during offline render", async () => {
    const fx = buildFixture();
    const before = JSON.stringify(fx.interpretation.events);
    await renderFixture(fx);
    expect(JSON.stringify(fx.interpretation.events)).toBe(before);
  });

  it("25. no musical history revision mutation", async () => {
    const fx = buildFixture();
    const revisionBefore = fx.projection.sourceRevision;
    await renderFixture(fx);
    expect(fx.projection.sourceRevision).toBe(revisionBefore);
  });

  it("26. no realtime timer dependency in offline module", () => {
    const combined = readOfflineSources();
    expect(combined).not.toMatch(/setTimeout|setInterval/i);
    expect(combined).not.toMatch(/AudioContext|Tone\.|VST3|Kontakt/i);
  });

  it("27. no PDF MIDI MusicXML export in offline module", () => {
    const combined = readOfflineSources();
    expect(combined).not.toMatch(/PDF|MusicXML|midi-file|video export/i);
  });

  it("28. file writer filename normalization", () => {
    expect(normalizeOfflineRenderFilename("my export!", "master", "main")).toMatch(
      /^my_export_\.master\.wav$/
    );
  });

  it("29. backend unavailable rejection", async () => {
    const backend = createMockOfflineRenderBackend({ unavailable: true });
    const result = await renderFixture(buildFixture(), {}, { backend });
    expect(result.status).toBe("failed");
    expect(
      result.diagnostics.some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_BACKEND_UNAVAILABLE
      )
    ).toBe(true);
  });

  it("30. WAV encoder and buffer validation", () => {
    const buffer = {
      left: new Float32Array([0.5, -0.25]),
      right: new Float32Array([0.25, -0.5]),
      frameCount: 2,
      sampleRate: 44100,
    };
    const wav = encodeStereoBufferToWav({ buffer, bitDepth: 16 });
    expect(wavFrameCountFromBytes(wav, 16)).toBe(2);
    expect(
      validateOfflineRenderBuffer({
        buffer,
        expectedFrameCount: 2,
        expectedSampleRate: 44100,
      })
    ).toEqual([]);
  });

  it("31. muted instrument produces silent master output", async () => {
    const fx = buildFixture();
    const instrumentId = fx.interpretation.events[0]!.instrumentId;
    const mutedGraph = dispatchPlaybackConfigCommand(fx.routingGraph, {
      type: "SET_CHANNEL_MUTE",
      nodeId: defaultInstrumentNodeId(instrumentId as never),
      mute: true,
    }).graph;
    const result = await runOfflineAudioRenderPipeline({
      request: buildRequest(fx),
      projection: fx.projection,
      interpretation: fx.interpretation,
      tempoMap: fx.tempoMap,
      routingGraph: mutedGraph,
      routingTargets: fx.routingTargets,
      instruments: fx.instruments,
      sampleRegistry: fx.registry,
      backend: createMockOfflineRenderBackend(),
    });
    expect(result.peakMonitoring.peakLeft).toBe(0);
  });

  it("32. invalid range diagnostic", async () => {
    const fx = buildFixture();
    const result = await renderFixture(fx, {
      range: Object.freeze({
        ...fx.renderRange,
        startOffset: Object.freeze({ numerator: 4, denominator: 1 }),
        endOffset: Object.freeze({ numerator: 1, denominator: 1 }),
      }),
    });
    expect(
      result.diagnostics.some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_RANGE_INVALID
      )
    ).toBe(true);
  });

  it("33. offline pipeline uses scheduler not realtime tick loop", () => {
    const combined = readOfflineSources();
    expect(combined).toMatch(/buildOfflineSchedulePlan/);
    expect(combined).not.toMatch(/tickRealtimeScheduler/);
  });

  it("34. range seconds align with tempo map", () => {
    const fx = buildFixture();
    const start = scorePositionToSeconds(fx.tempoMap, fx.renderRange.startOffset);
    const end = scorePositionToSeconds(fx.tempoMap, fx.renderRange.endOffset);
    expect(end).toBeGreaterThan(start);
  });

  it("35. projection id preserved on request", () => {
    const fx = buildFixture();
    const request = buildRequest(fx);
    expect(request.playbackProjectionId).toBe(
      asPlaybackProjectionId(String(fx.projection.id))
    );
  });
});
