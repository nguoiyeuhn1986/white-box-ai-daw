/**
 * Phase 5.9 — Apply selected repairs to produce a new immutable plan version.
 *
 * Original plan object is never mutated. No EditingIdFactory note minting.
 * No history / EditRevision.
 */

import type { ApplyableFullScoreGenerationPlan } from "./applyTypes";
import type { NotationProjectionPlan } from "./projectionTypes";
import type { ProposedGeneratedNote } from "./projectionTypes";
import { displaceCanonicalPitchOctave } from "./registerPitchMath";
import type {
  GenerationPlanVersion,
  GenerationRepairId,
  GenerationRepairProposal,
} from "./workflowTypes";
import { serializeCanonical } from "./serialize";

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value as object)) {
      deepFreeze(child);
    }
  }
  return value;
}

function cloneNote(note: ProposedGeneratedNote): ProposedGeneratedNote {
  return Object.freeze({
    ...note,
    sourceRefs: Object.freeze([...note.sourceRefs]),
    pitch: Object.freeze({ ...note.pitch }),
    position: Object.freeze({ ...note.position }),
    duration: Object.freeze({ ...note.duration }),
  });
}

function applyOneRepair(
  notes: ProposedGeneratedNote[],
  marks: NotationProjectionPlan["marks"][number][],
  repair: GenerationRepairProposal
): {
  notes: ProposedGeneratedNote[];
  marks: NotationProjectionPlan["marks"][number][];
} {
  const affected = new Set(repair.affectedLocalIds.map(String));

  switch (repair.kind) {
    case "RegisterShiftRepair": {
      const delta = repair.after.octaveDelta;
      return {
        notes: notes.map((n) => {
          if (!affected.has(String(n.localId))) return n;
          return cloneNote({
            ...n,
            pitch: displaceCanonicalPitchOctave(n.pitch, delta),
          });
        }),
        marks,
      };
    }
    case "OctaveDisplacementRepair": {
      return {
        notes: notes.map((n) => {
          const target = repair.after.targetOctaves[String(n.localId)];
          if (target === undefined) return n;
          return cloneNote({
            ...n,
            pitch: Object.freeze({
              ...n.pitch,
              octave: target,
            }),
          });
        }),
        marks,
      };
    }
    case "RemoveOptionalDoublingRepair":
    case "ReduceDensityRepair": {
      const remove = new Set(repair.after.removeLocalIds.map(String));
      const nextNotes = notes.filter((n) => !remove.has(String(n.localId)));
      const nextMarks = marks.filter((m) => {
        if (remove.has(String(m.localId))) return false;
        if (m.mark === "articulation") {
          const targets = m.targetLocalIds.filter(
            (t) => !remove.has(String(t))
          );
          if (targets.length === 0) return false;
          return true;
        }
        return true;
      });
      return { notes: nextNotes, marks: nextMarks };
    }
    case "ReassignInstrumentRepair": {
      return {
        notes: notes.map((n) => {
          const a = repair.after.assignments[String(n.localId)];
          if (!a) return n;
          return cloneNote({
            ...n,
            instrumentId: a.instrumentId,
            trackId: a.trackId,
            staffId: a.staffId,
            voiceId: a.voiceId,
          });
        }),
        marks,
      };
    }
    case "RevoiceChordRepair": {
      return {
        notes: notes.map((n) => {
          const pitch = repair.after.pitches[String(n.localId)];
          if (!pitch) return n;
          return cloneNote({ ...n, pitch: Object.freeze({ ...pitch }) });
        }),
        marks,
      };
    }
    case "ShortenUnsupportedSpanRepair": {
      return {
        notes: notes.map((n) => {
          const duration = repair.after.durations[String(n.localId)];
          if (!duration) return n;
          return cloneNote({
            ...n,
            duration: Object.freeze({ ...duration }),
          });
        }),
        marks,
      };
    }
    case "RemoveUnsupportedOptionalMarkRepair": {
      const remove = new Set(repair.after.removeMarkLocalIds.map(String));
      return {
        notes,
        marks: marks.filter((m) => !remove.has(String(m.localId))),
      };
    }
    default: {
      const _exhaustive: never = repair;
      return _exhaustive;
    }
  }
}

export type ApplyGenerationRepairsInput = {
  plan: ApplyableFullScoreGenerationPlan;
  repairs: readonly GenerationRepairProposal[];
  selectedRepairIds: readonly GenerationRepairId[];
  version: GenerationPlanVersion;
};

export type ApplyGenerationRepairsResult = {
  plan: ApplyableFullScoreGenerationPlan;
  version: GenerationPlanVersion;
};

/**
 * Produce a new frozen plan + bumped version from user-selected repairs.
 * Same selected repairs → same serialized plan (deterministic).
 */
export function applyGenerationRepairs(
  input: ApplyGenerationRepairsInput
): ApplyGenerationRepairsResult {
  const selectedSet = new Set(input.selectedRepairIds.map(String));
  const selected = input.repairs
    .filter((r) => selectedSet.has(String(r.id)))
    .slice()
    .sort((a, b) => {
      const kindCmp = a.kind.localeCompare(b.kind);
      if (kindCmp !== 0) return kindCmp;
      return String(a.id).localeCompare(String(b.id));
    });

  let notes = input.plan.projection.notes.map(cloneNote);
  let marks = input.plan.projection.marks.map((m) =>
    Object.freeze({ ...m }) as (typeof input.plan.projection.marks)[number]
  );

  for (const repair of selected) {
    const next = applyOneRepair(notes, marks, repair);
    notes = next.notes;
    marks = next.marks;
  }

  const projection: NotationProjectionPlan = deepFreeze({
    notes: Object.freeze(notes),
    marks: Object.freeze(marks),
    diagnostics: Object.freeze([...input.plan.projection.diagnostics]),
    seed: input.plan.projection.seed,
  });

  const newPlan: ApplyableFullScoreGenerationPlan = deepFreeze({
    planId: input.plan.planId,
    requestId: input.plan.requestId,
    sourceRevision: input.plan.sourceRevision,
    sourceFingerprint: input.plan.sourceFingerprint,
    seed: input.plan.seed,
    status: input.plan.status,
    projection,
    sourceNoteSnapshots: Object.freeze(
      input.plan.sourceNoteSnapshots.map((s) => Object.freeze({ ...s }))
    ),
  });

  // Touch serialize for determinism contract (stable key order).
  void serializeCanonical({
    planId: String(newPlan.planId),
    notes: newPlan.projection.notes.map((n) => ({
      localId: String(n.localId),
      pitch: n.pitch,
      duration: n.duration,
    })),
  });

  const appliedRepairIds = Object.freeze(
    selected.map((r) => r.id).sort((a, b) => String(a).localeCompare(String(b)))
  );

  const version: GenerationPlanVersion = Object.freeze({
    planId: input.version.planId,
    version: input.version.version + 1,
    parentVersion: input.version.version,
    appliedRepairIds,
  });

  return { plan: newPlan, version };
}
