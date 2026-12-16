"use client";

import Link from "next/link";
import type { StationSummary } from "@/lib/types";
import { formatDecimalId, formatPercentId } from "@/lib/format-id";
import { buildOverviewCsv } from "@/lib/csv";
import { buildDetailHref } from "@/lib/url-state";
import {
  DeliveryStatusBadge,
  GpsStatusBadge,
  TmatZoneBadge,
} from "./StatusBadge";
import { TmatDepthScale } from "./TmatDepthScale";

interface StationDirectoryProps {
  stations: StationSummary[];
  totalCount: number;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  selectedCompareImeis: string[];
  onToggleCompare: (imei: string) => void;
  returnQuery: string;
}

export function StationDirectory({
  stations,
  totalCount,
  hasActiveFilters,
  onResetFilters,
  selectedCompareImeis,
  onToggleCompare,
  returnQuery,
}: StationDirectoryProps) {
  const handleDownloadCsv = () => {
    const csv = buildOverviewCsv(stations);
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

  return (
    <section
      id="direktori-stasiun"
      aria-labelledby="heading-direktori-stasiun"
      className="survey-panel p-4 sm:p-5"
    >
      <div className="mb-4 flex flex-col gap-3 border-b border-[#C9D3CE] pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2
            id="heading-direktori-stasiun"
            className="text-lg font-bold text-[#132422]"
          >
            Daftar perangkat terpantau ({stations.length} dari {totalCount})
          </h2>
          <p className="mt-0.5 text-xs text-[#435350] sm:text-sm">
            Pilih tombol + untuk mengumpulkan 2 sampai 4 alat ke baki perbandingan, atau buka detail tiap blok.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {hasActiveFilters && (
            <button
              type="button"
              onClick={onResetFilters}
              className="btn-secondary text-xs sm:text-sm"
            >
              Reset filter
            </button>
          )}
          <button
            type="button"
            onClick={handleDownloadCsv}
            disabled={stations.length === 0}
            className="btn-secondary text-xs sm:text-sm"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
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

      {stations.length === 0 ? (
        <div className="rounded-[6px] border border-[#C9D3CE] bg-[#F6F7F4] p-6 text-center">
          <p className="text-base font-bold text-[#132422]">
            Tidak ada perangkat yang cocok dengan filter saat ini.
          </p>
          <p className="mt-1 text-sm text-[#435350]">
            Ubah kata kunci pencarian atau reset filter untuk melihat seluruh {totalCount} stasiun.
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
      ) : (
        <>
          {/* Kartu ponsel/tablet */}
          <div className="grid grid-cols-1 gap-3 lg:hidden">
            {stations.map((station) => {
              const isSelected = selectedCompareImeis.includes(
                station.meta.imei
              );
              const disableCompare =
                !isSelected && selectedCompareImeis.length >= 4;

              return (
                <article
                  key={station.meta.imei}
                  className={`rounded-[6px] border p-3.5 ${
                    isSelected
                      ? "border-[#0D4A45] bg-[#E6F2F0]"
                      : station.status === "Tidak kirim"
                        ? "border-[#F5B8B4] bg-[#FEF2F2]"
                        : station.status === "Terlambat"
                          ? "border-[#E7C27B] bg-[#FEF3C7]"
                          : "border-[#C9D3CE] bg-[#FFFFFF]"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#C9D3CE] pb-2.5">
                    <div className="min-w-0">
                      <div className="font-[family-name:var(--font-archivo)] text-base font-bold text-[#132422]">
                        {station.meta.pt} · {station.meta.estate} · {station.meta.block}
                      </div>
                      <div className="mt-0.5 text-xs text-[#435350]">
                        {station.meta.region} ·{" "}
                        <span className="font-telemetry">
                          {station.meta.imei}
                        </span>
                      </div>
                    </div>
                    <DeliveryStatusBadge status={station.status} />
                  </div>

                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    <TmatZoneBadge zone={station.tmatZone} />
                    <GpsStatusBadge gps={station.gps} />
                    <span className="rounded-[4px] border border-[#C9D3CE] bg-[#FFFFFF] px-2 py-0.5 text-xs font-medium text-[#132422]">
                      {station.changeLabel}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                    <div>
                      <div className="text-[#435350]">TMAT terakhir</div>
                      <div className="font-telemetry font-bold text-[#132422]">
                        {station.lastValueCm !== null
                          ? `${formatDecimalId(station.lastValueCm, 1)} cm`
                          : "Belum ada data"}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#435350]">Durasi status</div>
                      <div className="font-semibold text-[#132422]">
                        {station.durationText}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#435350]">Hujan 24 jam</div>
                      <div className="font-telemetry font-bold text-[#165B8C]">
                        {formatDecimalId(station.rain24hMm, 1)} mm
                      </div>
                    </div>
                    <div>
                      <div className="text-[#435350]">Kelembaban tanah</div>
                      <div className="font-telemetry font-bold text-[#166534]">
                        {station.lastSoilMoisturePct !== null
                          ? formatPercentId(station.lastSoilMoisturePct)
                          : "Belum ada data"}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#435350]">Kirim terakhir</div>
                      <div className="font-telemetry text-[#132422]">
                        {station.lastTimestampWibLabel}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#435350]">Ketersediaan 7 hari</div>
                      <div className="font-telemetry font-bold text-[#132422]">
                        {formatPercentId(station.availabilityPct7d)}
                      </div>
                    </div>
                    <div className="col-span-2 pt-1">
                      <TmatDepthScale
                        valueCm={station.lastValueCm}
                        zone={station.tmatZone}
                        size="compact"
                      />
                    </div>
                  </div>

                  <div className="mt-3.5 flex flex-wrap gap-2">
                    <Link
                      href={buildDetailHref(station.meta.imei, returnQuery)}
                      className="btn-primary flex-1 text-xs sm:text-sm"
                    >
                      Lihat detail
                    </Link>
                    <button
                      type="button"
                      disabled={disableCompare}
                      onClick={() => onToggleCompare(station.meta.imei)}
                      aria-pressed={isSelected}
                      className={`btn-secondary flex-1 text-xs sm:text-sm ${
                        isSelected
                          ? "border-[#0D4A45] bg-[#0D4A45] text-[#FFFFFF] hover:bg-[#093632]"
                          : ""
                      }`}
                    >
                      {isSelected ? "Terpilih bandingkan" : "+ Bandingkan"}
                    </button>
                  </div>
                </article>
              );
            })}
          </div>

          {/* Tabel desktop */}
          <div className="hidden overflow-x-auto rounded-[4px] border border-[#C9D3CE] lg:block">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#C9D3CE] bg-[#EDF1EE] text-xs font-bold text-[#132422]">
                  <th scope="col" className="w-14 px-2 py-3 text-center">
                    Banding
                  </th>
                  <th scope="col" className="px-3 py-3">
                    Lokasi dan IMEI
                  </th>
                  <th scope="col" className="px-3 py-3">
                    Status kirim
                  </th>
                  <th scope="col" className="min-w-[205px] px-3 py-3">
                    TMAT dan skala PP 57/2016
                  </th>
                  <th scope="col" className="px-3 py-3 text-right">
                    Hujan 24 jam
                  </th>
                  <th scope="col" className="px-3 py-3 text-right">
                    Kelembaban
                  </th>
                  <th scope="col" className="px-3 py-3">
                    GPS dan 7 hari
                  </th>
                  <th scope="col" className="px-3 py-3 text-right">
                    Aksi
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#C9D3CE]">
                {stations.map((station) => {
                  const isSelected = selectedCompareImeis.includes(
                    station.meta.imei
                  );
                  const disableCompare =
                    !isSelected && selectedCompareImeis.length >= 4;

                  return (
                    <tr
                      key={station.meta.imei}
                      className={`transition-colors ${
                        isSelected
                          ? "bg-[#E6F2F0]"
                          : station.status === "Tidak kirim"
                            ? "bg-[#FEF2F2]/75 hover:bg-[#FEF2F2]"
                            : station.status === "Terlambat"
                              ? "bg-[#FEF3C7]/60 hover:bg-[#FEF3C7]/90"
                              : "bg-[#FFFFFF] hover:bg-[#F6F7F4]"
                      }`}
                    >
                      <td className="px-2 py-2.5 text-center">
                        <button
                          type="button"
                          disabled={disableCompare}
                          onClick={() => onToggleCompare(station.meta.imei)}
                          aria-pressed={isSelected}
                          aria-label={`Pilih ${station.meta.pt} ${station.meta.block} untuk dibandingkan`}
                          className={`inline-flex h-11 w-11 items-center justify-center rounded-[4px] border transition-colors ${
                            isSelected
                              ? "border-[#0D4A45] bg-[#0D4A45] text-[#FFFFFF]"
                              : "border-[#6B7E7A] bg-[#FFFFFF] text-[#132422] hover:border-[#0D4A45] hover:bg-[#EDF1EE]"
                          }`}
                        >
                          {isSelected ? (
                            <svg
                              width="18"
                              height="18"
                              viewBox="0 0 24 24"
                              fill="none"
                              stroke="currentColor"
                              strokeWidth="2.4"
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
                              strokeWidth="2.2"
                              aria-hidden="true"
                            >
                              <path d="M12 5v14" />
                              <path d="M5 12h14" />
                            </svg>
                          )}
                        </button>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-[family-name:var(--font-archivo)] font-bold text-[#132422]">
                          {station.meta.pt} · {station.meta.estate} · {station.meta.block}
                        </div>
                        <div className="mt-0.5 text-xs text-[#435350]">
                          {station.meta.region} ·{" "}
                          <span className="font-telemetry">
                            {station.meta.imei}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-col items-start gap-1">
                          <DeliveryStatusBadge status={station.status} />
                          <span className="text-xs font-medium text-[#132422]">
                            {station.changeLabel} · {station.durationText}
                          </span>
                          <span className="font-telemetry text-[11px] text-[#435350]">
                            {station.lastTimestampWibLabel}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-col items-start gap-1.5">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-telemetry whitespace-nowrap text-sm font-bold text-[#132422]">
                              {station.lastValueCm !== null
                                ? `${formatDecimalId(station.lastValueCm, 1)} cm`
                                : "Belum ada data"}
                            </span>
                            <TmatZoneBadge zone={station.tmatZone} />
                          </div>
                          <TmatDepthScale
                            valueCm={station.lastValueCm}
                            zone={station.tmatZone}
                            size="compact"
                          />
                        </div>
                      </td>
                      <td className="font-telemetry px-3 py-2.5 text-right font-semibold text-[#165B8C]">
                        {formatDecimalId(station.rain24hMm, 1)} mm
                      </td>
                      <td className="font-telemetry px-3 py-2.5 text-right font-semibold text-[#166534]">
                        {station.lastSoilMoisturePct !== null
                          ? formatPercentId(station.lastSoilMoisturePct)
                          : "Kosong"}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="flex flex-col items-start gap-1">
                          <GpsStatusBadge gps={station.gps} />
                          <span className="font-telemetry text-xs text-[#435350]">
                            7 hari: {formatPercentId(station.availabilityPct7d)}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <Link
                          href={buildDetailHref(station.meta.imei, returnQuery)}
                          className="btn-secondary min-h-[44px] whitespace-nowrap px-3 py-1.5 text-xs"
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
