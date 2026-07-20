/**
 * Phase 5.9 — Deterministic repair proposals from validation diagnostics.
 *
 * Never proposes source deletion or destination overwrite.
 * No canonical ID minting. No score mutation.
 */

import type { ApplyableFullScoreGenerationPlan } from "./applyTypes";
import {
  GENERATION_DIAGNOSTIC_CODES,
  generationDiagnostic,
  type GenerationDiagnostic,
  type GenerationDiagnosticCode,
} from "./diagnostics";
import { asGenerationLocalId } from "./identity";
import { displaceCanonicalPitchOctave } from "./registerPitchMath";
import type {
  GenerationRepairProposal,
  OctaveDisplacementRepair,
  ReduceDensityRepair,
  RegisterShiftRepair,
  RemoveOptionalDoublingRepair,
  RemoveUnsupportedOptionalMarkRepair,
  ReassignInstrumentRepair,
  RevoiceChordRepair,
  ShortenUnsupportedSpanRepair,
} from "./workflowTypes";
import { asGenerationRepairId } from "./workflowTypes";
import type { CanonicalPitch, GenerationLocalId } from "./types";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";

const OPTIONAL_ROLES = new Set([
  "colorDoubling",
  "secondaryMelody",
  "countermelody",
  "rhythmicAccompaniment",
  "ostinato",
  "punctuation",
  "sustainedPad",
]);

const KIND_ORDER: readonly GenerationRepairProposal["kind"][] = [
  "OctaveDisplacementRepair",
  "ReduceDensityRepair",
  "RegisterShiftRepair",
  "RemoveOptionalDoublingRepair",
  "RemoveUnsupportedOptionalMarkRepair",
  "ReassignInstrumentRepair",
  "RevoiceChordRepair",
  "ShortenUnsupportedSpanRepair",
];

const FORBIDDEN_DESTINATION_CODES = new Set<GenerationDiagnosticCode>([
  GENERATION_DIAGNOSTIC_CODES.GENERATION_DESTINATION_NOT_EMPTY,
  GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_DESTINATION_CHANGED,
  GENERATION_DIAGNOSTIC_CODES.GENERATION_PROJECTION_DESTINATION_COLLISION,
]);

const FORBIDDEN_SOURCE_DELETE_CODES = new Set<GenerationDiagnosticCode>([
  GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_NOT_FOUND,
  GENERATION_DIAGNOSTIC_CODES.GENERATION_APPLY_SOURCE_CHANGED,
  GENERATION_DIAGNOSTIC_CODES.GENERATION_SOURCE_MELODY_NOT_PRESERVED,
]);

function pitchMap(
  plan: ApplyableFullScoreGenerationPlan,
  localIds: readonly string[]
): Readonly<Record<string, CanonicalPitch>> {
  const out: Record<string, CanonicalPitch> = {};
  for (const id of localIds) {
    const note = plan.projection.notes.find((n) => String(n.localId) === id);
    if (note) out[id] = note.pitch;
  }
  return Object.freeze(out);
}

function sortRepairs(
  repairs: readonly GenerationRepairProposal[]
): readonly GenerationRepairProposal[] {
  return Object.freeze(
    [...repairs].sort((a, b) => {
      const ka = KIND_ORDER.indexOf(a.kind);
      const kb = KIND_ORDER.indexOf(b.kind);
      if (ka !== kb) return ka - kb;
      return String(a.id).localeCompare(String(b.id));
    })
  );
}

function repairId(
  kind: GenerationRepairProposal["kind"],
  entityKey: string
): ReturnType<typeof asGenerationRepairId> {
  return asGenerationRepairId(`repair-${kind}-${entityKey}`);
}

function localIdsFromDiag(
  plan: ApplyableFullScoreGenerationPlan,
  d: GenerationDiagnostic
): GenerationLocalId[] {
  const known = new Set(plan.projection.notes.map((n) => String(n.localId)));
  const markIds = new Set(plan.projection.marks.map((m) => String(m.localId)));
  const out: GenerationLocalId[] = [];
  for (const id of d.entityIds) {
    if (known.has(id) || markIds.has(id)) {
      out.push(asGenerationLocalId(id));
    }
  }
  if (out.length === 0 && plan.projection.notes.length > 0) {
    // Fall back to all notes referenced by message context — prefer first note.
    out.push(plan.projection.notes[0]!.localId);
  }
  return out;
}

