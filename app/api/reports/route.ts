import { NextResponse } from "next/server";
import { sessionUser } from "@/lib/auth";
import { IngestError, ingestReport } from "@/lib/ingest";
import { getStore } from "@/lib/store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const store = await getStore();
  const [reports, ignitions] = await Promise.all([
    store.listReports({ limit: 200 }),
    store.listIgnitions(20),
  ]);
  return NextResponse.json({
    store: store.kind,
    reports,
    ignitions,
    firmsConfigured: Boolean(process.env.FIRMS_MAP_KEY),
    now: new Date().toISOString(),
  });
}

export async function POST(req: Request) {
  try {
    const body = await req.json();
    const user = await sessionUser();
    const result = await ingestReport(body, {
      actor: user ? { userId: user.id, trust: user.trust } : undefined,
    });
    return NextResponse.json(result, { status: 201 });
  } catch (err) {
    if (err instanceof IngestError) {
      return NextResponse.json({ error: err.message }, { status: err.status });
    }
    console.error("[tafat] ingest failed:", err);
    return NextResponse.json({ error: "Échec de l'ingestion" }, { status: 500 });
  }
}
