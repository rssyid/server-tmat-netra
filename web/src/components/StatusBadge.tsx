"use client";

import type { DeliveryStatus, GpsStatus, TmatZone } from "@/lib/types";

export function DeliveryStatusBadge({ status }: { status: DeliveryStatus }) {
  if (status === "Tidak kirim") {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap border-2 border-[#111111] bg-[#FEE2E2] px-2.5 py-0.5 text-xs font-bold text-[#991B1B]">
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M9 9l6 6" />
          <path d="M15 9l-6 6" />
        </svg>
        <span>Tidak kirim</span>
      </span>
    );
  }

  if (status === "Terlambat") {
    return (
      <span className="inline-flex items-center gap-1.5 whitespace-nowrap border-2 border-[#111111] bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-bold text-[#92400E]">
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.5"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 7v5l3 2" />
        </svg>
        <span>Terlambat</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap border-2 border-[#111111] bg-[#DCFCE7] px-2.5 py-0.5 text-xs font-bold text-[#14532D]">
      <svg
        width="13"
        height="13"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.5"
        aria-hidden="true"
      >
        <circle cx="12" cy="12" r="9" />
        <path d="M8.5 12.5l2.5 2.5 4.5-5" />
      </svg>
      <span>Aktif</span>
    </span>
  );
}

export function TmatZoneBadge({ zone }: { zone: TmatZone }) {
  if (zone === "Kering") {
    return (
      <span
        title="Kedalaman lebih dari 40 cm di bawah permukaan tanah (PP 57/2016)"
        className="inline-flex items-center gap-1.5 whitespace-nowrap border-2 border-[#111111] bg-[#FEE2E2] px-2.5 py-0.5 text-xs font-bold text-[#991B1B]"
      >
        <span className="h-2 w-2 bg-[#B91C1C]" aria-hidden="true" />
        <span>Kering</span>
      </span>
    );
  }

  if (zone === "Ideal") {
    return (
      <span
        title="Kedalaman antara -40 cm sampai -10 cm (PP 57/2016)"
        className="inline-flex items-center gap-1.5 whitespace-nowrap border-2 border-[#111111] bg-[#DCFCE7] px-2.5 py-0.5 text-xs font-bold text-[#14532D]"
      >
        <span className="h-2 w-2 bg-[#14532D]" aria-hidden="true" />
        <span>Ideal</span>
      </span>
    );
  }

  if (zone === "Sangat dangkal") {
    return (
      <span
        title="Kedalaman lebih dangkal dari -10 cm atau tergenang"
        className="inline-flex items-center gap-1.5 whitespace-nowrap border-2 border-[#111111] bg-[#DBEAFE] px-2.5 py-0.5 text-xs font-bold text-[#1D4ED8]"
      >
        <span className="h-2 w-2 bg-[#1D4ED8]" aria-hidden="true" />
        <span>Sangat dangkal</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap border-2 border-[#111111] bg-[#F5F2EB] px-2.5 py-0.5 text-xs font-bold text-[#111111]">
      <span className="h-2 w-2 bg-[#3F3F46]" aria-hidden="true" />
      <span>Belum ada data</span>
    </span>
  );
}

export function GpsStatusBadge({ gps }: { gps: GpsStatus }) {
  if (gps.coordSource === "gps" && gps.isLocked) {
    const satCount = gps.satellites ?? 0;
    return (
      <span
        title="Koordinat langsung dari modul GPS stasiun"
        className="inline-flex items-center gap-1.5 whitespace-nowrap border-2 border-[#111111] bg-[#DCFCE7] px-2.5 py-0.5 text-xs font-bold text-[#14532D]"
      >
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.3"
          aria-hidden="true"
        >
          <path d="M12 21s-6-5.3-6-10a6 6 0 1 1 12 0c0 4.7-6 10-6 10z" />
          <circle cx="12" cy="11" r="2" />
        </svg>
        <span>{satCount} satelit</span>
      </span>
    );
  }

  if (gps.coordSource === "reference") {
    return (
      <span
        title="GPS belum lock, posisi memakai koordinat referensi Netra360"
        className="inline-flex items-center gap-1.5 whitespace-nowrap border-2 border-[#111111] bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-bold text-[#92400E]"
      >
        <svg
          width="13"
          height="13"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.3"
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="9" strokeDasharray="3 2" />
          <path d="M12 8v4" />
          <path d="M12 16h.01" />
        </svg>
        <span>GPS belum lock</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap border-2 border-[#111111] bg-[#F5F2EB] px-2.5 py-0.5 text-xs font-bold text-[#3F3F46]">
      <span>Tanpa koordinat</span>
    </span>
  );
}
