/**
 * Phase 5.9 — Generation validation, explicit repair, and preview workflow gate.
 *
 * Run: npx vitest run src/lib/fullScoreGeneration/__tests__/phase59ValidationRepairPreviewWorkflow.test.ts
 */

import { describe, expect, it, vi } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import {
  asInstrumentId,
  asMeasureId,
  asNoteId,
  asProjectId,
  asTrackId,
} from "@/types/orchestralScore";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import { buildSymphonyStandardTemplate } from "@/lib/orchestralScore/templates/symphonyStandard";
import { findStaffForLegacyInstrument } from "@/lib/orchestralScore/routing/noteStaffRouting";
import { resolvePartVoiceCatalog } from "@/lib/notation/voices";
import { emptyNoteRoutingState } from "@/types/noteRouting";
import {
  GENERATION_DIAGNOSTIC_CODES,
  applyGenerationRepairs,
  approvePlan,
  applyApprovedPlan,
  asGenerationLocalId,
  asGenerationPlanId,
  asGenerationRepairId,
  asGenerationRequestId,
  buildGenerationPreview,
  cancelPreview,
  createGenerationWorkflowSession,
  generationDiagnostic,
  inspectDiagnostics,
  isBlockingApprovalSeverity,
  isFatalGenerationSeverity,
  markWorkflowStale,
  projectPreviewForView,
  proposeRepairsFromDiagnostics,
  regenerateRepairedPlan,
  rejectRepair,
  selectRepair,
  serializeCanonical,
  sortGenerationDiagnostics,
  validateFullScoreGenerationPlan,
  type ApplyableFullScoreGenerationPlan,
  type CanonicalPitch,
  type GenerationPreview,
  type GenerationRepairProposal,
  type NotationProjectionPlan,
  type ProposedGeneratedNote,
  type SerializableGenerationDocumentSnapshot,
  type SerializableGenerationContext,
} from "@/lib/fullScoreGeneration";

const MODULE_ROOT = join(process.cwd(), "src/lib/fullScoreGeneration");
const PHASE59_FILES = [
  "workflowTypes.ts",
  "validateFullScoreGenerationPlan.ts",
  "proposeGenerationRepairs.ts",
  "applyGenerationRepairs.ts",
  "buildGenerationPreview.ts",
  "generationWorkflow.ts",
  "previewOverlay.ts",
] as const;

const projectId = asProjectId("phase59-workflow");
const template = buildSymphonyStandardTemplate(projectId);
const documentSlice = {
  instruments: template.instruments,
  staves: template.staves,
  staffTrackMappings: template.mappings,
  groups: template.groups,
  timeline: {
    measures: [
      {
        id: asMeasureId("m-0"),
        order: 0,
        implicit: false,
        timeSignature: { numerator: 4, denominator: 4 },
      },
    ],
  },
};

const MEASURE_0 = asMeasureId("m-0");
const SOURCE_FP = "src-fp-phase59";
const SOURCE_NOTE_FP = "src-n1|C5|m-0|0/1|1/4";

function r(n: number, d: number) {
  return normalizeRational({ numerator: n, denominator: d });
}

function pitch(
  step: CanonicalPitch["step"],
  octave: number,
  alter = 0
): CanonicalPitch {
  return Object.freeze({ domain: "concert", step, octave, alter });
}

function pianoStaffId(index: 0 | 1) {
  return findStaffForLegacyInstrument(documentSlice, "piano", index)!;
}

function fluteStaffId() {
  return findStaffForLegacyInstrument(documentSlice, "flute", 0)!;
}

function voiceCatalog(legacyInstrument: string) {
  return resolvePartVoiceCatalog({
    instrumentId: legacyInstrument,
    orchestralDocument: {
      ...documentSlice,
      noteRouting: emptyNoteRoutingState(),
    } as never,
  })!;
}

function voiceForStaff(
  legacyInstrument: string,
  staffId: ReturnType<typeof pianoStaffId>
) {
  const voice = voiceCatalog(legacyInstrument).voices.find(
    (v) => v.ordinal === 1 && String(v.homeStaffId) === String(staffId)
  );
  if (!voice) throw new Error(`missing voice for ${staffId}`);
  return voice.id;
}

function documentSnapshot(
  revision = 0
): SerializableGenerationDocumentSnapshot {
  return Object.freeze({
    instruments: Object.freeze(
      template.instruments.map((i) =>
        Object.freeze({
          id: String(i.id),
          templateKey: i.templateKey,
          legacyTrackId: i.legacyTrackId,
        })
      )
    ),
    staves: Object.freeze(
      template.staves.map((s) =>
        Object.freeze({
          id: String(s.id),
          instrumentId: String(s.instrumentId),
        })
      )
    ),
    measures: Object.freeze([{ id: String(MEASURE_0), order: 0 }]),
    occupiedSlots: Object.freeze([]),
    currentRevision: revision,
    voiceIds: Object.freeze(
      ["piano", "flute"].flatMap((k) =>
        voiceCatalog(k).voices.map((v) => String(v.id))
      )
    ),
    trackIds: Object.freeze(["piano", "flute"]),
  });
}

