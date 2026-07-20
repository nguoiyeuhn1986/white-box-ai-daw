/**
 * Phase 5.3 — Deterministic orchestral role → instrument assignment planner.
 *
 * Precedence (documented, stable, no object-iteration order):
 *  1. required instruments
 *  2. strategy-preferred instruments
 *  3. role compatibility
 *  4. capability compatibility
 *  5. family balance (under-represented families score higher)
 *  6. source register affinity
 *  7. destination availability (not yet assigned)
 *  8. canonical scoreOrder (lower first)
 *  9. stable InstrumentId tie-break
 *
 * Does not assign pitches/registers or create notes.
 */

import type { InstrumentFamily } from "@/types/orchestralScore";
import {
  GENERATION_DIAGNOSTIC_CODES,
  generationDiagnostic,
  sortGenerationDiagnostics,
} from "./diagnostics";
import { asGenerationLocalId } from "./identity";
import {
  evaluateInstrumentRoleEligibility,
  registerAffinityScore,
} from "./roleEligibility";
import {
  isOptionalColorRole,
  isSecondaryLineRole,
  textureAssignmentBudget,
} from "./textureAssignmentPolicy";
import type {
  DestinationInstrumentProjection,
  GenerationRationaleCode,
  InstrumentAssignmentPlan,
  InstrumentRoleAssignment,
  PlanInstrumentAssignmentsResult,
  RoleAssignmentRequest,
  SerializableAssignmentPlannerInput,
  UnassignedRoleDiagnostic,
} from "./assignmentTypes";

type ScoredCandidate = {
  dest: DestinationInstrumentProjection;
  scoreParts: {
    required: number;
    preferred: number;
    roleCompatible: number;
    capability: number;
    familyBalance: number;
    registerAffinity: number;
    availability: number;
    scoreOrder: number;
    instrumentId: string;
  };
  rationale: GenerationRationaleCode[];
};

function compareScoreParts(
  a: ScoredCandidate["scoreParts"],
  b: ScoredCandidate["scoreParts"]
): number {
  // Higher is better for: required, preferred, role, capability, family, register, availability
  // Lower is better for: scoreOrder (canonical order), instrumentId (lexicographic)
  const dims: Array<keyof typeof a> = [
    "required",
    "preferred",
    "roleCompatible",
    "capability",
    "familyBalance",
    "registerAffinity",
    "availability",
  ];
  for (const d of dims) {
    if (a[d] !== b[d]) return (b[d] as number) - (a[d] as number);
  }
  if (a.scoreOrder !== b.scoreOrder) return a.scoreOrder - b.scoreOrder;
  return a.instrumentId.localeCompare(b.instrumentId);
}

function sortDestinations(
  destinations: readonly DestinationInstrumentProjection[]
): DestinationInstrumentProjection[] {
  return [...destinations].sort((a, b) => {
    if (a.scoreOrder !== b.scoreOrder) return a.scoreOrder - b.scoreOrder;
    return String(a.instrumentId).localeCompare(String(b.instrumentId));
  });
}

function sortRoleRequests(
  roles: readonly RoleAssignmentRequest[]
): RoleAssignmentRequest[] {
  const priority: Record<string, number> = {
    primaryMelody: 0,
    bass: 1,
    harmonicSupport: 2,
    rhythmicAccompaniment: 3,
    sustainedPad: 4,
    secondaryMelody: 5,
    countermelody: 6,
    ostinato: 7,
    percussionPulse: 8,
    punctuation: 9,
    colorDoubling: 10,
  };
  return [...roles].sort((a, b) => {
    const pa = priority[a.role] ?? 50;
    const pb = priority[b.role] ?? 50;
    if (pa !== pb) return pa - pb;
    const req = Number(b.required) - Number(a.required);
    if (req !== 0) return req;
    return String(a.segmentId).localeCompare(String(b.segmentId));
  });
}

function familyCounts(
  assigned: readonly InstrumentRoleAssignment[],
  destinations: readonly DestinationInstrumentProjection[]
): Map<InstrumentFamily, number> {
  const byId = new Map(
    destinations.map((d) => [String(d.instrumentId), d] as const)
  );
  const counts = new Map<InstrumentFamily, number>();
  for (const a of assigned) {
    const dest = byId.get(String(a.instrumentId));
    if (!dest) continue;
    counts.set(dest.family, (counts.get(dest.family) ?? 0) + 1);
  }
  return counts;
}

