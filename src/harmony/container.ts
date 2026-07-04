import { CadenceEngine } from "./CadenceEngine";
import { HarmonyAnalyzer } from "./HarmonyAnalyzer";
import { HarmonyEngine } from "./HarmonyEngine";
import { HarmonyGenerator } from "./HarmonyGenerator";
import { HarmonyKnowledgeBase } from "./knowledge/HarmonyKnowledgeBase";
import { HarmonySystemFactory } from "./HarmonySystemFactory";
import { ProgressionEngine } from "./ProgressionEngine";

/** DI tokens for harmony services */
export const HARMONY_TOKENS = {
  KnowledgeBase: "HarmonyKnowledgeBase",
  Factory: "HarmonySystemFactory",
  CadenceEngine: "CadenceEngine",
  ProgressionEngine: "ProgressionEngine",
  Analyzer: "HarmonyAnalyzer",
  Generator: "HarmonyGenerator",
  Engine: "HarmonyEngine",
} as const;

export type HarmonyToken = (typeof HARMONY_TOKENS)[keyof typeof HARMONY_TOKENS];

/**
 * Lightweight dependency-injection container for the Harmony Framework.
 */
export class HarmonyDependencyContainer {
  private readonly instances = new Map<HarmonyToken, unknown>();
  private readonly knowledge: HarmonyKnowledgeBase;

  constructor() {
    this.knowledge = new HarmonyKnowledgeBase();
    this.bootstrap();
  }

  private bootstrap(): void {
    const factory = new HarmonySystemFactory(this.knowledge);
    const progressionEngine = new ProgressionEngine(factory);
    const cadenceEngine = new CadenceEngine(this.knowledge, factory);
    const analyzer = new HarmonyAnalyzer(factory, progressionEngine, cadenceEngine);
    const generator = new HarmonyGenerator(
      this.knowledge,
      factory,
      progressionEngine
    );
    const engine = new HarmonyEngine(
      factory,
      analyzer,
      generator,
      progressionEngine,
      cadenceEngine
    );

    this.instances.set(HARMONY_TOKENS.KnowledgeBase, this.knowledge);
    this.instances.set(HARMONY_TOKENS.Factory, factory);
    this.instances.set(HARMONY_TOKENS.ProgressionEngine, progressionEngine);
    this.instances.set(HARMONY_TOKENS.CadenceEngine, cadenceEngine);
    this.instances.set(HARMONY_TOKENS.Analyzer, analyzer);
    this.instances.set(HARMONY_TOKENS.Generator, generator);
    this.instances.set(HARMONY_TOKENS.Engine, engine);
  }

  resolve<K>(token: HarmonyToken): K {
    const instance = this.instances.get(token);
    if (!instance) {
      throw new Error(`Harmony DI: unregistered token ${token}`);
    }
    return instance as K;
  }

  get engine(): HarmonyEngine {
    return this.resolve<HarmonyEngine>(HARMONY_TOKENS.Engine);
  }
}

let defaultContainer: HarmonyDependencyContainer | null = null;

export function createHarmonyContainer(): HarmonyDependencyContainer {
  return new HarmonyDependencyContainer();
}

export function getDefaultHarmonyContainer(): HarmonyDependencyContainer {
  if (!defaultContainer) {
    defaultContainer = createHarmonyContainer();
  }
  return defaultContainer;
}

export function resetDefaultHarmonyContainer(): void {
  defaultContainer = null;
}
