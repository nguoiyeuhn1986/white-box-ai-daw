/**
 * Phase 3C.6 — Ephemeral Full Score input session store.
 *
 * Separate from score document / EditRevision / engraving cache / VexFlow.
 */

import type { FullScoreCaretState } from "@/lib/fullScoreInteraction/types";
import type { NotationDuration } from "@/types/music";
import type { VoiceId } from "@/types/orchestralScore";
import type { OrchestralScoreDocument } from "@/types/orchestralScore";
import type { FullScoreSelectionAuthority } from "@/lib/fullScoreInteraction/selectionAuthority";
import {
  cancelFullScoreChordPreview,
  createEmptyFullScoreChordPreview,
  accumulateFullScoreChordPreviewPitch,
  type FullScoreChordPreviewState,
} from "./chordPreview";
import {
  canActivateFullScoreInputMode,
  type FullScoreUiInteractionMode,
} from "./inputMode";
import {
  notationDurationToFullScoreBase,
} from "./keyboardPolicy";
import {
  createFullScoreEditSession,
  createInactiveFullScoreEditSession,
  updateFullScoreInputTarget,
} from "./session";
import { deriveFullScoreInputGridFromDuration } from "./inputGrid";
import type {
  FullScoreEditSession,
  FullScoreInputDuration,
  FullScoreInputMode,
  FullScorePitchInput,
} from "./types";
import { resolveFullScoreInputAuthorityTarget } from "./selectionAuthorityTarget";

export type FullScoreInputUiSnapshot = {
  interactionMode: FullScoreUiInteractionMode;
  session: FullScoreEditSession;
  chordPreview: FullScoreChordPreviewState;
  /** Default octave for letter pitch entry. */
  pitchOctave: number;
  diagnosticMessage: string | null;
  revision: number;
};

const listeners = new Set<() => void>();

let snapshot: FullScoreInputUiSnapshot = {
  interactionMode: "navigate",
  session: createInactiveFullScoreEditSession(),
  chordPreview: createEmptyFullScoreChordPreview(),
  pitchOctave: 4,
  diagnosticMessage: null,
  revision: 0,
};

function emit(): void {
  for (const listener of listeners) listener();
}

function replace(next: FullScoreInputUiSnapshot): void {
  snapshot = next;
  emit();
}

export function getFullScoreInputUiSnapshot(): FullScoreInputUiSnapshot {
  return snapshot;
}

export function getFullScoreInputUiServerSnapshot(): FullScoreInputUiSnapshot {
  return {
    interactionMode: "navigate",
    session: createInactiveFullScoreEditSession(),
    chordPreview: createEmptyFullScoreChordPreview(),
    pitchOctave: 4,
    diagnosticMessage: null,
    revision: 0,
  };
}

