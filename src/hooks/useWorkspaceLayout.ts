"use client";

import { useSyncExternalStore } from "react";
import {
  getWorkspaceLayoutServerSnapshot,
  getWorkspaceLayoutSnapshot,
  subscribeWorkspaceLayout,
} from "@/lib/workspaceLayoutStore";

export function useWorkspaceLayout() {
  return useSyncExternalStore(
    subscribeWorkspaceLayout,
    getWorkspaceLayoutSnapshot,
    getWorkspaceLayoutServerSnapshot
  );
}
