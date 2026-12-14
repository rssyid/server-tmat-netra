"use client";

import type { PtSummary } from "@/lib/types";
import { formatDecimalId, formatPercentId } from "@/lib/format-id";

interface PtSummaryTableProps {
  ptSummaries: PtSummary[];
  activePt: string;
  onSelectPt: (pt: string) => void;
}

export function PtSummaryTable({
  ptSummaries,
  activePt,
  onSelectPt,
}: PtSummaryTableProps) {
  const handleToggle = (pt: string) => {
    onSelectPt(activePt === pt ? "Semua" : pt);
  };

  return (
    <section
      aria-labelledby="heading-rekap-pt"
      className="brutal-box p-4 sm:p-5"
    >
      <div className="mb-4 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 id="heading-rekap-pt" className="text-xl font-extrabold text-[#111111]">
            Rekap per perusahaan ({ptSummaries.length} PT)
          </h2>
          <p className="mt-1 text-sm text-[#3F3F46]">
            Pilih baris PT untuk menyaring daftar perangkat di bawah.
          </p>
        </div>
        {activePt !== "Semua" && (
          <button
            type="button"
            onClick={() => onSelectPt("Semua")}
            className="brutal-btn bg-[#FACC15] text-[#111111]"
          >
            Tampilkan semua PT
          </button>
        )}
      </div>

      {/* Tampilan kartu untuk layar ponsel dan tablet kecil */}
      <div className="grid grid-cols-1 gap-3 md:hidden">
        {ptSummaries.map((row) => {
          const problemCount = row.tidakKirim + row.terlambat;
          const isSelected = activePt === row.pt;

          return (
            <button
              key={row.pt}
              type="button"
              onClick={() => handleToggle(row.pt)}
              aria-pressed={isSelected}
              className={`w-full border-2 border-[#111111] p-4 text-left transition-colors ${
                isSelected
                  ? "bg-[#FEF9C3] shadow-[4px_4px_0px_#111111]"
                  : "bg-[#FFFFFF] shadow-[2px_2px_0px_#111111] hover:bg-[#F5F2EB]"
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b-2 border-[#111111] pb-2">
                <div>
                  <span className="text-base font-extrabold text-[#111111]">
                    {row.pt}
                  </span>
                  <span className="ml-2 text-xs font-semibold text-[#3F3F46]">
                    {row.region}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {isSelected && (
                    <span className="border-2 border-[#111111] bg-[#FACC15] px-2 py-0.5 text-xs font-bold text-[#111111]">
                      Filter aktif
                    </span>
                  )}
                  <span
                    className={`border-2 border-[#111111] px-2 py-0.5 text-xs font-bold ${
                      row.tidakKirim > 0
                        ? "bg-[#FEE2E2] text-[#991B1B]"
                        : problemCount > 0
                          ? "bg-[#FEF3C7] text-[#92400E]"
                          : "bg-[#DCFCE7] text-[#14532D]"
                    }`}
                  >
                    {problemCount > 0 ? `${problemCount} bermasalah` : "Semua aktif"}
                  </span>
                </div>
              </div>

              <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-xs">
                <div>
                  <div className="text-[#3F3F46]">Jumlah alat</div>
                  <div className="font-telemetry font-bold text-[#111111]">
                    {row.total} alat
                  </div>
                </div>
                <div>
                  <div className="text-[#3F3F46]">Rata-rata TMAT</div>
                  <div className="font-telemetry font-bold text-[#111111]">
                    {row.avgTmatCm !== null
                      ? `${formatDecimalId(row.avgTmatCm, 1)} cm`
                      : "Belum ada data"}
                  </div>
                </div>
                <div>
                  <div className="text-[#3F3F46]">Blok kering</div>
                  <div className="font-telemetry font-bold text-[#111111]">
                    {row.dryCount} blok
                  </div>
                </div>
                <div>
                  <div className="text-[#3F3F46]">Hujan 7 hari</div>
                  <div className="font-telemetry font-bold text-[#111111]">
                    {formatDecimalId(row.totalRain7dMm, 1)} mm
                  </div>
                </div>
                <div>
                  <div className="text-[#3F3F46]">Kelembaban</div>
                  <div className="font-telemetry font-bold text-[#111111]">
                    {row.avgSoilMoisturePct !== null
                      ? formatPercentId(row.avgSoilMoisturePct)
                      : "Belum ada data"}
                  </div>
                </div>
                <div>
                  <div className="text-[#3F3F46]">Ketersediaan 7 hari</div>
                  <div className="font-telemetry font-bold text-[#111111]">
                    {formatPercentId(row.avgAvailabilityPct7d)}
                  </div>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      {/* Tampilan tabel desktop */}
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full border-collapse border-2 border-[#111111] text-left text-sm">
          <thead>
            <tr className="border-b-2 border-[#111111] bg-[#14332B] text-[#FFFFFF]">
              <th scope="col" className="px-3 py-3 font-bold">
                PT
              </th>
              <th scope="col" className="px-3 py-3 font-bold">
                Wilayah
              </th>
              <th scope="col" className="px-3 py-3 text-right font-bold">
                Alat
              </th>
              <th scope="col" className="px-3 py-3 font-bold">
                Bermasalah
              </th>
              <th scope="col" className="px-3 py-3 text-right font-bold">
                Rata-rata TMAT
              </th>
              <th scope="col" className="px-3 py-3 text-right font-bold">
                Blok kering
              </th>
              <th scope="col" className="px-3 py-3 text-right font-bold">
                Hujan 7 hari
              </th>
              <th scope="col" className="px-3 py-3 text-right font-bold">
                Kelembaban
              </th>
              <th scope="col" className="px-3 py-3 text-right font-bold">
                Ketersediaan 7 hari
              </th>
            </tr>
          </thead>
          <tbody>
            {ptSummaries.map((row) => {
              const problemCount = row.tidakKirim + row.terlambat;
              const isSelected = activePt === row.pt;

              return (
                <tr
                  key={row.pt}
                  className={`border-b border-[#111111] transition-colors ${
                    isSelected
                      ? "bg-[#FEF9C3]"
                      : "bg-[#FFFFFF] hover:bg-[#F5F2EB]"
                  }`}
                >
                  <td className="px-3 py-2">
                    <button
                      type="button"
                      onClick={() => handleToggle(row.pt)}
                      aria-pressed={isSelected}
                      className="inline-flex min-h-[44px] items-center gap-2 font-extrabold text-[#111111] underline decoration-2 underline-offset-4 hover:text-[#14332B]"
                    >
                      <span>{row.pt}</span>
                      {isSelected && (
                        <span className="border-2 border-[#111111] bg-[#FACC15] px-1.5 py-0.5 text-[11px] font-bold no-underline">
                          Aktif
                        </span>
                      )}
                    </button>
                  </td>
                  <td className="px-3 py-2 font-medium text-[#111111]">
                    {row.region}
                  </td>
                  <td className="font-telemetry px-3 py-2 text-right font-bold text-[#111111]">
                    {row.total}
                  </td>
                  <td className="px-3 py-2">
                    {problemCount === 0 ? (
                      <span className="inline-flex items-center border-2 border-[#111111] bg-[#DCFCE7] px-2 py-0.5 text-xs font-bold text-[#14532D]">
                        0 alat
                      </span>
                    ) : (
                      <span
                        className={`inline-flex items-center border-2 border-[#111111] px-2 py-0.5 text-xs font-bold ${
                          row.tidakKirim > 0
                            ? "bg-[#FEE2E2] text-[#991B1B]"
                            : "bg-[#FEF3C7] text-[#92400E]"
                        }`}
                      >
                        {problemCount} alat ({row.tidakKirim} tidak kirim, {row.terlambat} terlambat)
                      </span>
                    )}
                  </td>
                  <td className="font-telemetry px-3 py-2 text-right font-semibold text-[#111111]">
                    {row.avgTmatCm !== null
                      ? `${formatDecimalId(row.avgTmatCm, 1)} cm`
                      : "Belum ada data"}
                  </td>
                  <td className="font-telemetry px-3 py-2 text-right font-semibold text-[#111111]">
                    {row.dryCount > 0 ? (
                      <span className="font-bold text-[#991B1B]">
                        {row.dryCount}
                      </span>
                    ) : (
                      "0"
                    )}
                  </td>
                  <td className="font-telemetry px-3 py-2 text-right font-semibold text-[#111111]">
                    {formatDecimalId(row.totalRain7dMm, 1)} mm
                  </td>
                  <td className="font-telemetry px-3 py-2 text-right font-semibold text-[#111111]">
                    {row.avgSoilMoisturePct !== null
                      ? formatPercentId(row.avgSoilMoisturePct)
                      : "Belum ada data"}
                  </td>
                  <td className="font-telemetry px-3 py-2 text-right font-bold text-[#111111]">
                    {formatPercentId(row.avgAvailabilityPct7d)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
