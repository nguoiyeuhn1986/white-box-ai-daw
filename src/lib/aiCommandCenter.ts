import { notifyGenerateComplete } from "@/lib/notifyGenerateComplete";
import {
  applyCommandVariation,
  buildCommandCompare,
  generateCommandVariations,
  undoCommandApply,
} from "@/lib/aiCommandCenterEngine";
import {
  clearAiCommandVariations,
  closeAiCommandCenter,
  getAiCommandCenterSnapshot,
  markAiCommandApplied,
  openAiCommandCenter,
  selectAiCommandVariation,
  setAiCommandCenterError,
  setAiCommandCenterPhase,
  setAiCommandCompare,
  setAiCommandVariations,
} from "@/lib/aiCommandCenterStore";
import { useMusicStore } from "@/store/useMusicStore";
import {
  AI_COMMAND_BY_ID,
  resolveAiCommandId,
  type AiCommandId,
} from "@/types/aiCommandCenter";

const DEFAULT_VARIATION_COUNT = 3;

export async function runAiCommand(commandId: string): Promise<void> {
  const resolved = resolveAiCommandId(commandId);
  if (!resolved) return;
  openAiCommandCenter(resolved);
  await previewAiCommand(resolved, 1);
}

export async function previewAiCommand(
  commandId: AiCommandId,
  count = 1
): Promise<void> {
  if (useMusicStore.getState().isGenerating) return;
  setAiCommandCenterPhase("generating");
  setAiCommandCenterError(null);
  try {
    const variations = await generateCommandVariations(commandId, count);
    setAiCommandVariations(commandId, variations);
    if (variations[0]) selectAiCommandVariation(variations[0].id);
  } catch (err) {
    setAiCommandCenterError(
      err instanceof Error ? err.message : "Generation failed"
    );
  }
}

export async function generateMultipleVariations(
  commandId: AiCommandId,
  count = DEFAULT_VARIATION_COUNT
): Promise<void> {
  await previewAiCommand(commandId, count);
}

export function compareAiCommandVariation(
  commandId: AiCommandId,
  variationId: string
): void {
  const command = AI_COMMAND_BY_ID[commandId];
  const snap = getAiCommandCenterSnapshot();
  const variation = snap.variations.find((v) => v.id === variationId);
  if (!variation) return;
  setAiCommandCompare(buildCommandCompare(variation, command));
}

export function applyAiCommandVariation(variationId: string): void {
  const snap = getAiCommandCenterSnapshot();
  const variation = snap.variations.find((v) => v.id === variationId);
  if (!variation) return;
  applyCommandVariation(variation);
  markAiCommandApplied();
  notifyGenerateComplete();
}

export function acceptAiCommandVariation(variationId: string): void {
  applyAiCommandVariation(variationId);
  closeAiCommandCenter();
}

export function rejectAiCommandVariation(): void {
  clearAiCommandVariations();
  setAiCommandCompare(null);
}

export function undoAiCommand(): void {
  undoCommandApply();
  clearAiCommandVariations();
}

export { openAiCommandCenter, closeAiCommandCenter };
