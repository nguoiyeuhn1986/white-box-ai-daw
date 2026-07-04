"use client";

import { lazy, type ComponentType } from "react";

/** Lazy-load heavy module panels (PART 11). */
export function lazyModulePanel<T extends ComponentType<unknown>>(
  loader: () => Promise<{ default: T } | Record<string, T>>,
  exportName = "default"
) {
  return lazy(async () => {
    const mod = await loader();
    const component =
      exportName === "default"
        ? (mod as { default: T }).default
        : (mod as Record<string, T>)[exportName];
    return { default: component };
  });
}
