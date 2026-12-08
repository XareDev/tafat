import crypto from "node:crypto";
import { cookies } from "next/headers";
import { getUser, type StoredUser } from "./users";
import type { PublicUser } from "./types";

/**
 * Sessions are stateless: an HMAC-signed payload in an httpOnly cookie.
 * Passwords use scrypt with a per-user salt. No external auth provider, no
 * SMS bill, and nothing that breaks when the demo laptop goes offline.
 *
 * Set AUTH_SECRET in production. Without it the fallback string is used and
 * sessions are forgeable by anyone who reads the repo — acceptable for the
 * hackathon, not for a real deployment. Say that out loud.
 */

const COOKIE = "tafat_session";
const MAX_AGE_S = 30 * 24 * 60 * 60;

function secret(): string {
  return process.env.AUTH_SECRET?.trim() || "tafat-dev-secret-change-me";
}

function b64url(buf: Buffer): string {
  return buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(s: string): Buffer {
  return Buffer.from(s.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

function sign(payload: string): string {
  return b64url(crypto.createHmac("sha256", secret()).update(payload).digest());
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString("hex");
  const hash = crypto.scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${hash}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const [scheme, salt, hash] = stored.split("$");
  if (scheme !== "scrypt" || !salt || !hash) return false;
  const expected = Buffer.from(hash, "hex");
  if (expected.length === 0) return false;
  const candidate = crypto.scryptSync(password, salt, expected.length);
  return candidate.length === expected.length && crypto.timingSafeEqual(candidate, expected);
}

function createToken(userId: string): string {
  const payload = b64url(
    Buffer.from(JSON.stringify({ uid: userId, exp: Date.now() + MAX_AGE_S * 1000 }), "utf8"),
  );
  return `${payload}.${sign(payload)}`;
}

function readToken(token: string | undefined): string | null {
  if (!token) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expected = sign(payload);
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const parsed = JSON.parse(fromB64url(payload).toString("utf8")) as { uid?: string; exp?: number };
    if (!parsed.uid || !parsed.exp || parsed.exp < Date.now()) return null;
    return parsed.uid;
  } catch {
    return null;
  }
}

export function toPublicUser(u: StoredUser): PublicUser {
  const { passwordHash, ...rest } = u;
  void passwordHash;
  return rest;
}

export async function startSession(userId: string): Promise<void> {
  const jar = await cookies();
  jar.set(COOKIE, createToken(userId), {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: MAX_AGE_S,
  });
}

export async function endSession(): Promise<void> {
  const jar = await cookies();
  jar.set(COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
}

export async function sessionUser(): Promise<StoredUser | null> {
  const jar = await cookies();
  const userId = readToken(jar.get(COOKIE)?.value);
  if (!userId) return null;
  return getUser(userId);
}
