import { describe, expect, it } from "vitest";
import { WORKSTATION_MODULES, moduleMeta } from "@/modules/registry";
import {
  LayoutCache,
  fingerprintNotes,
  estimateMeasureCount,
  workerAvailable,
} from "@/modules/performance";

describe("module registry", () => {
  it("lists all PART 12 workstation modules", () => {
    const ids = WORKSTATION_MODULES.map((m) => m.id);
    expect(ids).toContain("explorer");
    expect(ids).toContain("trackManager");
    expect(ids).toContain("timeline");
    expect(ids).toContain("harmonyTimeline");
    expect(ids).toContain("compositionGraph");
    expect(ids).toContain("inspector");
    expect(ids).toContain("aiCommandCenter");
    expect(ids).toContain("taskCenter");
    expect(ids).toContain("versionManager");
    expect(ids).toContain("mixer");
    expect(ids).toContain("scoreEditor");
    expect(ids).toContain("statusBar");
    expect(WORKSTATION_MODULES.length).toBe(12);
  });

  it("resolves module metadata by id", () => {
    expect(moduleMeta("statusBar")?.label).toBe("Status Bar");
  });
});

describe("performance layoutCache", () => {
  it("caches layout results by fingerprint", () => {
    const cache = new LayoutCache<number>();
    const key = fingerprintNotes(
      [{ id: "a", time: 0, pitch: "C4", duration: 1 }],
      4,
      8
    );
    cache.set(key, 42);
    expect(cache.get(key)).toBe(42);
  });
});

describe("performance layoutWorker", () => {
  it("estimates measure count from serializable notes", () => {
    const count = estimateMeasureCount(
      [
        {
          id: "n1",
          pitch: "C4",
          time: 0,
          duration: 1,
          velocity: 90,
          instrument: "violin1",
        },
        {
          id: "n2",
          pitch: "D4",
          time: 5,
          duration: 1,
          velocity: 90,
          instrument: "violin1",
        },
      ],
      4,
      4
    );
    expect(count).toBeGreaterThanOrEqual(2);
  });

  it("reports worker availability", () => {
    expect(typeof workerAvailable()).toBe("boolean");
  });
});
