/**
 * Phase 4.7 — Condensing data model (eligibility / planning only).
 * Never persists condensed notes. Never mutates canonical source music.
 */

import type {
  InstrumentFamily,
  InstrumentId,
} from "@/types/orchestralScore";
import type { StructuralMeasureRange } from "@/lib/structuralEditing/types";
import {
  asCondensingGroupId,
  type CondensingGroupId,
} from "@/lib/orchestralSemantics/types";

export type { CondensingGroupId, StructuralMeasureRange };
export { asCondensingGroupId };

/** Explicit policies — never aggressive automatic condensing. */
export type CondensingPolicyMode = "disabled" | "conservative" | "manualGroupOnly";

export type CondensingPolicy = {
  mode: CondensingPolicyMode;
  /**
   * When false (default), instruments must be contiguous in score order.
   * Only honored under `conservative` mode.
   */
  allowNonContiguousOrder?: boolean;
};

export type CondensingLabelPolicy =
  | { style: "playerNumbers" }
  | { style: "a2" }
  | { style: "instrumentShortNames" }
  | { style: "custom"; text: string };

/**
 * Catalog group definition — references instruments by identity only.
 * Does not store condensed notes or derived geometry.
 */
export type CondensingGroup = {
  id: CondensingGroupId;
  instrumentIds: InstrumentId[];
  family: InstrumentFamily;
  policy: CondensingPolicy;
  labelPolicy: CondensingLabelPolicy;
};

export type CondensingBlockerCode =
  | "policyDisabled"
  | "manualGroupOnly"
  | "layoutProfileDisabled"
  | "familyMismatch"
  | "transpositionMismatch"
  | "staffTopologyMismatch"
  | "rhythmicIncompatible"
  | "voiceIncompatible"
  | "divisiActive"
  | "soloActive"
  | "cuePresent"
  | "instrumentChangePresent"
  | "dynamicConflict"
  | "articulationConflict"
  | "tieSlurConflict"
  | "textConflict"
  | "percussionMapping"
  | "nonContiguousOrder"
  | "ambiguous"
  | "insufficientMembers"
  | "capabilityUnsupported"
  | "unknownInstrument";

export type CondensingBlocker = {
  code: CondensingBlockerCode;
  message: string;
  entityIds?: readonly string[];
};

export type CondensedLaneKind =
  | "unison"
  | "sharedRhythmInterval"
  | "independentVoices";

/**
 * Derived lane plan — references canonical source note IDs only.
 * Never creates new canonical notes or remaps source staves/voices.
 */
export type CondensedLanePlan = {
  laneId: string;
  kind: CondensedLaneKind;
  sourceInstrumentIds: InstrumentId[];
  sourceNoteIds: readonly string[];
  playerLabel?: string;
};

export type CondensingDerivedLabel = {
  text: string;
  sourceInstrumentIds: readonly InstrumentId[];
};

export type CondensingPlan = {
  groupId: CondensingGroupId;
  range: StructuralMeasureRange;
  sourceInstrumentIds: InstrumentId[];
  derivedLanes: CondensedLanePlan[];
  labels: CondensingDerivedLabel[];
  /** Planning artifact only — Full Score remains uncondensed unless later phases apply. */
  planningOnly: true;
  noCanonicalNoteCreation: true;
};

export type CondensingDecision =
  | {
      status: "eligible";
      plan: CondensingPlan;
    }
  | {
      status: "blocked";
      blockers: CondensingBlocker[];
    };

export function cloneCondensingPolicy(
  policy: CondensingPolicy
): CondensingPolicy {
  return {
    mode: policy.mode,
    allowNonContiguousOrder: policy.allowNonContiguousOrder,
  };
}

export function cloneCondensingLabelPolicy(
  policy: CondensingLabelPolicy
): CondensingLabelPolicy {
  if (policy.style === "custom") {
    return { style: "custom", text: policy.text };
  }
  return { style: policy.style };
}

export function cloneCondensingGroup(group: CondensingGroup): CondensingGroup {
  return {
    id: group.id,
    instrumentIds: [...group.instrumentIds],
    family: group.family,
    policy: cloneCondensingPolicy(group.policy),
    labelPolicy: cloneCondensingLabelPolicy(group.labelPolicy),
  };
}

export function cloneCondensingPlan(plan: CondensingPlan): CondensingPlan {
  return {
    groupId: plan.groupId,
    range: {
      startMeasureId: plan.range.startMeasureId,
      endMeasureId: plan.range.endMeasureId,
    },
    sourceInstrumentIds: [...plan.sourceInstrumentIds],
    derivedLanes: plan.derivedLanes.map((lane) => ({
      laneId: lane.laneId,
      kind: lane.kind,
      sourceInstrumentIds: [...lane.sourceInstrumentIds],
      sourceNoteIds: [...lane.sourceNoteIds],
      playerLabel: lane.playerLabel,
    })),
    labels: plan.labels.map((label) => ({
      text: label.text,
      sourceInstrumentIds: [...label.sourceInstrumentIds],
    })),
    planningOnly: true,
    noCanonicalNoteCreation: true,
  };
}

export function cloneCondensingDecision(
  decision: CondensingDecision
): CondensingDecision {
  if (decision.status === "eligible") {
    return { status: "eligible", plan: cloneCondensingPlan(decision.plan) };
  }
  return {
    status: "blocked",
    blockers: decision.blockers.map((b) => ({
      code: b.code,
      message: b.message,
      entityIds: b.entityIds ? [...b.entityIds] : undefined,
    })),
  };
}
