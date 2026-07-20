/**
 * Phase 5.6 — Deterministic orchestral texture / density / section planner.
 *
 * Plans when assignments are active over Rational time. Does not project
 * articulations/dynamics or create canonical notes/directives.
 */

import { compareRational } from "@/lib/orchestralScore/position/rational";
import type { MeasureId } from "@/types/orchestralScore";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import {
  GENERATION_DIAGNOSTIC_CODES,
  generationDiagnostic,
  sortGenerationDiagnostics,
} from "./diagnostics";
import { asGenerationLocalId } from "./identity";
import { textureAssignmentBudget } from "./textureAssignmentPolicy";
import {
  familyBalanceKey,
  mapSourceKindToTextureType,
  resolveTextureDensityPolicy,
} from "./textureDensityPolicy";
import type {
  FamilyBalanceTarget,
  OrchestrationTextureBlock,
  OrchestrationTexturePlan,
  OrchestrationTextureType,
  PlanOrchestrationTextureResult,
  ProposedSectionDirective,
  SerializableTexturePlannerInput,
  TextureAssignmentSeed,
  TextureTransitionPlan,
} from "./textureTypes";
import type { GenerationLocalId } from "./types";

function measureIndex(
  measureId: MeasureId,
  order: readonly MeasureId[]
): number {
  const idx = order.findIndex((m) => String(m) === String(measureId));
  return idx < 0 ? Number.MAX_SAFE_INTEGER : idx;
}

export function compareTexturePositions(
  a: GlobalRationalPosition,
  b: GlobalRationalPosition,
  measureOrder: readonly MeasureId[]
): number {
  const mi = measureIndex(a.measureId, measureOrder);
  const mj = measureIndex(b.measureId, measureOrder);
  if (mi !== mj) return mi - mj;
  return compareRational(a.position, b.position);
}

function positionKey(
  p: GlobalRationalPosition,
  measureOrder: readonly MeasureId[]
): string {
  return `${measureIndex(p.measureId, measureOrder)}:${p.position.numerator}/${p.position.denominator}`;
}

function freezePlan(plan: OrchestrationTexturePlan): OrchestrationTexturePlan {
  return Object.freeze({
    ...plan,
    blocks: Object.freeze(
      [...plan.blocks].sort((a, b) => a.id.localeCompare(b.id))
    ),
    transitions: Object.freeze(
      [...plan.transitions].sort((a, b) => a.id.localeCompare(b.id))
    ),
    proposedSectionDirectives: Object.freeze(
      [...plan.proposedSectionDirectives].sort((a, b) =>
        a.id.localeCompare(b.id)
      )
    ),
    diagnostics: sortGenerationDiagnostics(plan.diagnostics),
  });
}

function rolePriority(role: string): number {
  if (role === "primaryMelody" || role === "secondaryMelody") return 0;
  if (role === "bass") return 1;
  if (role === "countermelody") return 2;
  if (role === "harmonicSupport") return 3;
  if (role === "colorDoubling") return 4;
  if (role === "rhythmicSupport") return 5;
  if (role === "punctuation") return 6;
  return 7;
}

function isMelodyRole(role: string): boolean {
  return (
    role === "primaryMelody" ||
    role === "secondaryMelody" ||
    role === "countermelody"
  );
}

