"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import type { StationSummary } from "@/lib/types";
import {
  formatDecimalId,
  formatPercentId,
} from "@/lib/format-id";
import { buildOverviewCsv } from "@/lib/csv";
import {
  DeliveryStatusBadge,
  GpsStatusBadge,
  TmatZoneBadge,
} from "./StatusBadge";

export type SortOption =
  | "prioritas"
  | "tmat_terkering"
  | "hujan_terbanyak"
  | "nama_pt";

export interface DirectoryFilters {
  region: string;
  pt: string;
  status: string;
  zone: string;
  gps: string;
  search: string;
  sort: SortOption;
}

export const DEFAULT_DIRECTORY_FILTERS: DirectoryFilters = {
  region: "Semua",
  pt: "Semua",
  status: "Semua",
  zone: "Semua",
  gps: "Semua",
  search: "",
  sort: "prioritas",
};

interface StationDirectoryProps {
  stations: StationSummary[];
  filters: DirectoryFilters;
  onFiltersChange: (next: DirectoryFilters) => void;
  onResetFilters: () => void;
}

const STATUS_PRIORITY: Record<StationSummary["status"], number> = {
  "Tidak kirim": 0,
  Terlambat: 1,
  Aktif: 2,
};

export function StationDirectory({
  stations,
  filters,
  onFiltersChange,
  onResetFilters,
}: StationDirectoryProps) {
  const [selectedImeis, setSelectedImeis] = useState<string[]>([]);

  const regionOptions = useMemo(() => {
    const set = new Set<string>();
    for (const s of stations) {
      if (s.meta.region) set.add(s.meta.region);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "id"));
  }, [stations]);

  const ptOptions = useMemo(() => {
    const set = new Set<string>();
    for (const s of stations) {
      if (s.meta.pt) set.add(s.meta.pt);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "id"));
  }, [stations]);

  const hasActiveFilters =
    filters.region !== "Semua" ||
    filters.pt !== "Semua" ||
    filters.status !== "Semua" ||
    filters.zone !== "Semua" ||
    filters.gps !== "Semua" ||
    filters.search.trim() !== "" ||
    filters.sort !== "prioritas";

  const filteredStations = useMemo(() => {
    const query = filters.search.trim().toLowerCase();

    const list = stations.filter((s) => {
      if (filters.region !== "Semua" && s.meta.region !== filters.region) {
        return false;
      }
      if (filters.pt !== "Semua" && s.meta.pt !== filters.pt) {
        return false;
      }
      if (filters.status !== "Semua" && s.status !== filters.status) {
        return false;
      }
      if (filters.zone !== "Semua" && s.tmatZone !== filters.zone) {
        return false;
      }
      if (filters.gps === "GPS aktif" && !s.gps.isLocked) {
        return false;
      }
      if (filters.gps === "Belum lock" && s.gps.isLocked) {
        return false;
      }
      if (query) {
        const haystack = [
          s.meta.pt,
          s.meta.estate,
          s.meta.block,
          s.meta.imei,
          s.meta.name,
          s.meta.region,
        ]
          .join(" ")
          .toLowerCase();
        if (!haystack.includes(query)) return false;
      }
      return true;
    });

    const sorted = [...list];
    sorted.sort((a, b) => {
      if (filters.sort === "tmat_terkering") {
        const va = a.lastValueCm ?? Number.POSITIVE_INFINITY;
        const vb = b.lastValueCm ?? Number.POSITIVE_INFINITY;
        if (va !== vb) return va - vb;
      } else if (filters.sort === "hujan_terbanyak") {
        if (b.rain24hMm !== a.rain24hMm) return b.rain24hMm - a.rain24hMm;
        if (b.rain7dMm !== a.rain7dMm) return b.rain7dMm - a.rain7dMm;
      } else if (filters.sort === "nama_pt") {
        const ptCmp = a.meta.pt.localeCompare(b.meta.pt, "id");
        if (ptCmp !== 0) return ptCmp;
        return a.meta.block.localeCompare(b.meta.block, "id");
      } else {
        const pDiff = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status];
        if (pDiff !== 0) return pDiff;
        const ageA = a.ageHours ?? Number.POSITIVE_INFINITY;
        const ageB = b.ageHours ?? Number.POSITIVE_INFINITY;
        if (ageB !== ageA) return ageB - ageA;
      }
      return a.meta.name.localeCompare(b.meta.name, "id");
    });

    return sorted;
  }, [stations, filters]);

  const selectedStationMap = useMemo(() => {
    const map = new Map<string, StationSummary>();
    for (const s of stations) {
      map.set(s.meta.imei, s);
    }
    return map;
  }, [stations]);

  const toggleCompareImei = (imei: string) => {
    setSelectedImeis((prev) => {
      if (prev.includes(imei)) {
        return prev.filter((item) => item !== imei);
      }
      if (prev.length >= 4) {
        return prev;
      }
      return [...prev, imei];
    });
  };

  const handleDownloadCsv = () => {
    const csv = buildOverviewCsv(filteredStations);
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "pantauan-tmat-ringkasan.csv";
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const updateField = <K extends keyof DirectoryFilters>(
    key: K,
    value: DirectoryFilters[K]
  ) => {
    onFiltersChange({ ...filters, [key]: value });
  };

  return (
    <section
      id="direktori-stasiun"
      aria-labelledby="heading-direktori-stasiun"
      className="brutal-box p-4 sm:p-5"
    >
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2
            id="heading-direktori-stasiun"
            className="text-xl font-extrabold text-[#111111]"
          >
            Semua perangkat terpantau ({filteredStations.length} dari {stations.length})
          </h2>
          <p className="mt-1 text-sm text-[#3F3F46]">
            Saring berdasarkan wilayah, perusahaan, status kirim, zona TMAT, atau pilih 2 sampai 4 alat untuk dibandingkan.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasActiveFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="brutal-btn bg-[#FFFFFF] text-[#111111] hover:bg-[#F5F2EB]"
            >
              Reset filter
            </button>
          )}
          <button
            type="button"
            onClick={handleDownloadCsv}
            disabled={filteredStations.length === 0}
            className="brutal-btn bg-[#FFFFFF] text-[#111111] hover:bg-[#F5F2EB]"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.3"
              aria-hidden="true"
            >
              <path d="M12 3v12" />
              <path d="M7 10l5 5 5-5" />
              <path d="M4 20h16" />
            </svg>
            <span>Unduh CSV</span>
          </button>
        </div>
      </div>

      {/* Bilah filter */}
      <div className="mb-5 grid grid-cols-1 gap-3 border-2 border-[#111111] bg-[#F5F2EB] p-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="sm:col-span-2 lg:col-span-2">
          <label
            htmlFor="filter-search"
            className="mb-1 block text-xs font-bold text-[#111111]"
          >
            Cari blok, estate, PT, atau IMEI
          </label>
          <input
            id="filter-search"
            type="search"
            value={filters.search}
            onChange={(e) => updateField("search", e.target.value)}
            placeholder="Contoh: A07, PLDK, atau nomor IMEI"
            className="min-h-[44px] w-full border-2 border-[#111111] bg-[#FFFFFF] px-3 py-2 text-sm text-[#111111] placeholder:text-[#52525B]"
          />
        </div>

        <div>
          <label
            htmlFor="filter-region"
            className="mb-1 block text-xs font-bold text-[#111111]"
          >
            Wilayah
          </label>
          <select
            id="filter-region"
            value={filters.region}
            onChange={(e) => updateField("region", e.target.value)}
            className="min-h-[44px] w-full border-2 border-[#111111] bg-[#FFFFFF] px-3 py-2 text-sm font-medium text-[#111111]"
          >
            <option value="Semua">Semua wilayah</option>
            {regionOptions.map((region) => (
              <option key={region} value={region}>
                {region}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="filter-pt"
            className="mb-1 block text-xs font-bold text-[#111111]"
          >
            Perusahaan (PT)
          </label>
          <select
            id="filter-pt"
            value={filters.pt}
            onChange={(e) => updateField("pt", e.target.value)}
            className="min-h-[44px] w-full border-2 border-[#111111] bg-[#FFFFFF] px-3 py-2 text-sm font-medium text-[#111111]"
          >
            <option value="Semua">Semua PT</option>
            {ptOptions.map((pt) => (
              <option key={pt} value={pt}>
                {pt}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label
            htmlFor="filter-status"
            className="mb-1 block text-xs font-bold text-[#111111]"
          >
            Status kirim
          </label>
          <select
            id="filter-status"
            value={filters.status}
            onChange={(e) => updateField("status", e.target.value)}
            className="min-h-[44px] w-full border-2 border-[#111111] bg-[#FFFFFF] px-3 py-2 text-sm font-medium text-[#111111]"
          >
            <option value="Semua">Semua status</option>
            <option value="Tidak kirim">Tidak kirim</option>
            <option value="Terlambat">Terlambat</option>
            <option value="Aktif">Aktif</option>
          </select>
        </div>

        <div>
          <label
            htmlFor="filter-zone"
            className="mb-1 block text-xs font-bold text-[#111111]"
          >
            Zona TMAT (PP 57/2016)
          </label>
          <select
            id="filter-zone"
            value={filters.zone}
            onChange={(e) => updateField("zone", e.target.value)}
            className="min-h-[44px] w-full border-2 border-[#111111] bg-[#FFFFFF] px-3 py-2 text-sm font-medium text-[#111111]"
          >
            <option value="Semua">Semua zona</option>
            <option value="Kering">Kering (&lt; -40 cm)</option>
            <option value="Ideal">Ideal (-40 s.d. -10 cm)</option>
            <option value="Sangat dangkal">Sangat dangkal (&gt; -10 cm)</option>
            <option value="Belum ada data">Belum ada data</option>
          </select>
        </div>

        <div>
          <label
            htmlFor="filter-gps"
            className="mb-1 block text-xs font-bold text-[#111111]"
          >
            Status GPS
          </label>
          <select
            id="filter-gps"
            value={filters.gps}
            onChange={(e) => updateField("gps", e.target.value)}
            className="min-h-[44px] w-full border-2 border-[#111111] bg-[#FFFFFF] px-3 py-2 text-sm font-medium text-[#111111]"
          >
            <option value="Semua">Semua status GPS</option>
            <option value="GPS aktif">GPS aktif</option>
            <option value="Belum lock">Belum lock</option>
          </select>
        </div>

        <div>
          <label
            htmlFor="filter-sort"
            className="mb-1 block text-xs font-bold text-[#111111]"
          >
            Urutkan menurut
          </label>
          <select
            id="filter-sort"
            value={filters.sort}
            onChange={(e) => updateField("sort", e.target.value as SortOption)}
            className="min-h-[44px] w-full border-2 border-[#111111] bg-[#FFFFFF] px-3 py-2 text-sm font-medium text-[#111111]"
          >
            <option value="prioritas">Prioritas masalah</option>
            <option value="tmat_terkering">TMAT terkering</option>
            <option value="hujan_terbanyak">Hujan terbanyak</option>
            <option value="nama_pt">Nama PT</option>
          </select>
        </div>
      </div>

      {/* Baki bandingkan multi-stasiun */}
      {selectedImeis.length > 0 && (
        <div
          role="region"
          aria-label="Alat terpilih untuk perbandingan"
          className="mb-5 flex flex-col gap-3 border-2 border-[#111111] bg-[#FEF9C3] p-3.5 shadow-[3px_3px_0px_#111111] lg:flex-row lg:items-center lg:justify-between"
        >
          <div className="flex flex-col gap-2">
            <div className="text-sm font-extrabold text-[#111111]">
              {selectedImeis.length} alat dipilih untuk perbandingan (minimal 2, maksimal 4)
            </div>
            <div className="flex flex-wrap gap-2">
              {selectedImeis.map((imei) => {
                const st = selectedStationMap.get(imei);
                const label = st ? `${st.meta.pt} · ${st.meta.block}` : imei;
                return (
                  <button
                    key={imei}
                    type="button"
                    onClick={() => toggleCompareImei(imei)}
                    className="inline-flex min-h-[44px] items-center gap-2 border-2 border-[#111111] bg-[#FFFFFF] px-3 py-1 text-xs font-bold text-[#111111] hover:bg-[#FEE2E2]"
                  >
                    <span>{label}</span>
                    <svg
                      width="14"
                      height="14"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2.5"
                      aria-hidden="true"
                    >
                      <path d="M6 6l12 12" />
                      <path d="M18 6l-12 12" />
                    </svg>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSelectedImeis([])}
              className="brutal-btn bg-[#FFFFFF] text-[#111111]"
            >
              Kosongkan pilihan
            </button>
            {selectedImeis.length >= 2 ? (
              <Link
                href={`/bandingkan?imei=${encodeURIComponent(selectedImeis.join(","))}`}
                className="brutal-btn bg-[#FACC15] text-[#111111] no-underline hover:bg-[#FDE047]"
              >
                Bandingkan ({selectedImeis.length} alat)
              </Link>
            ) : (
              <span className="inline-flex min-h-[44px] items-center border-2 border-[#111111] bg-[#FFFFFF] px-3 py-2 text-xs font-bold text-[#92400E]">
                Pilih 1 alat lagi untuk membandingkan
              </span>
            )}
          </div>
        </div>
      )}

      {/* Kondisi kosong */}
      {filteredStations.length === 0 ? (
        <div className="border-2 border-[#111111] bg-[#F5F2EB] p-6 text-center">
          <p className="text-base font-bold text-[#111111]">
            Tidak ada perangkat yang cocok dengan filter saat ini.
          </p>
          <p className="mt-1 text-sm text-[#3F3F46]">
            Ubah kata kunci pencarian atau reset filter untuk melihat seluruh 57 stasiun.
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="brutal-btn mt-4 bg-[#FACC15] text-[#111111]"
            >
              Reset semua filter
            </button>
          )}
        </div>
      ) : (
        <>
          {/* Kartu ponsel/tablet */}
          <div className="grid grid-cols-1 gap-3 lg:hidden">
            {filteredStations.map((station) => {
              const isSelected = selectedImeis.includes(station.meta.imei);
              const disableCompare = !isSelected && selectedImeis.length >= 4;

              return (
                <article
                  key={station.meta.imei}
                  className={`border-2 border-[#111111] p-4 shadow-[3px_3px_0px_#111111] ${
                    station.status === "Tidak kirim"
                      ? "bg-[#FEF2F2]"
                      : station.status === "Terlambat"
                        ? "bg-[#FFFBEB]"
                        : "bg-[#FFFFFF]"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b-2 border-[#111111] pb-2.5">
                    <div>
                      <div className="text-base font-extrabold text-[#111111]">
                        {station.meta.pt} · {station.meta.estate} · {station.meta.block}
                      </div>
                      <div className="mt-0.5 text-xs text-[#3F3F46]">
                        {station.meta.region} ·{" "}
                        <span className="font-telemetry">{station.meta.imei}</span>
                      </div>
                    </div>
                    <DeliveryStatusBadge status={station.status} />
                  </div>

                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <TmatZoneBadge zone={station.tmatZone} />
                    <GpsStatusBadge gps={station.gps} />
                    <span className="border-2 border-[#111111] bg-[#FFFFFF] px-2 py-0.5 text-xs font-bold text-[#111111]">
                      {station.changeLabel}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                    <div>
                      <div className="text-[#3F3F46]">TMAT terakhir</div>
                      <div className="font-telemetry font-bold text-[#111111]">
                        {station.lastValueCm !== null
                          ? `${formatDecimalId(station.lastValueCm, 1)} cm`
                          : "Belum ada data"}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#3F3F46]">Durasi status</div>
                      <div className="font-semibold text-[#111111]">
                        {station.durationText}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#3F3F46]">Hujan 24 jam</div>
                      <div className="font-telemetry font-bold text-[#111111]">
                        {formatDecimalId(station.rain24hMm, 1)} mm
                      </div>
                    </div>
                    <div>
                      <div className="text-[#3F3F46]">Kelembaban tanah</div>
                      <div className="font-telemetry font-bold text-[#111111]">
                        {station.lastSoilMoisturePct !== null
                          ? formatPercentId(station.lastSoilMoisturePct)
                          : "Belum ada data"}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#3F3F46]">Kirim terakhir</div>
                      <div className="font-telemetry text-[#111111]">
                        {station.lastTimestampWibLabel}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#3F3F46]">Ketersediaan 7 hari</div>
                      <div className="font-telemetry font-bold text-[#111111]">
                        {formatPercentId(station.availabilityPct7d)}
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 flex flex-wrap gap-2">
                    <Link
                      href={`/perangkat/${encodeURIComponent(station.meta.imei)}`}
                      className="brutal-btn flex-1 bg-[#FACC15] text-[#111111] no-underline hover:bg-[#FDE047]"
                    >
                      Lihat detail
                    </Link>
                    <button
                      type="button"
                      disabled={disableCompare}
                      onClick={() => toggleCompareImei(station.meta.imei)}
                      aria-pressed={isSelected}
                      className={`brutal-btn flex-1 ${
                        isSelected
                          ? "bg-[#14332B] text-[#FFFFFF]"
                          : "bg-[#FFFFFF] text-[#111111]"
                      }`}
                    >
                      {isSelected ? "Terpilih bandingkan" : "Pilih bandingkan"}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Tabel desktop */}
          <div className="hidden overflow-x-auto lg:block">
            <table className="w-full border-collapse border-2 border-[#111111] text-left text-sm">
              <thead>
                <tr className="border-b-2 border-[#111111] bg-[#14332B] text-[#FFFFFF]">
                  <th scope="col" className="w-14 px-2 py-3 text-center font-bold">
                    Pilih
                  </th>
                  <th scope="col" className="px-3 py-3 font-bold">
                    Lokasi dan IMEI
                  </th>
                  <th scope="col" className="px-3 py-3 font-bold">
                    Status kirim
                  </th>
                  <th scope="col" className="px-3 py-3 font-bold">
                    TMAT dan zona
                  </th>
                  <th scope="col" className="px-3 py-3 text-right font-bold">
                    Hujan 24 jam
                  </th>
                  <th scope="col" className="px-3 py-3 text-right font-bold">
                    Kelembaban
                  </th>
                  <th scope="col" className="px-3 py-3 font-bold">
                    GPS dan 7 hari
                  </th>
                  <th scope="col" className="px-3 py-3 text-right font-bold">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody>
                {filteredStations.map((station) => {
                  const isSelected = selectedImeis.includes(station.meta.imei);
                  const disableCompare = !isSelected && selectedImeis.length >= 4;

                  return (
                    <tr
                      key={station.meta.imei}
                      className={`border-b border-[#111111] transition-colors ${
                        isSelected
                          ? "bg-[#FEF9C3]"
                          : station.status === "Tidak kirim"
                            ? "bg-[#FEF2F2] hover:bg-[#FEE2E2]/60"
                            : station.status === "Terlambat"
                              ? "bg-[#FFFBEB] hover:bg-[#FEF3C7]/60"
                              : "bg-[#FFFFFF] hover:bg-[#F5F2EB]"
                      }`}
                    >
                      <td className="px-2 py-2 text-center">
                        <button
                          type="button"
                          disabled={disableCompare}
                          onClick={() => toggleCompareImei(station.meta.imei)}
                          aria-pressed={isSelected}
                          aria-label={`Pilih ${station.meta.pt} ${station.meta.block} untuk dibandingkan`}
                          className={`inline-flex h-11 w-11 items-center justify-center border-2 border-[#111111] font-bold ${
                            isSelected
                              ? "bg-[#14332B] text-[#FFFFFF]"
                              : "bg-[#FFFFFF] text-[#111111] hover:bg-[#FACC15]"
                          }`}
                        >
                          {isSelected ? (
                            <svg
                              width="18"
                              height="18"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.6"
                              aria-hidden="true"
                            >
                              <path d="M5 13l4 4L19 7" />
                            </svg>
                          ) : (
                            <svg
                              width="18"
                              height="18"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.4"
                              aria-hidden="true"
                            >
                              <path d="M12 5v14" />
                              <path d="M5 12h14" />
                            </svg>
                          )}
                        </button>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-extrabold text-[#111111]">
                          {station.meta.pt} · {station.meta.estate} · {station.meta.block}
                        </div>
                        <div className="mt-0.5 text-xs text-[#3F3F46]">
                          {station.meta.region} ·{" "}
                          <span className="font-telemetry">{station.meta.imei}</span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-col items-start gap-1">
                          <DeliveryStatusBadge status={station.status} />
                          <span className="text-xs font-semibold text-[#111111]">
                            {station.changeLabel} · {station.durationText}
                          </span>
                          <span className="font-telemetry text-[11px] text-[#3F3F46]">
                            {station.lastTimestampWibLabel}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-col items-start gap-1">
                          <span className="font-telemetry text-sm font-extrabold text-[#111111]">
                            {station.lastValueCm !== null
                              ? `${formatDecimalId(station.lastValueCm, 1)} cm`
                              : "Belum ada data"}
                          </span>
                          <TmatZoneBadge zone={station.tmatZone} />
                        </div>
                      </td>
                      <td className="font-telemetry px-3 py-2.5 text-right font-bold text-[#111111]">
                        {formatDecimalId(station.rain24hMm, 1)} mm
                      </td>
                      <td className="font-telemetry px-3 py-2.5 text-right font-bold text-[#111111]">
                        {station.lastSoilMoisturePct !== null
                          ? formatPercentId(station.lastSoilMoisturePct)
                          : "Belum ada data"}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-col items-start gap-1">
                          <GpsStatusBadge gps={station.gps} />
                          <span className="font-telemetry text-xs font-semibold text-[#111111]">
                            Ketersediaan: {formatPercentId(station.availabilityPct7d)}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <Link
                          href={`/perangkat/${encodeURIComponent(station.meta.imei)}`}
                          className="brutal-btn bg-[#FACC15] px-3 py-2 text-xs text-[#111111] no-underline hover:bg-[#FDE047]"
                        >
                          Detail alat
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  );
}
