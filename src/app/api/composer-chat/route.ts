import { NextResponse } from "next/server";
import type { ComposerChatRequest } from "@/types/composerChatApi";
import { resolveComposerChatTurn } from "@/lib/composerChatServer";

export async function POST(request: Request) {
  try {
    const body = (await request.json()) as ComposerChatRequest;
    if (!body?.messages || !Array.isArray(body.messages) || !body.scoreContext) {
      return NextResponse.json({ error: "Invalid request" }, { status: 400 });
    }

    const result = await resolveComposerChatTurn(body);
    return NextResponse.json(result);
  } catch (err) {
    console.error("composer-chat error:", err);
    return NextResponse.json({ error: "Composer chat failed" }, { status: 500 });
  }
}