function context(revision = 0): SerializableGenerationContext {
  return Object.freeze({
    documentId: "doc-59",
    currentRevision: revision,
    noteIds: Object.freeze([asNoteId("src-n1")]),
    instrumentIds: Object.freeze([
      asInstrumentId("piano"),
      asInstrumentId("flute"),
    ]),
    measureIds: Object.freeze([MEASURE_0]),
    trackIds: Object.freeze([asTrackId("piano"), asTrackId("flute")]),
    occupiedSlots: Object.freeze([]),
  });
}

function proposedNote(
  overrides: Omit<Partial<ProposedGeneratedNote>, "localId"> & {
    localId: string;
  }
): ProposedGeneratedNote {
  const legacy =
    overrides.instrumentId !== undefined &&
    String(overrides.instrumentId) === "flute"
      ? "flute"
      : "piano";
  const staffId =
    overrides.staffId ??
    (legacy === "flute" ? fluteStaffId() : pianoStaffId(0));
  const instrumentId = overrides.instrumentId ?? asInstrumentId(legacy);
  return Object.freeze({
    localId: asGenerationLocalId(overrides.localId),
    sourceRefs: Object.freeze([
      Object.freeze({ noteId: asNoteId("src-n1") }),
    ]),
    assignmentId:
      overrides.assignmentId ??
      asGenerationLocalId(legacy === "flute" ? "assign-flute" : "assign-piano"),
    instrumentId,
    trackId: overrides.trackId ?? asTrackId(legacy),
    staffId,
    voiceId: overrides.voiceId ?? voiceForStaff(legacy, staffId),
    measureId: overrides.measureId ?? MEASURE_0,
    position: overrides.position ?? r(0, 1),
    duration: overrides.duration ?? r(1, 4),
    pitch: overrides.pitch ?? pitch("C", 5),
    role: overrides.role ?? "primaryMelody",
  });
}

function makePlan(
  overrides?: Partial<ApplyableFullScoreGenerationPlan> & {
    notes?: ProposedGeneratedNote[];
    marks?: NotationProjectionPlan["marks"];
    projectionDiagnostics?: NotationProjectionPlan["diagnostics"];
  }
): ApplyableFullScoreGenerationPlan {
  const notes = overrides?.notes ?? [proposedNote({ localId: "loc-1" })];
  const projection: NotationProjectionPlan = Object.freeze({
    notes: Object.freeze(notes),
    marks: Object.freeze(overrides?.marks ?? []),
    diagnostics: Object.freeze(overrides?.projectionDiagnostics ?? []),
    seed: "seed-59",
  });
  return Object.freeze({
    planId: overrides?.planId ?? asGenerationPlanId("gen-plan-59"),
    requestId: overrides?.requestId ?? asGenerationRequestId("gen-req-59"),
    sourceRevision: overrides?.sourceRevision ?? 0,
    sourceFingerprint: overrides?.sourceFingerprint ?? SOURCE_FP,
    seed: overrides?.seed ?? "seed-59",
    status: overrides?.status ?? "valid",
    projection,
    sourceNoteSnapshots:
      overrides?.sourceNoteSnapshots ??
      Object.freeze([
        Object.freeze({
          noteId: asNoteId("src-n1"),
          contentFingerprint: SOURCE_NOTE_FP,
        }),
      ]),
  });
}

function makeSession(
  plan = makePlan(),
  options?: {
    warningPolicy?: "allowWarnings" | "requireClean";
    revision?: number;
  }
) {
  return createGenerationWorkflowSession({
    sessionId: "sess-59",
    plan,
    documentSnapshot: documentSnapshot(options?.revision ?? 0),
    context: context(options?.revision ?? 0),
    warningPolicy: options?.warningPolicy,
    liveRevision: options?.revision ?? 0,
    liveFingerprint: SOURCE_FP,
  });
}

function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
}

