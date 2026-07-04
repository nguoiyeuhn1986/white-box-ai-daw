import { NextResponse } from "next/server";
import type { OrchestratePayload } from "@/lib/orchestrate";

const STYLE_MAP: Record<string, Record<string, string[]>> = {
  cinematic: {
    strings: ["violin", "viola", "cello"],
    woodwinds: ["flute", "oboe"],
    brass: ["horn", "trumpet"],
    percussion: ["timpani"],
  },
  symphonic: {
    strings: ["violin", "viola", "cello", "contrabass"],
    woodwinds: ["flute", "clarinet", "bassoon"],
    brass: ["horn", "trumpet", "trombone"],
    percussion: ["timpani", "cymbal"],
  },
  minimalist: {
    strings: ["violin"],
    woodwinds: ["flute"],
    brass: [],
    percussion: [],
  },
};

export async function POST(request: Request) {
  const payload = (await request.json()) as OrchestratePayload;

  const styleKey = Object.keys(STYLE_MAP).find((k) =>
    payload.style.toLowerCase().includes(k)
  );
  const template =
    (styleKey ? STYLE_MAP[styleKey] : null) ??
    (payload.density < 30
      ? STYLE_MAP.minimalist
      : payload.density > 80
        ? STYLE_MAP.symphonic
        : STYLE_MAP.cinematic);

  return NextResponse.json({
    assignments: {
      strings: template.strings,
      woodwinds: template.woodwinds,
      brass: template.brass,
      percussion: template.percussion,
    },
    meta: {
      engine: "white-box-mock-llm",
      density: payload.density,
      style: payload.style,
      noteCount: payload.theme.length,
    },
  });
}
