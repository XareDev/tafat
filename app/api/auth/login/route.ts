import { NextResponse } from "next/server";
import { startSession, toPublicUser, verifyPassword } from "@/lib/auth";
import { findUserByEmail, normalizeEmail } from "@/lib/users";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

/**
 * Tiny in-memory throttle. It stops a script from trying 10 000 passwords in
 * one minute; it is not a substitute for a real rate limiter / WAF in
 * production (and it resets on deploy).
 */
const g = globalThis as typeof globalThis & {
  __tafatLoginAttempts?: Map<string, { count: number; first: number }>;
};
const attempts: Map<string, { count: number; first: number }> = (g.__tafatLoginAttempts ??= new Map());

const WINDOW_MS = 5 * 60 * 1000;
const MAX_ATTEMPTS = 10;

export async function POST(req: Request) {
  let body: { email?: string; password?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Corps JSON invalide" }, { status: 400 });
  }

  const email = normalizeEmail(String(body.email ?? ""));
  const password = String(body.password ?? "");

  const now = Date.now();
  const prev = attempts.get(email);
  const bucket = prev && now - prev.first < WINDOW_MS ? prev : { count: 0, first: now };
  if (bucket.count >= MAX_ATTEMPTS) {
    return NextResponse.json(
      { error: "Trop de tentatives. Réessayez dans quelques minutes." },
      { status: 429 },
    );
  }

  const user = await findUserByEmail(email);
  if (!user || !verifyPassword(password, user.passwordHash)) {
    bucket.count += 1;
    attempts.set(email, bucket);
    // same message either way: do not tell an attacker which e-mails exist
    return NextResponse.json({ error: "E-mail ou mot de passe incorrect." }, { status: 401 });
  }

  attempts.delete(email);
  await startSession(user.id);
  return NextResponse.json({ user: toPublicUser(user) });
}