export function subscribeFullScoreInputUi(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function resetFullScoreInputUiForTests(): void {
  snapshot = {
    interactionMode: "navigate",
    session: createInactiveFullScoreEditSession(),
    chordPreview: createEmptyFullScoreChordPreview(),
    pitchOctave: 4,
    diagnosticMessage: null,
    revision: 0,
  };
  emit();
}

export function syncFullScoreInputSessionFromCaret(
  caret: FullScoreCaretState | null,
  voiceId?: VoiceId
): void {
  if (!caret || !caret.visible) {
    replace({
      ...snapshot,
      session: createInactiveFullScoreEditSession(voiceId),
      interactionMode: "navigate",
      chordPreview: createEmptyFullScoreChordPreview(),
      revision: snapshot.revision + 1,
    });
    return;
  }

  const voice =
    voiceId ??
    (snapshot.session.active ? snapshot.session.voiceId : ("" as VoiceId));

  const nextSession = snapshot.session.active
    ? updateFullScoreInputTarget(snapshot.session, caret)
    : createFullScoreEditSession({
        caret,
        voiceId: voice,
        mode: "note",
        duration: { base: "quarter", dots: 0 },
      });

  replace({
    ...snapshot,
    session: nextSession,
    revision: snapshot.revision + 1,
  });
}

export function enterFullScoreInputMode(input: {
  caret: FullScoreCaretState | null;
  voiceId: VoiceId;
  mode?: FullScoreInputMode;
}): boolean {
  if (!input.caret?.visible) return false;
  const session = createFullScoreEditSession({
    caret: input.caret,
    voiceId: input.voiceId,
    mode: input.mode ?? "note",
    duration: snapshot.session.active
      ? snapshot.session.duration
      : { base: "quarter", dots: 0 },
    grid: snapshot.session.active ? snapshot.session.grid : undefined,
  });
  if (
    !canActivateFullScoreInputMode({ caret: input.caret, session })
  ) {
    return false;
  }
  replace({
    ...snapshot,
    interactionMode: "input",
    session,
    diagnosticMessage: null,
    chordPreview: createEmptyFullScoreChordPreview(),
    revision: snapshot.revision + 1,
  });
  return true;
}

/** Activate input only from the current ID-based Full Score authority. */
export function enterFullScoreInputModeFromAuthority(input: {
  authority: FullScoreSelectionAuthority;
  caret: FullScoreCaretState | null;
  document: OrchestralScoreDocument | null;
}): boolean {
  const target = resolveFullScoreInputAuthorityTarget(input);
  if (!target) {
    setFullScoreInputDiagnostic("Full Score input target identity is unavailable");
    return false;
  }
  return enterFullScoreInputMode({
    caret: target.caret,
    voiceId: target.voiceId,
    mode: "note",
  });
}

/**
 * Exit limited input mode. Cancels chord preview. Does not clear caret/selection.
 */
export function exitFullScoreInputMode(): void {
  if (
    snapshot.interactionMode === "navigate" &&
    snapshot.chordPreview.pitches.length === 0
  ) {
    return;
  }
  replace({
    ...snapshot,
    interactionMode: "navigate",
    chordPreview: cancelFullScoreChordPreview(snapshot.chordPreview),
    diagnosticMessage: null,
    revision: snapshot.revision + 1,
  });
}

export function setFullScoreInputEntryMode(mode: FullScoreInputMode): void {
  if (!snapshot.session.active) return;
  replace({
    ...snapshot,
    session: Object.freeze({
      ...snapshot.session,
      mode,
      revision: snapshot.session.revision + 1,
    }),
    chordPreview:
      mode === "chord"
        ? snapshot.chordPreview
        : cancelFullScoreChordPreview(snapshot.chordPreview),
    revision: snapshot.revision + 1,
  });
}

export function setFullScoreInputDuration(duration: FullScoreInputDuration): void {
  if (!snapshot.session.active) return;
  const grid =
    deriveFullScoreInputGridFromDuration(duration, snapshot.session.grid.snapMode) ??
    snapshot.session.grid;
  replace({
    ...snapshot,
    session: Object.freeze({
      ...snapshot.session,
      duration: Object.freeze({ ...duration }),
      grid,
      revision: snapshot.session.revision + 1,
    }),
    revision: snapshot.revision + 1,
  });
}

export function setFullScoreInputDurationFromNotation(
  notation: NotationDuration
): void {
  const base = notationDurationToFullScoreBase(notation);
  if (!base) return;
  setFullScoreInputDuration({ base, dots: 0 });
}

export function accumulateFullScoreChordPitch(pitch: FullScorePitchInput): void {
  replace({
    ...snapshot,
    chordPreview: accumulateFullScoreChordPreviewPitch(
      snapshot.chordPreview,
      pitch
    ),
    revision: snapshot.revision + 1,
  });
}

export function cancelFullScoreChordPreviewAction(): void {
  replace({
    ...snapshot,
    chordPreview: cancelFullScoreChordPreview(snapshot.chordPreview),
    revision: snapshot.revision + 1,
  });
}

export function setFullScoreInputDiagnostic(message: string | null): void {
  replace({
    ...snapshot,
    diagnosticMessage: message,
    revision: snapshot.revision + 1,
  });
}

export function setFullScoreInputPitchOctave(octave: number): void {
  if (!Number.isInteger(octave) || octave < 0 || octave > 9) return;
  replace({
    ...snapshot,
    pitchOctave: octave,
    revision: snapshot.revision + 1,
  });
}

export function replaceFullScoreInputSession(session: FullScoreEditSession): void {
  replace({
    ...snapshot,
    session,
    revision: snapshot.revision + 1,
  });
}