function selectActiveAssignments(args: {
  seeds: readonly TextureAssignmentSeed[];
  densityTarget: number;
  previousActive: readonly GenerationLocalId[];
  familyBalance: FamilyBalanceTarget;
  budgetMaxInstruments: number;
  maximumSimultaneousParts?: number;
  allowColor: boolean;
  allowSecondary: boolean;
  preferStrings?: boolean;
  preferWinds?: boolean;
  preferBrass?: boolean;
  /** false = exclude percussion; true = favor; undefined = normal balance */
  preferPercussion?: boolean;
  choirSupported: boolean;
}): GenerationLocalId[] {
  const cap = Math.min(
    args.densityTarget,
    args.budgetMaxInstruments,
    args.maximumSimultaneousParts ?? Number.POSITIVE_INFINITY
  );

  const eligible = args.seeds
    .filter((s) => {
      if (s.instrument.family === "choir" && !args.choirSupported) return false;
      if (
        (s.role === "colorDoubling" || s.role === "punctuation") &&
        !args.allowColor &&
        !s.required
      ) {
        return false;
      }
      if (
        (s.role === "secondaryMelody" || s.role === "countermelody") &&
        !args.allowSecondary &&
        !s.required
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      const req = Number(b.required) - Number(a.required);
      if (req !== 0) return req;
      const rp = rolePriority(a.role) - rolePriority(b.role);
      if (rp !== 0) return rp;
      // Prefer continuity from previous block
      const aPrev = args.previousActive.includes(a.assignment.id) ? 0 : 1;
      const bPrev = args.previousActive.includes(b.assignment.id) ? 0 : 1;
      if (aPrev !== bPrev) return aPrev - bPrev;
      // Family preference bias
      const famScore = (s: TextureAssignmentSeed): number => {
        const key = familyBalanceKey(s.instrument.family);
        let score = key ? args.familyBalance[key] : 0;
        if (args.preferStrings && s.instrument.family === "strings") score += 1;
        if (args.preferWinds && s.instrument.family === "woodwinds") score += 1;
        if (args.preferBrass && s.instrument.family === "brass") score += 1;
        if (args.preferPercussion && s.instrument.family === "percussion")
          score += 5;
        return score;
      };
      const fs = famScore(b) - famScore(a);
      if (fs !== 0) return fs > 0 ? 1 : -1;
      return String(a.assignment.id).localeCompare(String(b.assignment.id));
    });

  const selected: TextureAssignmentSeed[] = [];
  const selectedIds = new Set<string>();

  // Required first
  for (const s of eligible) {
    if (!s.required) continue;
    if (selected.length >= cap) break;
    selected.push(s);
    selectedIds.add(String(s.assignment.id));
  }

  // Percussion punctuation next when explicitly preferred
  if (args.preferPercussion === true) {
    for (const s of eligible) {
      if (selectedIds.has(String(s.assignment.id))) continue;
      if (s.instrument.family !== "percussion") continue;
      if (selected.length >= cap) break;
      selected.push(s);
      selectedIds.add(String(s.assignment.id));
    }
  }

  for (const s of eligible) {
    if (selectedIds.has(String(s.assignment.id))) continue;
    if (selected.length >= cap) break;
    // Avoid percussion unless preferred punctuation or normal balance
    if (
      s.instrument.family === "percussion" &&
      args.preferPercussion === false
    ) {
      continue;
    }
    selected.push(s);
    selectedIds.add(String(s.assignment.id));
  }

  return selected
    .map((s) => s.assignment.id)
    .sort((a, b) => String(a).localeCompare(String(b)));
}

function resolveBlockTextureType(args: {
  profileDefault: OrchestrationTextureType;
  sourceKind?: SerializableTexturePlannerInput["sourceTextureKind"];
  preferAntiphonal: boolean;
  blockIndex: number;
  blockCount: number;
  densityTarget: number;
  maxDensity: number;
  preferBrassReinforcement: boolean;
}): OrchestrationTextureType {
  if (args.preferAntiphonal && args.blockCount >= 2) {
    return "antiphonal";
  }
  if (
    args.densityTarget >= args.maxDensity &&
    (args.profileDefault === "tutti" || args.preferBrassReinforcement)
  ) {
    return "tutti";
  }
  if (args.blockIndex === args.blockCount - 1 && args.profileDefault === "tutti") {
    return "tutti";
  }
  if (args.densityTarget <= 1) return "monody";
  if (args.densityTarget === 2) {
    return mapSourceKindToTextureType(
      args.sourceKind,
      "melodyAccompaniment"
    );
  }
  return mapSourceKindToTextureType(args.sourceKind, args.profileDefault);
}

function buildTransitions(
  blocks: readonly OrchestrationTextureBlock[],
  maxChurn: number,
  measureOrder: readonly MeasureId[],
  diagnostics: { push: (d: ReturnType<typeof generationDiagnostic>) => void }
): TextureTransitionPlan[] {
  const transitions: TextureTransitionPlan[] = [];
  for (let i = 0; i < blocks.length - 1; i += 1) {
    const from = blocks[i]!;
    const to = blocks[i + 1]!;
    const fromSet = new Set(from.activeAssignments.map(String));
    const toSet = new Set(to.activeAssignments.map(String));
    const entering = to.activeAssignments
      .filter((id) => !fromSet.has(String(id)))
      .sort((a, b) => String(a).localeCompare(String(b)));
    const releasing = from.activeAssignments
      .filter((id) => !toSet.has(String(id)))
      .sort((a, b) => String(a).localeCompare(String(b)));
    const churn = entering.length + releasing.length;
    if (churn > maxChurn) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_TEXTURE_INSTRUMENT_CHURN_EXCESSIVE,
          "warning",
          `Instrument churn ${churn} exceeds max ${maxChurn}`,
          [String(from.id), String(to.id), String(churn)]
        )
      );
    }
    let kind: TextureTransitionPlan["kind"] = "immediate";
    if (to.textureType === "tutti") kind = "tuttiArrival";
    else if (to.textureType === "antiphonal") kind = "antiphonalExchange";
    else if (entering.length > 0 && releasing.length === 0)
      kind = "reinforcement";
    else if (releasing.length > 0 && entering.length === 0) kind = "release";
    else if (churn > 0 && churn <= maxChurn) kind = "gradual";

    if (
      compareTexturePositions(from.end, to.start, measureOrder) > 0
    ) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_TEXTURE_TRANSITION_INVALID,
          "error",
          "Transition spans non-contiguous or reversed blocks",
          [String(from.id), String(to.id)]
        )
      );
    }

    transitions.push(
      Object.freeze({
        id: asGenerationLocalId(
          `tex-tr-${String(i).padStart(3, "0")}-${String(from.id)}-${String(to.id)}`
        ),
        fromBlockId: from.id,
        toBlockId: to.id,
        kind,
        enteringAssignmentIds: Object.freeze(entering),
        releasingAssignmentIds: Object.freeze(releasing),
        sourceRefs: Object.freeze([...from.sourceRefs, ...to.sourceRefs]),
      })
    );
  }
  return transitions;
}

