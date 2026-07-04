import type { HarmonyKnowledgeBase } from "./knowledge/HarmonyKnowledgeBase";
import type { IHarmonySystem } from "./IHarmonySystem";
import { ClassicalCommonPracticeSystem } from "./systems/ClassicalCommonPracticeSystem";
import { FunctionalHarmonySystem } from "./systems/FunctionalHarmonySystem";
import { JazzHarmonySystem } from "./systems/JazzHarmonySystem";
import { ModalHarmonySystem } from "./systems/ModalHarmonySystem";
import { AsianHarmonySystem } from "./systems/AsianHarmonySystem";
import { ASIAN_TRADITION_IDS } from "./knowledge/datasets/asian";
import { asianSystemIdFromTradition } from "./systems/AsianHarmonySystem";
import type { HarmonySystemId } from "./types";

export type HarmonySystemConstructor = (
  knowledge: HarmonyKnowledgeBase
) => IHarmonySystem;

/**
 * Factory for harmony systems (Open/Closed).
 * Register new systems at runtime without modifying existing consumers.
 */
export class HarmonySystemFactory {
  private readonly registry = new Map<
    HarmonySystemId,
    HarmonySystemConstructor
  >();

  constructor(private readonly knowledge: HarmonyKnowledgeBase) {
    this.registerBuiltIns();
  }

  private registerBuiltIns(): void {
    this.register("classical_common_practice", (kb) => new ClassicalCommonPracticeSystem(kb));
    this.register("functional", (kb) => new FunctionalHarmonySystem(kb));
    this.register("modal", (kb) => new ModalHarmonySystem(kb));
    this.register("jazz", (kb) => new JazzHarmonySystem(kb));

    for (const traditionId of ASIAN_TRADITION_IDS) {
      const systemId = asianSystemIdFromTradition(traditionId);
      this.register(systemId, (kb) => new AsianHarmonySystem(kb, traditionId));
    }
  }

  register(id: HarmonySystemId, constructor: HarmonySystemConstructor): void {
    this.registry.set(id, constructor);
  }

  create(id: HarmonySystemId): IHarmonySystem {
    const ctor = this.registry.get(id);
    if (!ctor) {
      throw new Error(`Harmony system not registered: ${id}`);
    }
    return ctor(this.knowledge);
  }

  list(): HarmonySystemId[] {
    return [...this.registry.keys()];
  }

  has(id: string): id is HarmonySystemId {
    return this.registry.has(id as HarmonySystemId);
  }
}
