import type { ReactNode } from "react";

/** Shared contract for workstation feature modules (PART 12). */
export interface WorkstationModuleMeta {
  id: string;
  label: string;
  description: string;
  /** Default keyboard shortcut hint (display only) */
  shortcut?: string;
}

export interface ModulePanelProps {
  embedded?: boolean;
  className?: string;
  "aria-label"?: string;
}

export interface ModuleProviderValue {
  theme: "dark";
  reducedMotion: boolean;
}

export interface KeyboardShortcut {
  id: string;
  keys: string;
  description: string;
  handler: () => void;
  /** Skip when focus is in editable fields */
  global?: boolean;
}

export interface ModuleShellProps {
  title: string;
  children: ReactNode;
  embedded?: boolean;
  actions?: ReactNode;
}
