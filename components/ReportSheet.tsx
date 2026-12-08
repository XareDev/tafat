"use client";

import { useEffect, useRef, useState } from "react";
import { haversineM } from "@/lib/geo";
import type { GeoPoint, ReportKind } from "@/lib/types";

type VideoState = {
  status: "idle" | "recording" | "ready" | "error";
  hash?: string;
  frame?: string;
  durationS?: number;
  error?: string;
};

export interface ReportSheetProps {
  open: boolean;
  pin: GeoPoint | null;
  me: GeoPoint | null;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onUseMyLocation: () => void;
  onSubmit: (payload: { kind: ReportKind; text: string; media?: { hasVideo: boolean; videoHash?: string; durationS?: number; frameDataUrl?: string } }) => void;
}

const KINDS: Array<{ id: ReportKind; fr: string; ar: string; icon: string }> = [
  { id: "smoke", fr: "Fumée", ar: "دخان", icon: "💨" },
  { id: "flame", fr: "Flammes", ar: "لهب", icon: "🔥" },
  { id: "smell", fr: "Odeur de brûlé", ar: "رائحة احتراق", icon: "👃" },
  { id: "other", fr: "Autre", ar: "أخرى", icon: "❓" },
];

export default function ReportSheet(props: ReportSheetProps) {
  const [kind, setKind] = useState<ReportKind>("smoke");
  const [text, setText] = useState("");
  const [video, setVideo] = useState<VideoState>({ status: "idle" });
  const streamRef = useRef<MediaStream | null>(null);
  const recRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const frameRef = useRef<string | undefined>(undefined);
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);

  const stopStream = () => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  };

  useEffect(() => {
    return () => {
      timers.current.forEach(clearTimeout);
      stopStream();
    };
  }, []);

  useEffect(() => {
    if (!props.open) {
      setVideo({ status: "idle" });
      frameRef.current = undefined;
      stopStream();
    }
  }, [props.open]);

  async function record() {
    if (video.status === "recording") return;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: "environment" } },
        audio: true,
      });
      streamRef.current = stream;
      const mime = MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
        ? "video/webm;codecs=vp9"
        : "video/webm";
      const rec = new MediaRecorder(stream, { mimeType: mime });
      recRef.current = rec;
      chunksRef.current = [];
      frameRef.current = undefined;

      rec.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      rec.onstop = async () => {
        try {
          const blob = new Blob(chunksRef.current, { type: "video/webm" });
          const digest = await crypto.subtle.digest("SHA-256", await blob.arrayBuffer());
          const hash = [...new Uint8Array(digest)]
            .map((b) => b.toString(16).padStart(2, "0"))
            .join("");
          setVideo({ status: "ready", hash, durationS: 5, frame: frameRef.current });
        } catch {
          setVideo({ status: "error", error: "Impossible de sceller la preuve" });
        } finally {
          stopStream();
        }
      };

      setVideo({ status: "recording" });
      rec.start();

      timers.current.push(
        setTimeout(async () => {
          try {
            const v = document.createElement("video");
            v.srcObject = stream;
            v.muted = true;
            await v.play();
            const c = document.createElement("canvas");
            c.width = 320;
            c.height = 240;
            c.getContext("2d")?.drawImage(v, 0, 0, 320, 240);
            frameRef.current = c.toDataURL("image/jpeg", 0.6);
            v.pause();
          } catch {
            /* frame is a bonus, not a requirement */
          }
        }, 1200),
      );

      timers.current.push(
        setTimeout(() => {
          if (rec.state !== "inactive") rec.stop();
        }, 5000),
      );
    } catch {
      setVideo({
        status: "error",
        error: "Caméra refusée ou indisponible — vous pouvez signaler sans vidéo, avec un score plus faible.",
      });
      stopStream();
    }
  }

  function submit() {
    const media =
      video.status === "ready"
        ? {
            hasVideo: true,
            videoHash: video.hash,
            durationS: video.durationS,
            frameDataUrl: video.frame,
          }
        : undefined;
    props.onSubmit({ kind, text, media });
  }

  const distance = props.pin && props.me ? haversineM(props.me, props.pin) : null;

  if (!props.open) return null;

  return (
    <div className="fixed inset-0 z-[1000] flex items-end justify-center bg-black/60 p-0 backdrop-blur-sm sm:items-center sm:p-6">
      <div className="card max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-b-none p-5 sm:rounded-2xl scroll-thin">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold">Nouveau signalement</h2>
            <p className="text-xs text-mist">
              Touchez la carte pour placer le point exact, puis décrivez ce que vous voyez.
            </p>
          </div>
          <button onClick={props.onClose} className="btn-ghost px-2 py-1 text-xs" aria-label="Fermer">
            ✕
          </button>
        </div>

        <div className="mb-4 flex flex-wrap items-center gap-2">
          <button onClick={props.onUseMyLocation} className="btn-ghost text-xs">
            📍 Utiliser ma position
          </button>
          {props.pin ? (
            <span className="chip border-ok/30 bg-ok/10 text-ok">
              Point placé · {props.pin.lat.toFixed(4)}, {props.pin.lng.toFixed(4)}
            </span>
          ) : (
            <span className="chip border-amber/30 bg-amber/10 text-amber">Aucun point placé</span>
          )}
          {distance != null && (
            <span
              className={`chip ${
                distance < 300
                  ? "border-ok/30 bg-ok/10 text-ok"
                  : distance < 2000
                    ? "border-amber/30 bg-amber/10 text-amber"
                    : "border-danger/30 bg-danger/10 text-danger"
              }`}
            >
              Vous êtes à {distance < 1000 ? `${Math.round(distance)} m` : `${(distance / 1000).toFixed(1)} km`}
            </span>
          )}
        </div>

        <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
          {KINDS.map((k) => (
            <button
              key={k.id}
              onClick={() => setKind(k.id)}
              className={`rounded-xl border px-2 py-3 text-center transition ${
                kind === k.id
                  ? "border-ember bg-ember/15 text-paper"
                  : "border-line bg-panel2/50 text-mist hover:border-mist/40"
              }`}
            >
              <div className="text-xl">{k.icon}</div>
              <div className="mt-1 text-[11px] font-semibold">{k.fr}</div>
              <div className="text-[10px] text-mist">{k.ar}</div>
            </button>
          ))}
        </div>

        <label className="mb-1 block text-xs font-semibold text-mist">Description</label>
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value.slice(0, 400))}
          rows={3}
          placeholder="Ex. fumée épaisse derrière la crête, le vent la pousse vers le village…"
          className="mb-1 w-full resize-none rounded-xl border border-line bg-ink2 p-3 text-sm outline-none placeholder:text-mist/50 focus:border-ember/60"
        />
        <div className="mb-4 text-right text-[10px] text-mist">{text.length}/400</div>

        <div className="mb-4 rounded-xl border border-line bg-panel2/40 p-3">
          <div className="flex items-center justify-between gap-3">
            <div>
              <div className="text-xs font-semibold">Preuve vidéo (5 s)</div>
              <p className="text-[11px] text-mist">
                Capture en direct uniquement. L&apos;empreinte SHA-256 bloque la réutilisation de la même vidéo.
              </p>
            </div>
            <button
              onClick={record}
              disabled={video.status === "recording"}
              className={video.status === "ready" ? "btn-ok text-xs" : "btn-ghost text-xs"}
            >
              {video.status === "recording"
                ? "● Enregistrement…"
                : video.status === "ready"
                  ? "✓ Preuve scellée"
                  : "🎥 Filmer"}
            </button>
          </div>

          {video.status === "ready" && (
            <div className="mt-3 flex items-center gap-3">
              {video.frame ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={video.frame} alt="preuve" className="h-14 w-20 rounded-lg border border-line object-cover" />
              ) : (
                <div className="h-14 w-20 rounded-lg border border-line bg-ink" />
              )}
              <div className="text-[11px] text-mist">
                5 s · empreinte <span className="font-mono text-paper">{video.hash?.slice(0, 12)}…</span>
              </div>
            </div>
          )}

          {video.status === "error" && <p className="mt-2 text-[11px] text-amber">{video.error}</p>}
        </div>

        {props.error && <p className="mb-3 rounded-lg bg-danger/10 p-2 text-xs text-danger">{props.error}</p>}

        <div className="flex items-center justify-between gap-3">
          <p className="text-[10px] text-mist">
            Vous serez noté sur la distance téléphone↔point, la précision GPS et la concordance avec d&apos;autres témoins.
          </p>
          <button onClick={submit} disabled={props.busy || !props.pin} className="btn-primary shrink-0">
            {props.busy ? "Envoi…" : "Envoyer"}
          </button>
        </div>
      </div>
    </div>
  );
}
