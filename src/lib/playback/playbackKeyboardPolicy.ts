/**
 * Phase 6.9 — Keyboard routing guards for playback shortcuts.
 */

import { isTypingTarget } from "@/lib/scoreEditorFocus";

function isPlaybackTypingTarget(target: EventTarget | null): boolean {
  if (target == null) return false;
  const HTMLElementCtor =
    typeof globalThis !== "undefined" ? globalThis.HTMLElement : undefined;
  if (HTMLElementCtor && target instanceof HTMLElementCtor) {
    return isTypingTarget(target);
  }
  if (typeof target === "object" && "tagName" in target) {
    const tag = String((target as { tagName: string }).tagName).toUpperCase();
    return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
  }
  return false;
}

export type PlaybackShortcutAction =
  | "togglePlayPause"
  | "stop"
  | "panic"
  | "seekBackward"
  | "seekForward";

export type ShouldRoutePlaybackShortcutInput = {
  readonly action: PlaybackShortcutAction;
  readonly key: string;
  readonly shiftKey: boolean;
  readonly target: EventTarget | null;
  readonly shortcutRemappingDialogOpen?: boolean;
  readonly codeEditorFocused?: boolean;
  readonly modalTextFieldFocused?: boolean;
};

export function isPlaybackShortcutAction(
  value: string
): value is PlaybackShortcutAction {
  return (
    value === "togglePlayPause" ||
    value === "stop" ||
    value === "panic" ||
    value === "seekBackward" ||
    value === "seekForward"
  );
}

export function playbackShortcutFromKeyboardEvent(
  event: Pick<KeyboardEvent, "key" | "shiftKey" | "target">
): PlaybackShortcutAction | null {
  if (event.key === " " && event.shiftKey) return "stop";
  if (event.key === " ") return "togglePlayPause";
  if (event.key === "Home" && event.shiftKey) return "seekBackward";
  if (event.key === "End" && event.shiftKey) return "seekForward";
  return null;
}

export function shouldRoutePlaybackShortcut(
  input: ShouldRoutePlaybackShortcutInput
): boolean {
  if (!isPlaybackShortcutAction(input.action)) return false;
  if (input.shortcutRemappingDialogOpen) return false;
  if (input.codeEditorFocused) return false;
  if (input.modalTextFieldFocused) return false;
  if (isPlaybackTypingTarget(input.target)) return false;

  if (input.action === "togglePlayPause") {
    return input.key === " " && !input.shiftKey;
  }
  if (input.action === "stop") {
    return input.key === " " && input.shiftKey;
  }
  if (input.action === "seekBackward" || input.action === "seekForward") {
    return input.shiftKey && (input.key === "Home" || input.key === "End");
  }
  if (input.action === "panic") {
    return false;
  }
  return false;
}

export function shouldHandlePlaybackShortcut(
  event: KeyboardEvent,
  options?: {
    shortcutRemappingDialogOpen?: boolean;
    codeEditorFocused?: boolean;
    modalTextFieldFocused?: boolean;
    panicShortcutEnabled?: boolean;
  }
): PlaybackShortcutAction | null {
  const action = playbackShortcutFromKeyboardEvent(event);
  if (!action) return null;
  if (
    !shouldRoutePlaybackShortcut({
      action,
      key: event.key,
      shiftKey: event.shiftKey,
      target: event.target,
      shortcutRemappingDialogOpen: options?.shortcutRemappingDialogOpen,
      codeEditorFocused: options?.codeEditorFocused,
      modalTextFieldFocused: options?.modalTextFieldFocused,
    })
  ) {
    return null;
  }
  if (action === "panic" && !options?.panicShortcutEnabled) return null;
  return action;
}
