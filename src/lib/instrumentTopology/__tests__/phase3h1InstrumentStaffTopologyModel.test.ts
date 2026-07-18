/**
 * Phase 3H.1 — Canonical instrument and staff topology command model.
 *
 * Contracts / validation / pure planning only.
 * No add/remove/reorder execution. No React UI. No Phase 3H.2.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { asInstrumentId, asStaffId } from "@/types/orchestralScore";
import { getCanonicalInstrument } from "@/lib/instrumentRegistry/canonicalInstruments";
import {
  ADD_INSTRUMENT_V1,
  REORDER_INSTRUMENT_V1,
  SET_INSTRUMENT_VISIBILITY_V1,
  TOPOLOGY_COMMAND_TYPES,
  TOPOLOGY_COMMAND_VERSION,
  TOPOLOGY_DIAGNOSTIC_CODES,
  asCanonicalInstrumentId,
  createEmptyTopologyChangeSet,
  normalizeInstrumentOrder,
  normalizeInstrumentTopologyState,
  normalizeStaffOrder,
  validateInstrumentStaffOwnership,
  validateInstrumentTopology,
  validateTopologyCommandScope,
  type InstrumentTopologyState,
  type ProjectInstrumentInstance,
  type ProjectStaffDefinition,
  type TopologyCommandContractV1,
} from "@/lib/instrumentTopology";

const MODULE_ROOT = join(process.cwd(), "src/lib/instrumentTopology");

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

function readModuleSources(): string[] {
  return readdirSync(MODULE_ROOT)
    .filter((f) => f.endsWith(".ts") && !f.startsWith("__"))
    .map((f) => join(MODULE_ROOT, f));
}

function freezeDeep<T>(value: T): T {
  if (value && typeof value === "object") {
    Object.freeze(value);
    for (const child of Object.values(value as object)) {
      freezeDeep(child);
    }
  }
  return value;
}

function staff(
  id: string,
  instrumentId: string,
  ordinal: number,
  role: ProjectStaffDefinition["role"],
  clef: ProjectStaffDefinition["defaultClef"] = "treble"
): ProjectStaffDefinition {
  return Object.freeze({
    id: asStaffId(id),
    instrumentId: asInstrumentId(instrumentId),
    ordinal,
    role,
    staffType: role === "percussion" ? "percussion" : "pitched",
    defaultClef: clef,
    visible: true,
  });
}

function instrument(
  id: string,
  registryId: string,
  scoreOrder: number,
  staffIds: string[],
  scoreFamily: ProjectInstrumentInstance["scoreFamily"]
): ProjectInstrumentInstance {
  return Object.freeze({
    id: asInstrumentId(id),
    registryInstrumentId: asCanonicalInstrumentId(registryId),
    displayName: registryId,
    shortName: registryId.slice(0, 3),
    scoreFamily,
    scoreOrder,
    visible: true,
    enabled: true,
    staffIds: Object.freeze(staffIds.map((s) => asStaffId(s))),
    topologyRole: "section",
  });
}

function singleStaffViolin(): InstrumentTopologyState {
  const inst = instrument("inst-vln", "violin1", 10, ["staff-vln"], "strings");
  const st = staff("staff-vln", "inst-vln", 0, "primary", "treble");
  return freezeDeep({
    instrumentOrder: [inst.id],
    instruments: { [String(inst.id)]: inst },
    staves: { [String(st.id)]: st },
  });
}

function pairedPiano(): InstrumentTopologyState {
  const upper = staff("staff-pno-u", "inst-pno", 0, "primary", "treble");
  const lower = staff("staff-pno-l", "inst-pno", 1, "secondary", "bass");
  const inst = instrument(
    "inst-pno",
    "piano",
    50,
    ["staff-pno-u", "staff-pno-l"],
    "keyboard"
  );
  return freezeDeep({
    instrumentOrder: [inst.id],
    instruments: { [String(inst.id)]: inst },
    staves: {
      [String(upper.id)]: upper,
      [String(lower.id)]: lower,
    },
  });
}

function pairedHarp(): InstrumentTopologyState {
  const upper = staff("staff-hp-u", "inst-hp", 0, "primary", "treble");
  const lower = staff("staff-hp-l", "inst-hp", 1, "secondary", "bass");
  const inst = instrument(
    "inst-hp",
    "harp",
    60,
    ["staff-hp-u", "staff-hp-l"],
    "strings"
  );
  return freezeDeep({
    instrumentOrder: [inst.id],
    instruments: { [String(inst.id)]: inst },
    staves: {
      [String(upper.id)]: upper,
      [String(lower.id)]: lower,
    },
  });
}

describe("Phase 3H.1 instrument/staff topology command model", () => {
  it("1. Stable project instrument identity", () => {
    const state = singleStaffViolin();
    const id = state.instrumentOrder[0]!;
    expect(String(id)).toBe("inst-vln");
    expect(String(id)).not.toBe("0");
    expect(String(id)).not.toBe(state.instruments[String(id)]!.displayName);
    // Reordering scoreOrder must not change identity.
    const mutated = {
      ...state.instruments[String(id)]!,
      scoreOrder: 999,
    };
    expect(String(mutated.id)).toBe("inst-vln");
  });

  it("2. Stable staff identity", () => {
    const state = pairedPiano();
    const upper = state.staves["staff-pno-u"]!;
    expect(String(upper.id)).toBe("staff-pno-u");
    expect(upper.ordinal).toBe(0);
    const reordered = normalizeStaffOrder({
      instrumentId: asInstrumentId("inst-pno"),
      staffIds: [asStaffId("staff-pno-l"), asStaffId("staff-pno-u")],
      staves: state.staves,
    });
    expect(reordered.map(String)).toEqual(["staff-pno-u", "staff-pno-l"]);
    expect(String(state.staves["staff-pno-u"]!.id)).toBe("staff-pno-u");
  });

  it("3. Registry template separated from project instance", () => {
    const state = singleStaffViolin();
    const inst = state.instruments["inst-vln"]!;
    const template = getCanonicalInstrument(String(inst.registryInstrumentId));
    expect(template).toBeTruthy();
    expect(String(inst.id)).not.toBe(String(inst.registryInstrumentId));
    expect(String(inst.registryInstrumentId)).toBe("violin1");
    expect(template!.id).toBe("violin1");
    // Mutating project displayName does not change registry.
    expect(template!.label).toBe("Violin I");
  });

  it("4. Valid single-staff instrument", () => {
    const result = validateInstrumentTopology(singleStaffViolin());
    expect(result.ok).toBe(true);
    expect(result.diagnostics).toHaveLength(0);
  });

  it("5. Valid paired-staff Piano", () => {
    const state = pairedPiano();
    const result = validateInstrumentTopology(state);
    expect(result.ok).toBe(true);
    const inst = state.instruments["inst-pno"]!;
    expect(inst.staffIds).toHaveLength(2);
    expect(inst.scoreFamily).toBe("keyboard");
    expect(String(inst.registryInstrumentId)).toBe("piano");
    expect(state.staves["staff-pno-u"]!.role).toBe("primary");
    expect(state.staves["staff-pno-l"]!.role).toBe("secondary");
    expect(state.staves["staff-pno-l"]!.defaultClef).toBe("bass");
  });

  it("6. Valid paired-staff Harp", () => {
    const state = pairedHarp();
    const result = validateInstrumentTopology(state);
    expect(result.ok).toBe(true);
    expect(String(state.instruments["inst-hp"]!.registryInstrumentId)).toBe(
      "harp"
    );
    expect(state.instruments["inst-hp"]!.scoreFamily).toBe("strings");
    expect(state.instruments["inst-hp"]!.staffIds).toHaveLength(2);
  });

  it("7. Duplicate instrument ID rejection", () => {
    const base = singleStaffViolin();
    const state: InstrumentTopologyState = freezeDeep({
      ...base,
      instrumentOrder: [
        asInstrumentId("inst-vln"),
        asInstrumentId("inst-vln"),
      ],
    });
    const result = validateInstrumentTopology(state);
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DUPLICATE_INSTRUMENT_ID
      )
    ).toBe(true);
  });

  it("8. Duplicate staff ID rejection", () => {
    const ownership = validateInstrumentStaffOwnership({
      instrumentId: asInstrumentId("inst-vln"),
      staffIds: [asStaffId("staff-vln"), asStaffId("staff-vln")],
      staves: singleStaffViolin().staves,
    });
    expect(ownership.ok).toBe(false);
    expect(
      ownership.diagnostics.some(
        (d) => d.code === TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_DUPLICATE_STAFF_ID
      )
    ).toBe(true);
  });

  it("9. Invalid staff ownership rejection", () => {
    const piano = pairedPiano();
    const ownership = validateInstrumentStaffOwnership({
      instrumentId: asInstrumentId("inst-vln"),
      staffIds: [asStaffId("staff-pno-u")],
      staves: piano.staves,
    });
    expect(ownership.ok).toBe(false);
    expect(
      ownership.diagnostics.some(
        (d) =>
          d.code === TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_STAFF_OWNERSHIP_INVALID
      )
    ).toBe(true);
  });

  it("10. Missing primary staff rejection", () => {
    const st = staff("staff-aux", "inst-x", 0, "auxiliary", "treble");
    const inst = instrument("inst-x", "flute", 1, ["staff-aux"], "woodwinds");
    const state: InstrumentTopologyState = freezeDeep({
      instrumentOrder: [inst.id],
      instruments: { [String(inst.id)]: inst },
      staves: { [String(st.id)]: st },
    });
    const result = validateInstrumentTopology(state);
    expect(result.ok).toBe(false);
    expect(
      result.diagnostics.some(
        (d) =>
          d.code === TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_PRIMARY_STAFF_MISSING
      )
    ).toBe(true);
  });

  it("11. Explicit instrument ordering", () => {
    const vln = instrument("a-vln", "violin1", 20, ["s-vln"], "strings");
    const fl = instrument("b-fl", "flute", 10, ["s-fl"], "woodwinds");
    const sVln = staff("s-vln", "a-vln", 0, "primary");
    const sFl = staff("s-fl", "b-fl", 0, "primary");
    const state: InstrumentTopologyState = freezeDeep({
      instrumentOrder: [vln.id, fl.id],
      instruments: {
        [String(vln.id)]: vln,
        [String(fl.id)]: fl,
      },
      staves: {
        [String(sVln.id)]: sVln,
        [String(sFl.id)]: sFl,
      },
    });
    // Explicit order is violin then flute, even though flute has lower scoreOrder.
    expect(state.instrumentOrder.map(String)).toEqual(["a-vln", "b-fl"]);
    const normalized = normalizeInstrumentOrder({
      instrumentOrder: state.instrumentOrder,
      instruments: state.instruments,
    });
    expect(normalized.map(String)).toEqual(["a-vln", "b-fl"]);
  });

  it("12. Explicit staff ordering", () => {
    const state = pairedPiano();
    const normalized = normalizeStaffOrder({
      instrumentId: asInstrumentId("inst-pno"),
      staffIds: [asStaffId("staff-pno-l"), asStaffId("staff-pno-u")],
      staves: state.staves,
    });
    expect(normalized.map(String)).toEqual(["staff-pno-u", "staff-pno-l"]);
  });

  it("13. scoreFamily used semantically", () => {
    const piano = pairedPiano().instruments["inst-pno"]!;
    const harp = pairedHarp().instruments["inst-hp"]!;
    expect(piano.scoreFamily).toBe("keyboard");
    expect(harp.scoreFamily).toBe("strings");
    const registryPiano = getCanonicalInstrument("piano")!;
    expect(registryPiano.scoreFamily).toBe("keyboard");
    expect(piano.scoreFamily).toBe(registryPiano.scoreFamily);
  });

  it("14. storageFamily not used for UI ordering", () => {
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\bstorageFamily\b/);
    }
    // Piano registry storageFamily is "strings" (compat) but topology uses scoreFamily.
    const registryPiano = getCanonicalInstrument("piano")!;
    expect(registryPiano.storageFamily).toBe("strings");
    expect(registryPiano.scoreFamily).toBe("keyboard");
    expect(pairedPiano().instruments["inst-pno"]!.scoreFamily).toBe("keyboard");
  });

  it("15. Serializable command contracts", () => {
    expect(TOPOLOGY_COMMAND_TYPES).toContain(ADD_INSTRUMENT_V1);
    expect(TOPOLOGY_COMMAND_TYPES).toHaveLength(18);
    const command: TopologyCommandContractV1 = {
      type: ADD_INSTRUMENT_V1,
      version: TOPOLOGY_COMMAND_VERSION,
      payload: {
        registryInstrumentId: asCanonicalInstrumentId("violin1"),
        insertionPoint: { scoreEnd: true },
        visible: true,
      },
    };
    const json = JSON.stringify(command);
    const parsed = JSON.parse(json) as TopologyCommandContractV1;
    expect(parsed.type).toBe(ADD_INSTRUMENT_V1);
    expect(parsed.version).toBe(1);
    expect(parsed.payload).toEqual(command.payload);

    const reorder: TopologyCommandContractV1 = {
      type: REORDER_INSTRUMENT_V1,
      version: TOPOLOGY_COMMAND_VERSION,
      payload: {
        instrumentId: asInstrumentId("inst-vln"),
        destination: { beforeInstrumentId: asInstrumentId("inst-fl") },
        familyPolicy: "preserveFamily",
      },
    };
    expect(JSON.parse(JSON.stringify(reorder)).type).toBe(REORDER_INSTRUMENT_V1);

    const visibility: TopologyCommandContractV1 = {
      type: SET_INSTRUMENT_VISIBILITY_V1,
      version: TOPOLOGY_COMMAND_VERSION,
      payload: { instrumentId: asInstrumentId("inst-vln"), visible: false },
    };
    expect(JSON.parse(JSON.stringify(visibility)).payload.visible).toBe(false);
  });

  it("16. No React/store/VexFlow dependencies", () => {
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/from\s+["']react["']/);
      expect(src).not.toMatch(/zustand|useMusicStore/);
      expect(src).not.toMatch(/vexflow|VexFlow/i);
      expect(src).not.toMatch(/getBoundingClientRect|document\.createElement/);
    }
  });

  it("17. Input immutability", () => {
    const state = freezeDeep(pairedPiano());
    const before = JSON.stringify(state);
    normalizeInstrumentTopologyState(state);
    validateInstrumentTopology(state);
    validateTopologyCommandScope({
      state,
      scope: { instrumentIds: [asInstrumentId("inst-pno")] },
    });
    expect(JSON.stringify(state)).toBe(before);
    expect(() => {
      (state.instrumentOrder as InstrumentId[]).push(asInstrumentId("x"));
    }).toThrow();
  });

  it("18. Deterministic normalization", () => {
    const vln = instrument("z-vln", "violin1", 30, ["s1"], "strings");
    const fl = instrument("a-fl", "flute", 10, ["s2"], "woodwinds");
    const s1 = staff("s1", "z-vln", 0, "primary");
    const s2 = staff("s2", "a-fl", 0, "primary");
    const instruments = {
      [String(vln.id)]: vln,
      [String(fl.id)]: fl,
    };
    const staves = {
      [String(s1.id)]: s1,
      [String(s2.id)]: s2,
    };
    const a = normalizeInstrumentOrder({
      instrumentOrder: [],
      instruments,
    });
    const b = normalizeInstrumentOrder({
      instrumentOrder: [],
      instruments,
    });
    expect(a.map(String)).toEqual(b.map(String));
    // Missing from order → append by scoreOrder then id.
    expect(a.map(String)).toEqual(["a-fl", "z-vln"]);

    const staffA = normalizeStaffOrder({
      instrumentId: asInstrumentId("inst-pno"),
      staffIds: [asStaffId("staff-pno-l"), asStaffId("staff-pno-u")],
      staves: pairedPiano().staves,
    });
    const staffB = normalizeStaffOrder({
      instrumentId: asInstrumentId("inst-pno"),
      staffIds: [asStaffId("staff-pno-u"), asStaffId("staff-pno-l")],
      staves: pairedPiano().staves,
    });
    expect(staffA.map(String)).toEqual(staffB.map(String));

    const empty = createEmptyTopologyChangeSet();
    expect(empty.topologyChanged).toBe(true);
    expect(empty.createdInstrumentIds).toHaveLength(0);

    // Unknown registry key rejected.
    const bad = instrument("bad", "not_a_real_instrument", 1, ["sb"], "other");
    const badStaff = staff("sb", "bad", 0, "primary");
    const badState: InstrumentTopologyState = freezeDeep({
      instrumentOrder: [bad.id],
      instruments: { bad: bad },
      staves: { sb: badStaff },
    });
    const badResult = validateInstrumentTopology(badState);
    expect(
      badResult.diagnostics.some(
        (d) =>
          d.code ===
          TOPOLOGY_DIAGNOSTIC_CODES.TOPOLOGY_REGISTRY_INSTRUMENT_UNKNOWN
      )
    ).toBe(true);

    void staves;
  });
});

type InstrumentId = ReturnType<typeof asInstrumentId>;
