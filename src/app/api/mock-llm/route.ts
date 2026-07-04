import { NextResponse } from "next/server";
import type { Tracks } from "@/types/music";

export async function POST(request: Request) {
  const body = await request.json();
  const { density = 80, theme = [], harmony = [] } = body;

  const tracks: Tracks = {
    strings: [],
    woodwinds: [],
    brass: [],
    percussion: [],
  };

  const allNotes = [...theme, ...harmony];

  allNotes.forEach(
    (
      note: { pitch: string; duration: number; velocity: number; time: number },
      i: number
    ) => {
      const base = {
        pitch: note.pitch,
        duration: note.duration,
        velocity: note.velocity,
        time: note.time,
      };

      if (density < 30) {
        tracks.strings.push({
          ...base,
          id: crypto.randomUUID(),
          instrument: "Piano",
          track: "strings",
        });
        return;
      }

      if (i % 2 === 0) {
        tracks.strings.push({
          ...base,
          id: crypto.randomUUID(),
          instrument: i % 4 === 0 ? "Violin" : "Cello",
          track: "strings",
        });
      }
      if (density > 40 && i % 3 === 0) {
        tracks.woodwinds.push({
          ...base,
          id: crypto.randomUUID(),
          instrument: "Flute",
          track: "woodwinds",
        });
      }
      if (density > 50 && i % 4 === 0) {
        tracks.brass.push({
          ...base,
          id: crypto.randomUUID(),
          instrument: "Horn",
          track: "brass",
        });
      }
      if (density > 60 && i % 2 === 1) {
        tracks.percussion.push({
          ...base,
          id: crypto.randomUUID(),
          pitch: "C3",
          duration: 0.25,
          instrument: "Timpani",
          track: "percussion",
          velocity: 90,
        });
      }
    }
  );

  return NextResponse.json(tracks);
}
