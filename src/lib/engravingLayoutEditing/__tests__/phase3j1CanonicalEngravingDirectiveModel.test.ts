/**
 * Phase 3J.1 — Canonical engraving directive model contracts.
 *
 * Contracts / validation / pure helpers only.
 * No break behavior. No React UI. No Phase 3J.2.
 */
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createSequentialEditingIdFactory } from "@/lib/editing/commandBus";
import {
  ADD_SYSTEM_BREAK_V1,
  ENGRAVING_COMMAND_TYPES,
  ENGRAVING_COMMAND_VERSION,
  ENGRAVING_DIAGNOSTIC_CODES,
  SET_PAGE_MARGINS_V1,
  assertNoCopiedMusicalContentInProfile,
  createEmptyEngravingChangeSet,
  createEngravingIdFactory,
  normalizeEngravingChangeSet,
  normalizeEngravingDirectiveCollection,
  resolveLayoutProfileForSurface,
  sortEngravingDirectivesDeterministically,
  validateDirectiveTargetExists,
  validateEngravingDirectiveScope,
  validateEngravingUnit,
  validateLayoutProfile,
  type EngravingCommandContractV1,
  type EngravingDirective,
  type LayoutProfile,
} from "@/lib/engravingLayoutEditing";
import {
  asEngravingDirectiveId,
  asInstrumentId,
  asLayoutProfileId,
  asMeasureId,
  asStaffId,
} from "@/types/orchestralScore";

const MODULE_ROOT = join(process.cwd(), "src/lib/engravingLayoutEditing");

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

const M0 = asMeasureId("m-0");
const M1 = asMeasureId("m-1");
const M2 = asMeasureId("m-2");
const INST = asInstrumentId("inst-fl");
const STAFF = asStaffId("staff-fl");
const PROFILE_FS = asLayoutProfileId("profile-full-score");
const PROFILE_PART = asLayoutProfileId("profile-part-fl");

function fullScoreProfile(
  overrides?: Partial<LayoutProfile>
): LayoutProfile {
  return {
    id: PROFILE_FS,
    kind: "fullScore",
    name: "Full Score",
    target: { type: "fullScore" },
    enabled: true,
    ...overrides,
  };
}

function partProfile(overrides?: Partial<LayoutProfile>): LayoutProfile {
  return {
    id: PROFILE_PART,
    kind: "part",
    name: "Flute Part",
    target: { type: "part", projectInstrumentId: INST },
    enabled: true,
    ...overrides,
  };
}

function directive(
  partial: Partial<EngravingDirective> &
    Pick<EngravingDirective, "id" | "family" | "scope">
): EngravingDirective {
  return {
    layoutProfileId: PROFILE_FS,
    enabled: true,
    ...partial,
  };
}

