"use client";

import { CompositionTimeline } from "@/components/CompositionTimeline";

/** @deprecated Use CompositionTimeline — thin wrapper for legacy imports */
export function MiniTimeline({ embedded = false }: { embedded?: boolean }) {
  return <CompositionTimeline embedded={embedded} />;
}
