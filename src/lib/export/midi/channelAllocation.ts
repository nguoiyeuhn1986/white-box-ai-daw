/**
 * Phase 7.3 — Deterministic portable MIDI channel allocation.
 */

import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";

const PERCUSSION_CHANNEL = 9;
const MAX_CHANNEL = 15;

export type ChannelAllocationRequest = {
  readonly trackId: string;
  readonly isPercussion: boolean;
  readonly reservePercussionChannel: boolean;
  readonly preferredChannel?: number;
};

export type ChannelAllocationResult = {
  readonly channel: number;
  readonly diagnostics: readonly ExportDiagnostic[];
};

export class DeterministicChannelAllocator {
  private readonly assigned = new Map<string, number>();
  private readonly usedChannels = new Set<number>();
  private readonly reservePercussionChannel: boolean;
  private readonly diagnostics: ExportDiagnostic[] = [];

  constructor(reservePercussionChannel: boolean) {
    this.reservePercussionChannel = reservePercussionChannel;
    if (reservePercussionChannel) {
      this.usedChannels.add(PERCUSSION_CHANNEL);
    }
  }

  allocate(request: ChannelAllocationRequest): ChannelAllocationResult {
    const existing = this.assigned.get(request.trackId);
    if (existing !== undefined) {
      return { channel: existing, diagnostics: [] };
    }

    if (request.preferredChannel !== undefined) {
      if (
        request.preferredChannel < 0 ||
        request.preferredChannel > MAX_CHANNEL
      ) {
        this.diagnostics.push(
          exportDiagnostic(
            EXPORT_DIAGNOSTIC_CODES.MIDI_CHANNEL_EXHAUSTED,
            "error",
            `Preferred channel ${request.preferredChannel} is out of range`,
            [request.trackId]
          )
        );
      } else if (!this.usedChannels.has(request.preferredChannel)) {
        this.usedChannels.add(request.preferredChannel);
        this.assigned.set(request.trackId, request.preferredChannel);
        return { channel: request.preferredChannel, diagnostics: [] };
      }
    }

    if (request.isPercussion && this.reservePercussionChannel) {
      this.assigned.set(request.trackId, PERCUSSION_CHANNEL);
      return { channel: PERCUSSION_CHANNEL, diagnostics: [...this.diagnostics] };
    }

    for (let channel = 0; channel <= MAX_CHANNEL; channel++) {
      if (this.reservePercussionChannel && channel === PERCUSSION_CHANNEL) {
        continue;
      }
      if (!this.usedChannels.has(channel)) {
        this.usedChannels.add(channel);
        this.assigned.set(request.trackId, channel);
        return { channel, diagnostics: [...this.diagnostics] };
      }
    }

    this.diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.MIDI_CHANNEL_EXHAUSTED,
        "error",
        "No MIDI channels remain for additional tracks",
        [request.trackId]
      )
    );
    return { channel: 0, diagnostics: [...this.diagnostics] };
  }

  getDiagnostics(): readonly ExportDiagnostic[] {
    return Object.freeze([...this.diagnostics]);
  }
}
