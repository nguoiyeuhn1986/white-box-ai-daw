"use client";

import { useSyncExternalStore } from "react";
import {
  getInspectorHistoryServerSnapshot,
  getInspectorHistorySnapshot,
  subscribeInspectorHistory,
} from "@/lib/inspectorHistoryStore";

export function useInspectorHistory() {
  return useSyncExternalStore(
    subscribeInspectorHistory,
    getInspectorHistorySnapshot,
    getInspectorHistoryServerSnapshot
  );
}
