/**
 * Phase 6.2 — Transport state machine (pure transitions).
 */

import type { MeasureId } from "@/types/orchestralScore";
import type { GlobalRationalPosition } from "@/lib/structuralEditing/timelineTypes";
import type { TimelineDurationTopology } from "@/lib/structuralEditing/timelineTypes";
import { normalizeRational } from "@/lib/orchestralScore/position/rational";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";
import type { MonotonicPlaybackClock } from "./clock";
import type { PlaybackTempoMap } from "./tempoMapTypes";
import type {
  PlaybackLoopRange,
  PlaybackTransportState,
  ResolvedPlaybackRange,
} from "./types";
import {
  clampPositionToPlaybackRange,
  offsetFromGlobalPosition,
  scorePositionToSeconds,
  secondsToScorePosition,
} from "./timeConversion";

export type TransportStableStatus = "stopped" | "playing" | "paused";

export type TransportAction =
  | { type: "PLAY" }
  | { type: "PAUSE" }
  | { type: "STOP" }
  | { type: "SEEK"; position: GlobalRationalPosition }
  | { type: "SET_LOOP"; loop?: PlaybackLoopRange }
  | { type: "SET_PLAYBACK_RATE"; rate: number }
  | { type: "TICK" }
  | { type: "RESET_ERROR" }
  | { type: "SIGNAL_ERROR"; message: string };

export type TransportSession = {
  transport: PlaybackTransportState;
  /** Monotonic clock seconds when the anchor was captured. */
  anchorClockSeconds: number;
  /** Score-time seconds at anchor position. */
  anchorScoreSeconds: number;
  /** Status to restore after seek completes. */
  resumeStatus: TransportStableStatus;
};

export function createTransportSession(input?: {
  position?: GlobalRationalPosition;
  measureId?: MeasureId;
}): TransportSession {
  const position: GlobalRationalPosition = input?.position ?? {
    measureId: input?.measureId ?? ("" as MeasureId),
    position: normalizeRational({ numerator: 0, denominator: 1 }),
  };
  return Object.freeze({
    transport: Object.freeze({
      status: "stopped" as const,
      position: Object.freeze({
        measureId: position.measureId,
        position: normalizeRational(position.position),
      }),
      playbackRate: 1,
      scoreSeconds: 0,
    }),
    anchorClockSeconds: 0,
    anchorScoreSeconds: 0,
    resumeStatus: "stopped" as const,
  });
}

function cloneTransport(
  transport: PlaybackTransportState,
  patch: Partial<PlaybackTransportState>
): PlaybackTransportState {
  return Object.freeze({
    ...transport,
    ...patch,
    position: Object.freeze({
      measureId: (patch.position ?? transport.position).measureId,
      position: normalizeRational(
        (patch.position ?? transport.position).position
      ),
    }),
  });
}

function isActiveStatus(status: PlaybackTransportState["status"]): boolean {
  return (
    status === "starting" ||
    status === "playing" ||
    status === "paused" ||
    status === "seeking" ||
    status === "stopping"
  );
}

