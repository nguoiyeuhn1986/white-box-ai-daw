"use client";

import { useSyncExternalStore } from "react";
import {
  getVersionManagerServerSnapshot,
  getVersionManagerSnapshot,
  subscribeVersionManager,
} from "@/lib/versionManagerStore";

export function useVersionManagerUi() {
  return useSyncExternalStore(
    subscribeVersionManager,
    getVersionManagerSnapshot,
    getVersionManagerServerSnapshot
  );
}
