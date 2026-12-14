"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import type { StationSummary } from "@/lib/types";
import {
  buildGoogleMapsUrl,
  formatDecimalId,
  formatPercentId,
} from "@/lib/format-id";

type MapColorMode = "status" | "zone";

interface StationMapProps {
  stations: StationSummary[];
  activePtLabel?: string;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function getMarkerColor(station: StationSummary, mode: MapColorMode): string {
  if (mode === "status") {
    if (station.status === "Tidak kirim") return "#B91C1C";
    if (station.status === "Terlambat") return "#D97706";
    return "#15803D";
  }
  if (station.tmatZone === "Kering") return "#B91C1C";
  if (station.tmatZone === "Ideal") return "#15803D";
  if (station.tmatZone === "Sangat dangkal") return "#1D4ED8";
  return "#52525B";
}

function buildPopupHtml(station: StationSummary): string {
  const { meta, gps } = station;
  const lat = gps.activeLat;
  const lng = gps.activeLng;
  const mapsUrl =
    gps.googleMapsUrl ||
    (lat !== null && lng !== null ? buildGoogleMapsUrl(lat, lng) : "#");

  const tmatText =
    station.lastValueCm !== null
      ? `${formatDecimalId(station.lastValueCm, 1)} cm`
      : "Belum ada data";
  const rainText = `${formatDecimalId(station.rain24hMm, 1)} mm`;
  const soilText =
    station.lastSoilMoisturePct !== null
      ? formatPercentId(station.lastSoilMoisturePct)
      : "Belum ada data";
  const satText =
    gps.coordSource === "gps" && gps.isLocked
      ? `${gps.satellites ?? 0} satelit (GPS aktif)`
      : "GPS belum lock (Referensi Netra360)";

  const title = `${meta.pt} · ${meta.estate} · ${meta.block}`;

  return `
    <div style="min-width:230px;max-width:270px;font-family:var(--font-public-sans),sans-serif;color:#111111;">
      <div style="font-weight:800;font-size:14px;line-height:1.3;margin-bottom:6px;border-bottom:2px solid #111111;padding-bottom:6px;">
        ${escapeHtml(title)}
      </div>
      <div style="font-size:12px;line-height:1.5;margin-bottom:8px;">
        <div><strong>Status kirim:</strong> ${escapeHtml(station.status)} (${escapeHtml(station.durationText)})</div>
        <div><strong>Zona TMAT:</strong> ${escapeHtml(station.tmatZone)}</div>
        <div><strong>Kirim terakhir:</strong> ${escapeHtml(station.lastTimestampWibLabel)}</div>
        <div><strong>TMAT:</strong> ${escapeHtml(tmatText)}</div>
        <div><strong>Hujan 24 jam:</strong> ${escapeHtml(rainText)}</div>
        <div><strong>Kelembaban tanah:</strong> ${escapeHtml(soilText)}</div>
        <div><strong>Sinyal GPS:</strong> ${escapeHtml(satText)}</div>
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;">
        <a href="/perangkat/${encodeURIComponent(meta.imei)}"
           style="display:flex;align-items:center;justify-content:center;min-height:44px;padding:8px 12px;background:#FACC15;color:#111111;border:2px solid #111111;font-weight:700;font-size:12px;text-decoration:none;">
          Lihat detail alat
        </a>
        <a href="${escapeHtml(mapsUrl)}" target="_blank" rel="noopener noreferrer"
           style="display:flex;align-items:center;justify-content:center;min-height:44px;padding:8px 12px;background:#FFFFFF;color:#111111;border:2px solid #111111;font-weight:700;font-size:12px;text-decoration:none;">
          Buka Google Maps
        </a>
      </div>
    </div>
  `;
}

export function StationMap({ stations, activePtLabel }: StationMapProps) {
  const [mode, setMode] = useState<MapColorMode>("status");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const hasFittedRef = useRef(false);

  const mappableStations = useMemo(
    () =>
      stations.filter(
        (s) => s.gps.activeLat !== null && s.gps.activeLng !== null
      ),
    [stations]
  );

  const gpsLockedCount = useMemo(
    () =>
      mappableStations.filter((s) => s.gps.coordSource === "gps" && s.gps.isLocked)
        .length,
    [mappableStations]
  );
  const refCoordCount = mappableStations.length - gpsLockedCount;
  const unmappedCount = stations.length - mappableStations.length;

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: [-0.4, 106.5],
      zoom: 5,
      scrollWheelZoom: false,
    });

    L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: "&copy; OpenStreetMap",
      maxZoom: 18,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapRef.current = map;
    layerGroupRef.current = group;

    return () => {
      hasFittedRef.current = false;
      map.remove();
      mapRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const coords: [number, number][] = [];

    for (const station of mappableStations) {
      const lat = station.gps.activeLat;
      const lng = station.gps.activeLng;
      if (lat === null || lng === null) continue;
      coords.push([lat, lng]);

      const fillColor = getMarkerColor(station, mode);
      const isGps = station.gps.coordSource === "gps";
      const isProblem =
        station.status === "Tidak kirim" || station.status === "Terlambat";

      const markerHtml = isGps
        ? `<div style="width:18px;height:18px;background:${fillColor};border:3px solid #111111;box-shadow:2px 2px 0 #111111;border-radius:9999px;"></div>`
        : `<div style="width:18px;height:18px;background:${fillColor};border:2px dashed #111111;outline:2px solid #FFFFFF;outline-offset:-4px;box-shadow:2px 2px 0 #111111;border-radius:9999px;opacity:0.9;"></div>`;

      const icon = L.divIcon({
        className: "",
        html: markerHtml,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
        popupAnchor: [0, -10],
      });

      const marker = L.marker([lat, lng], {
        icon,
        zIndexOffset: isProblem ? 300 : 0,
      });

      marker.bindPopup(buildPopupHtml(station), {
        maxWidth: 290,
      });
      marker.bindTooltip(
        `${station.meta.pt} · ${station.meta.block} (${station.status})`,
        { direction: "top", offset: [0, -10] }
      );
      marker.addTo(group);
    }

    if (coords.length > 0 && !hasFittedRef.current) {
      const bounds = L.latLngBounds(coords);
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 12 });
      hasFittedRef.current = true;
    }
  }, [mappableStations, mode]);

  const handleFitBounds = () => {
    const map = mapRef.current;
    if (!map || mappableStations.length === 0) return;
    const coords = mappableStations
      .filter((s) => s.gps.activeLat !== null && s.gps.activeLng !== null)
      .map((s) => [s.gps.activeLat as number, s.gps.activeLng as number] as [number, number]);
    if (coords.length === 0) return;
    map.fitBounds(L.latLngBounds(coords), { padding: [36, 36], maxZoom: 12 });
  };

  return (
    <section
      aria-labelledby="heading-peta-stasiun"
      className="brutal-box p-4 sm:p-5"
    >
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2
            id="heading-peta-stasiun"
            className="text-xl font-extrabold text-[#111111]"
          >
            Peta sebaran {stations.length} stasiun
          </h2>
          <p className="mt-1 text-sm text-[#3F3F46]">
            {activePtLabel && activePtLabel !== "Semua"
              ? `Menampilkan filter ${activePtLabel} (${mappableStations.length} titik pada peta).`
              : `${gpsLockedCount} titik memakai koordinat GPS aktif dan ${refCoordCount} titik memakai koordinat referensi Netra360.`}
            {unmappedCount > 0 ? ` ${unmappedCount} alat belum memiliki koordinat.` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMode("status")}
            aria-pressed={mode === "status"}
            className={`brutal-btn ${
              mode === "status"
                ? "bg-[#FACC15] text-[#111111]"
                : "bg-[#FFFFFF] text-[#111111] hover:bg-[#F5F2EB]"
            }`}
          >
            Status kirim
          </button>
          <button
            type="button"
            onClick={() => setMode("zone")}
            aria-pressed={mode === "zone"}
            className={`brutal-btn ${
              mode === "zone"
                ? "bg-[#FACC15] text-[#111111]"
                : "bg-[#FFFFFF] text-[#111111] hover:bg-[#F5F2EB]"
            }`}
          >
            Zona TMAT
          </button>
          <button
            type="button"
            onClick={handleFitBounds}
            className="brutal-btn bg-[#FFFFFF] text-[#111111] hover:bg-[#F5F2EB]"
          >
            Pusatkan peta
          </button>
        </div>
      </div>

      <div
        ref={containerRef}
        className="h-[340px] w-full sm:h-[420px]"
        aria-label="Peta interaktif lokasi stasiun TMAT"
      />

      <div className="mt-4 flex flex-col gap-3 border-t-2 border-[#111111] pt-3 text-xs font-semibold text-[#111111] sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-4">
          {mode === "status" ? (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-[#111111] bg-[#B91C1C]" />
                Tidak kirim
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-[#111111] bg-[#D97706]" />
                Terlambat
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-[#111111] bg-[#15803D]" />
                Aktif
              </span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-[#111111] bg-[#B91C1C]" />
                Kering (&lt; -40 cm)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-[#111111] bg-[#15803D]" />
                Ideal (-40 s.d. -10 cm)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-[#111111] bg-[#1D4ED8]" />
                Sangat dangkal (&gt; -10 cm)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-[#111111] bg-[#52525B]" />
                Belum ada data
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3.5 w-3.5 rounded-full border-[3px] border-[#111111] bg-[#FFFFFF]" />
            GPS aktif
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-dashed border-[#111111] bg-[#FFFFFF]" />
            Koordinat referensi Netra360
          </span>
        </div>
      </div>
    </section>
  );
}