export function applyTransportAction(
  session: TransportSession,
  action: TransportAction,
  context: {
    clock: MonotonicPlaybackClock;
    tempoMap: PlaybackTempoMap;
    topology: TimelineDurationTopology;
    range?: ResolvedPlaybackRange;
    measureOrder?: readonly MeasureId[];
  }
): {
  session: TransportSession;
  diagnostics: readonly PlaybackDiagnostic[];
} {
  const diagnostics: PlaybackDiagnostic[] = [];
  let next = session;
  const { transport } = session;
  const measureOrder = context.measureOrder ?? [];

  const syncScoreSeconds = (position: GlobalRationalPosition): number => {
    const offset = offsetFromGlobalPosition(position, context.topology);
    if (!offset) return 0;
    return scorePositionToSeconds(context.tempoMap, offset);
  };

  switch (action.type) {
    case "PLAY": {
      if (transport.status === "playing" || transport.status === "starting") {
        return { session, diagnostics };
      }
      if (transport.status === "error") {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TRANSPORT_INVALID_TRANSITION,
            "error",
            "Cannot play from error state — reset first",
            []
          )
        );
        return { session, diagnostics };
      }
      const now = context.clock.nowSeconds();
      const scoreSeconds =
        transport.scoreSeconds ?? syncScoreSeconds(transport.position);
      next = Object.freeze({
        ...session,
        transport: cloneTransport(transport, {
          status: "starting",
          scoreSeconds,
        }),
        anchorClockSeconds: now,
        anchorScoreSeconds: scoreSeconds,
        resumeStatus: "playing",
      });
      break;
    }

    case "PAUSE": {
      if (transport.status !== "playing") {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TRANSPORT_INVALID_TRANSITION,
            "warning",
            `Pause invalid from status "${transport.status}"`,
            []
          )
        );
        return { session, diagnostics };
      }
      const ticked = tickTransportPosition(session, context);
      next = Object.freeze({
        ...ticked.session,
        transport: cloneTransport(ticked.session.transport, {
          status: "paused",
        }),
        resumeStatus: "paused",
      });
      break;
    }

    case "STOP": {
      if (transport.status === "stopped") {
        return { session, diagnostics };
      }
      const startPosition = context.range?.start ?? transport.position;
      next = Object.freeze({
        transport: cloneTransport(transport, {
          status: "stopping",
          position: startPosition,
          scoreSeconds: context.range
            ? scorePositionToSeconds(
                context.tempoMap,
                context.range.startOffset
              )
            : 0,
          errorMessage: undefined,
        }),
        anchorClockSeconds: context.clock.nowSeconds(),
        anchorScoreSeconds: context.range
          ? scorePositionToSeconds(context.tempoMap, context.range.startOffset)
          : 0,
        resumeStatus: "stopped",
      });
      break;
    }

    case "SEEK": {
      if (
        transport.status !== "playing" &&
        transport.status !== "paused" &&
        transport.status !== "stopped"
      ) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TRANSPORT_INVALID_TRANSITION,
            "warning",
            `Seek invalid from status "${transport.status}"`,
            []
          )
        );
        return { session, diagnostics };
      }

      let target = action.position;
      if (context.range && measureOrder.length > 0) {
        target = clampPositionToPlaybackRange(
          target,
          context.range,
          context.topology,
          measureOrder
        );
      }

      const scoreSeconds = syncScoreSeconds(target);
      const resumeStatus: TransportStableStatus =
        transport.status === "playing" ? "playing" : transport.status === "paused" ? "paused" : "stopped";

      next = Object.freeze({
        ...session,
        transport: cloneTransport(transport, {
          status: "seeking",
          position: target,
          scoreSeconds,
        }),
        anchorClockSeconds: context.clock.nowSeconds(),
        anchorScoreSeconds: scoreSeconds,
        resumeStatus,
      });
      break;
    }

    case "SET_LOOP": {
      next = Object.freeze({
        ...session,
        transport: cloneTransport(transport, { loop: action.loop }),
      });
      break;
    }

    case "SET_PLAYBACK_RATE": {
      const ticked = tickTransportPosition(session, context);
      const rate = action.rate > 0 ? action.rate : 1;
      next = Object.freeze({
        ...ticked.session,
        transport: cloneTransport(ticked.session.transport, {
          playbackRate: rate,
        }),
        anchorClockSeconds: context.clock.nowSeconds(),
        anchorScoreSeconds:
          ticked.session.transport.scoreSeconds ??
          ticked.session.anchorScoreSeconds,
      });
      break;
    }

    case "TICK": {
      return tickTransportPosition(session, context);
    }

    case "RESET_ERROR": {
      if (transport.status !== "error") {
        return { session, diagnostics };
      }
      next = Object.freeze({
        ...createTransportSession({ position: transport.position }),
      });
      break;
    }

    case "SIGNAL_ERROR": {
      if (!isActiveStatus(transport.status) && transport.status !== "stopped") {
        return { session, diagnostics };
      }
      next = Object.freeze({
        ...session,
        transport: cloneTransport(transport, {
          status: "error",
          errorMessage: action.message,
        }),
      });
      break;
    }

    default:
      return { session, diagnostics };
  }

  if (action.type === "PLAY" || action.type === "STOP" || action.type === "SEEK") {
    const tickResult = tickTransportPosition(next, context);
    next = tickResult.session;
    diagnostics.push(...tickResult.diagnostics);
  }

  return { session: next, diagnostics };
}

