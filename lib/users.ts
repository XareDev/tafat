import { getDb } from "./db";
import type { ReportStatus, User } from "./types";

export type StoredUser = User;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function normalizeEmail(raw: string): string {
  return raw.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return EMAIL_RE.test(email) && email.length <= 120;
}

const clamp01 = (n: number) => Math.max(0, Math.min(1, n));

/**
 * Reputation, not a badge.
 *
 * A brand-new account starts at 0.15 — enough to be heard, not enough to be
 * believed. Trust only climbs with time and with reports an operator actually
 * confirmed. This is the honest answer to "what if I create 50 accounts?":
 * fifty fresh accounts are fifty low-trust voices, and corroboration still
 * requires *distinct evidence*, so they cannot manufacture consent.
 */
export function computeTrust(u: Pick<User, "createdAt" | "reportsConfirmed" | "reportsRejected">): number {
  const days = Math.max(0, (Date.now() - Date.parse(u.createdAt)) / 86_400_000);
  const ageScore = clamp01(days / 30);
  const confirmedScore = clamp01(u.reportsConfirmed / 5);
  const rejectPenalty = clamp01(u.reportsRejected / 5);
  return Math.round(clamp01(0.15 + 0.35 * ageScore + 0.4 * confirmedScore - 0.45 * rejectPenalty) * 1000) / 1000;
}

type MemoryShape = { users: Map<string, User> };

const g = globalThis as typeof globalThis & { __tafatUsers?: MemoryShape };

function memory(): MemoryShape {
  return (g.__tafatUsers ??= { users: new Map() });
}

function newId(): string {
  return `usr_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

async function usersCollection() {
  const db = await getDb();
  return db ? db.collection<User>("users") : null;
}

export async function findUserByEmail(email: string): Promise<User | null> {
  const normalized = normalizeEmail(email);
  const col = await usersCollection();
  if (col) {
    const doc = await col.findOne({ email: normalized });
    if (!doc) return null;
    const { _id, ...rest } = doc as User & { _id?: unknown };
    void _id;
    return rest as User;
  }
  for (const u of memory().users.values()) if (u.email === normalized) return u;
  return null;
}

export async function getUser(id: string): Promise<User | null> {
  const col = await usersCollection();
  if (col) {
    const doc = await col.findOne({ id });
    if (!doc) return null;
    const { _id, ...rest } = doc as User & { _id?: unknown };
    void _id;
    return rest as User;
  }
  return memory().users.get(id) ?? null;
}

export interface NewUserInput {
  email: string;
  passwordHash: string;
  displayName: string;
  wilayaCode?: string;
}

export async function createUser(input: NewUserInput): Promise<User> {
  const email = normalizeEmail(input.email);
  if (await findUserByEmail(email)) {
    const err = new Error("Un compte existe déjà avec cet e-mail.");
    (err as Error & { status?: number }).status = 409;
    throw err;
  }

  const user: User = {
    id: newId(),
    email,
    displayName: input.displayName.trim().slice(0, 40) || email.split("@")[0],
    passwordHash: input.passwordHash,
    createdAt: new Date().toISOString(),
    wilayaCode: input.wilayaCode,
    reportsTotal: 0,
    reportsConfirmed: 0,
    reportsRejected: 0,
    trust: 0.15,
  };

  const col = await usersCollection();
  if (col) {
    try {
      await col.createIndex({ email: 1 }, { unique: true });
    } catch {
      // index is an optimisation; the duplicate check above still holds
    }
    await col.insertOne(user);
  } else {
    memory().users.set(user.id, user);
  }
  return user;
}

export async function updateUser(id: string, patch: Partial<User>): Promise<User | null> {
  const existing = await getUser(id);
  if (!existing) return null;
  const next: User = { ...existing, ...patch, id: existing.id, email: existing.email };
  next.trust = computeTrust(next);

  const col = await usersCollection();
  if (col) {
    await col.updateOne({ id }, { $set: next });
  } else {
    memory().users.set(id, next);
  }
  return next;
}

/**
 * Called when an operator confirms or rejects a report. Only the first
 * transition into confirmed/rejected counts, so clicking twice does not farm
 * reputation.
 */
export async function recordOutcome(
  userId: string,
  next: ReportStatus,
  previous: ReportStatus,
): Promise<User | null> {
  if (next === previous) return getUser(userId);
  if (next !== "confirmed" && next !== "rejected") return getUser(userId);

  const user = await getUser(userId);
  if (!user) return null;

  const patch: Partial<User> = {
    reportsConfirmed: user.reportsConfirmed + (next === "confirmed" ? 1 : 0),
    reportsRejected: user.reportsRejected + (next === "rejected" ? 1 : 0),
  };
  return updateUser(userId, patch);
}

/** called on ingest so the profile shows how many reports an account filed */
export async function recordReportFiled(userId: string): Promise<void> {
  const user = await getUser(userId);
  if (!user) return;
  await updateUser(userId, { reportsTotal: user.reportsTotal + 1 });
}
