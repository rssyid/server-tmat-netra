"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import type { StationSummary } from "@/lib/types";
import {
  buildGoogleMapsUrl,
  formatDecimalId,
  formatPercentId,
} from "@/lib/format-id";
import { buildDetailHref } from "@/lib/url-state";

type MapColorMode = "status" | "zone";

interface StationMapProps {
  stations: StationSummary[];
  totalStationsCount: number;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  selectedCompareImeis: string[];
  onToggleCompare: (imei: string) => void;
  returnQuery: string;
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
    if (station.status === "Tidak kirim") return "#B42318";
    if (station.status === "Terlambat") return "#B45309";
    return "#166534";
  }
  if (station.tmatZone === "Kering") return "#B42318";
  if (station.tmatZone === "Ideal") return "#166534";
  if (station.tmatZone === "Sangat dangkal") return "#165B8C";
  return "#435350";
}

function buildPopupHtml(
  station: StationSummary,
  returnQuery: string,
  isSelectedCompare: boolean,
  compareFull: boolean
): string {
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
  const detailUrl = buildDetailHref(meta.imei, returnQuery);
  const compareLabel = isSelectedCompare
    ? "Hapus dari bandingkan"
    : compareFull
      ? "Maksimal 4 alat terpilih"
      : "+ Tambah ke bandingkan";

  return `
    <div style="min-width:235px;max-width:275px;font-family:var(--font-public-sans),sans-serif;color:#132422;">
      <div style="font-weight:700;font-size:14px;line-height:1.3;margin-bottom:6px;border-bottom:1px solid #C9D3CE;padding-bottom:6px;">
        ${escapeHtml(title)}
      </div>
      <div style="font-size:12px;line-height:1.5;margin-bottom:10px;color:#132422;">
        <div><strong>Status kirim:</strong> ${escapeHtml(station.status)} (${escapeHtml(station.durationText)})</div>
        <div><strong>Zona TMAT:</strong> ${escapeHtml(station.tmatZone)}</div>
        <div><strong>Kirim terakhir:</strong> ${escapeHtml(station.lastTimestampWibLabel)}</div>
        <div><strong>TMAT:</strong> ${escapeHtml(tmatText)}</div>
        <div><strong>Hujan 24 jam:</strong> ${escapeHtml(rainText)}</div>
        <div><strong>Kelembaban tanah:</strong> ${escapeHtml(soilText)}</div>
        <div><strong>Sinyal GPS:</strong> ${escapeHtml(satText)}</div>
      </div>
      <div style="display:flex;flex-direction:column;gap:6px;">
        <a href="${escapeHtml(detailUrl)}"
           style="display:flex;align-items:center;justify-content:center;min-height:44px;padding:8px 12px;background:#0D4A45;color:#FFFFFF;border:1px solid #0D4A45;border-radius:4px;font-weight:600;font-size:12px;text-decoration:none;">
          Lihat detail alat
        </a>
        <button type="button"
           data-compare-imei="${escapeHtml(meta.imei)}"
           ${!isSelectedCompare && compareFull ? "disabled" : ""}
           style="display:flex;align-items:center;justify-content:center;min-height:44px;padding:8px 12px;background:${isSelectedCompare ? "#E6F2F0" : "#FFFFFF"};color:${isSelectedCompare ? "#0D4A45" : "#132422"};border:1px solid ${isSelectedCompare ? "#0D4A45" : "#6B7E7A"};border-radius:4px;font-weight:600;font-size:12px;cursor:${!isSelectedCompare && compareFull ? "not-allowed" : "pointer"};">
          ${escapeHtml(compareLabel)}
        </button>
        <a href="${escapeHtml(mapsUrl)}" target="_blank" rel="noopener noreferrer"
           style="display:flex;align-items:center;justify-content:center;min-height:44px;padding:8px 12px;background:#FFFFFF;color:#132422;border:1px solid #6B7E7A;border-radius:4px;font-weight:600;font-size:12px;text-decoration:none;">
          Buka Google Maps
        </a>
      </div>
    </div>
  `;
}