describe("Phase 5.9 — Validation, Repair, and Preview Workflow", () => {
  it("1. Valid plan preview", () => {
    const session = makeSession(makePlan(), { warningPolicy: "allowWarnings" });
    expect(session.preview).not.toBeNull();
    expect(session.preview!.status).toBe("valid");
    expect(session.preview!.applyEnabled).toBe(true);
    expect(session.preview!.additions.length).toBe(1);
    expect(String(session.preview!.additions[0]!.localId)).toBe("loc-1");
  });

  it("2. Fatal diagnostic blocks apply", () => {
    const plan = makePlan({
      status: "planned",
      notes: [
        proposedNote({
          localId: "loc-bad",
          measureId: asMeasureId("m-missing"),
        }),
      ],
    });
    const report = validateFullScoreGenerationPlan({
      documentSnapshot: documentSnapshot(),
      plan,
      context: context(),
      warningPolicy: "allowWarnings",
    });
    expect(report.applyEnabled).toBe(false);
    expect(
      report.diagnostics.some((d) => isFatalGenerationSeverity(d.severity))
    ).toBe(true);
    const session = makeSession(plan, { warningPolicy: "allowWarnings" });
    const approved = approvePlan(session);
    expect(approved.approved).toBe(false);
  });

  it("3. Repair-required diagnostic", () => {
    const plan = makePlan({
      notes: [
        proposedNote({
          localId: "loc-hi",
          instrumentId: asInstrumentId("flute"),
          trackId: asTrackId("flute"),
          staffId: fluteStaffId(),
          voiceId: voiceForStaff("flute", fluteStaffId()),
          pitch: pitch("C", 8),
        }),
      ],
    });
    const report = validateFullScoreGenerationPlan({
      documentSnapshot: documentSnapshot(),
      plan,
      context: context(),
      warningPolicy: "allowWarnings",
    });
    expect(report.status).toBe("repairRequired");
    expect(
      report.diagnostics.some((d) => d.severity === "repairRequired")
    ).toBe(true);
    expect(report.repairs.length).toBeGreaterThan(0);
    expect(report.applyEnabled).toBe(false);
  });

  it("4. Warning policy", () => {
    const plan = makePlan({
      notes: [
        proposedNote({
          localId: "loc-pref",
          instrumentId: asInstrumentId("flute"),
          trackId: asTrackId("flute"),
          staffId: fluteStaffId(),
          voiceId: voiceForStaff("flute", fluteStaffId()),
          // Flute preferred ~62–91; absolute 60–96. Midi 60 (C4) is absolute OK, preferred edge.
          pitch: pitch("C", 4),
        }),
      ],
    });
    const clean = validateFullScoreGenerationPlan({
      documentSnapshot: documentSnapshot(),
      plan,
      context: context(),
      warningPolicy: "requireClean",
    });
    const allow = validateFullScoreGenerationPlan({
      documentSnapshot: documentSnapshot(),
      plan,
      context: context(),
      warningPolicy: "allowWarnings",
    });
    const hasWarning = clean.diagnostics.some((d) => d.severity === "warning");
    if (hasWarning) {
      expect(clean.applyEnabled).toBe(false);
      expect(
        clean.diagnostics.some(
          (d) =>
            d.code ===
            GENERATION_DIAGNOSTIC_CODES.GENERATION_WARNING_POLICY_BLOCKED
        )
      ).toBe(true);
      expect(allow.applyEnabled).toBe(true);
    } else {
      // Preferred-range warning may not fire for this pitch; inject warning path.
      const withWarn = validateFullScoreGenerationPlan({
        documentSnapshot: documentSnapshot(),
        plan: makePlan({
          projectionDiagnostics: [
            generationDiagnostic(
              GENERATION_DIAGNOSTIC_CODES.GENERATION_RANGE_OUTSIDE_PREFERRED,
              "warning",
              "preferred",
              ["loc-1"]
            ),
          ],
        }),
        context: context(),
        warningPolicy: "requireClean",
      });
      expect(withWarn.applyEnabled).toBe(false);
      const allowed = validateFullScoreGenerationPlan({
        documentSnapshot: documentSnapshot(),
        plan: makePlan({
          projectionDiagnostics: [
            generationDiagnostic(
              GENERATION_DIAGNOSTIC_CODES.GENERATION_RANGE_OUTSIDE_PREFERRED,
              "warning",
              "preferred",
              ["loc-1"]
            ),
          ],
        }),
        context: context(),
        warningPolicy: "allowWarnings",
      });
      expect(allowed.applyEnabled).toBe(true);
    }
  });

  it("5. Register-shift repair", () => {
    const plan = makePlan({
      notes: [
        proposedNote({
          localId: "loc-hi",
          instrumentId: asInstrumentId("flute"),
          trackId: asTrackId("flute"),
          staffId: fluteStaffId(),
          voiceId: voiceForStaff("flute", fluteStaffId()),
          pitch: pitch("C", 8),
        }),
      ],
    });
    const { repairs } = proposeRepairsFromDiagnostics(plan, [
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_RANGE_OUTSIDE_ABSOLUTE,
        "repairRequired",
        "out",
        ["loc-hi"]
      ),
    ]);
    const shift = repairs.find((r) => r.kind === "RegisterShiftRepair");
    expect(shift).toBeTruthy();
    const applied = applyGenerationRepairs({
      plan,
      repairs,
      selectedRepairIds: [shift!.id],
      version: {
        planId: plan.planId,
        version: 1,
        appliedRepairIds: [],
      },
    });
    expect(applied.plan.projection.notes[0]!.pitch.octave).toBe(7);
    expect(plan.projection.notes[0]!.pitch.octave).toBe(8);
  });

  it("6. Octave repair", () => {
    const plan = makePlan({
      notes: [proposedNote({ localId: "loc-1", pitch: pitch("C", 8) })],
    });
    const repair: GenerationRepairProposal = Object.freeze({
      id: asGenerationRepairId("repair-oct-1"),
      kind: "OctaveDisplacementRepair",
      affectedLocalIds: Object.freeze([asGenerationLocalId("loc-1")]),
      before: Object.freeze({
        pitches: Object.freeze({ "loc-1": pitch("C", 8) }),
      }),
      after: Object.freeze({
        targetOctaves: Object.freeze({ "loc-1": 5 }),
      }),
      rationale: "test",
      diagnosticsResolved: Object.freeze([
        GENERATION_DIAGNOSTIC_CODES.GENERATION_RANGE_OUTSIDE_ABSOLUTE,
      ]),
      diagnosticsIntroduced: Object.freeze([]),
      requiresUserApproval: true as const,
    });
    const applied = applyGenerationRepairs({
      plan,
      repairs: [repair],
      selectedRepairIds: [repair.id],
      version: { planId: plan.planId, version: 1, appliedRepairIds: [] },
    });
    expect(applied.plan.projection.notes[0]!.pitch.octave).toBe(5);
  });

  it("7. Optional doubling removal", () => {
    const plan = makePlan({
      notes: [
        proposedNote({ localId: "loc-mel", role: "primaryMelody" }),
        proposedNote({
          localId: "loc-dbl",
          role: "colorDoubling",
          position: r(0, 1),
        }),
      ],
    });
    const { repairs } = proposeRepairsFromDiagnostics(plan, [
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_DOUBLING_UNSAFE,
        "repairRequired",
        "unsafe",
        ["loc-dbl"]
      ),
    ]);
    const rem = repairs.find((r) => r.kind === "RemoveOptionalDoublingRepair");
    expect(rem).toBeTruthy();
    const applied = applyGenerationRepairs({
      plan,
      repairs,
      selectedRepairIds: [rem!.id],
      version: { planId: plan.planId, version: 1, appliedRepairIds: [] },
    });
    expect(applied.plan.projection.notes.map((n) => String(n.localId))).toEqual(
      ["loc-mel"]
    );
  });

  it("8. Instrument reassignment repair", () => {
    const flute = fluteStaffId();
    const piano = pianoStaffId(0);
    const plan = makePlan({
      notes: [
        proposedNote({
          localId: "loc-1",
          instrumentId: asInstrumentId("flute"),
          trackId: asTrackId("flute"),
          staffId: flute,
          voiceId: voiceForStaff("flute", flute),
        }),
      ],
    });
    const repair: GenerationRepairProposal = Object.freeze({
      id: asGenerationRepairId("repair-reassign-1"),
      kind: "ReassignInstrumentRepair",
      affectedLocalIds: Object.freeze([asGenerationLocalId("loc-1")]),
      before: Object.freeze({
        assignments: Object.freeze({
          "loc-1": Object.freeze({
            instrumentId: asInstrumentId("flute"),
            trackId: asTrackId("flute"),
            staffId: flute,
            voiceId: voiceForStaff("flute", flute),
          }),
        }),
      }),
      after: Object.freeze({
        assignments: Object.freeze({
          "loc-1": Object.freeze({
            instrumentId: asInstrumentId("piano"),
            trackId: asTrackId("piano"),
            staffId: piano,
            voiceId: voiceForStaff("piano", piano),
          }),
        }),
      }),
      rationale: "reassign",
      diagnosticsResolved: Object.freeze([
        GENERATION_DIAGNOSTIC_CODES.GENERATION_INSTRUMENT_NOT_ALLOWED,
      ]),
      diagnosticsIntroduced: Object.freeze([]),
      requiresUserApproval: true as const,
    });
    const applied = applyGenerationRepairs({
      plan,
      repairs: [repair],
      selectedRepairIds: [repair.id],
      version: { planId: plan.planId, version: 1, appliedRepairIds: [] },
    });
    expect(String(applied.plan.projection.notes[0]!.instrumentId)).toBe(
      "piano"
    );
  });

  it("9. Density reduction", () => {
    const plan = makePlan({
      notes: [
        proposedNote({ localId: "loc-mel", role: "primaryMelody" }),
        proposedNote({
          localId: "loc-acc",
          role: "rhythmicAccompaniment",
        }),
      ],
    });
    const { repairs } = proposeRepairsFromDiagnostics(plan, [
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_TEXTURE_DENSITY_EXCEEDED,
        "repairRequired",
        "dense",
        []
      ),
    ]);
    const rem = repairs.find((r) => r.kind === "ReduceDensityRepair");
    expect(rem).toBeTruthy();
    const applied = applyGenerationRepairs({
      plan,
      repairs,
      selectedRepairIds: [rem!.id],
      version: { planId: plan.planId, version: 1, appliedRepairIds: [] },
    });
    expect(applied.plan.projection.notes.map((n) => String(n.localId))).toEqual(
      ["loc-mel"]
    );
  });

  it("10. Revoicing repair", () => {
    const plan = makePlan({
      notes: [proposedNote({ localId: "loc-1", pitch: pitch("C", 4) })],
    });
    const { repairs } = proposeRepairsFromDiagnostics(plan, [
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_VOICE_CROSSING,
        "repairRequired",
        "cross",
        ["loc-1"]
      ),
    ]);
    const rev = repairs.find((r) => r.kind === "RevoiceChordRepair");
    expect(rev).toBeTruthy();
    const applied = applyGenerationRepairs({
      plan,
      repairs,
      selectedRepairIds: [rev!.id],
      version: { planId: plan.planId, version: 1, appliedRepairIds: [] },
    });
    expect(applied.plan.projection.notes[0]!.pitch.octave).toBe(5);
  });

  it("11. Unsupported mark removal", () => {
    const plan = makePlan({
      notes: [proposedNote({ localId: "loc-1" })],
      marks: [
        Object.freeze({
          mark: "articulation" as const,
          localId: asGenerationLocalId("mark-1"),
          kind: "staccato" as const,
          targetLocalIds: Object.freeze([asGenerationLocalId("loc-1")]),
          provenance: "newlyProposed" as const,
          sourceRefs: Object.freeze([]),
        }),
      ],
    });
    const { repairs } = proposeRepairsFromDiagnostics(plan, [
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_ARTICULATION_UNSUPPORTED,
        "repairRequired",
        "unsupported",
        ["mark-1"]
      ),
    ]);
    const rem = repairs.find(
      (r) => r.kind === "RemoveUnsupportedOptionalMarkRepair"
    );
    expect(rem).toBeTruthy();
    const applied = applyGenerationRepairs({
      plan,
      repairs,
      selectedRepairIds: [rem!.id],
      version: { planId: plan.planId, version: 1, appliedRepairIds: [] },
    });
    expect(applied.plan.projection.marks).toHaveLength(0);
    expect(applied.plan.projection.notes).toHaveLength(1);
  });

  it("12. Source-note deletion never proposed", () => {
    const plan = makePlan();
    const { repairs, forbiddenDiagnostics } = proposeRepairsFromDiagnostics(
      plan,
      [
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_NOT_FOUND,
          "error",
          "missing source",
          ["src-n1"]
        ),
      ]
    );
    expect(repairs.every((r) => !String(r.kind).includes("Delete"))).toBe(
      true
    );
    expect(
      forbiddenDiagnostics.some(
        (d) =>
          d.code ===
          GENERATION_DIAGNOSTIC_CODES.GENERATION_REPAIR_SOURCE_DELETE_FORBIDDEN
      )
    ).toBe(true);
  });

  it("13. Destination overwrite never proposed", () => {
    const plan = makePlan();
    const { repairs, forbiddenDiagnostics } = proposeRepairsFromDiagnostics(
      plan,
      [
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_DESTINATION_NOT_EMPTY,
          "error",
          "occupied",
          ["piano|m-0|0/1"]
        ),
      ]
    );
    expect(repairs).toHaveLength(0);
    expect(
      forbiddenDiagnostics.some(
        (d) =>
          d.code ===
          GENERATION_DIAGNOSTIC_CODES.GENERATION_REPAIR_DESTINATION_OVERWRITE_FORBIDDEN
      )
    ).toBe(true);
  });

  it("14. Original plan remains immutable", () => {
    const plan = makePlan({
      notes: [proposedNote({ localId: "loc-1", pitch: pitch("C", 8) })],
    });
    const before = serializeCanonical(plan);
    const repair: GenerationRepairProposal = Object.freeze({
      id: asGenerationRepairId("repair-oct-immut"),
      kind: "OctaveDisplacementRepair",
      affectedLocalIds: Object.freeze([asGenerationLocalId("loc-1")]),
      before: Object.freeze({
        pitches: Object.freeze({ "loc-1": pitch("C", 8) }),
      }),
      after: Object.freeze({
        targetOctaves: Object.freeze({ "loc-1": 4 }),
      }),
      rationale: "immut",
      diagnosticsResolved: Object.freeze([]),
      diagnosticsIntroduced: Object.freeze([]),
      requiresUserApproval: true as const,
    });
    applyGenerationRepairs({
      plan,
      repairs: [repair],
      selectedRepairIds: [repair.id],
      version: { planId: plan.planId, version: 1, appliedRepairIds: [] },
    });
    expect(serializeCanonical(plan)).toBe(before);
    expect(plan.projection.notes[0]!.pitch.octave).toBe(8);
  });

  it("15. Repair creates deterministic new version", () => {
    const plan = makePlan({
      notes: [proposedNote({ localId: "loc-1", pitch: pitch("C", 8) })],
    });
    const repair: GenerationRepairProposal = Object.freeze({
      id: asGenerationRepairId("repair-ver"),
      kind: "RegisterShiftRepair",
      affectedLocalIds: Object.freeze([asGenerationLocalId("loc-1")]),
      before: Object.freeze({
        pitches: Object.freeze({ "loc-1": pitch("C", 8) }),
      }),
      after: Object.freeze({ octaveDelta: -1 }),
      rationale: "ver",
      diagnosticsResolved: Object.freeze([]),
      diagnosticsIntroduced: Object.freeze([]),
      requiresUserApproval: true as const,
    });
    const a = applyGenerationRepairs({
      plan,
      repairs: [repair],
      selectedRepairIds: [repair.id],
      version: { planId: plan.planId, version: 3, appliedRepairIds: [] },
    });
    expect(a.version.version).toBe(4);
    expect(a.version.parentVersion).toBe(3);
    expect(a.version.appliedRepairIds.map(String)).toEqual([String(repair.id)]);
  });

  it("16. Same repairs produce same plan", () => {
    const plan = makePlan({
      notes: [
        proposedNote({ localId: "loc-a", pitch: pitch("C", 8) }),
        proposedNote({ localId: "loc-b", pitch: pitch("E", 8), role: "bass" }),
      ],
    });
    const repairs: GenerationRepairProposal[] = [
      Object.freeze({
        id: asGenerationRepairId("repair-a"),
        kind: "RegisterShiftRepair",
        affectedLocalIds: Object.freeze([asGenerationLocalId("loc-a")]),
        before: Object.freeze({
          pitches: Object.freeze({ "loc-a": pitch("C", 8) }),
        }),
        after: Object.freeze({ octaveDelta: -1 }),
        rationale: "a",
        diagnosticsResolved: Object.freeze([]),
        diagnosticsIntroduced: Object.freeze([]),
        requiresUserApproval: true as const,
      }),
      Object.freeze({
        id: asGenerationRepairId("repair-b"),
        kind: "RegisterShiftRepair",
        affectedLocalIds: Object.freeze([asGenerationLocalId("loc-b")]),
        before: Object.freeze({
          pitches: Object.freeze({ "loc-b": pitch("E", 8) }),
        }),
        after: Object.freeze({ octaveDelta: -1 }),
        rationale: "b",
        diagnosticsResolved: Object.freeze([]),
        diagnosticsIntroduced: Object.freeze([]),
        requiresUserApproval: true as const,
      }),
    ];
    const version = {
      planId: plan.planId,
      version: 1,
      appliedRepairIds: [] as const,
    };
    const ids = repairs.map((r) => r.id);
    const x = applyGenerationRepairs({
      plan,
      repairs,
      selectedRepairIds: ids,
      version,
    });
    const y = applyGenerationRepairs({
      plan,
      repairs,
      selectedRepairIds: [...ids].reverse(),
      version,
    });
    expect(serializeCanonical(x.plan)).toBe(serializeCanonical(y.plan));
  });

  it("17. No history for preview", () => {
    const session = makeSession();
    expect(session.preview).not.toBeNull();
    // Session has no history adapter / EditRevision fields
    expect(
      Object.keys(session).some((k) =>
        /history|editRevision|undoStack/i.test(k)
      )
    ).toBe(false);
    const cancelled = cancelPreview(session);
    expect(cancelled.preview).toBeNull();
  });

  it("18. No revision for preview", () => {
    const session = makeSession();
    const beforeRev = session.plan.sourceRevision;
    const next = selectRepair(
      session,
      asGenerationRepairId("noop")
    );
    expect(next.plan.sourceRevision).toBe(beforeRev);
    expect(next.context.currentRevision).toBe(session.context.currentRevision);
  });

  it("19. No canonical IDs minted", () => {
    const session = makeSession();
    for (const a of session.preview!.additions) {
      expect(String(a.localId)).toMatch(/^loc-/);
      expect(a).not.toHaveProperty("noteId");
      expect(JSON.stringify(a)).not.toMatch(/"noteId"/);
    }
    const src = readFileSync(
      join(MODULE_ROOT, "buildGenerationPreview.ts"),
      "utf8"
    );
    expect(src).not.toMatch(/nextNoteId|EditingIdFactory/);
  });

  it("20. Preview local-ID selection", () => {
    const session = makeSession(
      makePlan({
        notes: [
          proposedNote({ localId: "loc-a" }),
          proposedNote({ localId: "loc-b", position: r(1, 4) }),
        ],
      }),
      { warningPolicy: "allowWarnings" }
    );
    const projected = projectPreviewForView(session.preview!, {
      zoom: 1,
      layoutMode: "page",
    });
    expect(projected.selectionKeyByLocalId["loc-a"]).toBe("preview:loc-a");
    expect(projected.selectionKeyByLocalId["loc-b"]).toBe("preview:loc-b");
  });

  it("21. Zoom preserves preview", () => {
    const session = makeSession(makePlan(), { warningPolicy: "allowWarnings" });
    const preview = session.preview!;
    const a = projectPreviewForView(preview, { zoom: 0.5, layoutMode: "page" });
    const b = projectPreviewForView(preview, { zoom: 2, layoutMode: "page" });
    expect(a.additions.map((x) => String(x.localId))).toEqual(
      b.additions.map((x) => String(x.localId))
    );
    expect(a.additions.length).toBe(preview.additions.length);
  });

  it("22. Page/Continuous preserves preview", () => {
    const session = makeSession(makePlan(), { warningPolicy: "allowWarnings" });
    const preview = session.preview!;
    const page = projectPreviewForView(preview, {
      zoom: 1,
      layoutMode: "page",
    });
    const cont = projectPreviewForView(preview, {
      zoom: 1,
      layoutMode: "continuous",
    });
    expect(page.additions).toBe(preview.additions);
    expect(cont.additions).toBe(preview.additions);
    expect(Object.keys(page.selectionKeyByLocalId)).toEqual(
      Object.keys(cont.selectionKeyByLocalId)
    );
  });

  it("23. Cancel clears preview", () => {
    const session = makeSession();
    expect(session.preview).not.toBeNull();
    const cancelled = cancelPreview(session);
    expect(cancelled.preview).toBeNull();
    expect(cancelled.plan).toBe(session.plan);
  });

  it("24. Source edit marks preview stale", () => {
    const session = makeSession(makePlan(), { warningPolicy: "allowWarnings" });
    const stale = markWorkflowStale(session, {
      revision: 2,
      fingerprint: "changed-fp",
    });
    expect(stale.stale).toBe(true);
    expect(stale.preview!.status).toBe("stale");
    expect(
      stale.preview!.diagnostics.some(
        (d) => d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_PREVIEW_STALE
      )
    ).toBe(true);
    expect(stale.originalPlan).toBe(session.originalPlan);
  });

  it("25. Stale preview disables apply", () => {
    const session = makeSession(makePlan(), { warningPolicy: "allowWarnings" });
    const approved = approvePlan(session);
    expect(approved.approved).toBe(true);
    const stale = markWorkflowStale(approved, {
      revision: 9,
      fingerprint: "x",
    });
    expect(stale.preview!.applyEnabled).toBe(false);
    expect(stale.approved).toBe(false);
    const applyFn = vi.fn();
    const result = applyApprovedPlan(stale, {
      currentState: {} as never,
      expectedRevision: 0,
      sourceFingerprint: SOURCE_FP,
      context: {} as never,
      registry: {} as never,
      historyAdapter: {} as never,
      applyFn,
    });
    expect(result.result.status).toBe("rejected");
    expect(applyFn).not.toHaveBeenCalled();
  });

  it("26. Valid approval dispatches one apply command", () => {
    const session = makeSession(makePlan(), { warningPolicy: "allowWarnings" });
    const approved = approvePlan(session);
    expect(approved.approved).toBe(true);
    const applyFn = vi.fn(() => ({
      status: "applied" as const,
      planId: approved.plan.planId,
      canonicalIdMap: Object.freeze({}),
      changeSet: {} as never,
      revision: 1,
      historyEntryCreated: true as const,
      revisionIncremented: true as const,
      state: {} as never,
    }));
    const { result } = applyApprovedPlan(approved, {
      currentState: {} as never,
      expectedRevision: 0,
      sourceFingerprint: SOURCE_FP,
      context: {} as never,
      registry: {} as never,
      historyAdapter: {} as never,
      applyFn,
    });
    expect(applyFn).toHaveBeenCalledTimes(1);
    expect(result.status).toBe("applied");
  });

  it("27. No direct store mutation", () => {
    const forbidden =
      /\b(useMusicStore|setScoreState|executeEditTransactionWithHistory)\b/;
    for (const file of PHASE59_FILES) {
      if (file === "generationWorkflow.ts") {
        const src = stripComments(
          readFileSync(join(MODULE_ROOT, file), "utf8")
        );
        expect(src).not.toMatch(/\b(useMusicStore|setScoreState)\b/);
        expect(src).toMatch(/applyFullScoreGenerationPlan/);
        expect(src).not.toMatch(/executeEditTransactionWithHistory/);
        continue;
      }
      const src = stripComments(readFileSync(join(MODULE_ROOT, file), "utf8"));
      expect(src, file).not.toMatch(forbidden);
      expect(src, file).not.toMatch(/applyFullScoreGenerationPlan/);
    }
  });

  it("28. No persistence in canonical document", () => {
    const forbidden =
      /\b(localStorage|indexedDB|saveDocument|persistScore|writeFile)\b/;
    for (const file of PHASE59_FILES) {
      const src = stripComments(readFileSync(join(MODULE_ROOT, file), "utf8"));
      expect(src, file).not.toMatch(forbidden);
    }
    const session = makeSession();
    const preview = session.preview!;
    expect(JSON.stringify(preview)).not.toMatch(/tracks|scoreDocument/);
  });

  it("29. No playback/MIDI/export behavior", () => {
    const forbidden =
      /\b(MIDI|Midi|playback|AudioContext|exportMidi|exportMusicXml|Tone\.js)\b/;
    for (const file of PHASE59_FILES) {
      const src = stripComments(readFileSync(join(MODULE_ROOT, file), "utf8"));
      expect(src, file).not.toMatch(forbidden);
    }
  });

  it("Architectural: severity helpers and sort ranks", () => {
    expect(isFatalGenerationSeverity("fatal")).toBe(true);
    expect(isFatalGenerationSeverity("error")).toBe(true);
    expect(isFatalGenerationSeverity("repairRequired")).toBe(false);
    expect(isBlockingApprovalSeverity("repairRequired")).toBe(true);
    expect(isBlockingApprovalSeverity("warning")).toBe(false);
    const sorted = sortGenerationDiagnostics([
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_EMPTY,
        "info",
        "i",
        []
      ),
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_EMPTY,
        "fatal",
        "f",
        []
      ),
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_EMPTY,
        "repairRequired",
        "r",
        []
      ),
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_EMPTY,
        "warning",
        "w",
        []
      ),
    ]);
    expect(sorted.map((d) => d.severity)).toEqual([
      "fatal",
      "repairRequired",
      "warning",
      "info",
    ]);
  });

  it("Architectural: inspect / reject repair / regenerate", () => {
    const plan = makePlan({
      notes: [
        proposedNote({
          localId: "loc-hi",
          instrumentId: asInstrumentId("flute"),
          trackId: asTrackId("flute"),
          staffId: fluteStaffId(),
          voiceId: voiceForStaff("flute", fluteStaffId()),
          pitch: pitch("C", 8),
        }),
      ],
    });
    let session = makeSession(plan, { warningPolicy: "allowWarnings" });
    expect(inspectDiagnostics(session).length).toBeGreaterThan(0);
    const repair = session.repairs.find((r) => r.kind === "RegisterShiftRepair");
    expect(repair).toBeTruthy();
    session = selectRepair(session, repair!.id);
    expect(session.selectedRepairIds.map(String)).toContain(String(repair!.id));
    session = rejectRepair(session, repair!.id);
    expect(session.selectedRepairIds).toHaveLength(0);
    session = selectRepair(session, repair!.id);
    session = regenerateRepairedPlan(session);
    expect(session.version.version).toBeGreaterThan(1);
    expect(session.plan.projection.notes[0]!.pitch.octave).toBeLessThan(8);
  });

  it("Architectural: buildGenerationPreview applyEnabled from validation", () => {
    const plan = makePlan();
    const validation = validateFullScoreGenerationPlan({
      documentSnapshot: documentSnapshot(),
      plan,
      context: context(),
      warningPolicy: "allowWarnings",
    });
    const preview: GenerationPreview = buildGenerationPreview({
      plan,
      validation,
      planVersion: 1,
    });
    expect(preview.applyEnabled).toBe(validation.applyEnabled);
  });

  it("Architectural: phase59 modules exist under fullScoreGeneration", () => {
    const files = readdirSync(MODULE_ROOT);
    for (const f of PHASE59_FILES) {
      expect(files).toContain(f);
    }
  });
});
