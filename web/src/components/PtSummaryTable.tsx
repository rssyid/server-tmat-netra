"use client";

import { useEffect, useRef, useState } from "react";
import type { PtSummary } from "@/lib/types";
import { formatDecimalId, formatPercentId } from "@/lib/format-id";
import {
  PT_SUMMARY_STATUS_NOTE_LINES,
  computePtSummaryFooter,
  copyPtSummaryImageToClipboard,
} from "@/lib/pt-summary-image";

interface PtSummaryTableProps {
  ptSummaries: PtSummary[];
  activePt: string;
  generatedAtIso?: string;
  onViewPtInList: (pt: string) => void;
  onViewPtInMap: (pt: string) => void;
  onClearPt: () => void;
}

export function PtSummaryTable({
  ptSummaries,
  activePt,
  generatedAtIso,
  onViewPtInList,
  onViewPtInMap,
  onClearPt,
}: PtSummaryTableProps) {
  const [copyState, setCopyState] = useState<"idle" | "copying" | "copied">(
    "idle"
  );
  const [copyMessage, setCopyMessage] = useState<string | null>(null);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimerRef.current) {
        clearTimeout(resetTimerRef.current);
      }
    };
  }, []);

  const footer = computePtSummaryFooter(ptSummaries);

  const handleCopyImage = async () => {
    if (copyState === "copying" || ptSummaries.length === 0) return;

    if (resetTimerRef.current) {
      clearTimeout(resetTimerRef.current);
      resetTimerRef.current = null;
    }

    setCopyState("copying");
    setCopyMessage(null);

    const result = await copyPtSummaryImageToClipboard(
      ptSummaries,
      generatedAtIso
    );

    if (result.ok) {
      setCopyState("copied");
      setCopyMessage("Gambar HD tersalin ke clipboard.");
      resetTimerRef.current = setTimeout(() => {
        setCopyState("idle");
        setCopyMessage(null);
      }, 2500);
    } else {
      setCopyState("idle");
      setCopyMessage(result.error ?? "Gagal menyalin gambar HD.");
    }
  };

  return (
    <section
      aria-labelledby="heading-rekap-pt"
      className="survey-panel p-4 sm:p-5"
    >
      <div className="mb-4 flex flex-col gap-2 border-b border-[#C9D3CE] pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="heading-rekap-pt" className="text-lg font-bold text-[#132422]">
            Rekap per perusahaan ({ptSummaries.length} PT)
          </h2>
          <p className="mt-0.5 text-xs text-[#435350] sm:text-sm">
            Pilih Lihat daftar atau Lihat peta pada baris PT untuk menyaring seluruh ruang kerja.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleCopyImage}
            disabled={copyState === "copying" || ptSummaries.length === 0}
            className="btn-secondary min-h-[44px] shrink-0 text-xs sm:text-sm disabled:cursor-not-allowed disabled:opacity-60"
          >
            {copyState === "copying"
              ? "Menyalin..."
              : copyState === "copied"
                ? "Gambar HD tersalin"
                : "Salin Gambar HD"}
          </button>
          {activePt !== "Semua" && (
            <button
              type="button"
              onClick={onClearPt}
              className="btn-secondary min-h-[44px] shrink-0 text-xs sm:text-sm"
            >
              Tampilkan semua PT
            </button>
          )}
        </div>
      </div>

      {copyMessage && (
        <p
          role="status"
          aria-live="polite"
          className={`mb-3 text-xs font-medium sm:text-sm ${
            copyState === "copied" ? "text-[#166534]" : "text-[#92400E]"
          }`}
        >
          {copyMessage}
        </p>
      )}

      {/* Tampilan kartu untuk layar ponsel dan tablet kecil */}
      <div className="grid grid-cols-1 gap-3 md:hidden">
        {ptSummaries.map((row) => {
          const problemCount = row.tidakKirim + row.terlambat;
          const isSelected = activePt === row.pt;

          return (
            <article
              key={row.pt}
              className={`rounded-[6px] border p-4 ${
                isSelected
                  ? "border-[#0D4A45] bg-[#E6F2F0]"
                  : "border-[#C9D3CE] bg-[#FFFFFF]"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#C9D3CE] pb-2">
                <div>
                  <span className="font-[family-name:var(--font-archivo)] text-base font-bold text-[#132422]">
                    {row.pt}
                  </span>
                  <span className="ml-2 text-xs font-medium text-[#435350]">
                    {row.region}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  {isSelected && (
                    <span className="rounded-[4px] border border-[#0D4A45] bg-[#0D4A45] px-2 py-0.5 text-xs font-semibold text-[#FFFFFF]">
                      Filter aktif
                    </span>
                  )}
                  <span
                    className={`rounded-[4px] border px-2 py-0.5 text-xs font-semibold ${
                      row.tidakKirim > 0
                        ? "border-[#F5B8B4] bg-[#FEF2F2] text-[#912018]"
                        : problemCount > 0
                          ? "border-[#E7C27B] bg-[#FEF3C7] text-[#92400E]"
                          : "border-[#A7DFBE] bg-[#ECFDF5] text-[#166534]"
                    }`}
                  >
                    {problemCount > 0 ? `${problemCount} bermasalah` : "Semua aktif"}
                  </span>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                <div>
                  <div className="text-[#435350]">Jumlah alat</div>
                  <div className="font-telemetry font-bold text-[#132422]">
                    {row.total} alat
                  </div>
                </div>
                <div>
                  <div className="text-[#435350]">Rata-rata TMAT</div>
                  <div className="font-telemetry font-bold text-[#132422]">
                    {row.avgTmatCm !== null
                      ? `${formatDecimalId(row.avgTmatCm, 1)} cm`
                      : "Belum ada data"}
                  </div>
                </div>
                <div>
                  <div className="text-[#435350]">Block Kering (&lt;40cm)</div>
                  <div className="font-telemetry font-bold text-[#132422]">
                    {row.dryCount} blok
                  </div>
                </div>
                <div>
                  <div className="text-[#435350]">Rata-rata Hujan 7 hari</div>
                  <div className="font-telemetry font-bold text-[#165B8C]">
                    {formatDecimalId(row.totalRain7dMm, 1)} mm
                  </div>
                </div>
                <div>
                  <div className="text-[#435350]">Kelembaban</div>
                  <div className="font-telemetry font-bold text-[#166534]">
                    {row.avgSoilMoisturePct !== null
                      ? formatPercentId(row.avgSoilMoisturePct)
                      : "Belum ada data"}
                  </div>
                </div>
                <div>
                  <div className="text-[#435350]">Ketersediaan 7 hari</div>
                  <div className="font-telemetry font-bold text-[#132422]">
                    {formatPercentId(row.avgAvailabilityPct7d)}
                  </div>
                </div>
              </div>

              <div className="mt-3.5 flex gap-2">
                <button
                  type="button"
                  onClick={() => onViewPtInList(row.pt)}
                  className="btn-primary flex-1 text-xs"
                >
                  Lihat daftar
                </button>
                <button
                  type="button"
                  onClick={() => onViewPtInMap(row.pt)}
                  className="btn-secondary flex-1 text-xs"
                >
                  Lihat di peta
                </button>
              </div>
            </article>
          );
        })}

        {ptSummaries.length > 0 && (
          <article className="rounded-[6px] border-2 border-[#C9D3CE] bg-[#EDF1EE] p-4">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#C9D3CE] pb-2">
              <span className="font-[family-name:var(--font-archivo)] text-base font-bold text-[#132422]">
                Total / Rata-rata ({footer.ptCount} PT)
              </span>
              <span
                className={`rounded-[4px] border px-2 py-0.5 text-xs font-semibold ${
                  footer.totalTidakKirim > 0
                    ? "border-[#F5B8B4] bg-[#FEF2F2] text-[#912018]"
                    : footer.totalBermasalah > 0
                      ? "border-[#E7C27B] bg-[#FEF3C7] text-[#92400E]"
                      : "border-[#A7DFBE] bg-[#ECFDF5] text-[#166534]"
                }`}
              >
                {footer.totalBermasalah > 0
                  ? `${footer.totalBermasalah} bermasalah`
                  : "Semua aktif"}
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
              <div>
                <div className="text-[#435350]">Total alat</div>
                <div className="font-telemetry font-bold text-[#132422]">
                  {footer.totalAlat} alat
                </div>
              </div>
              <div>
                <div className="text-[#435350]">Rata-rata TMAT</div>
                <div className="font-telemetry font-bold text-[#132422]">
                  {footer.avgTmatCm !== null
                    ? `${formatDecimalId(footer.avgTmatCm, 1)} cm`
                    : "Kosong"}
                </div>
              </div>
              <div>
                <div className="text-[#435350]">Block Kering (&lt;40cm)</div>
                <div
                  className={`font-telemetry font-bold ${
                    footer.totalDryCount > 0 ? "text-[#912018]" : "text-[#132422]"
                  }`}
                >
                  {footer.totalDryCount} blok
                </div>
              </div>
              <div>
                <div className="text-[#435350]">Rata-rata Hujan 7 hari</div>
                <div className="font-telemetry font-bold text-[#165B8C]">
                  {formatDecimalId(footer.avgRain7dMm, 1)} mm
                </div>
              </div>
              <div>
                <div className="text-[#435350]">Kelembaban</div>
                <div className="font-telemetry font-bold text-[#166534]">
                  {footer.avgSoilMoisturePct !== null
                    ? formatPercentId(footer.avgSoilMoisturePct)
                    : "Kosong"}
                </div>
              </div>
              <div>
                <div className="text-[#435350]">Ketersediaan 7 hari</div>
                <div className="font-telemetry font-bold text-[#132422]">
                  {formatPercentId(footer.avgAvailabilityPct7d)}
                </div>
              </div>
            </div>
          </article>
        )}
      </div>

      {/* Tampilan tabel desktop */}
      <div className="hidden overflow-x-auto rounded-[4px] border border-[#C9D3CE] md:block">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className="border-b border-[#C9D3CE] bg-[#EDF1EE] text-xs font-bold text-[#132422]">
              <th scope="col" className="px-3 py-3">
                PT
              </th>
              <th scope="col" className="px-3 py-3">
                Wilayah
              </th>
              <th scope="col" className="px-3 py-3 text-right">
                Alat
              </th>
              <th scope="col" className="px-3 py-3">
                Bermasalah
              </th>
              <th scope="col" className="px-3 py-3 text-right">
                Rata-rata TMAT
              </th>
              <th scope="col" className="px-3 py-3 text-right">
                Block Kering (&lt;40cm)
              </th>
              <th scope="col" className="px-3 py-3 text-right">
                Rata-rata Hujan 7 hari
              </th>
              <th scope="col" className="px-3 py-3 text-right">
                Kelembaban
              </th>
              <th scope="col" className="px-3 py-3 text-right">
                Ketersediaan 7 hari
              </th>
              <th scope="col" className="px-3 py-3 text-right">
                Aksi
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#C9D3CE]">
            {ptSummaries.map((row) => {
              const problemCount = row.tidakKirim + row.terlambat;
              const isSelected = activePt === row.pt;

              return (
                <tr
                  key={row.pt}
                  className={`transition-colors ${
                    isSelected
                      ? "bg-[#E6F2F0]"
                      : "bg-[#FFFFFF] hover:bg-[#F6F7F4]"
                  }`}
                >
                  <td className="px-3 py-2.5">
                    <div className="flex items-center gap-2">
                      <span className="font-[family-name:var(--font-archivo)] font-bold text-[#132422]">
                        {row.pt}
                      </span>
                      {isSelected && (
                        <span className="rounded-[4px] border border-[#0D4A45] bg-[#0D4A45] px-1.5 py-0.5 text-[11px] font-semibold text-[#FFFFFF]">
                          Aktif
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-medium text-[#435350]">
                    {row.region}
                  </td>
                  <td className="font-telemetry px-3 py-2.5 text-right font-semibold text-[#132422]">
                    {row.total}
                  </td>
                  <td className="px-3 py-2.5">
                    {problemCount === 0 ? (
                      <span className="inline-flex items-center rounded-[4px] border border-[#A7DFBE] bg-[#ECFDF5] px-2 py-0.5 text-xs font-semibold text-[#166534]">
                        0 alat
                      </span>
                    ) : (
                      <span
                        className={`inline-flex flex-col items-start rounded-[4px] border px-2 py-1 text-xs font-semibold leading-tight ${
                          row.tidakKirim > 0
                            ? "border-[#F5B8B4] bg-[#FEF2F2] text-[#912018]"
                            : "border-[#E7C27B] bg-[#FEF3C7] text-[#92400E]"
                        }`}
                      >
                        <span>{problemCount} alat</span>
                        <span className="text-[11px] font-medium">
                          ({row.tidakKirim} tidak kirim, {row.terlambat} terlambat)
                        </span>
                      </span>
                    )}
                  </td>
                  <td className="font-telemetry px-3 py-2.5 text-right font-semibold text-[#132422]">
                    {row.avgTmatCm !== null
                      ? `${formatDecimalId(row.avgTmatCm, 1)} cm`
                      : "Kosong"}
                  </td>
                  <td className="font-telemetry px-3 py-2.5 text-right font-semibold text-[#132422]">
                    {row.dryCount > 0 ? (
                      <span className="font-bold text-[#912018]">
                        {row.dryCount}
                      </span>
                    ) : (
                      "0"
                    )}
                  </td>
                  <td className="font-telemetry px-3 py-2.5 text-right font-semibold text-[#165B8C]">
                    {formatDecimalId(row.totalRain7dMm, 1)} mm
                  </td>
                  <td className="font-telemetry px-3 py-2.5 text-right font-semibold text-[#166534]">
                    {row.avgSoilMoisturePct !== null
                      ? formatPercentId(row.avgSoilMoisturePct)
                      : "Kosong"}
                  </td>
                  <td className="font-telemetry px-3 py-2.5 text-right font-bold text-[#132422]">
                    {formatPercentId(row.avgAvailabilityPct7d)}
                  </td>
                  <td className="px-3 py-2.5 text-right">
                    <div className="inline-flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onViewPtInList(row.pt)}
                        className="btn-secondary min-h-[44px] px-2.5 py-1 text-xs"
                      >
                        Daftar
                      </button>
                      <button
                        type="button"
                        onClick={() => onViewPtInMap(row.pt)}
                        className="btn-secondary min-h-[44px] px-2.5 py-1 text-xs"
                      >
                        Peta
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
          {ptSummaries.length > 0 && (
            <tfoot>
              <tr className="border-t-2 border-[#C9D3CE] bg-[#EDF1EE] font-bold text-[#132422]">
                <td className="px-3 py-3 font-[family-name:var(--font-archivo)]">
                  Total / Rata-rata
                </td>
                <td className="px-3 py-3 text-[#435350]">
                  {footer.ptCount} PT
                </td>
                <td className="font-telemetry px-3 py-3 text-right">
                  {footer.totalAlat}
                </td>
                <td className="px-3 py-3">
                  {footer.totalBermasalah === 0 ? (
                    <span className="inline-flex items-center rounded-[4px] border border-[#A7DFBE] bg-[#ECFDF5] px-2 py-0.5 text-xs font-semibold text-[#166534]">
                      0 alat
                    </span>
                  ) : (
                    <span
                      className={`inline-flex flex-col items-start rounded-[4px] border px-2 py-1 text-xs font-semibold leading-tight ${
                        footer.totalTidakKirim > 0
                          ? "border-[#F5B8B4] bg-[#FEF2F2] text-[#912018]"
                          : "border-[#E7C27B] bg-[#FEF3C7] text-[#92400E]"
                      }`}
                    >
                      <span>{footer.totalBermasalah} alat</span>
                      <span className="text-[11px] font-medium">
                        ({footer.totalTidakKirim} tidak kirim, {footer.totalTerlambat} terlambat)
                      </span>
                    </span>
                  )}
                </td>
                <td className="font-telemetry px-3 py-3 text-right">
                  {footer.avgTmatCm !== null
                    ? `${formatDecimalId(footer.avgTmatCm, 1)} cm`
                    : "Kosong"}
                </td>
                <td
                  className={`font-telemetry px-3 py-3 text-right ${
                    footer.totalDryCount > 0 ? "text-[#912018]" : "text-[#132422]"
                  }`}
                >
                  {footer.totalDryCount}
                </td>
                <td className="font-telemetry px-3 py-3 text-right text-[#165B8C]">
                  {formatDecimalId(footer.avgRain7dMm, 1)} mm
                </td>
                <td className="font-telemetry px-3 py-3 text-right text-[#166534]">
                  {footer.avgSoilMoisturePct !== null
                    ? formatPercentId(footer.avgSoilMoisturePct)
                    : "Kosong"}
                </td>
                <td className="font-telemetry px-3 py-3 text-right">
                  {formatPercentId(footer.avgAvailabilityPct7d)}
                </td>
                <td className="px-3 py-3" />
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      <p className="mt-3 text-xs leading-relaxed text-[#435350]">
        {PT_SUMMARY_STATUS_NOTE_LINES.join(" ")}
      </p>
    </section>
  );
}
