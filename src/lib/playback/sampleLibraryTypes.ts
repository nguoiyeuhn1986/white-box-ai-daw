/**
 * Phase 6.5 — Sample library and articulation map adapter types.
 *
 * Data-driven, backend-neutral. No VST handles or live audio objects.
 */

import type { ArticulationKind } from "@/types/expressiveMarks";
import type { InstrumentId } from "@/types/orchestralScore";
import type { PlaybackInstrumentAssignmentId, PlaybackRoutingNodeId } from "./identity";
import type { ArticulationCategory } from "./interpretationTypes";
import type { PlaybackDiagnostic } from "./diagnostics";
import type { PlaybackLatencyDescriptor } from "./routingGraphTypes";
import type {
  SampleArticulationMapEntryId,
  SampleArticulationMapId,
  SampleLibraryId,
  SampleLibraryInstrumentId,
} from "./sampleLibraryIdentity";

export type SampleLibraryEngineType =
  | "builtinSampler"
  | "vst3"
  | "audioUnit"
  | "externalMidi";

export type SamplePresetReference = {
  readonly kind: "opaque" | "versioned" | "builtin";
  readonly reference: string;
  readonly version?: string;
};

export type SampleArticulationCapability = {
  readonly id: string;
  readonly label: string;
  readonly categories: readonly ArticulationCategory[];
  readonly preferredCapabilities: readonly string[];
};

export type SampleDynamicControlMapping = {
  readonly kind: "velocity" | "controlChange" | "pluginParameter";
  readonly controller?: number;
  readonly parameterId?: string;
  readonly curve: "linear" | "logarithmic";
};

export type SampleExpressionControlMapping = {
  readonly kind: "controlChange" | "pluginParameter";
  readonly controller?: number;
  readonly parameterId?: string;
};

export type SampleLegatoCapability = {
  readonly supported: boolean;
  readonly overlapPolicy: "none" | "standard" | "extended";
};

export type SampleLibraryInstrumentDescriptor = {
  readonly id: SampleLibraryInstrumentId;
  readonly canonicalInstrumentCandidates: readonly InstrumentId[];
  readonly presetReference: SamplePresetReference;
  readonly supportedArticulations: readonly SampleArticulationCapability[];
  readonly dynamicControl: SampleDynamicControlMapping;
  readonly expressionControl?: SampleExpressionControlMapping;
  readonly legatoCapability?: SampleLegatoCapability;
  readonly latency?: PlaybackLatencyDescriptor;
};

export type SampleLibraryDescriptor = {
  readonly id: SampleLibraryId;
  readonly vendor: string;
  readonly name: string;
  readonly version?: string;
  readonly engineType: SampleLibraryEngineType;
  readonly instruments: readonly SampleLibraryInstrumentDescriptor[];
};

export type PlaybackArticulationStateSelector = {
  readonly articulations?: readonly ArticulationKind[];
  readonly preferredCapability?: string;
  readonly category?: ArticulationCategory;
  readonly legatoFromPrevious?: boolean;
  readonly legatoToNext?: boolean;
  readonly techniqueTags?: readonly string[];
};

export type SampleArticulationActivation =
  | { readonly kind: "keyswitch"; readonly note: string; readonly channel?: number }
  | {
      readonly kind: "controlChange";
      readonly controller: number;
      readonly value: number;
      readonly channel?: number;
    }
  | {
      readonly kind: "program";
      readonly program: number;
      readonly bank?: number;
      readonly channel?: number;
    }
  | {
      readonly kind: "pluginParameter";
      readonly parameterId: string;
      readonly value: number;
    }
  | { readonly kind: "dedicatedChannel"; readonly channel: number };

export type SampleArticulationRelease = {
  readonly kind: "keyswitch" | "controlChange" | "pluginParameter";
  readonly note?: string;
  readonly controller?: number;
  readonly value?: number;
  readonly parameterId?: string;
};

export type SampleArticulationFallbackPolicy =
  | "reject"
  | "nearestSupported"
  | "sustainFallback"
  | "shortFallback";

export type SampleArticulationMapEntry = {
  readonly id: SampleArticulationMapEntryId;
  readonly semanticState: PlaybackArticulationStateSelector;
  readonly activation: SampleArticulationActivation;
  readonly release?: SampleArticulationRelease;
  readonly priority: number;
};

export type SampleArticulationMap = {
  readonly id: SampleArticulationMapId;
  readonly sampleLibraryInstrumentId: SampleLibraryInstrumentId;
  readonly entries: readonly SampleArticulationMapEntry[];
  readonly fallbackPolicy: SampleArticulationFallbackPolicy;
};

/**
 * Sample-library playback assignment (Phase 6.5).
 * Distinct from routing-target `PlaybackInstrumentAssignment` in types.ts.
 */
export type SampleLibraryInstrumentAssignment = {
  readonly id: PlaybackInstrumentAssignmentId;
  readonly instrumentId: InstrumentId;
  readonly libraryId: SampleLibraryId;
  readonly libraryInstrumentId: SampleLibraryInstrumentId;
  readonly articulationMapId: SampleArticulationMapId;
  readonly outputRoutingNodeId: PlaybackRoutingNodeId;
  readonly enabled: boolean;
};

export type SampleLibraryRegistry = {
  readonly libraries: Readonly<Record<string, SampleLibraryDescriptor>>;
  readonly articulationMaps: Readonly<Record<string, SampleArticulationMap>>;
  readonly assignments: readonly SampleLibraryInstrumentAssignment[];
};

export type ResolvedSampleDynamicIntent = {
  readonly musicalExpression: number;
  readonly controllerIntent?: SampleDynamicControlMapping;
  readonly expressionIntent?: SampleExpressionControlMapping;
  readonly mixerGainSeparate: true;
};

export type ResolvedSampleArticulation = {
  readonly libraryId: SampleLibraryId;
  readonly libraryInstrumentId: SampleLibraryInstrumentId;
  readonly mapEntryId?: SampleArticulationMapEntryId;
  readonly activation: SampleArticulationActivation;
  readonly release?: SampleArticulationRelease;
  readonly exactMatch: boolean;
  readonly fallbackUsed: boolean;
  readonly presetReference: SamplePresetReference;
  readonly dynamicIntent: ResolvedSampleDynamicIntent;
};

export type ResolveSampleArticulationResult = {
  readonly resolved?: ResolvedSampleArticulation;
  readonly diagnostics: readonly PlaybackDiagnostic[];
};
