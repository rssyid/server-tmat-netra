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
        color: "#132422",
        weight: 2.5,
        dashArray: isGpsLocked ? undefined : "4 3",
        fillColor: isGpsLocked ? "#166534" : "#B45309",
        fillOpacity: 0.9,
      }).addTo(map);

      marker.bindPopup(
        `<div style="font-size:12px;line-height:1.45;min-width:170px;color:#132422;">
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
  }, [
    hasCoords,
    activeLat,
    activeLng,
    gps.coordSource,
    meta.pt,
    meta.estate,
    meta.block,
  ]);

  return (
    <section
      aria-label="Lokasi dan status GPS perangkat"
      className="survey-panel space-y-4 p-4 sm:p-5"
    >
      <div className="flex flex-col justify-between gap-2 border-b border-[#C9D3CE] pb-3 sm:flex-row sm:items-center">
        <h2 className="text-lg font-bold text-[#132422]">
          Lokasi dan status GPS
        </h2>
        <GpsStatusBadge gps={gps} />
      </div>

      {hasCoords ? (
        <div
          ref={mapContainerRef}
          className="h-[260px] w-full rounded-[6px] border border-[#6B7E7A] bg-[#E4EBE7]"
          aria-label={`Peta lokasi ${meta.pt} ${meta.estate} ${meta.block}`}
        />
      ) : (
        <div className="flex h-[180px] w-full items-center justify-center rounded-[6px] border border-[#C9D3CE] bg-[#F6F7F4] p-4 text-center text-sm font-medium text-[#132422]">
          Koordinat lokasi belum tersedia dari GPS maupun referensi Netra360.
        </div>
      )}

      <div className="space-y-2 rounded-[4px] border border-[#C9D3CE] bg-[#F6F7F4] p-3 text-sm">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-semibold text-[#132422]">Sumber koordinat</span>
          {gps.coordSource === "gps" ? (
            <span className="inline-flex items-center rounded-[4px] border border-[#A7DFBE] bg-[#ECFDF5] px-2 py-0.5 text-xs font-semibold text-[#166534]">
              GPS aktif
            </span>
          ) : gps.coordSource === "reference" ? (
            <span className="inline-flex items-center rounded-[4px] border border-[#E7C27B] bg-[#FEF3C7] px-2 py-0.5 text-xs font-semibold text-[#92400E]">
              Koordinat referensi Netra360 (GPS belum lock)
            </span>
          ) : (
            <span className="inline-flex items-center rounded-[4px] border border-[#F5B8B4] bg-[#FEF2F2] px-2 py-0.5 text-xs font-semibold text-[#912018]">
              Belum ada koordinat
            </span>
          )}
        </div>

        <dl className="grid grid-cols-1 gap-3 border-t border-[#C9D3CE] pt-2 sm:grid-cols-3">
          <div>
            <dt className="text-xs font-semibold text-[#435350]">
              Lintang (latitude)
            </dt>
            <dd className="font-telemetry font-bold text-[#132422]">
              {activeLat !== null
                ? formatDecimalId(activeLat, 5)
                : "Tidak tersedia"}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-[#435350]">
              Bujur (longitude)
            </dt>
            <dd className="font-telemetry font-bold text-[#132422]">
              {activeLng !== null
                ? formatDecimalId(activeLng, 5)
                : "Tidak tersedia"}
            </dd>
          </div>
          <div>
            <dt className="text-xs font-semibold text-[#435350]">
              Jumlah satelit
            </dt>
            <dd className="font-telemetry font-bold text-[#132422]">
              {satellitesCount !== null
                ? `${satellitesCount} satelit`
                : "Tidak ada data"}
            </dd>
          </div>
        </dl>

        {gps.coordSource === "reference" && meta.coords && (
          <p className="pt-1 text-xs text-[#435350]">
            Menampilkan titik referensi {meta.coords.source} (
            {meta.coords.precision}) karena modul GPS perangkat belum mengunci posisi.
          </p>
        )}
      </div>

      {mapsUrl && (
        <a
          href={mapsUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="btn-secondary w-full"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.1"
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
