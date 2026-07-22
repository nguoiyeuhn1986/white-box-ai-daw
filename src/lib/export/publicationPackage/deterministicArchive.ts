/**
 * Phase 7.7 — Deterministic ZIP archive writer (store method).
 */

import {
  EXPORT_DIAGNOSTIC_CODES,
  exportDiagnostic,
  type ExportDiagnostic,
} from "@/lib/export/diagnostics";

export type DeterministicZipEntry = {
  readonly relativePath: string;
  readonly bytes: Uint8Array;
};

const ZIP_EOCD_SIGNATURE = 0x06054b50;
const ZIP_CENTRAL_SIGNATURE = 0x02014b50;
const ZIP_LOCAL_SIGNATURE = 0x04034b50;

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i += 1) {
    crc ^= bytes[i]!;
    for (let bit = 0; bit < 8; bit += 1) {
      const mask = -(crc & 1);
      crc = (crc >>> 1) ^ (0xedb88320 & mask);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function writeUint16LE(value: number): Uint8Array {
  return Uint8Array.from([value & 0xff, (value >>> 8) & 0xff]);
}

function writeUint32LE(value: number): Uint8Array {
  return Uint8Array.from([
    value & 0xff,
    (value >>> 8) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 24) & 0xff,
  ]);
}

function concatBytes(chunks: readonly Uint8Array[]): Uint8Array {
  const total = chunks.reduce((sum, chunk) => sum + chunk.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.length;
  }
  return out;
}


function encodePath(path: string): Uint8Array {
  return new TextEncoder().encode(path);
}

export function buildDeterministicZipArchive(input: {
  entries: readonly DeterministicZipEntry[];
}): { readonly bytes: Uint8Array; readonly diagnostics: readonly ExportDiagnostic[] } {
  const diagnostics: ExportDiagnostic[] = [];
  const sorted = [...input.entries].sort((a, b) =>
    a.relativePath.localeCompare(b.relativePath)
  );

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of sorted) {
    const pathBytes = encodePath(entry.relativePath);
    const checksum = crc32(entry.bytes);
    const localMeta = [
      writeUint16LE(20),
      writeUint16LE(0),
      writeUint16LE(0),
      writeUint16LE(0),
      writeUint16LE(0),
      writeUint32LE(checksum),
      writeUint32LE(entry.bytes.length),
      writeUint32LE(entry.bytes.length),
      writeUint16LE(pathBytes.length),
      writeUint16LE(0),
    ];
    const localHeader = concatBytes([
      writeUint32LE(ZIP_LOCAL_SIGNATURE),
      ...localMeta,
      pathBytes,
      entry.bytes,
    ]);
    localParts.push(localHeader);

    const centralHeader = concatBytes([
      writeUint32LE(ZIP_CENTRAL_SIGNATURE),
      writeUint16LE(20),
      writeUint16LE(20),
      ...localMeta,
      writeUint16LE(0),
      writeUint16LE(0),
      writeUint32LE(0),
      writeUint32LE(offset),
      pathBytes,
    ]);
    centralParts.push(centralHeader);
    offset += localHeader.length;
  }

  const centralDirectory = concatBytes(centralParts);
  const endRecord = concatBytes([
    writeUint32LE(ZIP_EOCD_SIGNATURE),
    writeUint16LE(0),
    writeUint16LE(0),
    writeUint16LE(sorted.length),
    writeUint16LE(sorted.length),
    writeUint32LE(centralDirectory.length),
    writeUint32LE(offset),
    writeUint16LE(0),
  ]);

  if (sorted.length === 0) {
    diagnostics.push(
      exportDiagnostic(
        EXPORT_DIAGNOSTIC_CODES.PUBLICATION_ARCHIVE_FAILED,
        "error",
        "Cannot build an empty publication archive",
        []
      )
    );
  }

  return {
    bytes: concatBytes([...localParts, centralDirectory, endRecord]),
    diagnostics,
  };
}

export function isValidZipArchive(bytes: Uint8Array): boolean {
  if (bytes.length < 22) return false;
  for (let i = bytes.length - 22; i >= 0; i -= 1) {
    if (
      bytes[i] === 0x50 &&
      bytes[i + 1] === 0x4b &&
      bytes[i + 2] === 0x05 &&
      bytes[i + 3] === 0x06
    ) {
      return true;
    }
  }
  return false;
}

export function readZipEntryNames(bytes: Uint8Array): string[] {
  const names: string[] = [];
  let offset = 0;
  while (offset + 30 <= bytes.length) {
    if (
      bytes[offset] !== 0x50 ||
      bytes[offset + 1] !== 0x4b ||
      bytes[offset + 2] !== 0x03 ||
      bytes[offset + 3] !== 0x04
    ) {
      break;
    }
    const nameLength = bytes[offset + 26]! | (bytes[offset + 27]! << 8);
    const extraLength = bytes[offset + 28]! | (bytes[offset + 29]! << 8);
    const dataLength =
      bytes[offset + 18]! |
      (bytes[offset + 19]! << 8) |
      (bytes[offset + 20]! << 16) |
      (bytes[offset + 21]! << 24);
    const nameStart = offset + 30;
    const nameBytes = bytes.slice(nameStart, nameStart + nameLength);
    names.push(new TextDecoder().decode(nameBytes));
    offset = nameStart + nameLength + extraLength + dataLength;
  }
  return names.sort();
}

export function readZipEntries(
  bytes: Uint8Array
): ReadonlyMap<string, Uint8Array> {
  const entries = new Map<string, Uint8Array>();
  let offset = 0;
  while (offset + 30 <= bytes.length) {
    if (
      bytes[offset] !== 0x50 ||
      bytes[offset + 1] !== 0x4b ||
      bytes[offset + 2] !== 0x03 ||
      bytes[offset + 3] !== 0x04
    ) {
      break;
    }
    const nameLength = bytes[offset + 26]! | (bytes[offset + 27]! << 8);
    const extraLength = bytes[offset + 28]! | (bytes[offset + 29]! << 8);
    const dataLength =
      bytes[offset + 18]! |
      (bytes[offset + 19]! << 8) |
      (bytes[offset + 20]! << 16) |
      (bytes[offset + 21]! << 24);
    const nameStart = offset + 30;
    const name = new TextDecoder().decode(
      bytes.slice(nameStart, nameStart + nameLength)
    );
    const dataStart = nameStart + nameLength + extraLength;
    entries.set(name, bytes.slice(dataStart, dataStart + dataLength));
    offset = dataStart + dataLength;
  }
  return entries;
}