/**
 * Map known diagnostic codes to explicit repair proposals.
 * Forbidden repair kinds become fatal diagnostics instead.
 */
export function proposeRepairsFromDiagnostics(
  plan: ApplyableFullScoreGenerationPlan,
  diagnostics: readonly GenerationDiagnostic[]
): {
  repairs: readonly GenerationRepairProposal[];
  forbiddenDiagnostics: readonly GenerationDiagnostic[];
} {
  const repairs: GenerationRepairProposal[] = [];
  const forbiddenDiagnostics: GenerationDiagnostic[] = [];
  const seen = new Set<string>();

  for (const d of diagnostics) {
    if (FORBIDDEN_DESTINATION_CODES.has(d.code)) {
      forbiddenDiagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_REPAIR_DESTINATION_OVERWRITE_FORBIDDEN,
          "fatal",
          "Repair must never overwrite destination content",
          d.entityIds
        )
      );
      continue;
    }
    if (FORBIDDEN_SOURCE_DELETE_CODES.has(d.code)) {
      forbiddenDiagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_REPAIR_SOURCE_DELETE_FORBIDDEN,
          "fatal",
          "Repair must never delete source notes",
          d.entityIds
        )
      );
      continue;
    }

    const affected = localIdsFromDiag(plan, d);
    const entityKey = [...d.entityIds, d.code].join("|") || d.code;

    if (
      d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_RANGE_OUTSIDE_ABSOLUTE ||
      d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_RANGE_OUTSIDE_PREFERRED ||
      d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_REGISTER_NO_VALID_CANDIDATE
    ) {
      const id = repairId("RegisterShiftRepair", entityKey);
      if (seen.has(String(id))) continue;
      seen.add(String(id));
      const before = pitchMap(
        plan,
        affected.map(String)
      );
      const repair: RegisterShiftRepair = Object.freeze({
        id,
        kind: "RegisterShiftRepair",
        affectedLocalIds: Object.freeze([...affected]),
        before: Object.freeze({ pitches: before }),
        after: Object.freeze({ octaveDelta: -1 }),
        rationale: "Shift register by one octave toward mid-range",
        diagnosticsResolved: Object.freeze([d.code]),
        diagnosticsIntroduced: Object.freeze([]),
        requiresUserApproval: true as const,
      });
      repairs.push(repair);

      const octId = repairId("OctaveDisplacementRepair", entityKey);
      if (!seen.has(String(octId))) {
        seen.add(String(octId));
        const targetOctaves: Record<string, number> = {};
        for (const [lid, pitch] of Object.entries(before)) {
          targetOctaves[lid] = pitch.octave - 1;
        }
        const oct: OctaveDisplacementRepair = Object.freeze({
          id: octId,
          kind: "OctaveDisplacementRepair",
          affectedLocalIds: Object.freeze([...affected]),
          before: Object.freeze({ pitches: before }),
          after: Object.freeze({
            targetOctaves: Object.freeze(targetOctaves),
          }),
          rationale: "Set explicit target octaves for out-of-range pitches",
          diagnosticsResolved: Object.freeze([d.code]),
          diagnosticsIntroduced: Object.freeze([]),
          requiresUserApproval: true as const,
        });
        repairs.push(oct);
      }
      continue;
    }

    if (d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_DOUBLING_UNSAFE) {
      const optional = plan.projection.notes.filter(
        (n) =>
          OPTIONAL_ROLES.has(n.role) &&
          (affected.length === 0 ||
            affected.some((a) => String(a) === String(n.localId)))
      );
      const removeLocalIds = optional.map((n) => n.localId);
      if (removeLocalIds.length === 0) {
        forbiddenDiagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_REPAIR_UNSUPPORTED,
            "fatal",
            "Unsafe doubling cannot be repaired without removing required material",
            d.entityIds
          )
        );
        continue;
      }
      const id = repairId("RemoveOptionalDoublingRepair", entityKey);
      if (seen.has(String(id))) continue;
      seen.add(String(id));
      const repair: RemoveOptionalDoublingRepair = Object.freeze({
        id,
        kind: "RemoveOptionalDoublingRepair",
        affectedLocalIds: Object.freeze([...removeLocalIds]),
        before: Object.freeze({
          localIds: Object.freeze([...removeLocalIds]),
        }),
        after: Object.freeze({
          removeLocalIds: Object.freeze([...removeLocalIds]),
        }),
        rationale: "Remove optional doubling / secondary color notes",
        diagnosticsResolved: Object.freeze([d.code]),
        diagnosticsIntroduced: Object.freeze([]),
        requiresUserApproval: true as const,
      });
      repairs.push(repair);
      continue;
    }

    if (
      d.code ===
        GENERATION_DIAGNOSTIC_CODES.GENERATION_TEXTURE_DENSITY_EXCEEDED ||
      d.code ===
        GENERATION_DIAGNOSTIC_CODES.GENERATION_PLAYABILITY_DENSITY_EXCESSIVE
    ) {
      const optional = plan.projection.notes.filter((n) =>
        OPTIONAL_ROLES.has(n.role)
      );
      const removeLocalIds = optional.map((n) => n.localId);
      if (removeLocalIds.length === 0) {
        forbiddenDiagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_REPAIR_UNSUPPORTED,
            "fatal",
            "Density cannot be reduced without dropping required roles",
            d.entityIds
          )
        );
        continue;
      }
      const id = repairId("ReduceDensityRepair", entityKey);
      if (seen.has(String(id))) continue;
      seen.add(String(id));
      const repair: ReduceDensityRepair = Object.freeze({
        id,
        kind: "ReduceDensityRepair",
        affectedLocalIds: Object.freeze([...removeLocalIds]),
        before: Object.freeze({
          localIds: Object.freeze([...removeLocalIds]),
        }),
        after: Object.freeze({
          removeLocalIds: Object.freeze([...removeLocalIds]),
        }),
        rationale: "Drop optional accompaniment notes to reduce density",
        diagnosticsResolved: Object.freeze([d.code]),
        diagnosticsIntroduced: Object.freeze([]),
        requiresUserApproval: true as const,
      });
      repairs.push(repair);
      continue;
    }

    if (
      d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_VOICE_CROSSING ||
      d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_REGISTER_COLLISION ||
      d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_SPACING_UNSUPPORTED
    ) {
      const id = repairId("RevoiceChordRepair", entityKey);
      if (seen.has(String(id))) continue;
      seen.add(String(id));
      const before = pitchMap(
        plan,
        affected.map(String)
      );
      const afterPitches: Record<string, CanonicalPitch> = {};
      for (const [lid, pitch] of Object.entries(before)) {
        afterPitches[lid] = displaceCanonicalPitchOctave(pitch, 1);
      }
      const repair: RevoiceChordRepair = Object.freeze({
        id,
        kind: "RevoiceChordRepair",
        affectedLocalIds: Object.freeze([...affected]),
        before: Object.freeze({ pitches: before }),
        after: Object.freeze({ pitches: Object.freeze(afterPitches) }),
        rationale: "Revoice chord pitches to resolve crossing / collision",
        diagnosticsResolved: Object.freeze([d.code]),
        diagnosticsIntroduced: Object.freeze([]),
        requiresUserApproval: true as const,
      });
      repairs.push(repair);
      continue;
    }

    if (
      d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_ARTICULATION_UNSUPPORTED ||
      d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_EXPRESSION_UNSUPPORTED
    ) {
      const markIds = d.entityIds
        .filter((id) =>
          plan.projection.marks.some((m) => String(m.localId) === id)
        )
        .map(asGenerationLocalId);
      const removeMarkLocalIds =
        markIds.length > 0
          ? markIds
          : plan.projection.marks
              .filter((m) => m.mark === "articulation" || m.mark === "expressionText")
              .map((m) => m.localId);
      if (removeMarkLocalIds.length === 0) continue;
      const id = repairId("RemoveUnsupportedOptionalMarkRepair", entityKey);
      if (seen.has(String(id))) continue;
      seen.add(String(id));
      const repair: RemoveUnsupportedOptionalMarkRepair = Object.freeze({
        id,
        kind: "RemoveUnsupportedOptionalMarkRepair",
        affectedLocalIds: Object.freeze([...removeMarkLocalIds]),
        before: Object.freeze({
          markLocalIds: Object.freeze([...removeMarkLocalIds]),
        }),
        after: Object.freeze({
          removeMarkLocalIds: Object.freeze([...removeMarkLocalIds]),
        }),
        rationale: "Remove unsupported optional articulation/expression marks",
        diagnosticsResolved: Object.freeze([d.code]),
        diagnosticsIntroduced: Object.freeze([]),
        requiresUserApproval: true as const,
      });
      repairs.push(repair);
      continue;
    }

    if (
      d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_INSTRUMENT_NOT_ALLOWED ||
      d.code ===
        GENERATION_DIAGNOSTIC_CODES.GENERATION_INSTRUMENT_CAPABILITY_MISMATCH ||
      d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_PROJECTION_ROUTING_INVALID ||
      d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_STAFF_ROUTING_UNRESOLVED
    ) {
      const notes = plan.projection.notes.filter(
        (n) =>
          affected.length === 0 ||
          affected.some((a) => String(a) === String(n.localId))
      );
      if (notes.length === 0) continue;
      const id = repairId("ReassignInstrumentRepair", entityKey);
      if (seen.has(String(id))) continue;
      seen.add(String(id));
      const before: Record<
        string,
        {
          instrumentId: (typeof notes)[number]["instrumentId"];
          trackId: (typeof notes)[number]["trackId"];
          staffId: (typeof notes)[number]["staffId"];
          voiceId: (typeof notes)[number]["voiceId"];
        }
      > = {};
      const after: typeof before = {};
      for (const n of notes) {
        const key = String(n.localId);
        before[key] = Object.freeze({
          instrumentId: n.instrumentId,
          trackId: n.trackId,
          staffId: n.staffId,
          voiceId: n.voiceId,
        });
        // Placeholder after — caller / session may refine; keep same routing
        // structurally so transform is defined (tests supply after payloads).
        after[key] = Object.freeze({ ...before[key]! });
      }
      const repair: ReassignInstrumentRepair = Object.freeze({
        id,
        kind: "ReassignInstrumentRepair",
        affectedLocalIds: Object.freeze(notes.map((n) => n.localId)),
        before: Object.freeze({ assignments: Object.freeze(before) }),
        after: Object.freeze({ assignments: Object.freeze(after) }),
        rationale: "Reassign affected notes to a valid instrument/staff/voice",
        diagnosticsResolved: Object.freeze([d.code]),
        diagnosticsIntroduced: Object.freeze([]),
        requiresUserApproval: true as const,
      });
      repairs.push(repair);
      continue;
    }

    if (d.code === GENERATION_DIAGNOSTIC_CODES.GENERATION_RHYTHM_OVERFLOW) {
      const notes = plan.projection.notes.filter(
        (n) =>
          affected.length === 0 ||
          affected.some((a) => String(a) === String(n.localId))
      );
      if (notes.length === 0) continue;
      const id = repairId("ShortenUnsupportedSpanRepair", entityKey);
      if (seen.has(String(id))) continue;
      seen.add(String(id));
      const beforeDur: Record<string, ReturnType<typeof normalizeRational>> =
        {};
      const afterDur: Record<string, ReturnType<typeof normalizeRational>> =
        {};
      for (const n of notes) {
        const key = String(n.localId);
        beforeDur[key] = n.duration;
        afterDur[key] = normalizeRational({
          numerator: Math.max(1, Math.floor(n.duration.numerator / 2)),
          denominator: n.duration.denominator,
        });
      }
      const repair: ShortenUnsupportedSpanRepair = Object.freeze({
        id,
        kind: "ShortenUnsupportedSpanRepair",
        affectedLocalIds: Object.freeze(notes.map((n) => n.localId)),
        before: Object.freeze({ durations: Object.freeze(beforeDur) }),
        after: Object.freeze({ durations: Object.freeze(afterDur) }),
        rationale: "Shorten unsupported overflowing rhythmic spans",
        diagnosticsResolved: Object.freeze([d.code]),
        diagnosticsIntroduced: Object.freeze([]),
        requiresUserApproval: true as const,
      });
      repairs.push(repair);
    }
  }

  return {
    repairs: sortRepairs(repairs),
    forbiddenDiagnostics: Object.freeze(forbiddenDiagnostics),
  };
}
