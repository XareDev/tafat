"use client";

import { useEffect, useRef } from "react";
import L from "leaflet";
import { destination } from "@/lib/geo";
import type { FirmsDetection, GeoPoint, Ignition, Report } from "@/lib/types";

export interface FireMapProps {
  center: [number, number];
  reports: Report[];
  ignitions: Ignition[];
  firms: FirmsDetection[];
  me: GeoPoint | null;
  pick: GeoPoint | null;
  pickMode: boolean;
  showSatellite: boolean;
  onPick: (p: GeoPoint) => void;
  /** current wind at the incident area; drives the indicative spread cone */
  wind?: { fromDeg: number; speedKmh: number } | null;
}

type Layers = {
  reports?: L.LayerGroup;
  ign?: L.LayerGroup;
  cone?: L.LayerGroup;
  firms?: L.LayerGroup;
  sat?: L.TileLayer;
  pick?: L.CircleMarker;
  me?: L.CircleMarker;
};

const COLOR: Record<string, string> = {
  confirmed: "#ff3b3b",
  probable: "#ffb020",
  pending: "#7d8d99",
  rejected: "#3b4650",
};

function esc(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

export default function FireMap(props: FireMapProps) {
  const el = useRef<HTMLDivElement>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layers = useRef<Layers>({});
  const pickRef = useRef(props.onPick);
  const pickModeRef = useRef(props.pickMode);
  pickRef.current = props.onPick;
  pickModeRef.current = props.pickMode;

  useEffect(() => {
    if (!el.current || mapRef.current) return;
    const map = L.map(el.current, {
      center: props.center,
      zoom: 10,
      zoomControl: true,
      attributionControl: true,
    });

    // CARTO raster tiles now require a key and the /rastertiles/ path. Without
    // a key they bake "API KEY REQUIRED" into the tiles, so we fall back to
    // Esri's keyless dark canvas instead of shipping a watermarked map.
    const cartoKey = process.env.NEXT_PUBLIC_CARTO_KEY;
    const addFallback = () =>
      L.tileLayer(
        "https://server.arcgisonline.com/ArcGIS/rest/services/Canvas/World_Dark_Gray_Base/MapServer/tile/{z}/{y}/{x}",
        {
          attribution: "Esri, HERE, Garmin, &copy; OpenStreetMap contributors",
          maxZoom: 19,
          maxNativeZoom: 16,
        },
      ).addTo(map);

    if (cartoKey) {
      const carto = L.tileLayer(
        `https://basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}.png?key=${cartoKey}`,
        {
          attribution:
            '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; <a href="https://carto.com/attribution/">CARTO</a>',
          maxZoom: 20,
        },
      ).addTo(map);

      let errors = 0;
      carto.on("tileerror", () => {
        errors += 1;
        if (errors === 3) {
          map.removeLayer(carto);
          addFallback();
        }
      });
    } else {
      addFallback();
    }

    layers.current.reports = L.layerGroup().addTo(map);
    layers.current.ign = L.layerGroup().addTo(map);
    layers.current.cone = L.layerGroup().addTo(map);
    layers.current.firms = L.layerGroup().addTo(map);

    map.on("click", (e: L.LeafletMouseEvent) => {
      if (pickModeRef.current) {
        pickRef.current({ lat: e.latlng.lat, lng: e.latlng.lng });
      }
    });

    mapRef.current = map;
    const t = setTimeout(() => map.invalidateSize(), 250);

    return () => {
      clearTimeout(t);
      map.remove();
      mapRef.current = null;
      layers.current = {};
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // reports
  useEffect(() => {
    const group = layers.current.reports;
    if (!group) return;
    group.clearLayers();

    for (const r of props.reports) {
      const color = COLOR[r.status] ?? "#7d8d99";
      const marker = L.circleMarker([r.lat, r.lng], {
        radius: r.status === "confirmed" ? 9 : 6,
        color,
        weight: 2,
        fillColor: color,
        fillOpacity: r.status === "rejected" ? 0.18 : 0.45,
      });
      const pct = Math.round(r.score * 100);
      marker.bindPopup(
        `<b>${esc(r.kind)}</b> · ${pct}% · ${esc(r.status)}<br/>` +
          `${esc(r.region?.name ?? "zone inconnue")}<br/>` +
          `<span style="color:#8b9aa6">${esc((r.text ?? "").slice(0, 120))}</span>` +
          (r.media?.hasVideo ? `<br/><span style="color:#35d08a">preuve vidéo</span>` : ""),
      );
      marker.addTo(group);
    }
  }, [props.reports]);

  // probable ignitions
  useEffect(() => {
    const group = layers.current.ign;
    if (!group) return;
    group.clearLayers();
    for (const i of props.ignitions) {
      L.circle([i.lat, i.lng], {
        radius: 220 + i.support * 40,
        color: "#ff6a2b",
        weight: 2,
        dashArray: "6 6",
        fillColor: "#ff6a2b",
        fillOpacity: 0.18,
      })
        .bindPopup(
          `<b>Foyer probable</b><br/>${i.support} témoins · précision ±${i.precisionM} m<br/>` +
            `<span style="color:#8b9aa6">intersection des relèvements</span>`,
        )
        .addTo(group);
    }
  }, [props.ignitions]);

  // indicative spread cone: wind advection only, not a fire-behaviour model
  const windFrom = props.wind?.fromDeg ?? null;
  const windSpeed = props.wind?.speedKmh ?? null;
  useEffect(() => {
    const group = layers.current.cone;
    if (!group) return;
    group.clearLayers();
    if (windFrom == null || windSpeed == null) return;

    const downwind = (windFrom + 180) % 360;
    const km = Math.max(0.3, windSpeed * 0.6 * 3); // 3 h at 60 % of the 10 m wind

    for (const i of props.ignitions) {
      const origin = { lat: i.lat, lng: i.lng };
      const tip = destination(origin, downwind, km * 1000);
      const left = destination(origin, (downwind - 22 + 360) % 360, km * 1000);
      const right = destination(origin, (downwind + 22) % 360, km * 1000);
      L.polygon(
        [
          [i.lat, i.lng],
          [left.lat, left.lng],
          [tip.lat, tip.lng],
          [right.lat, right.lng],
        ],
        {
          color: "#ff6a2b",
          weight: 1,
          dashArray: "4 6",
          fillColor: "#ff6a2b",
          fillOpacity: 0.08,
          interactive: false,
        },
      )
        .bindTooltip(`Cône indicatif 3 h · ${Math.round(km * 10) / 10} km`, { sticky: true })
        .addTo(group);
    }
  }, [props.ignitions, windFrom, windSpeed]);

  // FIRMS
  useEffect(() => {
    const group = layers.current.firms;
    if (!group) return;
    group.clearLayers();
    for (const d of props.firms) {
      L.circleMarker([d.lat, d.lng], {
        radius: 4,
        color: "#fff2d0",
        weight: 1,
        fillColor: "#ffb020",
        fillOpacity: 0.95,
      })
        .bindPopup(
          `<b>Détection satellite</b><br/>${esc(d.satellite)} · ${esc(d.confidence)}<br/>` +
            `FRP ${d.frp} MW<br/><span style="color:#8b9aa6">${esc(d.acquiredAt)}</span>`,
        )
        .addTo(group);
    }
  }, [props.firms]);

  // satellite imagery
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (props.showSatellite && !layers.current.sat) {
      const day = new Date(Date.now() - 86400000).toISOString().slice(0, 10);
      layers.current.sat = L.tileLayer(
        `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_SNPP_CorrectedReflectance_TrueColor/default/${day}/GoogleMapsCompatible_Level9/{z}/{y}/{x}.jpg`,
        { opacity: 0.8, maxNativeZoom: 9, attribution: "NASA GIBS / VIIRS" },
      ).addTo(map);
    }
    if (!props.showSatellite && layers.current.sat) {
      map.removeLayer(layers.current.sat);
      layers.current.sat = undefined;
    }
  }, [props.showSatellite]);

  // my position
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (layers.current.me) {
      map.removeLayer(layers.current.me);
      layers.current.me = undefined;
    }
    if (props.me) {
      layers.current.me = L.circleMarker([props.me.lat, props.me.lng], {
        radius: 7,
        color: "#35d08a",
        weight: 2,
        fillColor: "#35d08a",
        fillOpacity: 0.6,
      })
        .bindTooltip("Vous", { permanent: false })
        .addTo(map);
    }
  }, [props.me]);

  // picked point
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (layers.current.pick) {
      map.removeLayer(layers.current.pick);
      layers.current.pick = undefined;
    }
    if (props.pick) {
      layers.current.pick = L.circleMarker([props.pick.lat, props.pick.lng], {
        radius: 10,
        color: "#ff6a2b",
        weight: 3,
        fillColor: "#ff6a2b",
        fillOpacity: 0.25,
      }).addTo(map);
    }
  }, [props.pick]);

  return <div ref={el} className="h-full w-full" />;
}
