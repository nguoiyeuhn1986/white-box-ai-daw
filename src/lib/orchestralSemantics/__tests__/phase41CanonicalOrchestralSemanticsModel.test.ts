/**
 * Phase 4.1 — Canonical orchestral semantics model contracts.
 *
 * Model / validation / pure resolution only.
 * No UI. No pitch-mode mutation. No Phase 4.2.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createSequentialEditingIdFactory } from "@/lib/editing/commandBus";
import { assertCanonicalIdsUnique } from "@/lib/instrumentRegistry/canonicalInstruments";
import { asPartDescriptorId } from "@/lib/instrumentTopology/partDescriptorTypes";
import {
  asInstrumentId,
  asStaffId,
  type InstrumentDefinition,
  type StaffDefinition,
} from "@/types/orchestralScore";
import {
  KNOWN_TRANSPOSITION_DESCRIPTORS,
  assertNoCopiedMusicalContentInSemantics,
  createOrchestralSemanticsIdFactory,
  normalizeOrchestralSemantics,
  resolveInstrumentSemantics,
  resolveInstrumentStaffTopology,
  resolveInstrumentTransposition,
  validateCondensingCandidate,
  validateCueCapability,
  validateDivisiCapability,
  validateInstrumentStaffTopology,
  validatePartMembershipCandidate,
  validatePercussionMapping,
  validateStaffOwnershipStrict,
  asCondensingGroupId,
  asPercussionMapId,
  asPercussionSoundId,
  type OrchestralInstrumentSemantics,
} from "@/lib/orchestralSemantics";

const MODULE_ROOT = join(process.cwd(), "src/lib/orchestralSemantics");
const REGISTRY_ROOT = join(process.cwd(), "src/lib/instrumentRegistry");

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

function instrument(
  id: string,
  templateKey: string,
  opts?: Partial<InstrumentDefinition>
): InstrumentDefinition {
  return {
    id: asInstrumentId(id),
    templateKey,
    displayName: opts?.displayName ?? templateKey,
    shortName: opts?.shortName ?? templateKey.slice(0, 3),
    family: opts?.family ?? "woodwinds",
    scoreOrder: opts?.scoreOrder ?? 1,
    staffTemplates: opts?.staffTemplates ?? [
      { staffIndex: 0, defaultClef: "treble", role: "main" },
    ],
    supportsDivisi: opts?.supportsDivisi ?? false,
    supportsMultipleVoices: opts?.supportsMultipleVoices ?? true,
    visible: true,
    transposition: opts?.transposition,
    ...opts,
  };
}

function staff(
  id: string,
  instrumentId: string,
  staffIndex: number,
  defaultClef: StaffDefinition["defaultClef"] = "treble"
): StaffDefinition {
  return {
    id: asStaffId(id),
    instrumentId: asInstrumentId(instrumentId),
    staffIndex,
    defaultClef,
    visible: true,
    showEmptyStaff: true,
  };
}

describe("Phase 4.1 — Canonical orchestral semantics model", () => {
  it("1. Opaque instrument identity", () => {
    const ids = createOrchestralSemanticsIdFactory(
      createSequentialEditingIdFactory({ prefix: "p41", start: 1 })
    );
    const a = ids.nextCueDirectiveId();
    const b = ids.nextCueDirectiveId();
    expect(a).not.toBe(b);
    expect(String(a)).toContain("cue-directive");
    const fl = instrument("inst-fl-1", "flute");
    const resolved = resolveInstrumentSemantics({
      instrument: fl,
      staves: [staff("staff-fl", "inst-fl-1", 0)],
    });
    expect(resolved.semantics?.instrumentId).toBe(asInstrumentId("inst-fl-1"));
    expect(String(resolved.semantics?.instrumentId)).not.toBe("0");
    expect(String(resolved.semantics?.instrumentId)).not.toBe("flute");
  });

  it("2. Instrument identity independent from array order", () => {
    const a = resolveInstrumentSemantics({
      instrument: instrument("inst-a", "flute", { scoreOrder: 2 }),
      staves: [staff("s-a", "inst-a", 0)],
    }).semantics!;
    const b = resolveInstrumentSemantics({
      instrument: instrument("inst-b", "oboe", { scoreOrder: 1, family: "woodwinds" }),
      staves: [staff("s-b", "inst-b", 0)],
    }).semantics!;
    const forward = normalizeOrchestralSemantics([a, b]);
    const reverse = normalizeOrchestralSemantics([b, a]);
    expect(forward.items.map((i) => String(i.instrumentId))).toEqual(
      reverse.items.map((i) => String(i.instrumentId))
    );
    expect(String(a.instrumentId)).toBe("inst-a");
    expect(String(b.instrumentId)).toBe("inst-b");
  });

  it("3. Staff ownership validation", () => {
    const ok = validateStaffOwnershipStrict({
      instrumentId: "inst-fl",
      staves: [staff("s1", "inst-fl", 0)],
    });
    expect(ok.ok).toBe(true);
    const bad = validateStaffOwnershipStrict({
      instrumentId: "inst-fl",
      staves: [staff("s1", "inst-ob", 0)],
    });
    expect(bad.ok).toBe(false);
    expect(bad.diagnostics[0]?.code).toBe("ORCHESTRAL_STAFF_OWNERSHIP_INVALID");
  });

  it("4. Single-staff topology", () => {
    const inst = instrument("inst-fl", "flute");
    const topology = resolveInstrumentStaffTopology({
      instrument: inst,
      staves: [staff("s-fl", "inst-fl", 0)],
    });
    expect(topology.staffCount).toBe(1);
    expect(topology.paired).toBe(false);
    expect(topology.roles[0]).toBe("primary");
  });

  it("5. Piano paired-staff topology", () => {
    const piano = instrument("inst-pn", "piano", {
      family: "keyboard",
      staffTemplates: [
        { staffIndex: 0, defaultClef: "treble", role: "upper" },
        { staffIndex: 1, defaultClef: "bass", role: "lower" },
      ],
    });
    const topology = resolveInstrumentStaffTopology({
      instrument: piano,
      staves: [
        staff("pn-up", "inst-pn", 0, "treble"),
        staff("pn-lo", "inst-pn", 1, "bass"),
      ],
    });
    expect(topology.paired).toBe(true);
    expect(topology.roles).toEqual(["pairedUpper", "pairedLower"]);
    const resolved = resolveInstrumentSemantics({
      instrument: piano,
      staves: [
        staff("pn-up", "inst-pn", 0, "treble"),
        staff("pn-lo", "inst-pn", 1, "bass"),
      ],
    });
    expect(resolved.semantics?.capabilities.pairedStaff).toBe(true);
    expect(resolved.semantics?.orchestralRole).toBe("keyboard");
  });

  it("6. Harp paired-staff topology", () => {
    const harp = instrument("inst-hp", "harp", {
      family: "strings",
      staffTemplates: [
        { staffIndex: 0, defaultClef: "treble", role: "upper" },
        { staffIndex: 1, defaultClef: "bass", role: "lower" },
      ],
    });
    const topology = resolveInstrumentStaffTopology({
      instrument: harp,
      staves: [
        staff("hp-up", "inst-hp", 0),
        staff("hp-lo", "inst-hp", 1, "bass"),
      ],
    });
    expect(topology.paired).toBe(true);
    expect(resolveInstrumentSemantics({ instrument: harp, staves: [
      staff("hp-up", "inst-hp", 0),
      staff("hp-lo", "inst-hp", 1, "bass"),
    ] }).semantics?.orchestralRole).toBe("harp");
  });

  it("7. B-flat transposition descriptor", () => {
    const t = KNOWN_TRANSPOSITION_DESCRIPTORS.bFlatClarinet;
    expect(t.chromaticSemitones).toBe(-2);
    expect(t.diatonicSteps).toBe(-1);
    expect(t.keySignaturePolicy).toBe("transpose");
    const resolved = resolveInstrumentTransposition({ templateKey: "clarinet" });
    expect(resolved.chromaticSemitones).toBe(-2);
  });

  it("8. E-flat transposition descriptor", () => {
    const t = KNOWN_TRANSPOSITION_DESCRIPTORS.eFlatClarinet;
    expect(t.chromaticSemitones).toBe(3);
    expect(t.diatonicSteps).toBe(2);
    expect(t.keySignaturePolicy).toBe("transpose");
    expect(t.displayName).toBe("Clarinet in Eb");
  });

  it("9. F transposition descriptor", () => {
    const t = KNOWN_TRANSPOSITION_DESCRIPTORS.hornInF;
    expect(t.chromaticSemitones).toBe(-7);
    expect(t.keySignaturePolicy).toBe("transpose");
    expect(resolveInstrumentTransposition({ templateKey: "horn" }).chromaticSemitones).toBe(-7);
  });

  it("10. Piccolo octave transposition", () => {
    const t = KNOWN_TRANSPOSITION_DESCRIPTORS.piccolo;
    expect(t.chromaticSemitones).toBe(12);
    expect(t.octaveDisplacement).toBe(1);
    const resolved = resolveInstrumentSemantics({
      instrument: instrument("inst-picc", "piccolo"),
      staves: [staff("s-picc", "inst-picc", 0)],
    });
    expect(resolved.semantics?.capabilities.octaveTransposing).toBe(true);
    expect(resolved.semantics?.capabilities.transposing).toBe(false);
  });

  it("11. Double bass octave transposition", () => {
    const t = KNOWN_TRANSPOSITION_DESCRIPTORS.doubleBass;
    expect(t.chromaticSemitones).toBe(-12);
    expect(t.octaveDisplacement).toBe(-1);
    const resolved = resolveInstrumentSemantics({
      instrument: instrument("inst-cb", "contrabass", { family: "strings" }),
      staves: [staff("s-cb", "inst-cb", 0)],
    });
    expect(resolved.semantics?.capabilities.octaveTransposing).toBe(true);
  });

  it("12. Non-transposing instrument", () => {
    const t = KNOWN_TRANSPOSITION_DESCRIPTORS.concert;
    expect(t.chromaticSemitones).toBe(0);
    expect(t.keySignaturePolicy).toBe("concert");
    const resolved = resolveInstrumentSemantics({
      instrument: instrument("inst-fl", "flute"),
      staves: [staff("s-fl", "inst-fl", 0)],
    });
    expect(resolved.semantics?.transposition.chromaticSemitones).toBe(0);
    expect(resolved.semantics?.capabilities.transposing).toBe(false);
    expect(resolved.semantics?.pitchDomain).toBe("concert");
  });

  it("13. Pitched percussion capability", () => {
    const resolved = resolveInstrumentSemantics({
      instrument: instrument("inst-timp", "timpani", {
        family: "percussion",
        staffTemplates: [
          { staffIndex: 0, defaultClef: "bass", role: "percussion" },
        ],
      }),
      staves: [staff("s-timp", "inst-timp", 0, "bass")],
    });
    expect(resolved.semantics?.capabilities.pitched).toBe(true);
    expect(resolved.semantics?.capabilities.unpitched).toBe(false);
    expect(resolved.semantics?.orchestralRole).toBe("pitchedPercussion");
  });

  it("14. Unpitched percussion capability", () => {
    const resolved = resolveInstrumentSemantics({
      instrument: instrument("inst-sn", "snare", {
        family: "percussion",
        staffTemplates: [
          { staffIndex: 0, defaultClef: "percussion", role: "percussion" },
        ],
      }),
      staves: [staff("s-sn", "inst-sn", 0, "percussion")],
    });
    expect(resolved.semantics?.capabilities.unpitched).toBe(true);
    expect(resolved.semantics?.capabilities.pitched).toBe(false);
    expect(resolved.semantics?.orchestralRole).toBe("unpitchedPercussion");
  });

  it("15. Divisi capability validation", () => {
    const violin = resolveInstrumentSemantics({
      instrument: instrument("inst-vn", "violin1", {
        family: "strings",
        supportsDivisi: true,
      }),
      staves: [staff("s-vn", "inst-vn", 0)],
    }).semantics!;
    expect(validateDivisiCapability(violin).ok).toBe(true);

    const piano = resolveInstrumentSemantics({
      instrument: instrument("inst-pn", "piano", {
        family: "keyboard",
        supportsDivisi: false,
        staffTemplates: [
          { staffIndex: 0, defaultClef: "treble", role: "upper" },
          { staffIndex: 1, defaultClef: "bass", role: "lower" },
        ],
      }),
      staves: [
        staff("pn-up", "inst-pn", 0),
        staff("pn-lo", "inst-pn", 1, "bass"),
      ],
    }).semantics!;
    expect(validateDivisiCapability(piano).ok).toBe(false);
    expect(validateDivisiCapability(piano).diagnostics[0]?.code).toBe(
      "ORCHESTRAL_DIVISI_UNSUPPORTED"
    );
  });

  it("16. Cue capability validation", () => {
    const fl = resolveInstrumentSemantics({
      instrument: instrument("inst-fl", "flute"),
      staves: [staff("s-fl", "inst-fl", 0)],
    }).semantics!;
    expect(validateCueCapability(fl).ok).toBe(true);
  });

  it("17. Condensing capability validation", () => {
    const fl = resolveInstrumentSemantics({
      instrument: instrument("inst-fl", "flute", { supportsDivisi: true }),
      staves: [staff("s-fl", "inst-fl", 0)],
    }).semantics!;
    const ob = resolveInstrumentSemantics({
      instrument: instrument("inst-ob", "oboe", { supportsDivisi: true }),
      staves: [staff("s-ob", "inst-ob", 0)],
    }).semantics!;
    expect(fl.capabilities.supportsCondensing).toBe(true);
    const ok = validateCondensingCandidate(
      {
        condensingGroupId: asCondensingGroupId("cg-1"),
        memberInstrumentIds: [fl.instrumentId, ob.instrumentId],
        family: "woodwinds",
      },
      [fl, ob]
    );
    expect(ok.ok).toBe(true);

    const piano = resolveInstrumentSemantics({
      instrument: instrument("inst-pn", "piano", { family: "keyboard" }),
      staves: [staff("s-pn", "inst-pn", 0)],
    }).semantics!;
    expect(
      validateCondensingCandidate(
        {
          condensingGroupId: asCondensingGroupId("cg-2"),
          memberInstrumentIds: [piano.instrumentId, fl.instrumentId],
          family: "woodwinds",
        },
        [piano, fl]
      ).ok
    ).toBe(false);
  });

  it("18. Part membership candidate validation", () => {
    const known = new Set(["inst-fl"]);
    const ok = validatePartMembershipCandidate(
      {
        partDefinitionId: asPartDescriptorId("part:inst-fl"),
        projectInstrumentId: asInstrumentId("inst-fl"),
        staffIds: [asStaffId("s-fl")],
      },
      known
    );
    expect(ok.ok).toBe(true);
    const bad = validatePartMembershipCandidate(
      {
        partDefinitionId: asPartDescriptorId("part:missing"),
        projectInstrumentId: asInstrumentId("missing"),
        staffIds: [asStaffId("s-x")],
      },
      known
    );
    expect(bad.ok).toBe(false);
    expect(bad.diagnostics[0]?.code).toBe("ORCHESTRAL_PART_MEMBERSHIP_INVALID");
  });

  it("19. Input immutability", () => {
    const inst = freezeDeep(instrument("inst-fl", "flute"));
    const staves = freezeDeep([staff("s-fl", "inst-fl", 0)]);
    const result = resolveInstrumentSemantics({ instrument: inst, staves });
    expect(result.ok).toBe(true);
    expect(() => {
      (staves as StaffDefinition[]).push(staff("extra", "inst-fl", 1));
    }).toThrow();
  });

  it("20. Deterministic normalization", () => {
    const a = resolveInstrumentSemantics({
      instrument: instrument("inst-z", "flute"),
      staves: [staff("s-z", "inst-z", 0)],
    }).semantics!;
    const b = resolveInstrumentSemantics({
      instrument: instrument("inst-a", "oboe"),
      staves: [staff("s-a", "inst-a", 0)],
    }).semantics!;
    const n1 = normalizeOrchestralSemantics([a, b]);
    const n2 = normalizeOrchestralSemantics([b, a]);
    expect(n1.items.map((i) => i.registryInstrumentId)).toEqual(
      n2.items.map((i) => i.registryInstrumentId)
    );
    const dup = normalizeOrchestralSemantics([a, { ...a }]);
    expect(dup.ok).toBe(false);
    expect(dup.diagnostics[0]?.code).toBe("ORCHESTRAL_INSTRUMENT_ID_DUPLICATE");
  });

  it("21. Serialization round-trip", () => {
    const resolved = resolveInstrumentSemantics({
      instrument: instrument("inst-cl", "clarinet"),
      staves: [staff("s-cl", "inst-cl", 0)],
    });
    const json = JSON.stringify(resolved.semantics);
    const roundTrip = JSON.parse(json) as OrchestralInstrumentSemantics;
    expect(roundTrip.instrumentId).toBe("inst-cl");
    expect(roundTrip.registryInstrumentId).toBe("clarinet");
    expect(roundTrip.transposition.chromaticSemitones).toBe(-2);
    expect(roundTrip.pitchDomain).toBe("concert");
  });

  it("22. No UI/store/VexFlow dependencies", () => {
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/from ["']react["']/);
      expect(src).not.toMatch(/from ["']react-dom["']/);
      expect(src).not.toMatch(/\b(zustand|useMusicStore)\b/);
      expect(src).not.toMatch(/from ["']vexflow["']/i);
      expect(src).not.toMatch(/\bimport\s+.*\bVexFlow\b/);
      expect(src).not.toMatch(/\bdocument\.(getElementById|querySelector)\b/);
    }
  });

  it("23. No duplicate instrument registry", () => {
    expect(assertCanonicalIdsUnique()).toEqual([]);
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/CANONICAL_COMPOSE_INSTRUMENTS\s*=/);
      expect(src).not.toMatch(/new\s+Map\s*<.*instrument/i);
    }
    // Semantics resolves through existing registry helpers only.
    const resolveSrc = stripComments(
      readFileSync(join(MODULE_ROOT, "resolveInstrumentSemantics.ts"), "utf8")
    );
    expect(resolveSrc).toMatch(/getCanonicalInstrument/);
    expect(resolveSrc).toMatch(/from ["']@\/lib\/instrumentRegistry\/canonicalInstruments["']/);
    const registryFiles = readdirSync(REGISTRY_ROOT).filter((f) =>
      f.endsWith(".ts")
    );
    expect(registryFiles.length).toBeGreaterThan(0);
  });

  it("24. No copied score content", () => {
    const resolved = resolveInstrumentSemantics({
      instrument: instrument("inst-fl", "flute"),
      staves: [staff("s-fl", "inst-fl", 0)],
    });
    expect(assertNoCopiedMusicalContentInSemantics(resolved.semantics)).toBe(
      true
    );
    expect(
      assertNoCopiedMusicalContentInSemantics({
        notes: [{ id: "n1" }],
      })
    ).toBe(false);

    const ownership = validateInstrumentStaffTopology({
      instrument: instrument("inst-fl", "flute"),
      staves: [staff("s-fl", "inst-fl", 0)],
    });
    expect(ownership.ok).toBe(true);

    const perc = validatePercussionMapping({
      percussionMapId: asPercussionMapId("pm-1"),
      instrumentId: asInstrumentId("inst-sn"),
      sounds: [asPercussionSoundId("hit")],
      pitched: false,
    });
    expect(perc.ok).toBe(true);
  });
});