export function StationMap({
  stations,
  totalStationsCount,
  hasActiveFilters,
  onResetFilters,
  selectedCompareImeis,
  onToggleCompare,
  returnQuery,
}: StationMapProps) {
  const [mode, setMode] = useState<MapColorMode>("status");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);
  const onToggleCompareRef = useRef(onToggleCompare);
  onToggleCompareRef.current = onToggleCompare;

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

    const handlePopupOpen = (event: L.PopupEvent) => {
      const el = event.popup.getElement();
      if (!el) return;
      const btn = el.querySelector<HTMLButtonElement>("button[data-compare-imei]");
      if (!btn) return;
      btn.onclick = () => {
        const imei = btn.getAttribute("data-compare-imei");
        if (imei) {
          onToggleCompareRef.current(imei);
          map.closePopup();
        }
      };
    };

    map.on("popupopen", handlePopupOpen);

    const timer = window.setTimeout(() => {
      map.invalidateSize();
    }, 80);

    return () => {
      window.clearTimeout(timer);
      map.off("popupopen", handlePopupOpen);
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
    const compareFull = selectedCompareImeis.length >= 4;

    for (const station of mappableStations) {
      const lat = station.gps.activeLat;
      const lng = station.gps.activeLng;
      if (lat === null || lng === null) continue;
      coords.push([lat, lng]);

      const fillColor = getMarkerColor(station, mode);
      const isGps = station.gps.coordSource === "gps";
      const isProblem =
        station.status === "Tidak kirim" || station.status === "Terlambat";
      const isSelectedCompare = selectedCompareImeis.includes(station.meta.imei);

      const ringStyle = isSelectedCompare
        ? "border:3px solid #0D4A45;outline:2px solid #FFFFFF;outline-offset:-5px;"
        : isGps
          ? "border:2.5px solid #FFFFFF;outline:1.5px solid #132422;"
          : "border:2px dashed #132422;outline:2px solid #FFFFFF;outline-offset:-4px;";

      const markerHtml = `<div style="width:18px;height:18px;background:${fillColor};${ringStyle}border-radius:9999px;box-shadow:0 1px 4px rgba(19,36,34,0.35);"></div>`;

      const icon = L.divIcon({
        className: "",
        html: markerHtml,
        iconSize: [22, 22],
        iconAnchor: [11, 11],
        popupAnchor: [0, -10],
      });

      const marker = L.marker([lat, lng], {
        icon,
        zIndexOffset: isSelectedCompare ? 450 : isProblem ? 300 : 0,
      });

      marker.bindPopup(
        buildPopupHtml(station, returnQuery, isSelectedCompare, compareFull),
        { maxWidth: 295 }
      );
      marker.bindTooltip(
        `${station.meta.pt} · ${station.meta.block} (${station.status})`,
        { direction: "top", offset: [0, -10] }
      );
      marker.addTo(group);
    }

    if (coords.length > 0) {
      map.invalidateSize();
      map.fitBounds(L.latLngBounds(coords), { padding: [36, 36], maxZoom: 12 });
    }
  }, [mappableStations, mode, selectedCompareImeis, returnQuery]);

  const handleFitBounds = () => {
    const map = mapRef.current;
    if (!map || mappableStations.length === 0) return;
    const coords = mappableStations
      .filter((s) => s.gps.activeLat !== null && s.gps.activeLng !== null)
      .map(
        (s) =>
          [s.gps.activeLat as number, s.gps.activeLng as number] as [
            number,
            number,
          ]
      );
    if (coords.length === 0) return;
    map.fitBounds(L.latLngBounds(coords), { padding: [36, 36], maxZoom: 12 });
  };

  return (
    <section
      aria-labelledby="heading-peta-stasiun"
      className="survey-panel p-4 sm:p-5"
    >
      <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <h2
            id="heading-peta-stasiun"
            className="text-lg font-bold text-[#132422]"
          >
            Peta sebaran ({mappableStations.length} dari {totalStationsCount} stasiun)
          </h2>
          <p className="mt-0.5 text-xs text-[#435350] sm:text-sm">
            {gpsLockedCount} titik GPS aktif dan {refCoordCount} titik referensi Netra360. Klik pin untuk detail alat atau tambah ke perbandingan.
            {unmappedCount > 0 ? ` ${unmappedCount} alat belum memiliki koordinat.` : ""}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setMode("status")}
            aria-pressed={mode === "status"}
            className={
              mode === "status"
                ? "btn-primary text-xs sm:text-sm"
                : "btn-secondary text-xs sm:text-sm"
            }
          >
            Warna status kirim
          </button>
          <button
            type="button"
            onClick={() => setMode("zone")}
            aria-pressed={mode === "zone"}
            className={
              mode === "zone"
                ? "btn-primary text-xs sm:text-sm"
                : "btn-secondary text-xs sm:text-sm"
            }
          >
            Warna zona TMAT
          </button>
          <button
            type="button"
            onClick={handleFitBounds}
            disabled={mappableStations.length === 0}
            className="btn-secondary text-xs sm:text-sm"
          >
            Pusatkan peta
          </button>
        </div>
      </div>

      <div className="relative">
        <div
          ref={containerRef}
          className="h-[360px] w-full sm:h-[440px]"
          aria-label="Peta interaktif lokasi stasiun TMAT"
        />

        {mappableStations.length === 0 && (
          <div className="absolute inset-0 z-[500] flex flex-col items-center justify-center rounded-[6px] border border-[#C9D3CE] bg-[#F6F7F4]/95 p-6 text-center">
            <p className="text-base font-bold text-[#132422]">
              Tidak ada titik stasiun yang cocok dengan filter aktif.
            </p>
            <p className="mt-1 text-sm text-[#435350]">
              Reset filter global untuk menampilkan seluruh titik di peta.
            </p>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                className="btn-primary mt-4"
              >
                Reset semua filter
              </button>
            )}
          </div>
        )}
      </div>

      <div className="mt-4 flex flex-col gap-3 border-t border-[#C9D3CE] pt-3 text-xs font-medium text-[#132422] sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-4">
          {mode === "status" ? (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-3.5 rounded-full border border-[#132422] bg-[#B42318]" />
                Tidak kirim
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-3.5 rounded-full border border-[#132422] bg-[#B45309]" />
                Terlambat
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-3.5 rounded-full border border-[#132422] bg-[#166534]" />
                Aktif
              </span>
            </>
          ) : (
            <>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-3.5 rounded-full border border-[#132422] bg-[#B42318]" />
                Kering (&lt; -40 cm)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-3.5 rounded-full border border-[#132422] bg-[#166534]" />
                Ideal (-40 s.d. -10 cm)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-3.5 rounded-full border border-[#132422] bg-[#165B8C]" />
                Sangat dangkal (&gt; -10 cm)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="inline-block h-3.5 w-3.5 rounded-full border border-[#132422] bg-[#435350]" />
                Belum ada data
              </span>
            </>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-[#132422] bg-[#FFFFFF]" />
            GPS aktif
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="inline-block h-3.5 w-3.5 rounded-full border-2 border-dashed border-[#132422] bg-[#FFFFFF]" />
            Referensi Netra360
          </span>
        </div>
      </div>
    </section>
  );
}
