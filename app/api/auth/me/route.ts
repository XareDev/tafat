import { NextResponse } from "next/server";
import { sessionUser, toPublicUser } from "@/lib/auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const user = await sessionUser();
  return NextResponse.json({ user: user ? toPublicUser(user) : null });
}
