"use client";

import React, { useEffect, useRef } from "react";
import type LType from "leaflet";
import type { StationSummary } from "@/lib/types";
import { buildGoogleMapsUrl, formatDecimalId } from "@/lib/format-id";
import { GpsStatusBadge } from "@/components/StatusBadge";

interface StationLocationCardProps {
  station: StationSummary;
  latestSatellites: number | null;
}

export default function StationLocationCard({
  station,
  latestSatellites,
}: StationLocationCardProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<LType.Map | null>(null);

  const { gps, meta } = station;
  const activeLat = gps.activeLat;
  const activeLng = gps.activeLng;
  const hasCoords =
    activeLat !== null &&
    activeLng !== null &&
    Number.isFinite(activeLat) &&
    Number.isFinite(activeLng);

  const satellitesCount = latestSatellites ?? gps.satellites;
  const mapsUrl =
    gps.googleMapsUrl ??
    (hasCoords ? buildGoogleMapsUrl(activeLat, activeLng) : null);

  useEffect(() => {
    if (!hasCoords || !mapContainerRef.current) {
      return;
    }

    let cancelled = false;

    async function initMap() {
      const L = (await import("leaflet")).default;
      if (cancelled || !mapContainerRef.current) {
        return;
      }

      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }

      const map = L.map(mapContainerRef.current, {
        center: [activeLat as number, activeLng as number],
        zoom: gps.coordSource === "gps" ? 14 : 11,
        zoomControl: true,
        scrollWheelZoom: false,
      });

      L.tileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png", {
        attribution: "&copy; OpenStreetMap",
        maxZoom: 18,
      }).addTo(map);

      const isGpsLocked = gps.coordSource === "gps";
      const marker = L.circleMarker([activeLat as number, activeLng as number], {
        radius: 10,
        color: "#111111",
        weight: 3,
        dashArray: isGpsLocked ? undefined : "4 3",
        fillColor: isGpsLocked ? "#14532D" : "#FACC15",
        fillOpacity: 0.95,
      }).addTo(map);

      marker.bindPopup(
        `<div style="font-size:12px;line-height:1.45;min-width:170px;">
          <strong>${meta.pt} · ${meta.estate} · ${meta.block}</strong><br/>
          <span>${isGpsLocked ? "GPS aktif" : "Koordinat referensi Netra360"}</span><br/>
          <span style="font-family:monospace;">${formatDecimalId(activeLat, 5)}, ${formatDecimalId(activeLng, 5)}</span>
        </div>`
      );

      mapInstanceRef.current = map;
      setTimeout(() => {
        if (!cancelled) {
          map.invalidateSize();
        }
      }, 100);
    }

    initMap();

    return () => {
      cancelled = true;
      if (mapInstanceRef.current) {
        mapInstanceRef.current.remove();
        mapInstanceRef.current = null;
      }
    };
  }, [hasCoords, activeLat, activeLng, gps.coordSource, meta.pt, meta.estate, meta.block]);

  return (
    <section
      aria-label="Lokasi dan status GPS perangkat"
      className="brutal-box p-4 sm:p-5 bg-[#FFFFFF] space-y-4"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b-2 border-[#111111] pb-3">
        <h2 className="text-lg font-extrabold text-[#111111]">
          Lokasi dan status GPS
        </h2>
        <GpsStatusBadge gps={gps} />
      </div>

      {hasCoords ? (
        <div
          ref={mapContainerRef}
          className="w-full h-[250px] border-2 border-[#111111] bg-[#E7E2D6]"
          aria-label={`Peta lokasi ${meta.pt} ${meta.estate} ${meta.block}`}
        />
      ) : (
        <div className="w-full h-[180px] border-2 border-[#111111] bg-[#F5F2EB] flex items-center justify-center p-4 text-center text-sm font-semibold text-[#111111]">
          Koordinat lokasi belum tersedia dari GPS maupun referensi Netra360.
        </div>
      )}

      <div className="border-2 border-[#111111] bg-[#F5F2EB] p-3 space-y-2 text-sm">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="font-bold text-[#111111]">Sumber koordinat</span>
          {gps.coordSource === "gps" ? (
            <span className="inline-flex items-center px-2 py-0.5 text-xs font-bold border-2 border-[#111111] bg-[#DCFCE7] text-[#14532D]">
              GPS aktif
            </span>
          ) : gps.coordSource === "reference" ? (
            <span className="inline-flex items-center px-2 py-0.5 text-xs font-bold border-2 border-[#111111] bg-[#FEF3C7] text-[#92400E]">
              Koordinat referensi Netra360 (GPS belum lock)
            </span>
          ) : (
            <span className="inline-flex items-center px-2 py-0.5 text-xs font-bold border-2 border-[#111111] bg-[#FEE2E2] text-[#B91C1C]">
              Belum ada koordinat
            </span>
          )}
        </div>

        <dl className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t-2 border-[#111111]">
          <div>
            <dt className="text-xs font-semibold text-[#3F3F46]">Lintang (latitude)</dt>
            <dd className="font-telemetry font-bold text-[#111111]">
              {activeLat !== null ? formatDecimalId(activeLat, 5) : "Tidak tersedia"}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-[#3F3F46]">Bujur (longitude)</dt>
            <dd className="font-telemetry font-bold text-[#111111]">
              {activeLng !== null ? formatDecimalId(activeLng, 5) : "Tidak tersedia"}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-[#3F3F46]">Jumlah satelit</dt>
            <dd className="font-telemetry font-bold text-[#111111]">
              {satellitesCount !== null ? `${satellitesCount} satelit` : "Tidak ada data"}
            </dd>
          </div>
        </dl>

        {gps.coordSource === "reference" && meta.coords && (
          <p className="text-xs text-[#3F3F46] pt-1">
            Menampilkan titik referensi {meta.coords.source} ({meta.coords.precision}) karena modul GPS perangkat belum mengunci posisi.
          </p>
        )}
      </div>

      {mapsUrl && (
        <a
          href={mapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="brutal-btn w-full bg-[#FFFFFF] text-[#111111] hover:bg-[#FACC15] no-underline"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.2"
            aria-hidden="true"
          >
            <path d="M12 21s-6-5.33-6-10a6 6 0 1 1 12 0c0 4.67-6 10-6 10Z" />
            <circle cx="12" cy="11" r="2.5" />
          </svg>
          Buka di Google Maps
        </a>
      )}
    </section>
  );
}
