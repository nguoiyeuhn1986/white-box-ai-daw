/**
 * Phase 6.4 — Audio routing, mixer, and instrument graph gate.
 *
 * Run: npx vitest run src/lib/playback/__tests__/phase64RoutingMixerGraph.test.ts
 */

import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createNote, emptyTracks } from "@/types/music";
import type { InstrumentDefinition } from "@/types/orchestralScore";
import { asProjectId } from "@/types/orchestralScore";
import { migrateDefaultsToScoreEvents } from "@/lib/scoreEvents";
import { migrateLegacyToPersistedProject } from "@/lib/orchestralScore/migration/migrateLegacyToDocument";
import { buildTimelineDurationTopology } from "@/lib/structuralEditing";
import { buildEffectiveMeterMap } from "@/lib/orchestralScore/migration/effectiveMeterMap";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  asPlaybackConfigurationId,
  asPlaybackRoutingGraphId,
  asPlaybackRoutingNodeId,
  buildDefaultOrchestralRoutingGraph,
  buildPlaybackInterpretation,
  buildPlaybackProjection,
  cleanupRoutingGraphForRemovedInstruments,
  createDefaultInterpretationProfile,
  createDefaultOrchestralGraphId,
  createDefaultPlaybackConfiguration,
  dbToLinearGain,
  defaultFamilyBusNodeId,
  defaultInstrumentNodeId,
  DEFAULT_MASTER_NODE_ID,
  DEFAULT_REVERB_RETURN_NODE_ID,
  dispatchPlaybackConfigCommand,
  linearGainToDb,
  normalizeRoutingGraph,
  playbackConfigCommandExcludedFromEditAllowlist,
  resolveEffectiveRoutingState,
  resolveOrchestralBusKindForInstrument,
  roundTripDb,
  routingGraphIsValid,
  routingGraphsAreDeterministicallyEqual,
  validateRoutingGraph,
} from "@/lib/playback";

const MODULE_ROOT = join(process.cwd(), "src/lib/playback");
const ROUTING_FILES = [
  "routingGraphTypes.ts",
  "routingGraphBounds.ts",
  "gainStaging.ts",
  "validateRoutingGraph.ts",
  "normalizeRoutingGraph.ts",
  "resolveEffectiveMuteState.ts",
  "buildDefaultOrchestralGraph.ts",
  "cleanupRoutingGraph.ts",
  "playbackConfigCommands.ts",
];

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readRoutingSources(): string {
  return ROUTING_FILES.map((f) =>
    stripComments(readFileSync(join(MODULE_ROOT, f), "utf8"))
  ).join("\n");
}

function mockInstrument(
  id: string,
  family: InstrumentDefinition["family"]
): InstrumentDefinition {
  return {
    id: id as InstrumentDefinition["id"],
    templateKey: id,
    displayName: id,
    shortName: id,
    family,
    scoreOrder: 0,
    staffTemplates: [],
    supportsDivisi: false,
    supportsMultipleVoices: false,
    visible: true,
  };
}

function buildOrchestra(): readonly InstrumentDefinition[] {
  return [
    mockInstrument("violin1", "strings"),
    mockInstrument("flute1", "woodwinds"),
    mockInstrument("trumpet1", "brass"),
    mockInstrument("timpani", "percussion"),
    mockInstrument("piano", "keyboard"),
    mockInstrument("harp", "strings"),
    mockInstrument("soprano", "choir"),
  ];
}

function buildGraph(
  overrides?: Partial<Parameters<typeof buildDefaultOrchestralRoutingGraph>[0]>
) {
  return buildDefaultOrchestralRoutingGraph({
    id: createDefaultOrchestralGraphId("test"),
    instruments: buildOrchestra(),
    includeReverbSend: true,
    ...overrides,
  });
}

