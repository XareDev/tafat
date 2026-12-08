"use client";

import { useState } from "react";
import type { PublicUser } from "@/lib/types";

export interface AuthPanelProps {
  open: boolean;
  account: PublicUser | null;
  onClose: () => void;
  onAuth: (user: PublicUser) => void;
  onLogout: () => void;
}

function trustLabel(t: number): { label: string; tone: string } {
  if (t >= 0.7) return { label: "élevée", tone: "text-ok" };
  if (t >= 0.4) return { label: "moyenne", tone: "text-amber" };
  return { label: "nouvelle", tone: "text-mist" };
}

export default function AuthPanel(props: AuthPanelProps) {
  const [mode, setMode] = useState<"login" | "register">("register");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!props.open) return null;

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email, password, displayName }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? "Échec de l'authentification");
      } else {
        props.onAuth(data.user as PublicUser);
        setPassword("");
        props.onClose();
      }
    } catch {
      setError("Serveur injoignable");
    } finally {
      setBusy(false);
    }
  }

  if (props.account) {
    const a = props.account;
    const t = trustLabel(a.trust);
    return (
      <div className="fixed inset-0 z-[1000] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-6">
        <div className="card w-full max-w-md rounded-b-none p-5 sm:rounded-2xl">
          <div className="mb-4 flex items-start justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold">{a.displayName}</h2>
              <p className="text-xs text-mist">{a.email}</p>
            </div>
            <button onClick={props.onClose} className="btn-ghost px-2 py-1 text-xs" aria-label="Fermer">
              ✕
            </button>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-xl border border-line bg-ink2/60 py-2">
              <div className="text-lg font-bold">{a.reportsTotal}</div>
              <div className="text-[9px] uppercase tracking-wide text-mist">signalements</div>
            </div>
            <div className="rounded-xl border border-ok/30 bg-ok/10 py-2">
              <div className="text-lg font-bold text-ok">{a.reportsConfirmed}</div>
              <div className="text-[9px] uppercase tracking-wide text-mist">confirmés</div>
            </div>
            <div className="rounded-xl border border-danger/30 bg-danger/10 py-2">
              <div className="text-lg font-bold text-danger">{a.reportsRejected}</div>
              <div className="text-[9px] uppercase tracking-wide text-mist">rejetés</div>
            </div>
          </div>

          <div className="mt-3 rounded-xl border border-line bg-panel2/40 p-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold">Réputation</span>
              <span className={`text-xs font-bold ${t.tone}`}>
                {Math.round(a.trust * 100)}% · {t.label}
              </span>
            </div>
            <div className="mt-2 h-2 overflow-hidden rounded-full bg-ink2">
              <div
                className="h-full rounded-full bg-gradient-to-r from-amber to-ok"
                style={{ width: `${Math.round(a.trust * 100)}%` }}
              />
            </div>
            <p className="mt-2 text-[10px] leading-relaxed text-mist">
              La réputation monte avec l&apos;ancienneté du compte et les signalements validés par un opérateur.
              Elle baisse à chaque rejet. Un compte neuf ne peut pas, à lui seul, faire passer un feu pour confirmé.
            </p>
          </div>

          <div className="mt-4 flex items-center justify-between gap-2">
            <span className="text-[10px] text-mist">
              Membre depuis {new Date(a.createdAt).toLocaleDateString("fr-FR")}
            </span>
            <button
              onClick={() => {
                props.onLogout();
                props.onClose();
              }}
              className="btn-danger px-3 py-1.5 text-xs"
            >
              Se déconnecter
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="fixed inset-0 z-[1000] flex items-end justify-center bg-black/60 backdrop-blur-sm sm:items-center sm:p-6">
      <div className="card w-full max-w-md rounded-b-none p-5 sm:rounded-2xl">
        <div className="mb-4 flex items-start justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold">{mode === "register" ? "Créer un compte" : "Se connecter"}</h2>
            <p className="text-xs text-mist">
              Un compte rend chaque signalement traçable et fait monter votre réputation.
            </p>
          </div>
          <button onClick={props.onClose} className="btn-ghost px-2 py-1 text-xs" aria-label="Fermer">
            ✕
          </button>
        </div>

        <div className="mb-4 flex overflow-hidden rounded-xl border border-line">
          {(["register", "login"] as const).map((m) => (
            <button
              key={m}
              onClick={() => {
                setMode(m);
                setError(null);
              }}
              className={`flex-1 px-3 py-2 text-xs font-semibold ${
                mode === m ? "bg-ember text-ink" : "bg-panel2/60 text-mist"
              }`}
            >
              {m === "register" ? "Inscription" : "Connexion"}
            </button>
          ))}
        </div>

        <div className="flex flex-col gap-3">
          {mode === "register" && (
            <label className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold text-mist">Nom affiché (optionnel)</span>
              <input
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value.slice(0, 40))}
                placeholder="Ex. Amine, Ait Bouaddou"
                className="rounded-xl border border-line bg-ink2 px-3 py-2 text-sm outline-none focus:border-ember/60"
              />
            </label>
          )}

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-mist">E-mail</span>
            <input
              type="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="vous@exemple.dz"
              className="rounded-xl border border-line bg-ink2 px-3 py-2 text-sm outline-none focus:border-ember/60"
            />
          </label>

          <label className="flex flex-col gap-1">
            <span className="text-[11px] font-semibold text-mist">
              Mot de passe {mode === "register" && <span className="text-mist/60">(8 caractères min.)</span>}
            </span>
            <input
              type="password"
              autoComplete={mode === "register" ? "new-password" : "current-password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="rounded-xl border border-line bg-ink2 px-3 py-2 text-sm outline-none focus:border-ember/60"
            />
          </label>

          {error && <p className="rounded-lg bg-danger/10 p-2 text-xs text-danger">{error}</p>}

          <button onClick={submit} disabled={busy} className="btn-primary w-full">
            {busy ? "…" : mode === "register" ? "Créer mon compte" : "Se connecter"}
          </button>

          <p className="text-[10px] leading-relaxed text-mist">
            Mot de passe haché avec scrypt. Session signée HMAC dans un cookie httpOnly. Aucun e-mail de
            vérification n&apos;est envoyé dans cette démo : la réputation compense.
          </p>
        </div>
      </div>
    </div>
  );
}
