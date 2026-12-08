"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { haversineM } from "@/lib/geo";
import { flushQueue, queueReport, queuedCount } from "@/lib/offlineQueue";
import type { FirmsDetection, GeoPoint, Ignition, PublicUser, Report, ReportKind } from "@/lib/types";
import AuthPanel from "./AuthPanel";
import OpsQueue from "./OpsQueue";
import ReportSheet from "./ReportSheet";

const FireMap = dynamic(() => import("./FireMap"), {
  ssr: false,
  loading: () => <div className="grid h-full place-items-center text-xs text-mist">Chargement de la carte…</div>,
});

const DEMO: GeoPoint = { lat: 36.68, lng: 4.12 };

type Risk = {
  weather: { tempC: number; rh: number; windSpeedKmh: number; windFromDeg: number; rain24hMm: number; fwi: number; fetchedAt: string };
  level: string;
  openIncidents: number;
};

const STATUS_CHIP: Record<string, string> = {
  confirmed: "border-danger/40 bg-danger/10 text-danger",
  probable: "border-amber/40 bg-amber/10 text-amber",
  pending: "border-line bg-panel2 text-mist",
  rejected: "border-line bg-panel2 text-mist/50",
};

export default function Console() {
  const [tab, setTab] = useState<"citizen" | "ops">("citizen");
  const [reports, setReports] = useState<Report[]>([]);
  const [ignitions, setIgnitions] = useState<Ignition[]>([]);
  const [firms, setFirms] = useState<FirmsDetection[]>([]);
  const [storeKind, setStoreKind] = useState<string>("…");
  const [firmsConfigured, setFirmsConfigured] = useState(false);

  const [me, setMe] = useState<GeoPoint | null>(null);
  const [pin, setPin] = useState<GeoPoint | null>(null);
  const [sheet, setSheet] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [banner, setBanner] = useState<string | null>(null);

  const [alertsOn, setAlertsOn] = useState(false);
  const [live, setLive] = useState(false);
  const [sat, setSat] = useState(false);
  const [risk, setRisk] = useState<Risk | null>(null);

  const [account, setAccount] = useState<PublicUser | null>(null);
  const [authOpen, setAuthOpen] = useState(false);
  const [pending, setPending] = useState(0);

  const anonRef = useRef("");
  const meRef = useRef<GeoPoint | null>(null);
  const alertsRef = useRef(false);
  meRef.current = me;
  alertsRef.current = alertsOn;

  function mergeReport(r: Report) {
    setReports((prev) =>
      prev.some((x) => x.id === r.id) ? prev.map((x) => (x.id === r.id ? r : x)) : [r, ...prev].slice(0, 300),
    );
  }

  async function refresh() {
    try {
      const [rep, fir] = await Promise.all([
        fetch("/api/reports", { cache: "no-store" }).then((r) => r.json()),
        fetch("/api/firms", { cache: "no-store" }).then((r) => r.json()),
      ]);
      setReports(rep.reports ?? []);
      setIgnitions(rep.ignitions ?? []);
      setStoreKind(rep.store ?? "?");
      setFirmsConfigured(Boolean(rep.firmsConfigured));
      if (fir?.detections) setFirms(fir.detections);
    } catch {
      setError("Serveur injoignable");
    }
  }

  async function fetchRisk(p: GeoPoint) {
    try {
      const res = await fetch(`/api/risk?lat=${p.lat}&lng=${p.lng}`, { cache: "no-store" });
      if (res.ok) setRisk(await res.json());
    } catch {
      /* risk card is cosmetic if offline */
    }
  }

  useEffect(() => {
    let id = localStorage.getItem("tafat.anon");
    if (!id) {
      id = `u_${Math.random().toString(36).slice(2, 12)}`;
      localStorage.setItem("tafat.anon", id);
    }
    anonRef.current = id;
    void refresh();
    void fetchRisk(DEMO);
    void fetch("/api/auth/me", { cache: "no-store" })
      .then((r) => r.json())
      .then((d) => setAccount(d.user ?? null))
      .catch(() => undefined);
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);

  // offline report queue: show the backlog, flush it when the network returns
  useEffect(() => {
    let alive = true;

    const sync = async () => {
      const before = await queuedCount();
      if (!alive) return;
      setPending(before);
      if (before > 0 && navigator.onLine) {
        const r = await flushQueue();
        if (!alive) return;
        setPending(r.remaining);
        if (r.sent > 0) {
          setNotice(
            `${r.sent} signalement(s) enregistré(s) hors-ligne envoyé(s) au retour du réseau.`,
          );
          void refresh();
        }
      }
    };

    void sync();
    const onOnline = () => void sync();
    window.addEventListener("online", onOnline);
    return () => {
      alive = false;
      window.removeEventListener("online", onOnline);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // live stream
  useEffect(() => {
    const es = new EventSource("/api/stream");
    es.onopen = () => setLive(true);
    es.onerror = () => setLive(false);

    es.addEventListener("report", (ev) => {
      const r = JSON.parse((ev as MessageEvent).data) as Report;
      mergeReport(r);
      if (r.status === "confirmed" && alertsRef.current && meRef.current) {
        const d = haversineM(meRef.current, { lat: r.lat, lng: r.lng });
        if (d < 25_000) {
          const msg = `Foyer confirmé à ${(d / 1000).toFixed(1)} km${r.region ? ` — ${r.region.name}` : ""}`;
          setBanner(msg);
          try {
            new Notification("TAFAT — alerte de zone", { body: msg });
          } catch {
            /* notifications are best-effort */
          }
        }
      }
    });

    es.addEventListener("ignition", (ev) => {
      const i = JSON.parse((ev as MessageEvent).data) as Ignition;
      setIgnitions((prev) =>
        prev.some((x) => x.id === i.id) ? prev.map((x) => (x.id === i.id ? i : x)) : [i, ...prev].slice(0, 20),
      );
    });

    es.addEventListener("status", (ev) => {
      mergeReport(JSON.parse((ev as MessageEvent).data) as Report);
    });

    return () => es.close();
  }, []);

  // Polling safety net. The SSE bus lives in one server instance: on a
  // serverless host, a report handled by another lambda never reaches this
  // stream. A slow refresh keeps the console honest across instances, and
  // covers proxies that silently drop long-lived connections.
  useEffect(() => {
    const id = setInterval(() => void refresh(), 15_000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => setNotice(null), 9000);
    return () => clearTimeout(t);
  }, [notice]);

  function locate(): Promise<GeoPoint | null> {
    return new Promise((resolve) => {
      if (!navigator.geolocation) {
        setError("Géolocalisation indisponible sur cet appareil");
        resolve(null);
        return;
      }
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          const p = { lat: pos.coords.latitude, lng: pos.coords.longitude };
          setMe(p);
          void fetchRisk(p);
          resolve(p);
        },
        () => {
          setError("Position refusée — vous pouvez placer le point à la main");
          resolve(null);
        },
        { enableHighAccuracy: true, timeout: 8000, maximumAge: 30_000 },
      );
    });
  }

  async function enableAlerts() {
    const p = await locate();
    if (!p) return;
    setAlertsOn(true);
    try {
      await Notification.requestPermission();
    } catch {
      /* ignore */
    }
    try {
      const res = await fetch(`/api/alerts?lat=${p.lat}&lng=${p.lng}&r=25000`).then((r) => r.json());
      if (res.alerts?.length) setBanner(`${res.alerts.length} foyer(s) confirmé(s) à moins de 25 km`);
      else setNotice("Aucune alerte dans un rayon de 25 km. Vous serez prévenu en direct.");
    } catch {
      setNotice("Alertes activées.");
    }
  }

  async function submitReport(payload: {
    kind: ReportKind;
    text: string;
    media?: { hasVideo: boolean; videoHash?: string; durationS?: number; frameDataUrl?: string };
  }) {
    if (!pin) {
      setError("Placez d'abord le point sur la carte");
      return;
    }

    const body = {
      anonId: anonRef.current,
      lat: pin.lat,
      lng: pin.lng,
      accuracyM: 20,
      deviceLat: me?.lat,
      deviceLng: me?.lng,
      kind: payload.kind,
      text: payload.text,
      media: payload.media,
    };

    const saveOffline = async () => {
      const ok = await queueReport(body);
      if (!ok) {
        setError("Hors réseau et stockage local indisponible. Réessayez près du réseau.");
        return;
      }
      setSheet(false);
      setPin(null);
      setPending(await queuedCount());
      setNotice(
        "Hors réseau : signalement enregistré sur l'appareil. Il partira automatiquement dès le retour du signal.",
      );
    };

    // do not wait for a request that physically cannot leave the device
    if (typeof navigator !== "undefined" && navigator.onLine === false) {
      setError(null);
      await saveOffline();
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/reports", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Envoi refusé");
      } else {
        mergeReport(data.report as Report);
        setSheet(false);
        setPin(null);
        setNotice(data.explanationFr);
      }
    } catch {
      await saveOffline();
    } finally {
      setBusy(false);
    }
  }

  async function flushNow() {
    const r = await flushQueue();
    setPending(r.remaining);
    if (r.sent > 0) {
      setNotice(`${r.sent} signalement(s) envoyé(s).`);
      void refresh();
    } else if (r.remaining > 0) {
      setNotice("Toujours hors réseau — les signalements restent enregistrés.");
    }
  }

  async function setStatus(id: string, status: "confirmed" | "rejected") {
    const res = await fetch(`/api/reports/${id}`, {
      method: "PATCH",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status }),
    });
    const data = await res.json();
    if (res.ok && data.report) {
      mergeReport(data.report as Report);
      // my own reputation may just have moved — pull the fresh profile
      const report = data.report as Report;
      if (account && report.userId === account.id) {
        void fetch("/api/auth/me", { cache: "no-store" })
          .then((r) => r.json())
          .then((d) => setAccount(d.user ?? null))
          .catch(() => undefined);
      }
    }
  }

  async function simulate(mode: "bot" | "replay") {
    setBusy(true);
    setNotice(null);
    try {
      const res = await fetch("/api/simulate", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode, lat: DEMO.lat, lng: DEMO.lng }),
      });
      const data = await res.json();
      setNotice(
        mode === "bot"
          ? `${data.created} signalements bots injectés — le filtre les rejette, regardez la file.`
          : `Scénario rejoué : ${data.created} signalements, ${data.ignitions} foyer(s) triangulé(s).`,
      );
      await refresh();
    } catch {
      setError("Simulation impossible");
    } finally {
      setBusy(false);
    }
  }

  async function downloadPack() {
    try {
      const p = me ?? DEMO;
      const [a, r] = await Promise.all([
        fetch(`/api/alerts?lat=${p.lat}&lng=${p.lng}&r=40000`).then((x) => x.json()),
        fetch("/api/reports").then((x) => x.json()),
      ]);
      localStorage.setItem(
        "tafat.pack.v1",
        JSON.stringify({
          savedAt: new Date().toISOString(),
          centre: p,
          alerts: a.alerts ?? [],
          reports: (r.reports ?? []).slice(0, 60),
          risk,
        }),
      );
      setNotice("Pack hors-ligne enregistré : alertes, foyers et risque restent lisibles sans réseau.");
    } catch {
      setError("Impossible de préparer le pack hors-ligne");
    }
  }

  const confirmedNear = reports.filter((r) => r.status === "confirmed").length;
  const recent = [...reports].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt)).slice(0, 5);

  return (
    <div className="min-h-screen pb-24">
      {/* header */}
      <header className="sticky top-0 z-40 border-b border-line/80 bg-ink/85 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-3 px-4 py-3">
          <div className="flex items-center gap-2">
            <div className="grid h-9 w-9 place-items-center rounded-xl bg-gradient-to-br from-ember to-amber text-lg text-ink">
              ⛰
            </div>
            <div className="leading-tight">
              <div className="text-sm font-black tracking-[0.18em]">TAFAT</div>
              <div className="text-[10px] text-mist">veille incendies · تيزي وزو</div>
            </div>
          </div>

          <div className="ml-2 flex overflow-hidden rounded-xl border border-line">
            {(
              [
                ["citizen", "Citoyen"],
                ["ops", "Opérations"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                onClick={() => setTab(id)}
                className={`px-3 py-1.5 text-xs font-semibold transition ${
                  tab === id ? "bg-ember text-ink" : "bg-panel2/60 text-mist hover:text-paper"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="ml-auto flex items-center gap-2">
            <span className={`chip ${storeKind === "mongodb" ? "border-ok/30 text-ok" : "border-amber/30 text-amber"}`}>
              {storeKind === "mongodb" ? "MongoDB" : storeKind === "memory" ? "mémoire (dev)" : storeKind}
            </span>
            <span className={`chip ${live ? "border-ok/30 text-ok" : "border-line text-mist"}`}>
              <span className={`h-1.5 w-1.5 rounded-full ${live ? "live-dot bg-danger" : "bg-mist"}`} />
              {live ? "direct" : "hors ligne"}
            </span>
            <button onClick={() => setSat((s) => !s)} className={`btn-ghost px-2 py-1 text-[11px] ${sat ? "border-ember/50 text-ember" : ""}`}>
              satellite
            </button>
            <button onClick={enableAlerts} className={`btn-ghost px-2 py-1 text-[11px] ${alertsOn ? "border-ok/40 text-ok" : ""}`}>
              {alertsOn ? "alertes actives" : "activer alertes"}
            </button>
            <button
              onClick={() => setAuthOpen(true)}
              className={`btn-ghost px-2 py-1 text-[11px] ${account ? "border-ok/40 text-ok" : ""}`}
            >
              {account ? `${account.displayName.slice(0, 14)} · ${Math.round(account.trust * 100)}%` : "se connecter"}
            </button>
          </div>
        </div>

        {banner && (
          <div className="border-t border-danger/40 bg-danger/10">
            <div className="mx-auto flex max-w-7xl items-center gap-3 px-4 py-2 text-xs">
              <span className="rounded bg-danger px-1.5 py-0.5 text-[10px] font-bold text-ink">ALERTE</span>
              <span className="text-danger">{banner}</span>
              <button onClick={() => setBanner(null)} className="ml-auto text-mist hover:text-paper">
                ✕
              </button>
            </div>
          </div>
        )}
      </header>

      <main className="mx-auto max-w-7xl px-4 py-4">
        <div className="grid gap-4 lg:grid-cols-5">
          {/* map */}
          <section className="lg:col-span-3">
            <div className="card relative h-[54vh] overflow-hidden lg:h-[74vh]">
              <FireMap
                center={[DEMO.lat, DEMO.lng]}
                reports={reports}
                ignitions={ignitions}
                firms={firms}
                me={me}
                pick={pin}
                pickMode={sheet}
                showSatellite={sat}
                onPick={(p) => setPin(p)}
                wind={risk ? { fromDeg: risk.weather.windFromDeg, speedKmh: risk.weather.windSpeedKmh } : null}
              />
              <div className="pointer-events-none absolute bottom-3 left-3 z-[500] rounded-lg border border-line bg-ink/80 p-2 text-[10px] leading-relaxed">
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-danger" /> confirmé
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-amber" /> à vérifier
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-ember" /> foyer triangulé
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-ember/40" /> cône indicatif (vent)
                </div>
                <div className="flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#fff2d0]" /> satellite FIRMS
                </div>
              </div>
              {sheet && (
                <div className="absolute left-1/2 top-3 z-[500] -translate-x-1/2 rounded-full border border-ember/40 bg-ink/90 px-3 py-1 text-[11px] text-ember">
                  Touchez la carte pour placer le point
                </div>
              )}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label="Signalements" value={String(reports.length)} />
              <Stat label="Confirmés" value={String(confirmedNear)} tone="danger" />
              <Stat label="Foyers triangulés" value={String(ignitions.length)} tone="ember" />
              <Stat label="Détections satellite" value={firmsConfigured ? String(firms.length) : "clé absente"} />
            </div>
          </section>

          {/* side panel */}
          <aside className="lg:col-span-2">
            {tab === "citizen" ? (
              <div className="flex flex-col gap-3">
                <div className="card p-4">
                  <div className="flex items-start justify-between">
                    <div>
                      <div className="text-[11px] uppercase tracking-widest text-mist">Risque incendie</div>
                      <div className="mt-1 text-2xl font-black capitalize">
                        {risk ? (risk.level === "extreme" ? "extrême" : risk.level === "high" ? "élevé" : risk.level === "moderate" ? "modéré" : "faible") : "…"}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="text-[11px] uppercase tracking-widest text-mist">FWI-lite</div>
                      <div className="text-2xl font-black text-ember">{risk?.weather.fwi ?? "—"}</div>
                    </div>
                  </div>

                  <div className="mt-3 h-2 overflow-hidden rounded-full bg-ink2">
                    <div
                      className="h-full rounded-full bg-gradient-to-r from-ok via-amber to-danger"
                      style={{ width: `${risk?.weather.fwi ?? 0}%` }}
                    />
                  </div>

                  {risk && (
                    <div className="mt-3 grid grid-cols-4 gap-2 text-center">
                      <Mini k="°C" v={String(Math.round(risk.weather.tempC))} />
                      <Mini k="%HR" v={String(risk.weather.rh)} />
                      <Mini k="km/h" v={String(risk.weather.windSpeedKmh)} />
                      <Mini k="mm pluie" v={String(risk.weather.rain24hMm)} />
                    </div>
                  )}

                  <p className="mt-3 text-[10px] leading-relaxed text-mist">
                    Indice simplifié calculé depuis Open-Meteo (température, humidité, vent, pluie 24 h). Ce n&apos;est pas le FWI
                    canadien officiel.
                  </p>
                </div>

                <button
                  onClick={() => {
                    setError(null);
                    setSheet(true);
                  }}
                  className="btn-primary w-full py-3 text-base"
                >
                  🔥 Signaler un feu
                </button>

                <div className="card p-3">
                  <div className="flex items-center justify-between">
                    <h3 className="text-xs font-bold">Compte & réputation</h3>
                    <span className={`chip ${account ? "border-ok/30 text-ok" : "border-line text-mist"}`}>
                      {account ? `${Math.round(account.trust * 100)}%` : "anonyme"}
                    </span>
                  </div>
                  {account ? (
                    <>
                      <p className="mt-1 text-[11px] leading-relaxed text-mist">
                        {account.displayName} · {account.reportsConfirmed} confirmé(s) sur {account.reportsTotal}{" "}
                        signalement(s).
                      </p>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ink2">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-amber to-ok"
                          style={{ width: `${Math.round(account.trust * 100)}%` }}
                        />
                      </div>
                    </>
                  ) : (
                    <>
                      <p className="mt-1 text-[11px] leading-relaxed text-mist">
                        Un compte rend chaque signalement traçable. La réputation monte avec les signalements validés :
                        cinquante comptes neufs ne valent pas un témoin.
                      </p>
                      <button onClick={() => setAuthOpen(true)} className="btn-ghost mt-2 w-full text-xs">
                        Créer un compte / se connecter
                      </button>
                    </>
                  )}
                </div>

                <div className="card p-3">
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="text-xs font-bold">Derniers signalements</h3>
                    <button onClick={() => setTab("ops")} className="text-[10px] text-ember">
                      voir la file →
                    </button>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    {recent.length === 0 && <p className="py-4 text-center text-[11px] text-mist">Aucun signalement pour l&apos;instant.</p>}
                    {recent.map((r) => (
                      <div key={r.id} className="flex items-center gap-2 rounded-lg border border-line/60 bg-panel2/40 px-2 py-1.5">
                        <span className={`chip ${STATUS_CHIP[r.status]}`}>{Math.round(r.score * 100)}%</span>
                        <span className="min-w-0 flex-1 truncate text-[11px]">{r.text || r.kind}</span>
                        <span className="text-[9px] text-mist">{r.region?.name ?? "—"}</span>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="card p-3">
                  <h3 className="text-xs font-bold">Résilience hors réseau</h3>
                  <p className="mt-1 text-[11px] leading-relaxed text-mist">
                    Les réseaux mobiles tombent souvent avant le feu. Un signalement envoyé sans réseau est d&apos;abord
                    enregistré sur l&apos;appareil, puis transmis automatiquement dès le retour du signal.
                  </p>
                  {pending > 0 && (
                    <div className="mt-2 flex items-center justify-between gap-2 rounded-lg border border-amber/40 bg-amber/10 px-2 py-1.5">
                      <span className="text-[11px] text-amber">{pending} en attente d&apos;envoi</span>
                      <button onClick={flushNow} className="btn-ghost px-2 py-0.5 text-[10px]">
                        Envoyer
                      </button>
                    </div>
                  )}
                  <button onClick={downloadPack} className="btn-ghost mt-2 w-full text-xs">
                    ⬇ Télécharger le pack hors-ligne
                  </button>
                </div>
              </div>
            ) : (
              <div className="flex flex-col gap-3">
                <div className="card p-3">
                  <h3 className="text-xs font-bold">Banc de démonstration</h3>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <button onClick={() => simulate("replay")} disabled={busy} className="btn-ghost text-[11px]">
                      Rejouer un scénario
                    </button>
                    <button onClick={() => simulate("bot")} disabled={busy} className="btn-ghost text-[11px]">
                      Attaque de bots
                    </button>
                  </div>
                  <p className="mt-2 text-[10px] text-mist">
                    Le scénario place 3 témoins sous le vent réel d&apos;un point de feu : leurs panaches se croisent et donnent un foyer.
                  </p>
                </div>
                <OpsQueue reports={reports} onStatus={setStatus} />
              </div>
            )}
          </aside>
        </div>
      </main>

      {notice && (
        <div className="fixed bottom-4 left-1/2 z-[1100] w-[min(92vw,640px)] -translate-x-1/2 rounded-xl border border-line bg-panel p-3 text-xs shadow-2xl">
          <div className="flex items-start gap-2">
            <span className="text-ok">✓</span>
            <p className="flex-1 leading-relaxed">{notice}</p>
            <button onClick={() => setNotice(null)} className="text-mist">
              ✕
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="fixed bottom-4 left-1/2 z-[1100] w-[min(92vw,640px)] -translate-x-1/2 rounded-xl border border-danger/40 bg-danger/10 p-3 text-xs text-danger">
          <div className="flex items-start gap-2">
            <span>!</span>
            <p className="flex-1">{error}</p>
            <button onClick={() => setError(null)}>✕</button>
          </div>
        </div>
      )}

      <ReportSheet
        open={sheet}
        pin={pin}
        me={me}
        busy={busy}
        error={error}
        onClose={() => {
          setSheet(false);
          setPin(null);
        }}
        onUseMyLocation={async () => {
          const p = await locate();
          if (p) setPin(p);
        }}
        onSubmit={submitReport}
      />

      <AuthPanel
        open={authOpen}
        account={account}
        onClose={() => setAuthOpen(false)}
        onAuth={(u) => setAccount(u)}
        onLogout={() => {
          void fetch("/api/auth/logout", { method: "POST" }).then(() => setAccount(null));
        }}
      />
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: string; tone?: "danger" | "ember" }) {
  return (
    <div className="card px-3 py-2">
      <div
        className={`text-base font-bold leading-tight ${
          tone === "danger" ? "text-danger" : tone === "ember" ? "text-ember" : "text-paper"
        }`}
      >
        {value}
      </div>
      <div className="text-[10px] uppercase tracking-wide text-mist">{label}</div>
    </div>
  );
}

function Mini({ k, v }: { k: string; v: string }) {
  return (
    <div className="rounded-lg border border-line/60 bg-ink2/60 py-1">
      <div className="text-xs font-semibold">{v}</div>
      <div className="text-[9px] text-mist">{k}</div>
    </div>
  );
}
