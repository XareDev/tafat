import type { Metadata, Viewport } from "next";
import "leaflet/dist/leaflet.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "TAFAT — veille incendies",
  description:
    "Signalements citoyens, triangulation des fumées et confirmation satellite pour détecter les départs de feu en Algérie.",
  manifest: "/manifest.json",
  applicationName: "TAFAT",
};

export const viewport: Viewport = {
  themeColor: "#080a0c",
  width: "device-width",
  initialScale: 1,
  // no maximumScale: pinch-zoom must stay available (low-vision users);
  // Leaflet handles its own touch gestures
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="fr">
      <body>{children}</body>
    </html>
  );
}
