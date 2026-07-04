import type {
  AiCommandCompareSnapshot,
  AiCommandId,
  AiCommandVariation,
} from "@/types/aiCommandCenter";

export type AiCommandCenterPhase =
  | "idle"
  | "generating"
  | "ready"
  | "previewing"
  | "applied";

export interface AiCommandCenterSnapshot {
  open: boolean;
  activeCommandId: AiCommandId | null;
  variations: AiCommandVariation[];
  selectedVariationId: string | null;
  compareSnapshot: AiCommandCompareSnapshot | null;
  phase: AiCommandCenterPhase;
  error: string | null;
  hasUndoBaseline: boolean;
}

const SERVER_SNAPSHOT: AiCommandCenterSnapshot = {
  open: false,
  activeCommandId: null,
  variations: [],
  selectedVariationId: null,
  compareSnapshot: null,
  phase: "idle",
  error: null,
  hasUndoBaseline: false,
};

let snapshot: AiCommandCenterSnapshot = { ...SERVER_SNAPSHOT };

const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((l) => l());
}

function rebuild(partial: Partial<AiCommandCenterSnapshot>) {
  snapshot = { ...snapshot, ...partial };
  emit();
}

export function subscribeAiCommandCenter(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getAiCommandCenterSnapshot(): AiCommandCenterSnapshot {
  return snapshot;
}

export function getAiCommandCenterServerSnapshot(): AiCommandCenterSnapshot {
  return SERVER_SNAPSHOT;
}

export function openAiCommandCenter(commandId?: AiCommandId): void {
  rebuild({
    open: true,
    activeCommandId: commandId ?? snapshot.activeCommandId,
    error: null,
  });
}

export function closeAiCommandCenter(): void {
  rebuild({
    open: false,
    phase: "idle",
    compareSnapshot: null,
  });
}

export function setAiCommandCenterPhase(phase: AiCommandCenterPhase): void {
  rebuild({ phase });
}

export function setAiCommandCenterError(error: string | null): void {
  rebuild({ error, phase: error ? "idle" : snapshot.phase });
}

export function setAiCommandVariations(
  commandId: AiCommandId,
  variations: AiCommandVariation[]
): void {
  rebuild({
    activeCommandId: commandId,
    variations,
    selectedVariationId: variations[0]?.id ?? null,
    phase: variations.length > 0 ? "ready" : "idle",
    compareSnapshot: null,
    error: null,
  });
}

export function selectAiCommandVariation(variationId: string): void {
  rebuild({
    selectedVariationId: variationId,
    phase: "previewing",
  });
}

export function setAiCommandCompare(compare: AiCommandCompareSnapshot | null): void {
  rebuild({ compareSnapshot: compare });
}

export function markAiCommandApplied(): void {
  rebuild({
    phase: "applied",
    hasUndoBaseline: true,
    compareSnapshot: null,
  });
}

export function clearAiCommandVariations(): void {
  rebuild({
    variations: [],
    selectedVariationId: null,
    compareSnapshot: null,
    phase: "idle",
  });
}

export function resetAiCommandCenterForTests(): void {
  snapshot = { ...SERVER_SNAPSHOT };
  emit();
}
