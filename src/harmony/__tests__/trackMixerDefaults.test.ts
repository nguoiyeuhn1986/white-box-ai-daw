import { describe, expect, it } from "vitest";
import {
  createDefaultTrackChannels,
  defaultTrackChannel,
  resolveTrackChannel,
} from "@/lib/trackMixerDefaults";

describe("trackMixerDefaults", () => {
  it("creates default channel state per orchestra instrument", () => {
    const channels = createDefaultTrackChannels();
    expect(channels.violin1).toBeDefined();
    expect(channels.violin1.volume).toBe(80);
    expect(channels.violin1.bus).toBe("Strings Bus");
  });

  it("resolves missing instrument with defaults", () => {
    const channel = resolveTrackChannel({}, "flute");
    expect(channel.pan).toBe(0);
    expect(channel.record).toBe(false);
    expect(defaultTrackChannel("flute").bus).toBe("Woodwinds Bus");
  });
});
