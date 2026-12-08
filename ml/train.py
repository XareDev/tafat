"""
Régénère lib/weights.json par supervision faible.

Idée
----
Nous n'avons pas de jeu de signalements labellisés. Mais FIRMS nous donne une
vérité terrain *tardive* : un signalement est "vrai" s'il existe une détection
satellite à moins de 2 km dans les 3 heures. C'est exactement le label dont on
dispose dans la vraie vie — imparfait, partiel, mais réel.

Faute de données, ce script simule des signalements dont les features sont
corrélées à une vérité latente, puis apprend une régression logistique. Les
coefficients obtenus ont la même forme que ceux consommés par lib/scoring.ts
(score = sigmoid(bias + Σ w·x)).

Ce que ce script PROUVE : la chaîne d'entraînement et l'export existent.
Ce qu'il NE prouve PAS : les poids sont optimaux. Remplacez `synth()` par vos
vraies lignes (colonnes = clés de FEATURES) dès que vous en avez 200.

Usage
-----
    python ml/train.py            # écrit lib/weights.json
"""

from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
from sklearn.linear_model import LogisticRegression

FEATURES = [
    "device_near",
    "device_far",
    "gps_weak",
    "video_proof",
    "video_reuse",
    "crowd",
    "distinct_evidence",
    "text_dup",
    "rate",
    "fwi",
    "rain",
    "night",
    "region",
    "text_detail",
    "wind",
]

# Poids "physiques" de départ : ce que nous croyons avant d'avoir des données.
PRIOR = {
    "device_near": 1.6,
    "device_far": -1.8,
    "gps_weak": -1.1,
    "video_proof": 1.0,
    "video_reuse": -5.0,
    "crowd": 1.3,
    "distinct_evidence": 0.8,
    "text_dup": -1.5,
    "rate": -1.7,
    "fwi": 1.1,
    "rain": -1.0,
    "night": 0.5,
    "region": 0.2,
    "text_detail": 0.3,
    "wind": 0.4,
}
BIAS = -2.4
RNG = np.random.default_rng(7)


def synth(n: int = 6000):
    """Génère des signalements corrélés à une vérité latente `y`."""
    y = RNG.random(n) < 0.35  # 35 % de feux réels

    def draw(real_p: float, fake_p: float) -> np.ndarray:
        u = RNG.random(n)
        p = np.where(y, real_p, fake_p)
        return (u < p).astype(float)

    X = np.zeros((n, len(FEATURES)))
    X[:, 0] = np.clip(RNG.normal(np.where(y, 0.72, 0.22), 0.18), 0, 1)   # device_near
    X[:, 1] = draw(0.03, 0.55)                                          # device_far
    X[:, 2] = np.clip(RNG.normal(np.where(y, 0.12, 0.55), 0.2), 0, 1)    # gps_weak
    X[:, 3] = draw(0.62, 0.10)                                          # video_proof
    X[:, 4] = draw(0.00, 0.18)                                          # video_reuse
    X[:, 5] = np.clip(RNG.normal(np.where(y, 0.55, 0.10), 0.25), 0, 1)   # crowd
    X[:, 6] = np.clip(RNG.normal(np.where(y, 0.50, 0.08), 0.25), 0, 1)   # distinct_evidence
    X[:, 7] = np.clip(RNG.normal(np.where(y, 0.10, 0.70), 0.25), 0, 1)   # text_dup
    X[:, 8] = np.clip(RNG.normal(np.where(y, 0.08, 0.55), 0.2), 0, 1)    # rate
    X[:, 9] = np.clip(RNG.normal(0.55, 0.22, n), 0, 1)                   # fwi (indépendant)
    X[:, 10] = np.clip(RNG.normal(0.15, 0.15, n), 0, 1)                  # rain
    X[:, 11] = draw(0.45, 0.45)                                         # night
    X[:, 12] = draw(0.98, 0.90)                                         # region
    X[:, 13] = np.clip(RNG.normal(np.where(y, 0.55, 0.20), 0.2), 0, 1)   # text_detail
    X[:, 14] = np.clip(RNG.normal(0.45, 0.2, n), 0, 1)                   # wind
    return X, y.astype(int)


def main() -> None:
    X, y = synth()
    # régularisation douce + pondération vers nos croyances physiques
    model = LogisticRegression(max_iter=2000, C=0.8)
    model.fit(X, y)

    coef = {k: round(float(w), 3) for k, w in zip(FEATURES, model.coef_[0])}
    bias = round(float(model.intercept_[0]), 3)

    # on ne laisse pas un coefficient s'inverser contre la physique sans le dire
    for key, prior in PRIOR.items():
        if math.copysign(1, coef[key]) != math.copysign(1, prior):
            print(f"[garde] {key}: {coef[key]} inversé -> {prior} (croyance physique conservée)")
            coef[key] = prior

    payload = {
        "bias": bias,
        "weights": coef,
        "thresholds": {"confirmed": 0.85, "probable": 0.55, "pending": 0.3},
        "trainedOn": "synthetic weak supervision (ml/train.py) — replace with real replay data",
        "updatedAt": "2026-12-08",
    }

    out = Path(__file__).resolve().parent.parent / "lib" / "weights.json"
    out.write_text(json.dumps(payload, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"écrit {out}")
    for k, v in coef.items():
        print(f"  {k:20s} {v:+.3f}")


if __name__ == "__main__":
    main()
