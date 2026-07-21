/**
 * Phase 6.8 — Build full-range offline schedule from interpreted events.
 */

import type { InstrumentId } from "@/types/orchestralScore";
import {
  PLAYBACK_DIAGNOSTIC_CODES,
  playbackDiagnostic,
  type PlaybackDiagnostic,
} from "./diagnostics";
import type { PlaybackRoutingTargetId } from "./identity";
import type { InterpretedNoteParameters } from "./interpretationTypes";
import { buildPlaybackScheduleItems } from "./buildPlaybackSchedulePlan";
import type { PlaybackBackendLatency } from "./playbackBackendTypes";
import type { ScheduledPlaybackCommand } from "./playbackBackendTypes";
import type { ResolveSampleArticulationResult } from "./sampleLibraryTypes";
import type { PlaybackTempoMap } from "./tempoMapTypes";
import type { OfflineRenderTailPolicy } from "./offlineRenderTypes";
import { scoreDurationToSeconds, scorePositionToSeconds } from "./timeConversion";

export type OfflineSchedulePlan = {
  readonly commands: readonly ScheduledPlaybackCommand[];
  readonly rangeStartSeconds: number;
  readonly rangeEndSeconds: number;
  readonly tailSeconds: number;
  readonly renderEndSeconds: number;
  readonly diagnostics: readonly PlaybackDiagnostic[];
  readonly latencyCompensationSeconds: number;
};

export function resolveOfflineTailSeconds(input: {
  tailPolicy: OfflineRenderTailPolicy;
  events: readonly InterpretedNoteParameters[];
  tempoMap: PlaybackTempoMap;
  rangeEndSeconds: number;
}): { tailSeconds: number; diagnostics: readonly PlaybackDiagnostic[] } {
  const diagnostics: PlaybackDiagnostic[] = [];
  const { tailPolicy, events, tempoMap, rangeEndSeconds } = input;

  switch (tailPolicy.mode) {
    case "none":
      return { tailSeconds: 0, diagnostics };
    case "fixedSeconds": {
      const seconds = Math.max(0, tailPolicy.seconds);
      return { tailSeconds: seconds, diagnostics };
    }
    case "untilSilence": {
      let lastAudibleEnd = rangeEndSeconds;
      for (const event of events) {
        const start = scorePositionToSeconds(tempoMap, event.startOffset);
        const durationSeconds = scoreDurationToSeconds(
          tempoMap,
          event.performedDuration,
          event.startOffset
        );
        const end = start + durationSeconds;
        if (end > lastAudibleEnd) lastAudibleEnd = end;
      }
      const estimatedDecay =
        events.length > 0
          ? Math.max(
              ...events.map((event) =>
                scoreDurationToSeconds(tempoMap, event.performedDuration, event.startOffset)
              )
            ) * 0.15
          : 0;
      const requestedTail =
        estimatedDecay + Math.max(0, tailPolicy.requiredQuietSeconds);
      const capped = Math.min(requestedTail, Math.max(0, tailPolicy.maximumTailSeconds));
      if (requestedTail > tailPolicy.maximumTailSeconds) {
        diagnostics.push(
          playbackDiagnostic(
            PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_TAIL_TIMEOUT,
            "warning",
            `Until-silence tail capped at ${tailPolicy.maximumTailSeconds}s`,
            []
          )
        );
      }
      return { tailSeconds: capped, diagnostics };
    }
    default:
      return { tailSeconds: 0, diagnostics };
  }
}

export function buildOfflineSchedulePlan(input: {
  events: readonly InterpretedNoteParameters[];
  tempoMap: PlaybackTempoMap;
  routingTargets: Readonly<Record<string, PlaybackRoutingTargetId>>;
  sampleResolutions: Readonly<Record<string, ResolveSampleArticulationResult>>;
  rangeStartSeconds: number;
  rangeEndSeconds: number;
  tailPolicy: OfflineRenderTailPolicy;
  latency: PlaybackBackendLatency;
}): OfflineSchedulePlan {
  const diagnostics: PlaybackDiagnostic[] = [];
  const tailResolved = resolveOfflineTailSeconds({
    tailPolicy: input.tailPolicy,
    events: input.events,
    tempoMap: input.tempoMap,
    rangeEndSeconds: input.rangeEndSeconds,
  });
  diagnostics.push(...tailResolved.diagnostics);

  if (input.latency.totalCompensationSeconds > 0) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_LATENCY_RECORDED,
        "info",
        `Offline render latency compensation ${input.latency.totalCompensationSeconds}s`,
        [String(input.latency.totalCompensationSeconds)]
      )
    );
  }

  const renderEndSeconds = input.rangeEndSeconds + tailResolved.tailSeconds;
  const built = buildPlaybackScheduleItems({
    events: input.events,
    tempoMap: input.tempoMap,
    routingTargets: input.routingTargets,
    sampleResolutions: input.sampleResolutions,
    schedulingEpoch: 0,
    loopEpoch: 0,
    latency: input.latency,
    windowStartSeconds: input.rangeStartSeconds,
    windowEndSeconds: renderEndSeconds,
  });

  diagnostics.push(...built.diagnostics);

  const commands = built.items
    .flatMap((item) => item.commands)
    .filter(
      (command) =>
        command.timeSeconds >= input.rangeStartSeconds &&
        command.timeSeconds <= renderEndSeconds
    )
    .sort((a, b) => {
      const dt = a.timeSeconds - b.timeSeconds;
      if (dt !== 0) return dt;
      return String(a.kind).localeCompare(String(b.kind));
    });

  if (input.rangeEndSeconds <= input.rangeStartSeconds) {
    diagnostics.push(
      playbackDiagnostic(
        PLAYBACK_DIAGNOSTIC_CODES.OFFLINE_RENDER_RANGE_INVALID,
        "error",
        "Offline render range end must be after start",
        []
      )
    );
  }

  return Object.freeze({
    commands: Object.freeze([...commands]),
    rangeStartSeconds: input.rangeStartSeconds,
    rangeEndSeconds: input.rangeEndSeconds,
    tailSeconds: tailResolved.tailSeconds,
    renderEndSeconds,
    diagnostics: Object.freeze(diagnostics),
    latencyCompensationSeconds: input.latency.totalCompensationSeconds,
  });
}

export function commandsForRoutingTarget(
  commands: readonly ScheduledPlaybackCommand[],
  routingTargetId: PlaybackRoutingTargetId
): readonly ScheduledPlaybackCommand[] {
  return Object.freeze(
    commands.filter(
      (command) =>
        command.ref !== undefined &&
        String(command.ref.routingTargetId) === String(routingTargetId)
    )
  );
}

export function uniqueRoutingTargetsFromCommands(
  commands: readonly ScheduledPlaybackCommand[]
): readonly PlaybackRoutingTargetId[] {
  const ids = new Set<string>();
  for (const command of commands) {
    if (command.ref) ids.add(String(command.ref.routingTargetId));
  }
  return Object.freeze(
    [...ids].sort().map((id) => id as PlaybackRoutingTargetId)
  );
}

export function instrumentIdsFromCommands(
  commands: readonly ScheduledPlaybackCommand[]
): readonly InstrumentId[] {
  const ids = new Set<string>();
  for (const command of commands) {
    if (command.ref) ids.add(String(command.ref.instrumentId));
  }
  return Object.freeze([...ids].sort().map((id) => id as InstrumentId));
}
