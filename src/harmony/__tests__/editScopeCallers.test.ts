import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";

/**
 * Structural audit: every production caller of resolveEditScope() must pass
 * layoutMode explicitly, so Full Score vs. Current Part scope summaries can
 * never silently diverge across the app (Score Editor header, top
 * workstation scope banner, etc.). Test files are excluded — they
 * intentionally exercise both the explicit and default-omitted paths.
 */
function collectSourceFiles(rootDir: string): string[] {
  const files: string[] = [];
  const stack = [rootDir];
  while (stack.length > 0) {
    const dir = stack.pop()!;
    for (const entry of readdirSync(dir)) {
      const fullPath = join(dir, entry);
      const stat = statSync(fullPath);
      if (stat.isDirectory()) {
        if (entry === "__tests__" || entry === "node_modules") continue;
        stack.push(fullPath);
        continue;
      }
      if (
        (entry.endsWith(".ts") || entry.endsWith(".tsx")) &&
        !entry.endsWith(".test.ts") &&
        !entry.endsWith(".test.tsx")
      ) {
        files.push(fullPath);
      }
    }
  }
  return files;
}

function findResolveEditScopeCallBlocks(source: string): string[] {
  const blocks: string[] = [];
  const marker = "resolveEditScope({";
  let searchFrom = 0;
  while (true) {
    const start = source.indexOf(marker, searchFrom);
    if (start === -1) break;
    let depth = 0;
    let end = start + marker.length - 1;
    for (; end < source.length; end++) {
      if (source[end] === "{") depth++;
      if (source[end] === "}") {
        depth--;
        if (depth === 0) break;
      }
    }
    blocks.push(source.slice(start, end + 1));
    searchFrom = end + 1;
  }
  return blocks;
}

describe("resolveEditScope callers stay layoutMode-consistent", () => {
  it("4. every production caller of resolveEditScope() passes layoutMode explicitly", () => {
    const srcRoot = join(process.cwd(), "src");
    const files = collectSourceFiles(srcRoot).filter(
      (file) => !file.includes(`${join("src", "lib", "workstation", "editScope.ts")}`)
    );

    const callersWithoutLayoutMode: { file: string; block: string }[] = [];
    let totalCallers = 0;

    for (const file of files) {
      const source = readFileSync(file, "utf8");
      if (!source.includes("resolveEditScope(")) continue;

      const blocks = findResolveEditScopeCallBlocks(source);
      for (const block of blocks) {
        totalCallers += 1;
        if (!block.includes("layoutMode")) {
          callersWithoutLayoutMode.push({ file, block });
        }
      }
    }

    // Sanity check: this audit must actually be scanning real call sites
    // (ScoreEditorHeader.tsx, EditScopeBanner.tsx) and not silently pass
    // because nothing was found.
    expect(totalCallers).toBeGreaterThanOrEqual(2);
    expect(callersWithoutLayoutMode).toEqual([]);
  });

  it("both known production callers are present and layoutMode-aware", () => {
    const scoreEditorHeader = readFileSync(
      join(process.cwd(), "src/components/notation/ScoreEditorHeader.tsx"),
      "utf8"
    );
    const editScopeBanner = readFileSync(
      join(process.cwd(), "src/components/workstation/EditScopeBanner.tsx"),
      "utf8"
    );

    for (const source of [scoreEditorHeader, editScopeBanner]) {
      const blocks = findResolveEditScopeCallBlocks(source);
      expect(blocks.length).toBeGreaterThan(0);
      for (const block of blocks) {
        expect(block).toContain("layoutMode");
      }
    }
  });
});
