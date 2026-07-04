"use client";

import { useSyncExternalStore } from "react";
import {
  getHarmonyPreviewOverlay,
  getHarmonyPreviewOverlayServerSnapshot,
  subscribeHarmonyPreviewOverlay,
} from "@/lib/harmonyLanePreviewStore";

export function useHarmonyPreviewOverlay() {
  return useSyncExternalStore(
    subscribeHarmonyPreviewOverlay,
    getHarmonyPreviewOverlay,
    getHarmonyPreviewOverlayServerSnapshot
  );
}
