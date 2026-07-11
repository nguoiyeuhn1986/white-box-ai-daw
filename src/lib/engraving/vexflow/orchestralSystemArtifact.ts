import type { OrchestralRenderDiagnostic } from "@/lib/engraving/vexflow/vexflowDiagnostics";

export type OrchestralSystemArtifact = {
  systemId: string;
  width: number;
  height: number;
  svgMarkup: string;
  noteCount: number;
  diagnostics: OrchestralRenderDiagnostic | null;
};

const ARTIFACT_KEYS = [
  "systemId",
  "width",
  "height",
  "svgMarkup",
  "noteCount",
  "diagnostics",
] as const;

function isPlainSerializableData(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  ) {
    return true;
  }
  if (Array.isArray(value)) {
    return value.every(isPlainSerializableData);
  }
  if (typeof value !== "object") return false;

  const record = value as Record<string, unknown>;
  if ("nodeType" in record || "$$typeof" in record) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) return false;

  return Object.values(record).every(isPlainSerializableData);
}

/** Guards the renderer boundary against leaking DOM, VexFlow, or React objects. */
export function isSafeOrchestralSystemArtifact(
  value: unknown
): value is OrchestralSystemArtifact {
  if (!isPlainSerializableData(value)) return false;
  const artifact = value as Partial<OrchestralSystemArtifact>;
  return (
    Object.keys(artifact).length === ARTIFACT_KEYS.length &&
    ARTIFACT_KEYS.every((key) => key in artifact) &&
    typeof artifact.systemId === "string" &&
    typeof artifact.width === "number" &&
    Number.isFinite(artifact.width) &&
    typeof artifact.height === "number" &&
    Number.isFinite(artifact.height) &&
    typeof artifact.svgMarkup === "string" &&
    typeof artifact.noteCount === "number" &&
    Number.isFinite(artifact.noteCount) &&
    (artifact.diagnostics === null || isPlainSerializableData(artifact.diagnostics))
  );
}

/** The only DOM boundary for applying an already-rendered system artifact. */
export function applyOrchestralSystemArtifact(
  host: HTMLElement,
  artifact: OrchestralSystemArtifact
): void {
  host.innerHTML = artifact.svgMarkup;
  host.dataset.systemId = artifact.systemId;
  host.dataset.noteCount = String(artifact.noteCount);
}
