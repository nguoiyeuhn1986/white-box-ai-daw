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
  PlaybackControlEvent,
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
import { validatePlaybackLoopRange, nextLoopEpoch } from "./loopPolicy";
import { validatePlaybackRate } from "./playbackRatePolicy";
import {
  resolveControlStateAtOffset,
  type PlaybackControlStateSnapshot,
} from "./controlStateAtPosition";
import {
  playheadSemanticIdentity,
  resolvePlaybackPlayhead,
  type PlaybackPlayhead,
} from "./playheadModel";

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
  anchorClockSeconds: number;
  anchorScoreSeconds: number;
  resumeStatus: TransportStableStatus;
  /** Invalidates pending voice schedules after seek/stop (Phase 6.3). */
  schedulingEpoch: number;
  /** Increments on loop wrap to suppress duplicate note attacks. */
  loopEpoch: number;
  controlState?: PlaybackControlStateSnapshot;
  cancelledScheduledEventIds: readonly string[];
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
    schedulingEpoch: 0,
    loopEpoch: 0,
    cancelledScheduledEventIds: Object.freeze([]),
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

function attachControlState(
  session: TransportSession,
  context: {
    topology: TimelineDurationTopology;
    controlEvents?: readonly PlaybackControlEvent[];
  }
): TransportSession {
  if (!context.controlEvents?.length) {
    return session;
  }
  const offset = offsetFromGlobalPosition(
    session.transport.position,
    context.topology
  );
  if (!offset) {
    return session;
  }
  return Object.freeze({
    ...session,
    controlState: resolveControlStateAtOffset(context.controlEvents, offset),
  });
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
    controlEvents?: readonly PlaybackControlEvent[];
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
    if (!offset) {
      diagnostics.push(
        playbackDiagnostic(
          PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TIME_CONVERSION_FAILED,
          "error",
          "Could not resolve score offset for position",
          [String(position.measureId)]
        )
      );
      return 0;
    }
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
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TRANSPORT_TRANSITION_INVALID,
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
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TRANSPORT_TRANSITION_INVALID,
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
        schedulingEpoch: session.schedulingEpoch + 1,
        loopEpoch: session.loopEpoch,
        cancelledScheduledEventIds: Object.freeze(["*"]),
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
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TRANSPORT_TRANSITION_INVALID,
            "warning",
            `Seek invalid from status "${transport.status}"`,
            []
          )
        );
        return { session, diagnostics };
      }

      let target = action.position;
      const rawOffset = offsetFromGlobalPosition(target, context.topology);
      if (!rawOffset) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_SEEK_POSITION_INVALID,
            "error",
            "Seek target could not be mapped to timeline",
            [String(target.measureId)]
          )
        );
        return { session, diagnostics };
      }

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
        transport.status === "playing"
          ? "playing"
          : transport.status === "paused"
            ? "paused"
            : "stopped";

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
        schedulingEpoch: session.schedulingEpoch + 1,
        cancelledScheduledEventIds: Object.freeze(["*"]),
      });
      break;
    }

    case "SET_LOOP": {
      if (action.loop) {
        if (!context.measureOrder?.length) {
          diagnostics.push(
            playbackDiagnostic(
              PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_LOOP_RANGE_INVALID,
              "error",
              "Loop validation requires measure order",
              []
            )
          );
          return { session, diagnostics };
        }
        const validated = validatePlaybackLoopRange({
          loop: action.loop,
          topology: context.topology,
          tempoMap: context.tempoMap,
          measureOrder: context.measureOrder,
        });
        diagnostics.push(...validated.diagnostics);
        if (!validated.ok) {
          return { session, diagnostics };
        }
      }
      next = Object.freeze({
        ...session,
        transport: cloneTransport(transport, { loop: action.loop }),
      });
      break;
    }

    case "SET_PLAYBACK_RATE": {
      const validated = validatePlaybackRate(action.rate);
      diagnostics.push(...validated.diagnostics);
      if (!validated.ok) {
        return { session, diagnostics };
      }
      const ticked = tickTransportPosition(session, context);
      next = Object.freeze({
        ...ticked.session,
        transport: cloneTransport(ticked.session.transport, {
          playbackRate: validated.rate,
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

  next = attachControlState(next, context);
  return { session: next, diagnostics };
}

function applyLoop(
  scoreSeconds: number,
  loop: PlaybackLoopRange | undefined,
  tempoMap: PlaybackTempoMap,
  topology: TimelineDurationTopology
): {
  scoreSeconds: number;
  position: GlobalRationalPosition | null;
  wrapped: boolean;
} {
  if (!loop) {
    return {
      scoreSeconds,
      position: secondsToScorePosition(tempoMap, scoreSeconds, topology),
      wrapped: false,
    };
  }

  const startOff = offsetFromGlobalPosition(loop.start, topology);
  const endOff = offsetFromGlobalPosition(loop.end, topology);
  if (!startOff || !endOff) {
    return {
      scoreSeconds,
      position: secondsToScorePosition(tempoMap, scoreSeconds, topology),
      wrapped: false,
    };
  }

  const startSec = scorePositionToSeconds(tempoMap, startOff);
  const endSec = scorePositionToSeconds(tempoMap, endOff);
  if (endSec <= startSec) {
    return {
      scoreSeconds,
      position: secondsToScorePosition(tempoMap, scoreSeconds, topology),
      wrapped: false,
    };
  }

  const span = endSec - startSec;
  let wrapped = scoreSeconds;
  let didWrap = false;
  if (wrapped >= endSec) {
    wrapped = startSec + ((wrapped - startSec) % span);
    didWrap = true;
  }
  if (wrapped < startSec) {
    wrapped = startSec;
  }

  return {
    scoreSeconds: wrapped,
    position: secondsToScorePosition(tempoMap, wrapped, topology),
    wrapped: didWrap,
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
    controlEvents?: readonly PlaybackControlEvent[];
  }
): {
  session: TransportSession;
  diagnostics: readonly PlaybackDiagnostic[];
} {
  const diagnostics: PlaybackDiagnostic[] = [];
  const { transport } = session;

  if (transport.status === "starting") {
    return {
      session: attachControlState(
        Object.freeze({
          ...session,
          transport: cloneTransport(transport, { status: "playing" }),
          resumeStatus: "playing",
        }),
        context
      ),
      diagnostics,
    };
  }

  if (transport.status === "stopping") {
    const startPosition = context.range?.start ?? transport.position;
    return {
      session: attachControlState(
        Object.freeze({
          ...createTransportSession({ position: startPosition }),
        }),
        context
      ),
      diagnostics,
    };
  }

  if (transport.status === "seeking") {
    const stableStatus =
      session.resumeStatus === "playing" ? "playing" : session.resumeStatus;
    return {
      session: attachControlState(
        Object.freeze({
          ...session,
          transport: cloneTransport(transport, { status: stableStatus }),
          anchorClockSeconds: context.clock.nowSeconds(),
          anchorScoreSeconds: transport.scoreSeconds ?? session.anchorScoreSeconds,
        }),
        context
      ),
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
        PLAYBACK_DIAGNOSTIC_CODES.PLAYBACK_TIME_CONVERSION_FAILED,
        "error",
        "Could not resolve transport position from clock",
        []
      )
    );
    return { session, diagnostics };
  }

  let loopEpoch = session.loopEpoch;
  let schedulingEpoch = session.schedulingEpoch;
  if (looped.wrapped) {
    loopEpoch = nextLoopEpoch(loopEpoch, true);
    schedulingEpoch += 1;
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
      session: attachControlState(
        Object.freeze({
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
        context
      ),
      diagnostics,
    };
  }

  return {
    session: attachControlState(
      Object.freeze({
        ...session,
        transport: cloneTransport(transport, {
          position,
          scoreSeconds,
        }),
        loopEpoch,
        schedulingEpoch,
      }),
      context
    ),
    diagnostics,
  };
}

export type PlaybackPlayheadSnapshot = PlaybackPlayhead;

export function resolvePlayheadSnapshot(
  session: TransportSession,
  viewMode: "page" | "continuous"
): PlaybackPlayheadSnapshot {
  return resolvePlaybackPlayhead(session, { viewMode });
}

export { playheadSemanticIdentity, resolvePlaybackPlayhead };
