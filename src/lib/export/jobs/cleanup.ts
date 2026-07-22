/**
 * Phase 7.9 — Incomplete export artifact cleanup.
 */

import type { InMemoryPublicationDestination } from "@/lib/export/publicationPackage/publicationFileWriter";

export type ExportArtifactCleanupRegistry = {
  register(relativePath: string): void;
  unregister(relativePath: string): void;
  cleanupIncomplete(): readonly string[];
};

export function createExportArtifactCleanupRegistry(input?: {
  memory?: InMemoryPublicationDestination;
}): ExportArtifactCleanupRegistry {
  const incomplete = new Set<string>();
  const memory = input?.memory;

  return {
    register(relativePath) {
      incomplete.add(relativePath);
    },
    unregister(relativePath) {
      incomplete.delete(relativePath);
    },
    cleanupIncomplete() {
      const removed: string[] = [];
      for (const path of [...incomplete].sort()) {
        incomplete.delete(path);
        if (memory?.files.has(path)) {
          memory.files.delete(path);
        }
        removed.push(path);
      }
      return Object.freeze(removed);
    },
  };
}
