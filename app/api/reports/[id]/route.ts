import { NextResponse } from "next/server";
import { publish } from "@/lib/bus";
import { explain } from "@/lib/i18n";
import { getStore } from "@/lib/store";
import { recordOutcome } from "@/lib/users";
import type { ReportStatus } from "@/lib/types";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ALLOWED: ReportStatus[] = ["pending", "probable", "confirmed", "rejected"];

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const store = await getStore();
  const report = await store.getReport(id);
  if (!report) return NextResponse.json({ error: "not found" }, { status: 404 });
  return NextResponse.json({ report, explanation: explain(report, "fr") });
}

export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  let body: { status?: ReportStatus };
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "bad json" }, { status: 400 });
  }
  if (!body.status || !ALLOWED.includes(body.status)) {
    return NextResponse.json({ error: "status invalide" }, { status: 400 });
  }

  const store = await getStore();
  const before = await store.getReport(id);
  if (!before) return NextResponse.json({ error: "not found" }, { status: 404 });

  const report = await store.updateReport(id, { status: body.status });
  if (!report) return NextResponse.json({ error: "not found" }, { status: 404 });

  // reputation follows operator decisions, not self-declared accuracy
  if (report.userId) {
    await recordOutcome(report.userId, report.status, before.status).catch(() => undefined);
  }

  publish({ type: "status", data: report });
  return NextResponse.json({ report });
}