describe("Phase 6.4 — Audio routing, mixer, and instrument graph", () => {
  it("1. default orchestral graph is valid and deterministic", () => {
    const a = buildGraph();
    const b = buildGraph();
    expect(routingGraphIsValid(a)).toBe(true);
    expect(routingGraphsAreDeterministicallyEqual(a, b)).toBe(true);
    expect(a.masterNodeId).toBe(DEFAULT_MASTER_NODE_ID);
  });

  it("2. instrument routes through family bus to master", () => {
    const graph = buildGraph();
    const violinNode = graph.nodes.find(
      (n) => n.kind === "instrument" && String(n.instrumentId) === "violin1"
    );
    expect(violinNode?.kind).toBe("instrument");
    if (violinNode?.kind !== "instrument") return;
    expect(String(violinNode.outputNodeId)).toBe(
      String(defaultFamilyBusNodeId("strings"))
    );
    const stringsBus = graph.nodes.find(
      (n) => n.kind === "bus" && n.busKind === "strings"
    );
    expect(stringsBus?.kind).toBe("bus");
    if (stringsBus?.kind !== "bus") return;
    expect(String(stringsBus.outputNodeId)).toBe(String(DEFAULT_MASTER_NODE_ID));
  });

  it("3. direct instrument to master when requested", () => {
    const graph = buildGraph({ directToMaster: true, includeReverbSend: false });
    const violinNode = graph.nodes.find(
      (n) => n.kind === "instrument" && String(n.instrumentId) === "violin1"
    );
    expect(violinNode?.kind).toBe("instrument");
    if (violinNode?.kind !== "instrument") return;
    expect(String(violinNode.outputNodeId)).toBe(String(DEFAULT_MASTER_NODE_ID));
  });

  it("4. send to reverb return bus", () => {
    const graph = buildGraph();
    const violinNode = graph.nodes.find(
      (n) => n.kind === "instrument" && String(n.instrumentId) === "violin1"
    );
    expect(violinNode?.kind).toBe("instrument");
    if (violinNode?.kind !== "instrument") return;
    expect(violinNode.sends.some((s) => String(s.targetNodeId) === String(DEFAULT_REVERB_RETURN_NODE_ID))).toBe(true);
    expect(graph.nodes.some((n) => n.kind === "return")).toBe(true);
  });

  it("5. routing cycle rejected", () => {
    const graph = buildGraph({ includeReverbSend: false });
    const bus = graph.nodes.find((n) => n.kind === "bus" && n.busKind === "strings");
    expect(bus?.kind).toBe("bus");
    if (bus?.kind !== "bus") return;
    const cyclic = normalizeRoutingGraph(
      Object.freeze({
        ...graph,
        nodes: Object.freeze(
          graph.nodes.map((node) =>
            node.id === bus.id
              ? Object.freeze({ ...node, outputNodeId: defaultInstrumentNodeId("violin1" as never) })
              : node
          )
        ),
      })
    );
    expect(
      validateRoutingGraph(cyclic).some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_CYCLE
      )
    ).toBe(true);
  });

  it("6. missing master rejected", () => {
    const graph = buildGraph();
    const broken = Object.freeze({
      ...graph,
      masterNodeId: asPlaybackRoutingNodeId("missing-master"),
    });
    expect(
      validateRoutingGraph(broken).some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_MASTER_MISSING
      )
    ).toBe(true);
  });

  it("7. duplicate master rejected", () => {
    const graph = buildGraph();
    const duplicateMaster = normalizeRoutingGraph(
      Object.freeze({
        ...graph,
        nodes: Object.freeze([
          ...graph.nodes,
          Object.freeze({
            kind: "master" as const,
            id: asPlaybackRoutingNodeId("rg-node-master-2"),
            gainDb: 0,
            mute: false,
          }),
        ]),
      })
    );
    expect(
      validateRoutingGraph(duplicateMaster).some(
        (d) =>
          d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_MASTER_DUPLICATE
      )
    ).toBe(true);
  });

  it("8. missing node reference rejected", () => {
    const graph = buildGraph();
    const broken = normalizeRoutingGraph(
      Object.freeze({
        ...graph,
        nodes: Object.freeze(
          graph.nodes.map((node) =>
            node.kind === "instrument" && String(node.instrumentId) === "violin1"
              ? Object.freeze({
                  ...node,
                  outputNodeId: asPlaybackRoutingNodeId("missing-node"),
                })
              : node
          )
        ),
      })
    );
    expect(
      validateRoutingGraph(broken).some(
        (d) => d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_NODE_MISSING
      )
    ).toBe(true);
  });

  it("9. gain validation", () => {
    const graph = buildGraph();
    const nodeId = defaultInstrumentNodeId("violin1" as never);
    const result = dispatchPlaybackConfigCommand(graph, {
      type: "SET_CHANNEL_GAIN",
      nodeId,
      gainDb: 200,
    });
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_GAIN_OUT_OF_RANGE
      )
    ).toBe(true);
  });

  it("10. pan validation", () => {
    const graph = buildGraph();
    const nodeId = defaultInstrumentNodeId("violin1" as never);
    const result = dispatchPlaybackConfigCommand(graph, {
      type: "SET_CHANNEL_PAN",
      nodeId,
      pan: 3,
    });
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_PAN_OUT_OF_RANGE
      )
    ).toBe(true);
  });

  it("11. send validation", () => {
    const graph = buildGraph();
    const nodeId = defaultInstrumentNodeId("violin1" as never);
    const result = dispatchPlaybackConfigCommand(graph, {
      type: "SET_SEND_LEVEL",
      nodeId,
      sendId: "send-reverb",
      levelDb: 500,
    });
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_ROUTING_GRAPH_SEND_OUT_OF_RANGE
      )
    ).toBe(true);
  });

  it("12. instrument mute", () => {
    const graph = buildGraph();
    const nodeId = defaultInstrumentNodeId("violin1" as never);
    const muted = dispatchPlaybackConfigCommand(graph, {
      type: "SET_CHANNEL_MUTE",
      nodeId,
      mute: true,
    }).graph;
    const state = resolveEffectiveRoutingState({ graph: muted });
    expect(state.nodes[String(nodeId)]?.audiblyMuted).toBe(true);
  });

  it("13. instrument solo", () => {
    const graph = buildGraph();
    const soloId = defaultInstrumentNodeId("violin1" as never);
    const soloed = dispatchPlaybackConfigCommand(graph, {
      type: "SET_CHANNEL_SOLO",
      nodeId: soloId,
      solo: true,
    }).graph;
    const state = resolveEffectiveRoutingState({ graph: soloed });
    expect(state.anySoloActive).toBe(true);
    expect(state.nodes[String(soloId)]?.audiblyMuted).toBe(false);
    const fluteId = defaultInstrumentNodeId("flute1" as never);
    expect(state.nodes[String(fluteId)]?.audiblyMuted).toBe(true);
  });

  it("14. family bus mute", () => {
    const graph = buildGraph();
    const stringsBusId = defaultFamilyBusNodeId("strings");
    const muted = dispatchPlaybackConfigCommand(graph, {
      type: "SET_CHANNEL_MUTE",
      nodeId: stringsBusId,
      mute: true,
    }).graph;
    const state = resolveEffectiveRoutingState({ graph: muted });
    const violinId = defaultInstrumentNodeId("violin1" as never);
    expect(state.nodes[String(violinId)]?.audiblyMuted).toBe(true);
  });

  it("15. multiple solo resolution", () => {
    let graph = buildGraph();
    graph = dispatchPlaybackConfigCommand(graph, {
      type: "SET_CHANNEL_SOLO",
      nodeId: defaultInstrumentNodeId("violin1" as never),
      solo: true,
    }).graph;
    graph = dispatchPlaybackConfigCommand(graph, {
      type: "SET_CHANNEL_SOLO",
      nodeId: defaultInstrumentNodeId("flute1" as never),
      solo: true,
    }).graph;
    const state = resolveEffectiveRoutingState({ graph });
    expect(state.nodes[String(defaultInstrumentNodeId("violin1" as never))]?.audiblyMuted).toBe(false);
    expect(state.nodes[String(defaultInstrumentNodeId("flute1" as never))]?.audiblyMuted).toBe(false);
    expect(state.nodes[String(defaultInstrumentNodeId("trumpet1" as never))]?.audiblyMuted).toBe(true);
  });

  it("16. removed instrument cleanup", () => {
    const graph = buildGraph();
    const cleaned = cleanupRoutingGraphForRemovedInstruments({
      graph,
      activeInstrumentIds: buildOrchestra()
        .filter((i) => String(i.id) !== "violin1")
        .map((i) => i.id),
    });
    expect(
      cleaned.nodes.some(
        (n) => n.kind === "instrument" && String(n.instrumentId) === "violin1"
      )
    ).toBe(false);
    expect(cleaned.revision).toBeGreaterThan(graph.revision);
  });

  it("17. stable default node IDs", () => {
    expect(String(defaultInstrumentNodeId("violin1" as never))).toBe(
      "rg-node-inst-violin1"
    );
    expect(String(defaultFamilyBusNodeId("strings"))).toBe("rg-node-bus-strings");
    expect(String(DEFAULT_MASTER_NODE_ID)).toBe("rg-node-master");
  });

  it("18. db/linear round-trip", () => {
    expect(roundTripDb(-12)).toBeCloseTo(-12, 5);
    expect(dbToLinearGain(0)).toBeCloseTo(1, 5);
    expect(linearGainToDb(1)).toBeCloseTo(0, 5);
  });

  it("19. latency metadata preserved", () => {
    const graph = buildGraph();
    const reverb = graph.nodes.find((n) => n.kind === "return");
    expect(reverb?.latency?.processingLatencySamples).toBeGreaterThan(0);
  });

  it("20. serialization round-trip", () => {
    const graph = buildGraph();
    const parsed = JSON.parse(JSON.stringify(graph));
    expect(routingGraphsAreDeterministicallyEqual(graph, parsed)).toBe(true);
  });

  it("21. no audio-node persistence in routing modules", () => {
    const combined = readRoutingSources();
    expect(combined).not.toMatch(/AudioContext|AudioNode|OscillatorNode|Tone\./i);
    expect(combined).not.toMatch(/Web Audio|createGain\(|createBuffer/i);
  });

  it("22. config commands excluded from edit allowlist", () => {
    const allowlist = ["MOVE_NOTES_TO_STAFF_V1", "ASSIGN_NOTES_TO_VOICE_V1"];
    expect(playbackConfigCommandExcludedFromEditAllowlist(allowlist)).toBe(true);
    expect(
      playbackConfigCommandExcludedFromEditAllowlist([
        ...allowlist,
        "SET_CHANNEL_GAIN",
      ])
    ).toBe(false);
  });

  it("23. dynamics remain unchanged when mixer graph changes", () => {
    const note = createNote({
      id: "n-vn-1",
      pitch: "G4",
      time: 0,
      duration: 1,
      velocity: 80,
      instrument: "violin1",
      track: "strings",
    });
    const migrated = migrateLegacyToPersistedProject({
      tracks: { ...emptyTracks(), strings: [note] },
      scoreEvents: migrateDefaultsToScoreEvents({
        tempo: 120,
        key: "C",
        timeSignature: "4/4",
      }),
      timeSignature: "4/4",
      projectId: asProjectId("phase64"),
    });
    const doc = migrated.project.orchestralDocument!;
    const meterMap = buildEffectiveMeterMap(
      doc.timeline,
      migrated.project.scoreEvents,
      "4/4"
    );
    const topologyBuilt = buildTimelineDurationTopology({
      timeline: doc.timeline,
      meterMap,
    });
    expect(topologyBuilt.ok).toBe(true);
    const profile = createDefaultInterpretationProfile();
    const config = createDefaultPlaybackConfiguration({
      id: asPlaybackConfigurationId("cfg64"),
      graphId: asPlaybackRoutingGraphId("rg64"),
      instrumentIds: doc.instruments.map((i) => i.id),
    });
    const projection = buildPlaybackProjection({
      snapshot: {
        documentId: "phase64",
        scoreRevision: 1,
        timeline: doc.timeline,
        instruments: doc.instruments,
        staves: doc.staves,
        staffTrackMappings: doc.staffTrackMappings,
      },
      tracks: { ...emptyTracks(), strings: [note] },
      scoreEvents: migrated.project.scoreEvents,
      noteRouting: { assignments: {}, contentFingerprint: "", staleHeuristicNoteIds: [] },
      request: {
        documentId: "phase64",
        scoreRevision: 1,
        range: { type: "fullScore" },
        playbackConfigurationId: config.id,
      },
      configuration: config,
    });
    const before = buildPlaybackInterpretation({
      projection,
      profile,
      topology: topologyBuilt.topology!,
      measureOrder: doc.timeline.measures.map((m) => m.id),
    });
    let graph = buildDefaultOrchestralRoutingGraph({
      id: createDefaultOrchestralGraphId("dyn"),
      instruments: doc.instruments,
    });
    graph = dispatchPlaybackConfigCommand(graph, {
      type: "SET_CHANNEL_GAIN",
      nodeId: defaultInstrumentNodeId(doc.instruments[0]!.id),
      gainDb: 6,
    }).graph;
    expect(graph.revision).toBeGreaterThan(1);
    const after = buildPlaybackInterpretation({
      projection,
      profile,
      topology: topologyBuilt.topology!,
      measureOrder: doc.timeline.measures.map((m) => m.id),
    });
    expect(after.events[0]?.expression).toBe(before.events[0]?.expression);
  });

  it("24. deterministic graph normalization", () => {
    const graph = buildGraph();
    const shuffled = Object.freeze({
      ...graph,
      nodes: Object.freeze([...graph.nodes].reverse()),
      edges: Object.freeze([...graph.edges].reverse()),
    });
    expect(routingGraphsAreDeterministicallyEqual(graph, normalizeRoutingGraph(shuffled))).toBe(true);
  });

  it("25. harp uses dedicated bus via canonical id not display name", () => {
    expect(resolveOrchestralBusKindForInstrument(mockInstrument("harp", "strings"))).toBe("harp");
    expect(resolveOrchestralBusKindForInstrument(mockInstrument("violin1", "strings"))).toBe("strings");
  });
});