function scoreCandidate(args: {
  request: RoleAssignmentRequest;
  dest: DestinationInstrumentProjection;
  input: SerializableAssignmentPlannerInput;
  assignedInstrumentIds: ReadonlySet<string>;
  assignedPlayerIds: ReadonlySet<string>;
  roleDoublingCount: number;
  familyCounts: Map<InstrumentFamily, number>;
}): ScoredCandidate | null {
  const { request, dest, input } = args;
  const rationale: GenerationRationaleCode[] = [];

  const allowed = new Set(input.constraints.allowedInstrumentIds.map(String));
  const forbidden = new Set(
    (input.constraints.forbiddenInstrumentIds ?? []).map(String)
  );
  const required = new Set(
    (input.constraints.requiredInstrumentIds ?? []).map(String)
  );
  const preferred = new Set(
    (input.preferredInstrumentIds ?? []).map(String)
  );

  const id = String(dest.instrumentId);
  if (forbidden.has(id) || !allowed.has(id)) {
    return null;
  }

  const eligibility = evaluateInstrumentRoleEligibility(request.role, dest, {
    allowUnpitchedPercussion: input.constraints.allowUnpitchedPercussion,
  });
  if (!eligibility.eligible) {
    return null;
  }

  if (args.assignedPlayerIds.has(String(dest.playerId))) {
    // Same player already assigned — conflict unless same instrument reuse for doubling
    if (!args.assignedInstrumentIds.has(id)) {
      return null;
    }
  }

  const budget = textureAssignmentBudget(input.textureProfile);
  if (args.roleDoublingCount >= budget.maxDoublingPerRole) {
    return null;
  }

  const isRequiredInst = required.has(id);
  const isPreferred = preferred.has(id);
  const alreadyAssigned = args.assignedInstrumentIds.has(id);
  const famCount = args.familyCounts.get(dest.family) ?? 0;

  if (isRequiredInst) rationale.push("REQUIRED_INSTRUMENT");
  if (isPreferred) rationale.push("STRATEGY_PREFERRED");
  rationale.push("ROLE_COMPATIBLE");
  rationale.push("CAPABILITY_COMPATIBLE");
  if (famCount === 0) rationale.push("FAMILY_BALANCE");
  if (request.sourceRegisterMidi !== undefined) {
    rationale.push("REGISTER_AFFINITY");
  }
  if (!alreadyAssigned) rationale.push("DESTINATION_AVAILABLE");
  rationale.push("CANONICAL_ORDER");
  rationale.push("INSTRUMENT_ID_TIEBREAK");

  return {
    dest,
    scoreParts: {
      required: isRequiredInst ? 1 : 0,
      preferred: isPreferred ? 1 : 0,
      roleCompatible: 1,
      capability: 1,
      familyBalance: Math.max(0, 10 - famCount),
      registerAffinity: registerAffinityScore(request, dest),
      availability: alreadyAssigned ? 0 : 1,
      scoreOrder: dest.scoreOrder,
      instrumentId: id,
    },
    rationale,
  };
}

function freezePlan(plan: InstrumentAssignmentPlan): InstrumentAssignmentPlan {
  return Object.freeze({
    assignments: Object.freeze(
      [...plan.assignments].sort((a, b) => String(a.id).localeCompare(String(b.id)))
    ),
    unassignedRoles: Object.freeze(
      [...plan.unassignedRoles].sort((a, b) =>
        String(a.segmentId).localeCompare(String(b.segmentId))
      )
    ),
    diagnostics: sortGenerationDiagnostics(plan.diagnostics),
  });
}

/**
 * Plan instrument assignments for analyzed roles.
 * Input is immutable; output is frozen. No note/pitch generation.
 */