describe("Phase 3J.1 — Canonical engraving directive model", () => {
  it("1. Stable layout-profile identity", () => {
    const ids = createEngravingIdFactory(
      createSequentialEditingIdFactory({ prefix: "j1", start: 1 })
    );
    const a = ids.nextLayoutProfileId();
    const b = ids.nextLayoutProfileId();
    expect(a).not.toBe(b);
    expect(String(a)).toContain("layout-profile");
    const renamed: LayoutProfile = {
      ...fullScoreProfile({ id: a }),
      name: "Concert Full Score",
    };
    expect(renamed.id).toBe(a);
  });

  it("2. Full Score profile", () => {
    const profile = fullScoreProfile();
    expect(validateLayoutProfile(profile).ok).toBe(true);
    expect(profile.target.type).toBe("fullScore");
    expect(profile.kind).toBe("fullScore");
  });

  it("3. Part profile references project instrument", () => {
    const profile = partProfile();
    expect(validateLayoutProfile(profile).ok).toBe(true);
    expect(profile.target.type).toBe("part");
    if (profile.target.type === "part") {
      expect(profile.target.projectInstrumentId).toBe(INST);
    }
  });

  it("4. No copied score content in profile", () => {
    const profile = fullScoreProfile();
    expect(assertNoCopiedMusicalContentInProfile(profile)).toBe(true);
    expect("notes" in profile).toBe(false);
    expect("scoreEvents" in profile).toBe(false);
    expect("tracks" in profile).toBe(false);
  });

  it("5. Stable directive identity", () => {
    const ids = createEngravingIdFactory(
      createSequentialEditingIdFactory({ prefix: "j1d", start: 10 })
    );
    const id = ids.nextEngravingDirectiveId();
    const d = directive({
      id,
      family: "systemBreak",
      scope: { type: "measure", measureId: M1 },
    });
    const updated = { ...d, enabled: false };
    expect(updated.id).toBe(id);
  });

  it("6. Document scope", () => {
    expect(
      validateEngravingDirectiveScope({ type: "document" }).ok
    ).toBe(true);
  });

  it("7. Measure scope", () => {
    expect(
      validateEngravingDirectiveScope({ type: "measure", measureId: M0 }).ok
    ).toBe(true);
  });

  it("8. Measure-range scope", () => {
    expect(
      validateEngravingDirectiveScope({
        type: "measureRange",
        startMeasureId: M0,
        endMeasureId: M2,
      }).ok
    ).toBe(true);
  });

  it("9. Instrument scope", () => {
    expect(
      validateEngravingDirectiveScope({
        type: "instrument",
        instrumentId: INST,
      }).ok
    ).toBe(true);
  });

  it("10. Staff scope", () => {
    expect(
      validateEngravingDirectiveScope({
        type: "staff",
        instrumentId: INST,
        staffId: STAFF,
      }).ok
    ).toBe(true);
  });

  it("11. Family scope", () => {
    expect(
      validateEngravingDirectiveScope({
        type: "family",
        familyId: "woodwinds",
      }).ok
    ).toBe(true);
  });

  it("12. Invalid target rejection", () => {
    const d = directive({
      id: asEngravingDirectiveId("dir-missing"),
      family: "measureWidth",
      scope: { type: "measure", measureId: asMeasureId("m-missing") },
    });
    const result = validateDirectiveTargetExists(d, {
      measureIds: new Set([String(M0), String(M1)]),
      instrumentIds: new Set([String(INST)]),
      staffById: new Map([
        [String(STAFF), { instrumentId: String(INST) }],
      ]),
      familyIds: new Set(["woodwinds"]),
      layoutProfileIds: new Set([String(PROFILE_FS)]),
    });
    expect(result.ok).toBe(false);
    expect(result.diagnostics[0]?.code).toBe(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_TARGET_NOT_FOUND
    );
  });

  it("13. Valid staff-space unit", () => {
    expect(
      validateEngravingUnit({ unit: "staffSpace", value: 2.5 }).ok
    ).toBe(true);
  });

  it("14. Valid millimeter unit", () => {
    expect(
      validateEngravingUnit({ unit: "millimeter", value: 12 }).ok
    ).toBe(true);
  });

  it("15. Pixel unit rejection", () => {
    const result = validateEngravingUnit({
      unit: "pixel",
      value: 40,
    } as { unit: string; value: number });
    expect(result.ok).toBe(false);
    expect(result.diagnostics[0]?.code).toBe(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_PIXEL_UNIT_FORBIDDEN
    );
  });

  it("16. Deterministic directive order", () => {
    const a = directive({
      id: asEngravingDirectiveId("dir-b"),
      family: "pageBreak",
      scope: { type: "measure", measureId: M1 },
    });
    const b = directive({
      id: asEngravingDirectiveId("dir-a"),
      family: "systemBreak",
      scope: { type: "measure", measureId: M2 },
    });
    const c = directive({
      id: asEngravingDirectiveId("dir-c"),
      family: "systemBreak",
      scope: { type: "measure", measureId: M0 },
    });
    const sorted = sortEngravingDirectivesDeterministically([a, b, c]);
    expect(sorted.map((d) => d.id)).toEqual([
      asEngravingDirectiveId("dir-c"),
      asEngravingDirectiveId("dir-a"),
      asEngravingDirectiveId("dir-b"),
    ]);
    const again = sortEngravingDirectivesDeterministically([c, a, b]);
    expect(again.map((d) => String(d.id))).toEqual(
      sorted.map((d) => String(d.id))
    );
  });

  it("17. Directive ChangeSet normalization", () => {
    const empty = createEmptyEngravingChangeSet();
    expect(empty.createdDirectiveIds).toEqual([]);
    expect(empty.horizontalLayoutChanged).toBe(false);
    const normalized = normalizeEngravingChangeSet({
      createdDirectiveIds: [
        asEngravingDirectiveId("d2"),
        asEngravingDirectiveId("d1"),
        asEngravingDirectiveId("d1"),
      ],
      affectedMeasureIds: [M1, M0, M1],
      systemPackingChanged: true,
      pagePackingChanged: true,
    });
    expect(normalized.createdDirectiveIds).toEqual([
      asEngravingDirectiveId("d1"),
      asEngravingDirectiveId("d2"),
    ]);
    expect(normalized.affectedMeasureIds).toEqual([M0, M1]);
    expect(normalized.systemPackingChanged).toBe(true);
    expect(normalized.pagePackingChanged).toBe(true);
    expect("pageIndex" in normalized).toBe(false);
    expect("svg" in normalized).toBe(false);
  });

  it("18. Serializable command contracts", () => {
    const contract: EngravingCommandContractV1 = freezeDeep({
      type: ADD_SYSTEM_BREAK_V1,
      version: ENGRAVING_COMMAND_VERSION,
      payload: {
        layoutProfileId: PROFILE_FS,
        measureId: M1,
        enabled: true,
      },
    });
    const roundTrip = JSON.parse(JSON.stringify(contract));
    expect(roundTrip.type).toBe(ADD_SYSTEM_BREAK_V1);
    expect(roundTrip.version).toBe(1);
    expect(ENGRAVING_COMMAND_TYPES).toContain(SET_PAGE_MARGINS_V1);
    expect(ENGRAVING_COMMAND_TYPES).toHaveLength(32);
  });

  it("19. No React/store/VexFlow dependencies", () => {
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/from ["']react["']/);
      expect(src).not.toMatch(/from ["']react-dom["']/);
      expect(src).not.toMatch(/\b(zustand|useMusicStore)\b/);
      expect(src).not.toMatch(/\b(vexflow|VexFlow)\b/);
      expect(src).not.toMatch(/\bdocument\.(getElementById|querySelector)\b/);
    }
  });

  it("20. Input immutability", () => {
    const profiles = freezeDeep([fullScoreProfile(), partProfile()]);
    const result = resolveLayoutProfileForSurface({
      profiles,
      surface: "fullScore",
    });
    expect(result.ok).toBe(true);
    expect(() => {
      (profiles as LayoutProfile[]).push(fullScoreProfile());
    }).toThrow();
  });

  it("21. Full Score/Current Part profile resolution", () => {
    const profiles = [fullScoreProfile(), partProfile()];
    const full = resolveLayoutProfileForSurface({
      profiles,
      surface: "fullScore",
    });
    expect(full.ok).toBe(true);
    expect(full.profile?.id).toBe(PROFILE_FS);

    const part = resolveLayoutProfileForSurface({
      profiles,
      surface: "currentPart",
      projectInstrumentId: INST,
    });
    expect(part.ok).toBe(true);
    expect(part.profile?.id).toBe(PROFILE_PART);
    if (part.profile?.target.type === "part") {
      expect(part.profile.target.projectInstrumentId).toBe(INST);
    }
  });

  it("22. No parallel musical document introduced", () => {
    for (const file of readModuleSources()) {
      const src = stripComments(readFileSync(file, "utf8"));
      expect(src).not.toMatch(/\b(partScoreDocument|copiedTracks|parallelTimeline)\b/);
      expect(src).not.toMatch(/\bfullScoreTempoEvents\b/);
      expect(src).not.toMatch(/\bpartKeySignatures\b/);
    }
    const dup = normalizeEngravingDirectiveCollection([
      directive({
        id: asEngravingDirectiveId("same"),
        family: "systemBreak",
        scope: { type: "measure", measureId: M0 },
      }),
      directive({
        id: asEngravingDirectiveId("same"),
        family: "pageBreak",
        scope: { type: "measure", measureId: M1 },
      }),
    ]);
    expect(dup.ok).toBe(false);
    expect(dup.directives).toHaveLength(1);
    expect(dup.diagnostics[0]?.code).toBe(
      ENGRAVING_DIAGNOSTIC_CODES.ENGRAVING_DIRECTIVE_ID_DUPLICATE
    );
  });
});
