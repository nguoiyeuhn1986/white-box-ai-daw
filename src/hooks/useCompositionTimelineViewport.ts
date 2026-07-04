"use client";

import { useSyncExternalStore } from "react";
import {
  getCompositionTimelineServerSnapshot,
  getCompositionTimelineSnapshot,
  subscribeCompositionTimeline,
} from "@/lib/compositionTimelineStore";

export function useCompositionTimelineViewport() {
  return useSyncExternalStore(
    subscribeCompositionTimeline,
    getCompositionTimelineSnapshot,
    getCompositionTimelineServerSnapshot
  );
}
