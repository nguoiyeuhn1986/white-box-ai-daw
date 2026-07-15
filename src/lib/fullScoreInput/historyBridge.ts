/**
 * Phase 3C.7 — Ephemeral bridge: applied Full Score insert → undo/redo effects.
 *
 * Stores ChangeSet + mapping + revision deltas outside NotationHistorySnapshot.
 * Never treats selection/caret as canonical score history.
 */

import type { EditChangeSet } from "@/lib/editing/commandBus/types";
import {
  deriveEditInvalidationPlan,
  type EditInvalidationPlan,
  type EditSystemMapping,
} from "@/lib/editing/commandBus/invalidationPlan";
import {
  getCurrentPartPilotEditRevision,
  setCurrentPartPilotEditRevision,
} from "@/lib/editing/commandBus/currentPartPilotDiagnostics";
import { getSharedOrchestralSystemRenderCache } from "@/lib/engraving/sharedSystemRenderCache";
import {
  createSystemCacheEditSideEffectAdapter,
  reconcileFullScoreUiAfterHistoryRestore,
} from "./historySync";
import {
  applyFullScoreInputPostResultAction,
  getFullScoreInteractionSnapshot,
} from "@/lib/fullScoreInteraction/fullScoreInteractionStore";
import {
  getFullScoreInputUiSnapshot,
  replaceFullScoreInputSession,
} from "./inputSessionStore";
import type { Tracks } from "@/types/music";

export type FullScoreInputHistoryBridgeEntry = {
  changeSet: EditChangeSet;
  systemMapping: EditSystemMapping;
  beforeRevision: number;
  afterRevision: number;
  noteIds: readonly string[];
};

let past: FullScoreInputHistoryBridgeEntry[] = [];
let future: FullScoreInputHistoryBridgeEntry[] = [];

export function resetFullScoreInputHistoryBridgeForTests(): void {
  past = [];
  future = [];
}

export function recordFullScoreInputHistoryApplied(
  entry: FullScoreInputHistoryBridgeEntry
): void {
  past.push(Object.freeze({ ...entry, noteIds: Object.freeze([...entry.noteIds]) }));
  future = [];
}

export function getFullScoreInputHistoryBridgePastLength(): number {
  return past.length;
}

export function getFullScoreInputHistoryBridgeFutureLength(): number {
  return future.length;
}

function applyInvalidationForEntry(entry: FullScoreInputHistoryBridgeEntry): EditInvalidationPlan {
  const plan = deriveEditInvalidationPlan({
    changeSet: entry.changeSet,
    systemMapping: entry.systemMapping,
  });
  const adapter = createSystemCacheEditSideEffectAdapter(
    getSharedOrchestralSystemRenderCache()
  );
  adapter.applyInvalidation(plan);
  return plan;
}

function collectLiveNoteIds(tracks: Tracks): string[] {
  return [
    ...tracks.strings,
    ...tracks.woodwinds,
    ...tracks.brass,
    ...tracks.percussion,
  ].map((n) => n.id);
}

function reconcileUiAfterTracks(tracks: Tracks): void {
  const interaction = getFullScoreInteractionSnapshot();
  const inputUi = getFullScoreInputUiSnapshot();
  const reconciled = reconcileFullScoreUiAfterHistoryRestore({
    selection: interaction.selection,
    caret: interaction.caret,
    session: inputUi.session,
    liveNoteIds: collectLiveNoteIds(tracks),
    universe: null,
    caretUniverse: interaction.rangeUniverse,
  });
  applyFullScoreInputPostResultAction({
    selection: reconciled.selection,
    caret: reconciled.caret,
  });
  replaceFullScoreInputSession(reconciled.session);
}

/**
 * Call after store undoNotation restores tracks/routing.
 * Invalidates equivalent systems and syncs EditRevision + UI when the undo
 * removed a recorded Full Score insert (note IDs absent).
 */
export function notifyFullScoreInputHistoryUndo(tracks: Tracks): {
  invalidated: boolean;
  plan: EditInvalidationPlan | null;
} {
  const entry = past[past.length - 1];
  if (!entry) {
    reconcileUiAfterTracks(tracks);
    return { invalidated: false, plan: null };
  }
  const live = new Set(collectLiveNoteIds(tracks));
  const removed = entry.noteIds.every((id) => !live.has(id));
  if (!removed) {
    reconcileUiAfterTracks(tracks);
    return { invalidated: false, plan: null };
  }
  past.pop();
  future.unshift(entry);
  setCurrentPartPilotEditRevision(entry.beforeRevision);
  const plan = applyInvalidationForEntry(entry);
  reconcileUiAfterTracks(tracks);
  return { invalidated: true, plan };
}

/**
 * Call after store redoNotation restores tracks/routing.
 * Consumes bridge future only when recorded note IDs are present again.
 */
export function notifyFullScoreInputHistoryRedo(tracks: Tracks): {
  invalidated: boolean;
  plan: EditInvalidationPlan | null;
} {
  const entry = future[0];
  if (!entry) {
    reconcileUiAfterTracks(tracks);
    return { invalidated: false, plan: null };
  }
  const live = new Set(collectLiveNoteIds(tracks));
  const restored = entry.noteIds.every((id) => live.has(id));
  if (!restored) {
    reconcileUiAfterTracks(tracks);
    return { invalidated: false, plan: null };
  }
  future.shift();
  past.push(entry);
  setCurrentPartPilotEditRevision(entry.afterRevision);
  const plan = applyInvalidationForEntry(entry);
  reconcileUiAfterTracks(tracks);
  return { invalidated: true, plan };
}

export function peekFullScoreInputHistoryBridgeRevision(): number {
  return getCurrentPartPilotEditRevision();
}
