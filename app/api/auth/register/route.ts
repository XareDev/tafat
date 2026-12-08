import { NextResponse } from "next/server";
import { hashPassword, startSession, toPublicUser } from "@/lib/auth";
import { createUser, findUserByEmail, isValidEmail, normalizeEmail } from "@/lib/users";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  let body: { email?: string; password?: string; displayName?: string; wilayaCode?: string };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Corps JSON invalide" }, { status: 400 });
  }

  const email = normalizeEmail(String(body.email ?? ""));
  const password = String(body.password ?? "");

  if (!isValidEmail(email)) {
    return NextResponse.json({ error: "Adresse e-mail invalide." }, { status: 400 });
  }
  if (password.length < 8) {
    return NextResponse.json(
      { error: "Mot de passe trop court : 8 caractères minimum." },
      { status: 400 },
    );
  }
  if (password.length > 200) {
    return NextResponse.json({ error: "Mot de passe trop long." }, { status: 400 });
  }
  if (await findUserByEmail(email)) {
    return NextResponse.json(
      { error: "Un compte existe déjà avec cet e-mail." },
      { status: 409 },
    );
  }

  try {
    const user = await createUser({
      email,
      passwordHash: hashPassword(password),
      displayName: String(body.displayName ?? ""),
      wilayaCode: body.wilayaCode ? String(body.wilayaCode).slice(0, 4) : undefined,
    });
    await startSession(user.id);
    return NextResponse.json({ user: toPublicUser(user) }, { status: 201 });
  } catch (err) {
    const status = (err as { status?: number }).status ?? 500;
    console.error("[tafat] register failed:", err);
    return NextResponse.json(
      { error: status === 409 ? "Un compte existe déjà avec cet e-mail." : "Création impossible" },
      { status },
    );
  }
}