export function planInstrumentAssignments(
  input: SerializableAssignmentPlannerInput
): PlanInstrumentAssignmentsResult {
  const diagnostics = [];
  const assignments: InstrumentRoleAssignment[] = [];
  const unassigned: UnassignedRoleDiagnostic[] = [];

  if (!input.seed || input.seed.length === 0) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_ASSIGNMENT_DETERMINISM_FAILURE,
        "error",
        "Assignment planner requires a non-empty seed for determinism",
        []
      )
    );
    const plan = freezePlan({
      assignments: [],
      unassignedRoles: [],
      diagnostics,
    });
    return { status: "rejected", plan };
  }

  const destinations = sortDestinations(input.destinations);
  const roleRequests = sortRoleRequests(input.roleRequests);
  const budget = textureAssignmentBudget(input.textureProfile);

  const assignedInstrumentIds = new Set<string>();
  const assignedPlayerIds = new Set(
    (input.occupiedPlayerIds ?? []).map(String)
  );
  const doublingCountByRole = new Map<string, number>();

  const requiredInstrumentIds = new Set(
    (input.constraints.requiredInstrumentIds ?? []).map(String)
  );
  const requiredInstrumentUsed = new Set<string>();

  let assignmentSeq = 0;

  for (const request of roleRequests) {
    if (isOptionalColorRole(request.role) && !budget.allowColorDoubling) {
      unassigned.push(
        Object.freeze({
          role: request.role,
          segmentId: request.segmentId,
          required: false,
          blocker: "Texture profile omits optional color roles",
          sourceRefs: Object.freeze([...request.sourceRefs]),
          diagnosticCode:
            GENERATION_DIAGNOSTIC_CODES.GENERATION_ROLE_UNASSIGNED,
        })
      );
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_ROLE_UNASSIGNED,
          "info",
          `Optional role ${request.role} omitted by texture policy`,
          [String(request.segmentId), request.role]
        )
      );
      continue;
    }

    if (isSecondaryLineRole(request.role) && !budget.allowSecondaryLines) {
      if (request.required) {
        unassigned.push(
          Object.freeze({
            role: request.role,
            segmentId: request.segmentId,
            required: true,
            blocker: "Texture profile forbids secondary lines",
            sourceRefs: Object.freeze([...request.sourceRefs]),
            diagnosticCode:
              GENERATION_DIAGNOSTIC_CODES.GENERATION_REQUIRED_ROLE_UNASSIGNED,
          })
        );
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_REQUIRED_ROLE_UNASSIGNED,
            "error",
            `Required role ${request.role} blocked by texture policy`,
            [String(request.segmentId), request.role]
          )
        );
      } else {
        unassigned.push(
          Object.freeze({
            role: request.role,
            segmentId: request.segmentId,
            required: false,
            blocker: "Texture profile forbids secondary lines",
            sourceRefs: Object.freeze([...request.sourceRefs]),
            diagnosticCode:
              GENERATION_DIAGNOSTIC_CODES.GENERATION_ROLE_UNASSIGNED,
          })
        );
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_ROLE_UNASSIGNED,
            "info",
            `Optional secondary role ${request.role} omitted by texture policy`,
            [String(request.segmentId), request.role]
          )
        );
      }
      continue;
    }

    if (assignedInstrumentIds.size >= budget.maxInstruments) {
      const code = request.required
        ? GENERATION_DIAGNOSTIC_CODES.GENERATION_REQUIRED_ROLE_UNASSIGNED
        : GENERATION_DIAGNOSTIC_CODES.GENERATION_ROLE_UNASSIGNED;
      unassigned.push(
        Object.freeze({
          role: request.role,
          segmentId: request.segmentId,
          required: request.required,
          blocker: "Texture maxInstruments budget exhausted",
          sourceRefs: Object.freeze([...request.sourceRefs]),
          diagnosticCode: code,
        })
      );
      diagnostics.push(
        generationDiagnostic(
          code,
          request.required ? "error" : "info",
          `Role ${request.role} unassigned: instrument budget exhausted`,
          [String(request.segmentId), request.role]
        )
      );
      continue;
    }

    if (
      input.constraints.maximumSimultaneousParts !== undefined &&
      assignedInstrumentIds.size >= input.constraints.maximumSimultaneousParts
    ) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_ASSIGNMENT_PART_LIMIT_EXCEEDED,
          request.required ? "error" : "warning",
          "maximumSimultaneousParts reached during assignment",
          [String(input.constraints.maximumSimultaneousParts)]
        )
      );
      unassigned.push(
        Object.freeze({
          role: request.role,
          segmentId: request.segmentId,
          required: request.required,
          blocker: "maximumSimultaneousParts exceeded",
          sourceRefs: Object.freeze([...request.sourceRefs]),
          diagnosticCode:
            GENERATION_DIAGNOSTIC_CODES.GENERATION_ASSIGNMENT_PART_LIMIT_EXCEEDED,
        })
      );
      continue;
    }

    const roleKey = request.role;
    const roleDoubling = doublingCountByRole.get(roleKey) ?? 0;
    const famCounts = familyCounts(assignments, destinations);

    const scored: ScoredCandidate[] = [];
    for (const dest of destinations) {
      const candidate = scoreCandidate({
        request,
        dest,
        input,
        assignedInstrumentIds,
        assignedPlayerIds,
        roleDoublingCount: roleDoubling,
        familyCounts: famCounts,
      });
      if (candidate) scored.push(candidate);
    }

    scored.sort((a, b) => compareScoreParts(a.scoreParts, b.scoreParts));

    if (scored.length === 0) {
      // Diagnose why — check forbidden/capability
      let blocker = "No eligible destination instrument";
      let code: UnassignedRoleDiagnostic["diagnosticCode"] = request.required
        ? GENERATION_DIAGNOSTIC_CODES.GENERATION_REQUIRED_ROLE_UNASSIGNED
        : GENERATION_DIAGNOSTIC_CODES.GENERATION_ROLE_UNASSIGNED;

      for (const dest of destinations) {
        const elig = evaluateInstrumentRoleEligibility(request.role, dest, {
          allowUnpitchedPercussion: input.constraints.allowUnpitchedPercussion,
        });
        if (!elig.eligible && elig.blocker) {
          blocker = elig.blocker;
          if (elig.mismatchCode) {
            code = GENERATION_DIAGNOSTIC_CODES[elig.mismatchCode];
            diagnostics.push(
              generationDiagnostic(
                GENERATION_DIAGNOSTIC_CODES[elig.mismatchCode],
                "warning",
                elig.blocker,
                [String(dest.instrumentId), request.role]
              )
            );
          }
        }
        if (assignedPlayerIds.has(String(dest.playerId))) {
          diagnostics.push(
            generationDiagnostic(
              GENERATION_DIAGNOSTIC_CODES.GENERATION_ASSIGNMENT_PLAYER_CONFLICT,
              "warning",
              "Player already occupied by another assignment",
              [String(dest.playerId)]
            )
          );
          blocker = "Player conflict";
          code =
            GENERATION_DIAGNOSTIC_CODES.GENERATION_ASSIGNMENT_PLAYER_CONFLICT;
        }
      }

      unassigned.push(
        Object.freeze({
          role: request.role,
          segmentId: request.segmentId,
          required: request.required,
          blocker,
          sourceRefs: Object.freeze([...request.sourceRefs]),
          diagnosticCode: code,
        })
      );
      diagnostics.push(
        generationDiagnostic(
          request.required
            ? GENERATION_DIAGNOSTIC_CODES.GENERATION_REQUIRED_ROLE_UNASSIGNED
            : GENERATION_DIAGNOSTIC_CODES.GENERATION_ROLE_UNASSIGNED,
          request.required ? "error" : "info",
          `Role ${request.role} unassigned: ${blocker}`,
          [String(request.segmentId), request.role]
        )
      );
      continue;
    }

    const best = scored[0]!;
    const dest = best.dest;
    const doublingGroupId =
      roleDoubling > 0
        ? asGenerationLocalId(`dbl-${request.role}-${String(request.segmentId)}`)
        : undefined;
    if (doublingGroupId) {
      best.rationale = [...best.rationale, "DOUBLING_ALLOWED"];
    }
    if (isOptionalColorRole(request.role)) {
      best.rationale = [...best.rationale, "OPTIONAL_COLOR"];
    }

    const assignment: InstrumentRoleAssignment = Object.freeze({
      id: asGenerationLocalId(
        `assign-${assignmentSeq++}-${String(dest.instrumentId)}`
      ),
      segmentId: request.segmentId,
      role: request.role,
      sourceRefs: Object.freeze([...request.sourceRefs]),
      instrumentId: dest.instrumentId,
      trackId: dest.trackId,
      candidateStaffIds: Object.freeze([...dest.staffIds]),
      candidateVoiceIds: Object.freeze([...dest.voiceIds]),
      doublingGroupId,
      confidence: request.confidence,
      rationale: Object.freeze([...best.rationale]),
    });

    assignments.push(assignment);
    assignedInstrumentIds.add(String(dest.instrumentId));
    assignedPlayerIds.add(String(dest.playerId));
    doublingCountByRole.set(roleKey, roleDoubling + 1);
    if (requiredInstrumentIds.has(String(dest.instrumentId))) {
      requiredInstrumentUsed.add(String(dest.instrumentId));
    }
  }

  // Required instruments that were never assigned
  for (const reqId of [...requiredInstrumentIds].sort()) {
    if (!requiredInstrumentUsed.has(reqId)) {
      const dest = destinations.find((d) => String(d.instrumentId) === reqId);
      if (!dest) {
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_REQUIRED_INSTRUMENT_UNUSABLE,
            "error",
            "Required instrument is not present in destination set",
            [reqId]
          )
        );
      } else {
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_REQUIRED_INSTRUMENT_UNUSABLE,
            "error",
            "Required instrument was not selected for any role",
            [reqId]
          )
        );
      }
    }
  }

  const plan = freezePlan({
    assignments,
    unassignedRoles: unassigned,
    diagnostics,
  });

  const hasRequiredFailure = plan.diagnostics.some(
    (d) =>
      d.severity === "error" &&
      (d.code ===
        GENERATION_DIAGNOSTIC_CODES.GENERATION_REQUIRED_ROLE_UNASSIGNED ||
        d.code ===
          GENERATION_DIAGNOSTIC_CODES.GENERATION_REQUIRED_INSTRUMENT_UNUSABLE ||
        d.code ===
          GENERATION_DIAGNOSTIC_CODES.GENERATION_ASSIGNMENT_PART_LIMIT_EXCEEDED)
  );

  if (hasRequiredFailure) {
    return { status: "rejected", plan };
  }

  const hasOptionalGaps = plan.unassignedRoles.some((u) => !u.required);
  if (hasOptionalGaps) {
    return { status: "repairRequired", plan };
  }

  return { status: "success", plan };
}