/**
 * Plan orchestration texture blocks and transitions over Rational time.
 */
export function planOrchestrationTexture(
  input: SerializableTexturePlannerInput
): PlanOrchestrationTextureResult {
  const diagnostics: ReturnType<typeof generationDiagnostic>[] = [];

  if (!input.seed) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_ASSIGNMENT_DETERMINISM_FAILURE,
        "error",
        "Texture planner requires a non-empty seed",
        []
      )
    );
    return {
      status: "rejected",
      plan: freezePlan({
        blocks: [],
        transitions: [],
        proposedSectionDirectives: [],
        diagnostics,
        textureProfile: input.textureProfile,
      }),
    };
  }

  if (
    compareTexturePositions(
      input.rangeStart,
      input.rangeEnd,
      input.measureOrder
    ) >= 0
  ) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_TEXTURE_BLOCK_INVALID,
        "error",
        "rangeStart must precede rangeEnd",
        [
          positionKey(input.rangeStart, input.measureOrder),
          positionKey(input.rangeEnd, input.measureOrder),
        ]
      )
    );
    return {
      status: "rejected",
      plan: freezePlan({
        blocks: [],
        transitions: [],
        proposedSectionDirectives: [],
        diagnostics,
        textureProfile: input.textureProfile,
      }),
    };
  }

  const policy = resolveTextureDensityPolicy(input.textureProfile, {
    choirSupported: input.choirSupported,
    sourcePeakLines: input.sourcePeakLines,
  });
  const budget = textureAssignmentBudget(input.textureProfile);
  const maxChurn =
    input.maxInstrumentChurnPerTransition ?? policy.maxChurnDefault;

  // Merge boundary positions (no page/system)
  const boundaryMap = new Map<
    string,
    {
      position: GlobalRationalPosition;
      kinds: string[];
      sourceRefs: import("./types").GenerationSourceReference[];
    }
  >();

  const consider = (
    position: GlobalRationalPosition,
    kind: string,
    refs: readonly import("./types").GenerationSourceReference[] = []
  ) => {
    const key = positionKey(position, input.measureOrder);
    const existing = boundaryMap.get(key);
    if (existing) {
      if (!existing.kinds.includes(kind)) existing.kinds.push(kind);
      existing.sourceRefs.push(...refs);
      return;
    }
    boundaryMap.set(key, {
      position,
      kinds: [kind],
      sourceRefs: [...refs],
    });
  };

  consider(input.rangeStart, "userRange");
  consider(input.rangeEnd, "userRange");
  for (const b of [...input.boundaries].sort((a, b) =>
    compareTexturePositions(a.position, b.position, input.measureOrder)
  )) {
    // Reject page/system-like kinds if ever passed (defensive)
    if (
      (b.kind as string) === "page" ||
      (b.kind as string) === "system"
    ) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_TEXTURE_BLOCK_INVALID,
          "error",
          "Texture boundaries must not use page/system splits",
          [String(b.kind)]
        )
      );
      continue;
    }
    consider(b.position, b.kind, b.sourceRefs ?? []);
  }

  const sortedBoundaries = [...boundaryMap.values()].sort((a, b) =>
    compareTexturePositions(a.position, b.position, input.measureOrder)
  );

  // Build intervals between consecutive boundaries within range
  const intervals: {
    start: GlobalRationalPosition;
    end: GlobalRationalPosition;
    sourceRefs: readonly import("./types").GenerationSourceReference[];
    kinds: readonly string[];
  }[] = [];
  for (let i = 0; i < sortedBoundaries.length - 1; i += 1) {
    const start = sortedBoundaries[i]!;
    const end = sortedBoundaries[i + 1]!;
    if (
      compareTexturePositions(start.position, end.position, input.measureOrder) >=
      0
    ) {
      continue;
    }
    // Clip to range
    if (
      compareTexturePositions(
        end.position,
        input.rangeStart,
        input.measureOrder
      ) <= 0 ||
      compareTexturePositions(
        start.position,
        input.rangeEnd,
        input.measureOrder
      ) >= 0
    ) {
      continue;
    }
    intervals.push({
      start: start.position,
      end: end.position,
      sourceRefs: Object.freeze([
        ...start.sourceRefs,
        ...end.sourceRefs,
      ]),
      kinds: Object.freeze([...start.kinds, ...end.kinds].sort()),
    });
  }

  if (intervals.length === 0) {
    diagnostics.push(
      generationDiagnostic(
        GENERATION_DIAGNOSTIC_CODES.GENERATION_TEXTURE_BLOCK_INVALID,
        "error",
        "No valid texture blocks could be derived from boundaries",
        []
      )
    );
    return {
      status: "rejected",
      plan: freezePlan({
        blocks: [],
        transitions: [],
        proposedSectionDirectives: [],
        diagnostics,
        textureProfile: input.textureProfile,
      }),
    };
  }

  const seeds = [...input.assignments].sort((a, b) =>
    String(a.assignment.id).localeCompare(String(b.assignment.id))
  );

  const blocks: OrchestrationTextureBlock[] = [];
  let previousActive: GenerationLocalId[] = [];
  let hardFailure = false;
  let softFailure = false;

  for (let i = 0; i < intervals.length; i += 1) {
    const interval = intervals[i]!;
    let densityTarget =
      input.densityRamp?.[i] ?? policy.defaultDensityTarget;
    densityTarget = Math.max(
      policy.minDensity,
      Math.min(policy.maxDensity, densityTarget)
    );
    if (
      input.maximumSimultaneousParts !== undefined &&
      densityTarget > input.maximumSimultaneousParts
    ) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_TEXTURE_DENSITY_EXCEEDED,
          "error",
          "Density target exceeds maximumSimultaneousParts",
          [String(densityTarget), String(input.maximumSimultaneousParts)]
        )
      );
      densityTarget = input.maximumSimultaneousParts;
      hardFailure = true;
    }

    const antiphonalWind = Boolean(input.preferAntiphonal && i % 2 === 0);
    const antiphonalString = Boolean(input.preferAntiphonal && i % 2 === 1);
    const isPeak =
      densityTarget >= policy.maxDensity ||
      (i === intervals.length - 1 && input.textureProfile === "tutti");

    const active = selectActiveAssignments({
      seeds,
      densityTarget,
      previousActive,
      familyBalance: policy.familyBalance,
      budgetMaxInstruments: budget.maxInstruments,
      maximumSimultaneousParts: input.maximumSimultaneousParts,
      allowColor: budget.allowColorDoubling,
      allowSecondary: budget.allowSecondaryLines,
      preferStrings:
        Boolean(input.textureProfile === "transparent") ||
        antiphonalString ||
        (!input.preferAntiphonal &&
          policy.familyBalance.strings >= policy.familyBalance.woodwinds),
      preferWinds: antiphonalWind,
      preferBrass: Boolean(input.preferBrassReinforcement && isPeak),
      preferPercussion: input.preferPercussionPunctuation
        ? Boolean(
            interval.kinds.includes("rest") ||
              interval.kinds.includes("phrase") ||
              isPeak
          )
        : undefined,
      choirSupported: Boolean(input.choirSupported),
    });

    // Required role preservation
    for (const s of seeds) {
      if (
        s.required &&
        !active.some((id) => String(id) === String(s.assignment.id))
      ) {
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_TEXTURE_REQUIRED_ROLE_DROPPED,
            "error",
            `Required role ${s.role} dropped from texture block`,
            [String(s.assignment.id), `block-${i}`]
          )
        );
        hardFailure = true;
      }
    }

    // Melody audibility: at least one melody role when density > 0 and melody exists
    const hasMelodySeed = seeds.some((s) => isMelodyRole(s.role));
    const hasMelodyActive = active.some((id) => {
      const seed = seeds.find((s) => String(s.assignment.id) === String(id));
      return seed ? isMelodyRole(seed.role) : false;
    });
    if (hasMelodySeed && !hasMelodyActive && densityTarget > 0) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_TEXTURE_REQUIRED_ROLE_DROPPED,
          "error",
          "Source melody role not active in texture block",
          [`block-${i}`]
        )
      );
      hardFailure = true;
    }

    if (active.length > densityTarget) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_TEXTURE_DENSITY_EXCEEDED,
          "error",
          "Active assignments exceed density target",
          [String(active.length), String(densityTarget)]
        )
      );
      hardFailure = true;
    }

    const textureType = resolveBlockTextureType({
      profileDefault: policy.defaultTextureType,
      sourceKind: input.sourceTextureKind,
      preferAntiphonal: Boolean(input.preferAntiphonal),
      blockIndex: i,
      blockCount: intervals.length,
      densityTarget,
      maxDensity: policy.maxDensity,
      preferBrassReinforcement: Boolean(input.preferBrassReinforcement),
    });

    // Family balance soft check
    const famCounts: Record<string, number> = {};
    for (const id of active) {
      const seed = seeds.find((s) => String(s.assignment.id) === String(id));
      if (!seed) continue;
      const key = familyBalanceKey(seed.instrument.family);
      if (!key) continue;
      famCounts[key] = (famCounts[key] ?? 0) + 1;
    }
    if (
      active.length >= 3 &&
      policy.familyBalance.strings > 0.3 &&
      (famCounts.strings ?? 0) === 0 &&
      seeds.some((s) => s.instrument.family === "strings")
    ) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_TEXTURE_FAMILY_BALANCE_UNSATISFIED,
          "warning",
          "Family balance unsatisfied: no strings in block with string target",
          [`block-${i}`]
        )
      );
      softFailure = true;
    }

    const blockId = asGenerationLocalId(
      `tex-block-${String(i).padStart(3, "0")}-${positionKey(interval.start, input.measureOrder)}`
    );
    blocks.push(
      Object.freeze({
        id: blockId,
        start: interval.start,
        end: interval.end,
        textureType,
        activeAssignments: Object.freeze(active),
        densityTarget,
        familyBalance: policy.familyBalance,
        sourceRefs: Object.freeze([...interval.sourceRefs]),
      })
    );
    previousActive = active;
  }

  // Stabilize churn: if transition churn excessive, try to keep previous set
  // (already preferred in selection). Diagnostics emitted in buildTransitions.
  const diagSink = {
    push(d: ReturnType<typeof generationDiagnostic>) {
      diagnostics.push(d);
      if (d.severity === "error") hardFailure = true;
      if (d.severity === "warning") softFailure = true;
    },
  };
  const transitions = buildTransitions(
    blocks,
    maxChurn,
    input.measureOrder,
    diagSink
  );

  // Proposed section directives (plan-only)
  const proposedSectionDirectives: ProposedSectionDirective[] = [];
  if (input.proposeSectionDirectives) {
    for (const block of blocks) {
      if (block.textureType === "tutti") {
        for (const id of block.activeAssignments) {
          const seed = seeds.find(
            (s) => String(s.assignment.id) === String(id)
          );
          if (!seed) continue;
          proposedSectionDirectives.push(
            Object.freeze({
              id: asGenerationLocalId(
                `tex-dir-tutti-${String(block.id)}-${String(id)}`
              ),
              mode: "tutti" as const,
              assignmentId: id,
              instrumentId: seed.assignment.instrumentId,
              start: block.start,
              end: block.end,
              sourceRefs: Object.freeze([...seed.assignment.sourceRefs]),
            })
          );
        }
      }
      for (const id of block.activeAssignments) {
        const seed = seeds.find((s) => String(s.assignment.id) === String(id));
        if (!seed) continue;
        if (!input.allowDivisi) {
          if (
            seed.instrument.capabilities.supportsDivisi &&
            block.densityTarget >= 4 &&
            seed.role === "harmonicSupport"
          ) {
            // Would have wanted divisi but not permitted — diagnostic only once per assignment
            continue;
          }
          continue;
        }
        if (
          seed.instrument.capabilities.supportsDivisi &&
          block.densityTarget >= 4 &&
          seed.role === "harmonicSupport"
        ) {
          proposedSectionDirectives.push(
            Object.freeze({
              id: asGenerationLocalId(
                `tex-dir-a2-${String(block.id)}-${String(id)}`
              ),
              mode: "a2" as const,
              assignmentId: id,
              instrumentId: seed.assignment.instrumentId,
              start: block.start,
              end: block.end,
              laneIds: Object.freeze(["lane-a", "lane-b"]),
              sourceRefs: Object.freeze([...seed.assignment.sourceRefs]),
            })
          );
        }
      }
    }

    // Divisi unsupported when requested implicitly via flag but capability missing
    if (input.allowDivisi === false) {
      // no proposals for divisi — already gated
    }
    for (const seed of seeds) {
      if (
        input.allowDivisi &&
        !seed.instrument.capabilities.supportsDivisi &&
        proposedSectionDirectives.some(
          (d) =>
            String(d.assignmentId) === String(seed.assignment.id) &&
            (d.mode === "divisi" || d.mode === "a2")
        )
      ) {
        diagnostics.push(
          generationDiagnostic(
            GENERATION_DIAGNOSTIC_CODES.GENERATION_TEXTURE_DIVISI_UNSUPPORTED,
            "error",
            "Divisi/a2 proposed for instrument that does not support divisi",
            [String(seed.assignment.instrumentId)]
          )
        );
        hardFailure = true;
      }
    }
  }

  // When divisi not allowed but caller marks propose + wants a2 — ensure no a2
  if (!input.allowDivisi) {
    const illegal = proposedSectionDirectives.filter(
      (d) => d.mode === "divisi" || d.mode === "a2"
    );
    if (illegal.length > 0) {
      diagnostics.push(
        generationDiagnostic(
          GENERATION_DIAGNOSTIC_CODES.GENERATION_TEXTURE_DIVISI_UNSUPPORTED,
          "error",
          "Divisi/a2 proposals present while allowDivisi is false",
          illegal.map((d) => String(d.id))
        )
      );
      hardFailure = true;
    }
  }

  const plan = freezePlan({
    blocks,
    transitions,
    proposedSectionDirectives: Object.freeze(
      [...proposedSectionDirectives].filter((d) => {
        if (!input.allowDivisi && (d.mode === "divisi" || d.mode === "a2")) {
          return false;
        }
        return true;
      })
    ),
    diagnostics,
    textureProfile: input.textureProfile,
  });

  if (hardFailure) return { status: "rejected", plan };
  if (softFailure) return { status: "repairRequired", plan };
  return { status: "success", plan };
}

export function serializeOrchestrationTexturePlan(
  plan: OrchestrationTexturePlan
): string {
  return JSON.stringify(plan);
}
