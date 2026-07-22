/**
 * Phase 7.8 — Publication package and MXL artifact validation.
 */

import { serializeCanonical } from "@/lib/export/serialize";
import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  sortExportDiagnostics,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";
import {
  isValidZipArchive,
  readZipEntries,
  readZipEntryNames,
  rejectDuplicatePackagePaths,
  validatePackagePath,
  verifyArtifactChecksum,
  type PublicationPackage,
  type PublicationPackageManifest,
} from "@/lib/export/publicationPackage";
import { validationCheck } from "./checks";
import { validateMusicXmlStructural } from "./validateMusicXmlArtifact";
import type { ExportValidationCheck } from "./types";

export function validateMxlContainer(bytes: Uint8Array): {
  readonly checks: readonly ExportValidationCheck[];
  readonly diagnostics: readonly ExportDiagnostic[];
} {
  const checks: ExportValidationCheck[] = [];
  const diagnostics: ExportDiagnostic[] = [];

  checks.push(
    validationCheck({
      id: "mxl.zip",
      name: "ZIP archive",
      passed: isValidZipArchive(bytes),
      message: isValidZipArchive(bytes) ? "Valid ZIP archive" : "Invalid ZIP archive",
    })
  );
  if (!isValidZipArchive(bytes)) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.EXPORT_VALIDATION_FORMAT_INVALID,
        "error",
        "MXL container is not a valid ZIP archive",
        []
      )
    );
    return { checks, diagnostics };
  }

  const names = readZipEntryNames(bytes);
  checks.push(
    validationCheck({
      id: "mxl.container",
      name: "Container metadata",
      passed: names.includes("META-INF/container.xml"),
      message: "META-INF/container.xml present",
    })
  );
  checks.push(
    validationCheck({
      id: "mxl.score",
      name: "Score entry",
      passed: names.some((name) => name.endsWith(".xml")),
      message: "Score XML entry present",
    })
  );

  const entries = readZipEntries(bytes);
  const container = entries.get("META-INF/container.xml");
  if (container) {
    const containerXml = new TextDecoder().decode(container);
    checks.push(
      validationCheck({
        id: "mxl.container.rootfile",
        name: "Container rootfile",
        passed: /full-path="[^"]+\.xml"/i.test(containerXml),
        message: "Container references score rootfile",
      })
    );
  }

  const scoreEntry = [...entries.entries()].find(([name]) => name.endsWith(".xml") && name !== "META-INF/container.xml");
  if (scoreEntry) {
    const structural = validateMusicXmlStructural(new TextDecoder().decode(scoreEntry[1]));
    checks.push(...structural.checks);
    diagnostics.push(...structural.diagnostics);
  }

  return { checks, diagnostics: sortExportDiagnostics(diagnostics) };
}

