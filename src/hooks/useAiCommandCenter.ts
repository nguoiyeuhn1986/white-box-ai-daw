"use client";

import { useSyncExternalStore } from "react";
import {
  getAiCommandCenterServerSnapshot,
  getAiCommandCenterSnapshot,
  subscribeAiCommandCenter,
} from "@/lib/aiCommandCenterStore";

export function useAiCommandCenter() {
  return useSyncExternalStore(
    subscribeAiCommandCenter,
    getAiCommandCenterSnapshot,
    getAiCommandCenterServerSnapshot
  );
}
