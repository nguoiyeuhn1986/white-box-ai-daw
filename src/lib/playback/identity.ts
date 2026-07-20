/**
 * Phase 6.1 — Deterministic playback-branded IDs (never canonical NoteIds).
 */

export type PlaybackProjectionId = string & {
  readonly __brand: "PlaybackProjectionId";
};
export type PlaybackEventId = string & { readonly __brand: "PlaybackEventId" };
export type PlaybackControlEventId = string & {
  readonly __brand: "PlaybackControlEventId";
};
export type PlaybackConfigurationId = string & {
  readonly __brand: "PlaybackConfigurationId";
};
export type PlaybackRoutingGraphId = string & {
  readonly __brand: "PlaybackRoutingGraphId";
};
export type PlaybackRoutingTargetId = string & {
  readonly __brand: "PlaybackRoutingTargetId";
};
export type PlaybackRoutingNodeId = string & {
  readonly __brand: "PlaybackRoutingNodeId";
};
export type PlaybackInstrumentAssignmentId = string & {
  readonly __brand: "PlaybackInstrumentAssignmentId";
};

export function asPlaybackProjectionId(value: string): PlaybackProjectionId {
  return value as PlaybackProjectionId;
}

export function asPlaybackEventId(value: string): PlaybackEventId {
  return value as PlaybackEventId;
}

export function asPlaybackControlEventId(
  value: string
): PlaybackControlEventId {
  return value as PlaybackControlEventId;
}

export function asPlaybackConfigurationId(
  value: string
): PlaybackConfigurationId {
  return value as PlaybackConfigurationId;
}

export function asPlaybackRoutingGraphId(
  value: string
): PlaybackRoutingGraphId {
  return value as PlaybackRoutingGraphId;
}

export function asPlaybackRoutingTargetId(
  value: string
): PlaybackRoutingTargetId {
  return value as PlaybackRoutingTargetId;
}

export function asPlaybackRoutingNodeId(
  value: string
): PlaybackRoutingNodeId {
  return value as PlaybackRoutingNodeId;
}

export function asPlaybackInstrumentAssignmentId(
  value: string
): PlaybackInstrumentAssignmentId {
  return value as PlaybackInstrumentAssignmentId;
}

/** Stable instrument node id for default orchestral graphs. */
export function defaultInstrumentNodeId(
  instrumentId: import("@/types/orchestralScore").InstrumentId
): PlaybackRoutingNodeId {
  return asPlaybackRoutingNodeId(`rg-node-inst-${String(instrumentId)}`);
}

/** Stable family bus node id. */
export function defaultFamilyBusNodeId(
  busKind: string
): PlaybackRoutingNodeId {
  return asPlaybackRoutingNodeId(`rg-node-bus-${busKind}`);
}

export const DEFAULT_MASTER_NODE_ID = asPlaybackRoutingNodeId("rg-node-master");
export const DEFAULT_REVERB_RETURN_NODE_ID = asPlaybackRoutingNodeId(
  "rg-node-return-reverb"
);

/** Deterministic derived playback event id from canonical source note. */
export function derivedPlaybackEventId(sourceNoteId: string): PlaybackEventId {
  return asPlaybackEventId(`pb-evt-${String(sourceNoteId)}`);
}

/** Deterministic projection id from document revision + fingerprint prefix. */
export function derivedPlaybackProjectionId(
  documentId: string,
  scoreRevision: number,
  fingerprintPrefix: string
): PlaybackProjectionId {
  return asPlaybackProjectionId(
    `pb-proj-${String(documentId)}-r${scoreRevision}-${fingerprintPrefix.slice(0, 12)}`
  );
}
