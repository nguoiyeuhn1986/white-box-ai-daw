/**
 * Phase 3A.1 — Envelope construction and deterministic ID factories.
 */

import {
  asEditCommandId,
  asEditTransactionId,
  type EditCommandId,
  type EditRevision,
  type EditTransactionId,
} from "./ids";
import type {
  EditCommandEnvelope,
  EditCommandSource,
  EditingIdFactory,
  EditCommandContext,
  EditCommandScoreDocumentSlice,
} from "./types";
import type { InstrumentId } from "@/types/orchestralScore";
import type { NotationVoiceDefinition } from "@/lib/notation/voices/types";
import type { EditCommandScopeClaim } from "./policy";

export type CreateEditCommandEnvelopeInput<
  TType extends string,
  TPayload,
> = {
  id: EditCommandId;
  type: TType;
  version: number;
  source: EditCommandSource;
  payload: TPayload;
  transactionId?: EditTransactionId;
  expectedRevision?: EditRevision;
};

/**
 * Builds a serializable envelope. Does not mint IDs — callers supply them
 * (typically from EditingIdFactory).
 */
export function createEditCommandEnvelope<TType extends string, TPayload>(
  input: CreateEditCommandEnvelopeInput<TType, TPayload>
): EditCommandEnvelope<TType, TPayload> {
  const envelope: EditCommandEnvelope<TType, TPayload> = {
    id: input.id,
    type: input.type,
    version: input.version,
    source: input.source,
    payload: input.payload,
  };
  if (input.transactionId !== undefined) {
    envelope.transactionId = input.transactionId;
  }
  if (input.expectedRevision !== undefined) {
    envelope.expectedRevision = input.expectedRevision;
  }
  return envelope;
}

export type SequentialEditingIdFactoryOptions = {
  /** Prefix for deterministic IDs (tests / headless). Default: "edit". */
  prefix?: string;
  /** Starting sequence number (inclusive). Default: 1. */
  start?: number;
};

/**
 * Deterministic sequential ID factory for tests and headless execution.
 * Never uses wall-clock time or non-deterministic random values.
 */
export function createSequentialEditingIdFactory(
  options: SequentialEditingIdFactoryOptions = {}
): EditingIdFactory {
  const prefix = options.prefix ?? "edit";
  let next = options.start ?? 1;

  return {
    nextCommandId(): EditCommandId {
      const id = asEditCommandId(`${prefix}-cmd-${next}`);
      next += 1;
      return id;
    },
    nextTransactionId(): EditTransactionId {
      const id = asEditTransactionId(`${prefix}-tx-${next}`);
      next += 1;
      return id;
    },
  };
}

export type CreateEditCommandContextInput = {
  surface: EditCommandContext["surface"];
  currentRevision: EditRevision;
  readOnly: boolean;
  idFactory: EditingIdFactory;
  activeInstrumentId?: InstrumentId;
  availableScope?: EditCommandScopeClaim;
  scoreDocument?: EditCommandScoreDocumentSlice;
  voiceDefinitions?: readonly NotationVoiceDefinition[];
  measures?: EditCommandContext["measures"];
  measureBeats?: number;
};

export function createEditCommandContext(
  input: CreateEditCommandContextInput
): EditCommandContext & { availableScope?: EditCommandScopeClaim } {
  const context: EditCommandContext & {
    availableScope?: EditCommandScopeClaim;
  } = {
    surface: input.surface,
    currentRevision: input.currentRevision,
    readOnly: input.readOnly,
    idFactory: input.idFactory,
  };
  if (input.activeInstrumentId !== undefined) {
    context.activeInstrumentId = input.activeInstrumentId;
  }
  if (input.availableScope !== undefined) {
    context.availableScope = input.availableScope;
  }
  if (input.scoreDocument !== undefined) {
    context.scoreDocument = input.scoreDocument;
  }
  if (input.voiceDefinitions !== undefined) {
    context.voiceDefinitions = input.voiceDefinitions;
  }
  if (input.measures !== undefined) {
    context.measures = input.measures;
  }
  if (input.measureBeats !== undefined) {
    context.measureBeats = input.measureBeats;
  }
  return context;
}