function applyLoop(
  scoreSeconds: number,
  loop: PlaybackLoopRange | undefined,
  tempoMap: PlaybackTempoMap,
  topology: TimelineDurationTopology
): { scoreSeconds: number; position: GlobalRationalPosition | null } {
  if (!loop) {
    return {
      scoreSeconds,
      position: secondsToScorePosition(tempoMap, scoreSeconds, topology),
    };
  }

  const startOff = offsetFromGlobalPosition(loop.start, topology);
  const endOff = offsetFromGlobalPosition(loop.end, topology);
  if (!startOff || !endOff) {
    return {
      scoreSeconds,
      position: secondsToScorePosition(tempoMap, scoreSeconds, topology),
    };
  }

  const startSec = scorePositionToSeconds(tempoMap, startOff);
  const endSec = scorePositionToSeconds(tempoMap, endOff);
  if (endSec <= startSec) {
    return {
      scoreSeconds,
      position: secondsToScorePosition(tempoMap, scoreSeconds, topology),
    };
  }

  const span = endSec - startSec;
  let wrapped = scoreSeconds;
  if (wrapped >= endSec) {
    wrapped = startSec + ((wrapped - startSec) % span);
  }
  if (wrapped < startSec) {
    wrapped = startSec;
  }

  return {
    scoreSeconds: wrapped,
    position: secondsToScorePosition(tempoMap, wrapped, topology),
  };
}

export function tickTransportPosition(
  session: TransportSession,
  context: {
    clock: MonotonicPlaybackClock;
    tempoMap: PlaybackTempoMap;
    topology: TimelineDurationTopology;
    range?: ResolvedPlaybackRange;
    measureOrder?: readonly MeasureId[];
  }
): {
  session: TransportSession;
  diagnostics: readonly PlaybackDiagnostic[];
} {
  const diagnostics: PlaybackDiagnostic[] = [];
  const { transport } = session;

  if (transport.status === "starting") {
    return {
      session: Object.freeze({
        ...session,
        transport: cloneTransport(transport, { status: "playing" }),
        resumeStatus: "playing",
      }),
      diagnostics,
    };
  }

  if (transport.status === "stopping") {
    const startPosition = context.range?.start ?? transport.position;
    return {
      session: Object.freeze({
        ...createTransportSession({ position: startPosition }),
      }),
      diagnostics,
    };
  }

  if (transport.status === "seeking") {
    return {
      session: Object.freeze({
        ...session,
        transport: cloneTransport(transport, {
          status: session.resumeStatus === "playing" ? "playing" : session.resumeStatus,
        }),
      }),
      diagnostics,
    };
  }

  if (transport.status !== "playing") {
    return { session, diagnostics };
  }

  const now = context.clock.nowSeconds();
  const elapsed = (now - session.anchorClockSeconds) * transport.playbackRate;
  let scoreSeconds = session.anchorScoreSeconds + elapsed;

  const looped = applyLoop(
    scoreSeconds,
    transport.loop,
    context.tempoMap,
    context.topology
  );
  scoreSeconds = looped.scoreSeconds;
  let position =
    looped.position ??
    secondsToScorePosition(context.tempoMap, scoreSeconds, context.topology);

  if (!position) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TIMELINE_INVALID,
        "error",
        "Could not resolve transport position from clock",
        []
      )
    );
    return { session, diagnostics };
  }

  if (context.range && context.measureOrder?.length) {
    position = clampPositionToPlaybackRange(
      position,
      context.range,
      context.topology,
      context.measureOrder
    );
    const off = offsetFromGlobalPosition(position, context.topology);
    if (off) {
      scoreSeconds = scorePositionToSeconds(context.tempoMap, off);
    }
  }

  if (
    context.range &&
    scoreSeconds >= scorePositionToSeconds(context.tempoMap, context.range.endOffset)
  ) {
    return {
      session: Object.freeze({
        ...session,
        transport: cloneTransport(transport, {
          status: "stopped",
          position: context.range.end,
          scoreSeconds: scorePositionToSeconds(
            context.tempoMap,
            context.range.endOffset
          ),
        }),
        resumeStatus: "stopped",
      }),
      diagnostics,
    };
  }

  return {
    session: Object.freeze({
      ...session,
      transport: cloneTransport(transport, {
        position,
        scoreSeconds,
      }),
    }),
    diagnostics,
  };
}

export type PlaybackPlayheadSnapshot = {
  position: GlobalRationalPosition;
  scoreSeconds: number;
  viewMode: "page" | "continuous";
};

export function resolvePlayheadSnapshot(
  session: TransportSession,
  viewMode: "page" | "continuous"
): PlaybackPlayheadSnapshot {
  return Object.freeze({
    position: Object.freeze({
      measureId: session.transport.position.measureId,
      position: normalizeRational(session.transport.position.position),
    }),
    scoreSeconds: session.transport.scoreSeconds ?? 0,
    viewMode,
  });
}
