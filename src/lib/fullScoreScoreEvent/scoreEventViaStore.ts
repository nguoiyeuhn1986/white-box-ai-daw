/**
 * Phase 3I.9 — Thin ViaStore aliases for Full Score score-event UI.
 * All paths go through commit*ToStore → command bus (no direct mutation).
 */

import type {
  AddClefChangePayloadV1,
  AddNavigationMarkPayloadV1,
  AddRehearsalMarkPayloadV1,
  AddScoreAnnotationPayloadV1,
  SetBarNumberPolicyPayloadV1,
  SetKeySignaturePayloadV1,
  SetStaffMeterContextsPayloadV1,
  SetTempoMarkPayloadV1,
  SetTimeSignaturePayloadV1,
} from "@/lib/scoreEventEditing";
import {
  commitAddClefChangeToStore,
  commitAddNavigationMarkToStore,
  commitAddRehearsalMarkToStore,
  commitAddScoreAnnotationToStore,
  commitSetBarNumberPolicyToStore,
  commitSetKeySignatureToStore,
  commitSetStaffMeterContextsToStore,
  commitSetTempoMarkToStore,
  commitSetTimeSignatureToStore,
  type CommitFullScoreScoreEventResult,
  type ScoreEventStoreHooks,
} from "./applyFullScoreScoreEventToStore";

export function setFullScoreTimeSignatureViaStore(
  hooks: ScoreEventStoreHooks,
  payload: SetTimeSignaturePayloadV1
): CommitFullScoreScoreEventResult {
  return commitSetTimeSignatureToStore({ hooks, payload });
}

export function setFullScoreKeySignatureViaStore(
  hooks: ScoreEventStoreHooks,
  payload: SetKeySignaturePayloadV1
): CommitFullScoreScoreEventResult {
  return commitSetKeySignatureToStore({ hooks, payload });
}

export function setFullScoreTempoMarkViaStore(
  hooks: ScoreEventStoreHooks,
  payload: SetTempoMarkPayloadV1
): CommitFullScoreScoreEventResult {
  return commitSetTempoMarkToStore({ hooks, payload });
}

export function addFullScoreClefChangeViaStore(
  hooks: ScoreEventStoreHooks,
  payload: AddClefChangePayloadV1
): CommitFullScoreScoreEventResult {
  return commitAddClefChangeToStore({ hooks, payload });
}

export function addFullScoreRehearsalMarkViaStore(
  hooks: ScoreEventStoreHooks,
  payload: AddRehearsalMarkPayloadV1
): CommitFullScoreScoreEventResult {
  return commitAddRehearsalMarkToStore({ hooks, payload });
}

export function setFullScoreBarNumberPolicyViaStore(
  hooks: ScoreEventStoreHooks,
  payload: SetBarNumberPolicyPayloadV1
): CommitFullScoreScoreEventResult {
  return commitSetBarNumberPolicyToStore({ hooks, payload });
}

export function addFullScoreNavigationMarkViaStore(
  hooks: ScoreEventStoreHooks,
  payload: AddNavigationMarkPayloadV1
): CommitFullScoreScoreEventResult {
  return commitAddNavigationMarkToStore({ hooks, payload });
}

export function addFullScoreScoreAnnotationViaStore(
  hooks: ScoreEventStoreHooks,
  payload: AddScoreAnnotationPayloadV1
): CommitFullScoreScoreEventResult {
  return commitAddScoreAnnotationToStore({ hooks, payload });
}

export function setFullScoreStaffMeterContextsViaStore(
  hooks: ScoreEventStoreHooks,
  payload: SetStaffMeterContextsPayloadV1
): CommitFullScoreScoreEventResult {
  return commitSetStaffMeterContextsToStore({ hooks, payload });
}
