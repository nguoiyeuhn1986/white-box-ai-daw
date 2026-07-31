import type { CollaborationOperation } from "../types";

export type DeterministicClientProjection = Readonly<{
  project(operation: CollaborationOperation): Promise<void> | void;
}>;

export function createClientProjectionBridge(input: {
  projection: DeterministicClientProjection;
  merge?(operation: CollaborationOperation): Promise<void> | void;
}) {
  return Object.freeze({
    async apply(operation: CollaborationOperation): Promise<void> {
      await input.projection.project(operation);
      await input.merge?.(operation);
    },
  });
}
