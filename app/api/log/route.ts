// Lightweight usage logging: each finished night is written to the server logs (visible in Vercel > Logs).
import { NextResponse } from "next/server";

export const runtime = "nodejs";

export async function POST(req: Request) {
  try {
    const body = await req.json();
    console.log("[lastdoor:usage]", JSON.stringify({ at: new Date().toISOString(), ...body }).slice(0, 2000));
  } catch {}
  return NextResponse.json({ ok: true });
}
