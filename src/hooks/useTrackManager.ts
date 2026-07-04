"use client";

import { useSyncExternalStore } from "react";
import {
  getTrackManagerServerSnapshot,
  getTrackManagerSnapshot,
  subscribeTrackManager,
} from "@/lib/trackManagerStore";

export function useTrackManager() {
  return useSyncExternalStore(
    subscribeTrackManager,
    getTrackManagerSnapshot,
    getTrackManagerServerSnapshot
  );
}
