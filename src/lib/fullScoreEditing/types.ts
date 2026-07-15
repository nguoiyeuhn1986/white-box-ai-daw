/**
 * Phase 3D.1 — Full Score mutation selection contracts.
 *
 * Semantic editing targets only. No score mutation, no allowlist expansion,
 * no React / Zustand / DOM / VexFlow / geometry.
 */

import type {
  InstrumentId,
  MeasureId,
  NoteId,
  StaffId,
  SystemId,
  VoiceId,
} from "@/types/orchestralScore";
import type { EditCommandDiagnostic } from "@/lib/editing/commandBus/types";

export type FullScoreMutationEntity =
  | {
      type: "note";
      noteId: NoteId;
      instrumentId: InstrumentId;
      staffId: StaffId;
      voiceId: VoiceId;
      measureId: MeasureId;
    }
  | {
      type: "chord";
      noteIds: NoteId[];
      instrumentId: InstrumentId;
      measureId: MeasureId;
    };

export type FullScoreMutationTarget = {
  entities: FullScoreMutationEntity[];
  noteIds: NoteId[];
  instrumentIds: InstrumentId[];
  staffIds: StaffId[];
  measureIds: MeasureId[];
  sourceSelectionRevision: number;
};

export type FullScoreMutationScope = {
  singleInstrument: boolean;
  singleStaff: boolean;
  singleVoice: boolean;
  singleMeasure: boolean;
  crossesSystems: boolean;
};

export type FullScoreMutationPlan = {
  target: FullScoreMutationTarget;
  scope: FullScoreMutationScope;
  diagnostics: EditCommandDiagnostic[];
};

/**
 * Live score projection used to prune / reconcile mutation targets.
 * Maps are keyed by note ID string. Does not hold track blobs or history.
 */
export type FullScoreMutationDocumentView = {
  noteIds: ReadonlySet<string> | readonly string[];
  staffByNoteId?: ReadonlyMap<string, StaffId> | Readonly<Record<string, StaffId>>;
  voiceByNoteId?: ReadonlyMap<string, VoiceId> | Readonly<Record<string, VoiceId>>;
  instrumentByNoteId?:
    | ReadonlyMap<string, InstrumentId>
    | Readonly<Record<string, InstrumentId>>;
  measureByNoteId?:
    | ReadonlyMap<string, MeasureId>
    | Readonly<Record<string, MeasureId>>;
  systemByNoteId?:
    | ReadonlyMap<string, SystemId>
    | Readonly<Record<string, SystemId>>;
};

export type FullScoreMutationScopePolicy = {
  allowMultiInstrument?: boolean;
  allowMultiStaff?: boolean;
  allowMultiVoice?: boolean;
  allowMultiMeasure?: boolean;
  allowCrossSystem?: boolean;
};

/** Optional resolvers while projecting selection → mutation entities. */
export type DeriveFullScoreMutationTargetOptions = {
  voiceByNoteId?:
    | ReadonlyMap<string, VoiceId>
    | Readonly<Record<string, VoiceId>>;
  scopePolicy?: FullScoreMutationScopePolicy;
};