export function validatePublicationManifest(input: {
  manifest: PublicationPackageManifest;
  files: readonly { relativePath: string; bytes: Uint8Array; format: string }[];
}): {
  readonly checks: readonly ExportValidationCheck[];
  readonly diagnostics: readonly ExportDiagnostic[];
} {
  const checks: ExportValidationCheck[] = [];
  const diagnostics: ExportDiagnostic[] = [];

  try {
    serializeCanonical(input.manifest);
    checks.push(
      validationCheck({
        id: "package.manifest.serializable",
        name: "Manifest serializable",
        passed: true,
        message: "Manifest is serializable",
      })
    );
  } catch {
    checks.push(
      validationCheck({
        id: "package.manifest.serializable",
        name: "Manifest serializable",
        passed: false,
        message: "Manifest is not serializable",
      })
    );
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_MANIFEST_INVALID,
        "error",
        "Publication manifest is not serializable",
        []
      )
    );
  }

  const contentFiles = input.files.filter((file) => file.format !== "manifest");
  checks.push(
    validationCheck({
      id: "package.manifest.artifacts",
      name: "Manifest artifact index",
      passed:
        input.manifest.generatedArtifacts.length === contentFiles.length &&
        contentFiles.every((file) =>
          input.manifest.generatedArtifacts.some(
            (artifact) => artifact.relativePath === file.relativePath
          )
        ),
      message: "Manifest indexes package content files",
    })
  );

  for (const file of input.files) {
    const manifestArtifact = input.manifest.generatedArtifacts.find(
      (artifact) => artifact.relativePath === file.relativePath
    );
    const checksumEntry = input.manifest.checksums.find(
      (entry) => entry.path === file.relativePath
    );
    if (!manifestArtifact || !checksumEntry) continue;
    const checksumDiagnostics = verifyArtifactChecksum({
      entry: checksumEntry,
      bytes: file.bytes,
    });
    checks.push(
      validationCheck({
        id: `package.checksum.${file.relativePath}`,
        name: "Checksum",
        passed: checksumDiagnostics.length === 0,
        message:
          checksumDiagnostics.length === 0
            ? `Checksum valid for ${file.relativePath}`
            : `Checksum failed for ${file.relativePath}`,
        entityIds: [file.relativePath],
      })
    );
    diagnostics.push(...checksumDiagnostics);

    const pathValidation = validatePackagePath({
      relativePath: file.relativePath,
      format: file.format,
    });
    checks.push(
      validationCheck({
        id: `package.path.${file.relativePath}`,
        name: "Relative safe path",
        passed: pathValidation.path !== null,
        message:
          pathValidation.path !== null
            ? `Path ${file.relativePath} is safe`
            : `Unsafe package path ${file.relativePath}`,
        entityIds: [file.relativePath],
      })
    );
    diagnostics.push(...pathValidation.diagnostics);
  }

  const duplicateDiagnostics = rejectDuplicatePackagePaths({
    paths: input.files.map((file) => file.relativePath),
  });
  checks.push(
    validationCheck({
      id: "package.duplicatePaths",
      name: "Duplicate paths",
      passed: duplicateDiagnostics.length === 0,
      message:
        duplicateDiagnostics.length === 0
          ? "No duplicate package paths"
          : "Duplicate package paths detected",
    })
  );
  diagnostics.push(...duplicateDiagnostics);

  return { checks, diagnostics: sortExportDiagnostics(diagnostics) };
}

export function validatePublicationPackageArtifact(input: {
  bytes: Uint8Array;
  package?: PublicationPackage;
}): {
  readonly structuralChecks: readonly ExportValidationCheck[];
  readonly semanticChecks: readonly ExportValidationCheck[];
  readonly diagnostics: readonly ExportDiagnostic[];
} {
  const checks: ExportValidationCheck[] = [];
  const diagnostics: ExportDiagnostic[] = [];

  checks.push(
    validationCheck({
      id: "package.zip",
      name: "ZIP archive",
      passed: isValidZipArchive(input.bytes),
      message: isValidZipArchive(input.bytes)
        ? "Valid publication ZIP"
        : "Invalid publication ZIP",
    })
  );

  if (!input.package) {
    return {
      structuralChecks: checks,
      semanticChecks: Object.freeze([]),
      diagnostics: sortExportDiagnostics(diagnostics),
    };
  }

  const manifestValidation = validatePublicationManifest({
    manifest: input.package.manifest,
    files: input.package.files.map((file) => ({
      relativePath: file.relativePath,
      bytes: file.bytes,
      format: file.format,
    })),
  });
  checks.push(...manifestValidation.checks);
  diagnostics.push(...manifestValidation.diagnostics);

  const entries = readZipEntries(input.bytes);
  for (const file of input.package.files) {
    const entry = entries.get(file.relativePath);
    checks.push(
      validationCheck({
        id: `package.entry.${file.relativePath}`,
        name: "Archive entry",
        passed: entry !== undefined,
        message:
          entry !== undefined
            ? `${file.relativePath} present in archive`
            : `${file.relativePath} missing from archive`,
        entityIds: [file.relativePath],
      })
    );
  }

  return {
    structuralChecks: checks,
    semanticChecks: Object.freeze([]),
    diagnostics: sortExportDiagnostics(diagnostics),
  };
}