/** Stable JSON serialization for assignment plans. */
export function serializeInstrumentAssignmentPlan(
  plan: InstrumentAssignmentPlan
): string {
  return JSON.stringify(plan);
}

/**
 * Map Phase 5.2 analysis role candidates into planner role requests.
 * Conservative: melody → primaryMelody, bass → bass, inner → harmonicSupport.
 */
export function roleRequestsFromAnalysisCandidates(input: {
  melody: readonly {
    id: string;
    sourceNoteIds: readonly import("@/types/orchestralScore").NoteId[];
    confidence: import("./analysisTypes").AnalysisConfidence;
    registerMidi: number;
  }[];
  bass: readonly {
    id: string;
    sourceNoteIds: readonly import("@/types/orchestralScore").NoteId[];
    confidence: import("./analysisTypes").AnalysisConfidence;
    registerMidi: number;
  }[];
  inner: readonly {
    id: string;
    sourceNoteIds: readonly import("@/types/orchestralScore").NoteId[];
    confidence: import("./analysisTypes").AnalysisConfidence;
    registerMidi: number;
  }[];
  includeColorDoubling?: boolean;
}): RoleAssignmentRequest[] {
  const out: RoleAssignmentRequest[] = [];
  const melodies = [...input.melody].sort((a, b) => a.id.localeCompare(b.id));
  melodies.forEach((m, i) => {
    out.push({
      role: i === 0 ? "primaryMelody" : "secondaryMelody",
      segmentId: asGenerationLocalId(`seg-mel-${m.id}`),
      sourceRefs: Object.freeze(
        m.sourceNoteIds.map((noteId) => Object.freeze({ noteId }))
      ),
      sourceRegisterMidi: m.registerMidi,
      confidence: m.confidence,
      required: i === 0,
    });
  });
  for (const b of [...input.bass].sort((a, b) => a.id.localeCompare(b.id))) {
    out.push({
      role: "bass",
      segmentId: asGenerationLocalId(`seg-bass-${b.id}`),
      sourceRefs: Object.freeze(
        b.sourceNoteIds.map((noteId) => Object.freeze({ noteId }))
      ),
      sourceRegisterMidi: b.registerMidi,
      confidence: b.confidence,
      required: true,
    });
  }
  for (const iv of [...input.inner].sort((a, b) => a.id.localeCompare(b.id))) {
    out.push({
      role: "harmonicSupport",
      segmentId: asGenerationLocalId(`seg-inner-${iv.id}`),
      sourceRefs: Object.freeze(
        iv.sourceNoteIds.map((noteId) => Object.freeze({ noteId }))
      ),
      sourceRegisterMidi: iv.registerMidi,
      confidence: iv.confidence,
      required: false,
    });
  }
  if (input.includeColorDoubling) {
    out.push({
      role: "colorDoubling",
      segmentId: asGenerationLocalId("seg-color-optional"),
      sourceRefs: Object.freeze([]),
      confidence: "low",
      required: false,
    });
  }
  return out;
}
