"use client";

/**
 * Phase 3F.9 — Compact structural measure action buttons (menu / Inspector).
 */

import {
  listFullScoreStructuralCommands,
  resolveFullScoreStructuralCommands,
  type FullScoreStructuralCommandAvailability,
  type StructuralUiActionId,
} from "@/lib/fullScoreStructural";
import { useMusicStore } from "@/store/useMusicStore";

export function runFullScoreStructuralUiAction(
  id: StructuralUiActionId,
  availability: FullScoreStructuralCommandAvailability
): void {
  const store = useMusicStore.getState();
  switch (id) {
    case "insertBefore":
      store.insertFullScoreMeasureBefore();
      break;
    case "insertAfter":
      store.insertFullScoreMeasureAfter();
      break;
    case "deleteMeasure":
      store.deleteFullScoreMeasure({
        confirmDestructive: Boolean(
          availability.deleteMeasure.requiresDestructiveConfirmation
        ),
        contentPolicy: availability.deleteMeasure.requiresDestructiveConfirmation
          ? "deleteContents"
          : "requireEmpty",
      });
      break;
    case "duplicateMeasure":
      store.duplicateFullScoreMeasure();
      break;
    case "splitAtCaret":
      store.splitFullScoreMeasureAtCaret();
      break;
    case "joinWithNext":
      store.joinFullScoreMeasureWithNext();
      break;
    case "insertRange":
      store.insertFullScoreMeasureRange({ count: 2 });
      break;
    case "deleteRange":
      store.deleteFullScoreMeasureRange({
        confirmDestructive: Boolean(
          availability.deleteRange.requiresDestructiveConfirmation
        ),
        contentPolicy: availability.deleteRange.requiresDestructiveConfirmation
          ? "deleteContents"
          : "requireEmpty",
      });
      break;
  }
}

export function FullScoreStructuralMenuSection(props: {
  availability: FullScoreStructuralCommandAvailability;
  onAfterAction?: () => void;
  compact?: boolean;
}): React.ReactNode {
  const { availability, onAfterAction, compact } = props;
  if (!availability.anyEnabled && !availability.activeMeasureId) {
    return null;
  }

  return (
    <>
      <div
        className={
          compact
            ? "mb-1 text-[9px] font-bold uppercase tracking-widest text-[#555]"
            : "px-3 py-1 text-[9px] font-semibold uppercase tracking-wide text-[#666]"
        }
        data-full-score-structural-menu="true"
        data-score-structural-command-palette="true"
      >
        Structure
      </div>
      {listFullScoreStructuralCommands().map((command) => {
        const state =
          command.id === "insertBefore"
            ? availability.insertBefore
            : command.id === "insertAfter"
              ? availability.insertAfter
              : command.id === "duplicateMeasure"
                ? availability.insertAfter
              : command.id === "deleteMeasure"
                ? availability.deleteMeasure
                : command.id === "splitAtCaret"
                  ? availability.splitAtCaret
                  : command.id === "joinWithNext"
                    ? availability.joinWithNext
                    : command.id === "insertRange"
                      ? availability.insertRange
                      : availability.deleteRange;
        return (
          <button
            key={command.id}
            type="button"
            role="menuitem"
            disabled={!state.enabled}
            title={state.enabled ? state.tooltip : state.disabledReason}
            data-command-name={`structural-${command.id}`}
            data-command-type={command.commandType}
            data-command-policy={state.enabled ? "enabled" : "disabled"}
            className={
              compact
                ? "mb-1 flex w-full items-center justify-between rounded border border-[#333] bg-[#151515] px-2 py-1 text-left text-[10px] text-[#ddd] hover:bg-[#1f1f1f] disabled:cursor-not-allowed disabled:opacity-40"
                : "flex w-full items-center justify-between px-3 py-1.5 text-left text-[11px] text-[#ddd] hover:bg-[#2a2a2a] disabled:cursor-not-allowed disabled:opacity-40"
            }
            onClick={() => {
              if (!state.enabled) return;
              runFullScoreStructuralUiAction(command.id, availability);
              onAfterAction?.();
            }}
          >
            <span>{command.label}</span>
            {command.shortcutHint ? (
              <span className="text-[9px] text-[#666]">{command.shortcutHint}</span>
            ) : null}
          </button>
        );
      })}
    </>
  );
}

export { resolveFullScoreStructuralCommands };
