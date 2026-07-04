export type { IHarmonySystem } from "./IHarmonySystem";
export type {
  CadenceResult,
  ChordDefinition,
  HarmonyAnalysisResult,
  HarmonyContext,
  HarmonySystemId,
  HarmonizeOptions,
  ProgressionResult,
  ScaleResult,
} from "./types";

export { HarmonyKnowledgeBase } from "./knowledge/HarmonyKnowledgeBase";
export type {
  WesternStyleId,
  ChurchModeId,
  PentatonicScaleId,
  AsianTraditionId,
  HarmonyProfileDataset,
  HarmonyProfileId,
  HarmonyKnowledgeCategory,
  IntervalSpec,
  ChordEntry,
  CadenceEntry,
  ProgressionEntry,
  ScaleDefinition,
} from "./knowledge/knowledgeTypes";
export { HarmonySystemFactory } from "./HarmonySystemFactory";
export { CadenceEngine } from "./CadenceEngine";
export { ProgressionEngine } from "./ProgressionEngine";
export { HarmonyAnalyzer } from "./HarmonyAnalyzer";
export { HarmonyGenerator } from "./HarmonyGenerator";
export { HarmonyEngine } from "./HarmonyEngine";
export {
  createHarmonyContainer,
  getDefaultHarmonyContainer,
  resetDefaultHarmonyContainer,
  HarmonyDependencyContainer,
  HARMONY_TOKENS,
} from "./container";

export { ClassicalCommonPracticeSystem } from "./systems/ClassicalCommonPracticeSystem";
export { FunctionalHarmonySystem } from "./systems/FunctionalHarmonySystem";
export { ModalHarmonySystem } from "./systems/ModalHarmonySystem";
export { JazzHarmonySystem } from "./systems/JazzHarmonySystem";
export {
  AsianHarmonySystem,
  ASIAN_SYSTEM_IDS,
  asianSystemIdFromTradition,
  asianTraditionFromSystemId,
} from "./systems/AsianHarmonySystem";
export { ASIAN_TRADITION_IDS } from "./knowledge/datasets/asian";
export { CircleOfFifthsEngine } from "./circleOfFifths/CircleOfFifthsEngine";
export type {
  ParsedKey,
  KeyMode,
  BorrowedChordSource,
  BorrowedRelationship,
  ModulationPathOptions,
} from "./circleOfFifths/types";
export { KeySignatureEngine } from "./keySignature/KeySignatureEngine";
export type {
  KeySignatureInfo,
  SignatureKind,
  SignatureAccidental,
  SignatureComparison,
  DiatonicStatus,
} from "./keySignature/types";
export { RomanNumeralEngine } from "./romanNumeral/RomanNumeralEngine";
export type {
  RomanScaleMode,
  TriadQuality,
  HarmonicFunction,
  ParsedRoman,
  RomanAnalysis,
  DiatonicRomanEntry,
} from "./romanNumeral/types";
export { UniversalTranspositionEngine } from "./transposition/UniversalTranspositionEngine";
export type {
  MusicalModel,
  TranspositionMeta,
  TranspositionResult,
} from "./transposition/types";
export { ModulationEngine } from "./modulation/ModulationEngine";
export type {
  KeyRelationship,
  ModulationTechnique,
  PivotChordCandidate,
  ModulationStep,
  ModulationPlan,
  ModulationSection,
  ModulationEvent,
  ModulationOptions,
  ModulationAnalysis,
  ModulationResult,
  PlanModulationOptions,
} from "./modulation/types";
export { VoiceLeadingAfterTranspositionEngine } from "./voiceLeadingAfterTransposition/VoiceLeadingAfterTranspositionEngine";
export type {
  SatbVoice,
  VoiceLeadingIssueKind,
  VoiceLeadingIssue,
  VoiceLeadingAnalysis,
  VoiceLeadingInput,
  VoiceLeadingRepairOptions,
  VoiceLeadingAfterTranspositionResult,
} from "./voiceLeadingAfterTransposition/types";
export { HarmonicTensionEngine } from "./harmonicTension/HarmonicTensionEngine";
export type {
  HarmonicTensionPoint,
  HarmonicTensionAnalysis,
  HarmonicTensionInput,
  ClimaxTiming,
  TensionArc,
  TensionPhase,
} from "./harmonicTension/types";
export { HarmonicSimilarityEngine } from "./harmonicSimilarity/HarmonicSimilarityEngine";
export type {
  HarmonicSimilarityResult,
  SimilarityBreakdown,
  ProgressionInput,
  ThemeInput,
  SegmentInput,
  RepetitionRisk,
  SimilarityKind,
  LibrarySimilarityMatch,
} from "./harmonicSimilarity/types";
export { HarmonicRecommendationEngine } from "./harmonicRecommendation/HarmonicRecommendationEngine";
export type {
  HarmonicRecommendation,
  HarmonicRecommendationSnapshot,
  HarmonicRecommendationInput,
  HarmonicRecommendationCategory,
  HarmonicRecommendationAction,
  HarmonicRecommendationPatch,
} from "./harmonicRecommendation/types";
