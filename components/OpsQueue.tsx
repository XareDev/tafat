"use client";

import { useState } from "react";
import type { Report } from "@/lib/types";

const STATUS_STYLE: Record<string, string> = {
  confirmed: "border-danger/40 bg-danger/10 text-danger",
  probable: "border-amber/40 bg-amber/10 text-amber",
  pending: "border-line bg-panel2 text-mist",
  rejected: "border-line bg-panel2 text-mist/60",
};

const STATUS_LABEL: Record<string, string> = {
  confirmed: "CONFIRMÉ",
  probable: "À VÉRIFIER",
  pending: "FAIBLE",
  rejected: "REJETÉ",
};

function timeOf(iso: string) {
  return new Date(iso).toLocaleTimeString("fr-FR", { hour: "2-digit", minute: "2-digit" });
}

export interface OpsQueueProps {
  reports: Report[];
  onStatus: (id: string, status: "confirmed" | "rejected") => void;
}

export default function OpsQueue({ reports, onStatus }: OpsQueueProps) {
  const [open, setOpen] = useState<string | null>(null);
  const [explanations, setExplanations] = useState<Record<string, { fr: string; ar: string }>>({});
  const [lang, setLang] = useState<"fr" | "ar">("fr");

  const sorted = [...reports].sort((a, b) => b.score - a.score).slice(0, 60);
  const confirmed = reports.filter((r) => r.status === "confirmed").length;
  const rejected = reports.filter((r) => r.status === "rejected").length;
  const bots = reports.filter((r) => r.status === "rejected" && r.features.some((f) => f.key === "text_dup" && f.value > 0)).length;

  async function explain(r: Report) {
    if (explanations[r.id]) {
      setOpen(open === r.id ? null : r.id);
      return;
    }
    const res = await fetch("/api/assistant", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reportId: r.id, lang }),
    });
    const data = await res.json();
    if (res.ok) {
      setExplanations((prev) => ({ ...prev, [r.id]: { fr: data.text, ar: data.text } }));
      setOpen(r.id);
    }
  }

  return (
    <div className="flex flex-col gap-3">
      <div className="grid grid-cols-4 gap-2">
        {[
          { k: "Total", v: reports.length, c: "text-paper" },
          { k: "Confirmés", v: confirmed, c: "text-danger" },
          { k: "Rejetés", v: rejected, c: "text-mist" },
          { k: "Bots", v: bots, c: "text-amber" },
        ].map((s) => (
          <div key={s.k} className="card px-2 py-2 text-center">
            <div className={`text-lg font-bold ${s.c}`}>{s.v}</div>
            <div className="text-[10px] uppercase tracking-wide text-mist">{s.k}</div>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold">File de tri</h2>
        <div className="flex overflow-hidden rounded-lg border border-line">
          {(["fr", "ar"] as const).map((l) => (
            <button
              key={l}
              onClick={() => setLang(l)}
              className={`px-2 py-1 text-[10px] font-semibold uppercase ${
                lang === l ? "bg-ember text-ink" : "bg-panel2/60 text-mist"
              }`}
            >
              {l === "fr" ? "FR" : "AR"}
            </button>
          ))}
        </div>
      </div>

      <div className="flex max-h-[62vh] flex-col gap-2 overflow-y-auto pr-1 scroll-thin">
        {sorted.length === 0 && (
          <div className="card p-6 text-center text-xs text-mist">
            Aucun signalement. Lancez le scénario de démonstration.
          </div>
        )}

        {sorted.map((r) => {
          const pct = Math.round(r.score * 100);
          const top = [...r.features]
            .sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution))
            .slice(0, 4);
          const isOpen = open === r.id;
          const ex = explanations[r.id];

          return (
            <div
              key={r.id}
              className={`card p-3 transition ${r.status === "confirmed" ? "border-danger/30" : ""}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <span className={`chip ${STATUS_STYLE[r.status]}`}>{STATUS_LABEL[r.status]}</span>
                    <span className="text-[10px] text-mist">{timeOf(r.createdAt)}</span>
                    <span className="text-[10px] text-mist">{r.region ? r.region.name : "hors zone"}</span>
                  </div>
                  <p className="mt-1 truncate text-xs text-paper/90">
                    {r.text || <span className="text-mist">(sans description)</span>}
                  </p>
                </div>
                <div className="shrink-0 text-right">
                  <div
                    className={`text-lg font-bold leading-none ${
                      pct >= 85 ? "text-danger" : pct >= 55 ? "text-amber" : "text-mist"
                    }`}
                  >
                    {pct}
                    <span className="text-[10px]">%</span>
                  </div>
                  <div className="text-[9px] uppercase text-mist">confiance</div>
                </div>
              </div>

              <div className="mt-2 space-y-1">
                {top.map((f) => (
                  <div key={f.key} className="flex items-center gap-2">
                    <span className="w-32 shrink-0 truncate text-[10px] text-mist">{f.labelFr}</span>
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-ink2">
                      <div
                        className={`h-full rounded-full ${f.contribution >= 0 ? "bg-ok/70" : "bg-danger/70"}`}
                        style={{ width: `${Math.min(100, (Math.abs(f.contribution) / 1.6) * 100)}%` }}
                      />
                    </div>
                    <span
                      className={`w-8 shrink-0 text-right font-mono text-[10px] ${
                        f.contribution >= 0 ? "text-ok" : "text-danger"
                      }`}
                    >
                      {f.contribution >= 0 ? "+" : ""}
                      {f.contribution.toFixed(1)}
                    </span>
                  </div>
                ))}
              </div>

              <div className="mt-2 flex flex-wrap items-center gap-1.5">
                {r.media?.hasVideo && <span className="chip border-ok/30 bg-ok/10 text-ok">vidéo</span>}
                {r.media?.reused && <span className="chip border-danger/30 bg-danger/10 text-danger">vidéo recyclée</span>}
                {r.deviceDistanceM != null && (
                  <span className="chip">
                    téléphone {r.deviceDistanceM < 1000 ? `${r.deviceDistanceM} m` : `${(r.deviceDistanceM / 1000).toFixed(1)} km`}
                  </span>
                )}
                {r.weather && <span className="chip">FWI {r.weather.fwi}</span>}
                <span className="chip">GPS ±{Math.round(r.accuracyM ?? 0)} m</span>
              </div>

              <div className="mt-2 flex items-center gap-2">
                {r.status !== "confirmed" && (
                  <button onClick={() => onStatus(r.id, "confirmed")} className="btn-ok px-2 py-1 text-[11px]">
                    Confirmer
                  </button>
                )}
                {r.status !== "rejected" && (
                  <button onClick={() => onStatus(r.id, "rejected")} className="btn-danger px-2 py-1 text-[11px]">
                    Rejeter
                  </button>
                )}
                <button onClick={() => explain(r)} className="btn-ghost px-2 py-1 text-[11px]">
                  Expliquer
                </button>
                {r.notes && r.notes.length > 0 && (
                  <span className="ml-auto text-[10px] text-mist">{r.notes.length} note(s)</span>
                )}
              </div>

              {isOpen && ex && (
                <div className="mt-2 rounded-lg border border-line bg-ink2 p-2 text-[11px] leading-relaxed text-paper/85">
                  {ex.fr}
                </div>
              )}
              {isOpen && r.notes && r.notes.length > 0 && (
                <ul className="mt-2 list-inside list-disc text-[10px] text-amber">
                  {r.notes.map((n, i) => (
                    <li key={i}>{n}</li>
                  ))}
                </ul>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}
