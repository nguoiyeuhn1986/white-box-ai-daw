"use client";

import { useSyncExternalStore } from "react";
import {
  getExportCenterServerSnapshot,
  getExportCenterSnapshot,
  subscribeExportCenter,
} from "@/lib/exportCenter";

export function useExportCenter() {
  return useSyncExternalStore(
    subscribeExportCenter,
    getExportCenterSnapshot,
    getExportCenterServerSnapshot
  );
}
