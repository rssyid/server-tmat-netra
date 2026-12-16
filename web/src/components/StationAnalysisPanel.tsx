"use client";

import React from "react";
import type {
  AnomalyItem,
  HydrologyMetrics,
  PlainAnalysisResult,
  StationSummary,
} from "@/lib/types";
import {
  formatDatetimeId,
  formatDecimalId,
  formatPercentId,
  formatShortDayLabel,
} from "@/lib/format-id";
import { TmatZoneBadge } from "@/components/StatusBadge";

export interface RegenerateFeedback {
  kind: "success" | "fallback" | "error";
  message: string;
}

interface StationAnalysisPanelProps {
  station: StationSummary;
  metrics: HydrologyMetrics;
  analysis: PlainAnalysisResult;
  isUpgrading?: boolean;
  isRegenerating?: boolean;
  regenerateFeedback?: RegenerateFeedback | null;
  onRegenerate: () => void;
}

const TREND_LABELS: Record<HydrologyMetrics["trendDirection"], string> = {
  naik: "Naik",
  turun: "Turun",
  stabil: "Stabil",
  belum_ada_data: "Belum ada data",
};

const ANOMALY_KIND_LABELS: Record<AnomalyItem["kind"], string> = {
  rise_no_rain: "Naik tanpa hujan",
  drop_during_rain: "Turun saat hujan",
  rain_no_response: "Hujan tanpa respons TMAT",
  flatline: "Pembacaan datar (flatline)",
  spike: "Lonjakan mendadak",
  drop: "Penurunan mendadak",
  gps_unlocked: "GPS belum lock",
  gap: "Jeda kirim data",
  threshold: "Melewati batas zona",
};

const ANOMALY_SEVERITY_LABELS: Record<AnomalyItem["severity"], string> = {
  critical: "Kritis",
  warning: "Peringatan",
  info: "Informasi",
};

function getAnomalyColors(severity: AnomalyItem["severity"]): {
  container: string;
  badge: string;
  text: string;
} {
  if (severity === "critical") {
    return {
      container: "border-[#F5B8B4] bg-[#FEF2F2]",
      badge: "bg-[#B42318] text-[#FFFFFF]",
      text: "text-[#912018]",
    };
  }
  if (severity === "warning") {
    return {
      container: "border-[#E7C27B] bg-[#FEF3C7]",
      badge: "bg-[#92400E] text-[#FFFFFF]",
      text: "text-[#92400E]",
    };
  }
  return {
    container: "border-[#9EC5DF] bg-[#EBF4FA]",
    badge: "bg-[#165B8C] text-[#FFFFFF]",
    text: "text-[#132422]",
  };
}

function formatSignedCm(val: number | null, suffix: string): string {
  if (val === null || !Number.isFinite(val)) {
    return "Belum ada data";
  }
  const sign = val > 0 ? "+" : "";
  return `${sign}${formatDecimalId(val, 1)} ${suffix}`;
}

export function StationAnalysisPanel({
  station,
  metrics,
  analysis,
  isUpgrading = false,
  isRegenerating = false,
  regenerateFeedback = null,
  onRegenerate,
}: StationAnalysisPanelProps) {
  const isGemini = analysis.source === "gemini";

  return (
    <div className="space-y-4">
      {/* Narrative Analysis Card */}
      <section
        aria-label="Analisis kondisi alat dan hidrologi"
        className="survey-panel overflow-hidden"
      >
        <div className="flex flex-col justify-between gap-3 border-b border-[#C9D3CE] bg-[#EDF1EE] p-4 sm:flex-row sm:items-center sm:p-5">
          <div className="space-y-1.5">
            <h2 className="text-lg font-bold text-[#132422]">
              Analisis kondisi alat dan hidrologi
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`inline-flex items-center rounded-[4px] border px-2 py-0.5 font-semibold ${
                  isGemini
                    ? "border-[#9EC5DF] bg-[#EBF4FA] text-[#165B8C]"
                    : "border-[#E7C27B] bg-[#FEF3C7] text-[#92400E]"
                }`}
              >
                {isGemini
                  ? `Dibuat oleh AI · ${analysis.model || "gemini-flash-lite-latest"}`
                  : "Dibuat oleh aturan otomatis"}
              </span>
              {isUpgrading && (
                <span className="inline-flex items-center rounded-[4px] border border-[#E7C27B] bg-[#FEF3C7] px-2 py-0.5 font-semibold text-[#92400E]">
                  Menyempurnakan narasi AI...
                </span>
              )}
              <span className="font-medium text-[#435350]">
                Diperbarui {formatDatetimeId(analysis.generatedAtIso)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onRegenerate}
            disabled={isRegenerating}
            className="btn-secondary shrink-0 text-xs sm:text-sm"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.1"
              className={isRegenerating ? "animate-spin" : ""}
              aria-hidden="true"
            >
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
            {isRegenerating ? "Membuat ulang analisis..." : "Buat ulang analisis"}
          </button>
        </div>

        <div className="space-y-4 p-4 sm:p-5">
          {regenerateFeedback && (
            <div
              role="status"
              aria-live="polite"
              className={`rounded-[4px] border px-3 py-2 text-xs font-semibold sm:text-sm ${
                regenerateFeedback.kind === "success"
                  ? "border-[#A7DFBE] bg-[#ECFDF5] text-[#166534]"
                  : regenerateFeedback.kind === "fallback"
                    ? "border-[#E7C27B] bg-[#FEF3C7] text-[#92400E]"
                    : "border-[#F5B8B4] bg-[#FEF2F2] text-[#912018]"
              }`}
            >
              {regenerateFeedback.message}
            </div>
          )}

          {analysis.source === "rule" && analysis.fallbackReason && (
            <p className="rounded-[4px] border border-[#E7C27B] bg-[#FEF3C7] px-3 py-1.5 text-xs font-medium text-[#92400E]">
              Catatan: {analysis.fallbackReason}
            </p>
          )}

          {/* Primary summary */}
          <div className="rounded-[4px] border border-[#C9D3CE] bg-[#F6F7F4] p-4">
            <h3 className="mb-1 text-xs font-bold text-[#0D4A45]">
              Ringkasan utama
            </h3>
            <p className="max-w-[72ch] text-base font-semibold leading-relaxed text-[#132422]">
              {analysis.ringkasanUtama}
            </p>
          </div>

          {/* Hydrology & Device notes */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <div className="space-y-1.5 rounded-[4px] border border-[#C9D3CE] bg-[#FFFFFF] p-4">
              <h3 className="text-sm font-bold text-[#132422]">
                Analisis hidrologi dan respons hujan
              </h3>
              <p className="max-w-[68ch] text-sm leading-relaxed text-[#132422]">
                {analysis.analisisHidrologi}
              </p>
            </div>

            <div className="space-y-1.5 rounded-[4px] border border-[#C9D3CE] bg-[#FFFFFF] p-4">
              <h3 className="text-sm font-bold text-[#132422]">
                Catatan kesehatan perangkat
              </h3>
              <p className="max-w-[68ch] text-sm leading-relaxed text-[#132422]">
                {analysis.catatanPerangkat}
              </p>
            </div>
          </div>

          {/* Action steps */}
          {analysis.langkahLapangan.length > 0 && (
            <div className="rounded-[4px] border border-[#C9D3CE] bg-[#FFFFFF] p-4">
              <h3 className="mb-2.5 text-sm font-bold text-[#132422]">
                Langkah lapangan yang disarankan
              </h3>
              <ul className="space-y-2 text-sm text-[#132422]">
                {analysis.langkahLapangan.map((step, index) => (
                  <li key={index} className="flex items-start gap-2.5">
                    <span className="font-telemetry mt-0.5 inline-flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-[4px] border border-[#0D4A45] bg-[#E6F2F0] text-xs font-bold text-[#0D4A45]">
                      {index + 1}
                    </span>
                    <span className="max-w-[72ch] leading-relaxed">{step}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </section>

      {/* Structured Hydrology & Availability Metric Strip */}
      <section
        aria-label="Ringkasan metrik hidrologi dan ketersediaan"
        className="survey-panel overflow-hidden"
      >
        <div className="border-b border-[#C9D3CE] bg-[#EDF1EE] px-4 py-3">
          <h2 className="text-base font-bold text-[#132422]">
            Metrik hidrologi periode dan ketersediaan 7 hari
          </h2>
        </div>

        <div className="grid grid-cols-1 divide-y divide-[#C9D3CE] md:grid-cols-2 md:divide-x md:divide-y-0 xl:grid-cols-5">
          {/* 1. Tren TMAT */}
          <div className="min-w-0 space-y-2 p-4">
            <h3 className="text-xs font-bold text-[#435350]">Tren TMAT</h3>
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-telemetry text-lg font-bold text-[#132422]">
                {formatSignedCm(metrics.trendPerDayCm, "cm/hari")}
              </span>
              <span className="rounded-[4px] border border-[#C9D3CE] bg-[#EDF1EE] px-2 py-0.5 text-xs font-semibold text-[#132422]">
                {TREND_LABELS[metrics.trendDirection]}
              </span>
            </div>
            <p className="font-telemetry text-xs text-[#435350]">
              Terakhir:{" "}
              {metrics.latestCm !== null
                ? `${formatDecimalId(metrics.latestCm, 1)} cm`
                : "Tidak ada"}
              <br />
              Rentang:{" "}
              {metrics.minCm !== null && metrics.maxCm !== null
                ? `${formatDecimalId(metrics.minCm, 1)} sampai ${formatDecimalId(metrics.maxCm, 1)} cm`
                : "Tidak ada"}
            </p>
          </div>

          {/* 2. Zona PP 57/2016 */}
          <div className="min-w-0 space-y-2 p-4">
            <h3 className="text-xs font-bold text-[#435350]">Zona PP 57/2016</h3>
            <div>
              <TmatZoneBadge zone={metrics.zone} />
            </div>
            <p className="text-xs text-[#435350]">
              Batas ideal gambut berada pada -40 sampai -10 cm. Di bawah -40 cm tergolong kering.
            </p>
          </div>

          {/* 3. Hujan periode */}
          <div className="min-w-0 space-y-2 p-4 md:border-t md:border-[#C9D3CE] xl:border-t-0">
            <h3 className="text-xs font-bold text-[#435350]">Hujan periode</h3>
            <div className="font-telemetry text-lg font-bold text-[#165B8C]">
              {formatDecimalId(metrics.totalRainMm, 1)} mm
            </div>
            <p className="font-telemetry text-xs text-[#132422]">
              {metrics.rainHours} jam hujan · puncak{" "}
              {formatDecimalId(metrics.peakRainMmHour, 1)} mm/jam
            </p>
            {metrics.rainResponseNote && (
              <p className="text-xs leading-snug text-[#435350]">
                {metrics.rainResponseNote}
              </p>
            )}
          </div>

          {/* 4. Kelembaban tanah */}
          <div className="min-w-0 space-y-2 p-4 md:border-t md:border-[#C9D3CE] xl:border-t-0">
            <h3 className="text-xs font-bold text-[#435350]">Kelembaban tanah</h3>
            <div className="font-telemetry text-lg font-bold text-[#166534]">
              {metrics.latestSoilMoisturePct !== null
                ? formatPercentId(metrics.latestSoilMoisturePct)
                : "Tidak ada data"}
            </div>
            <p className="font-telemetry text-xs text-[#435350]">
              {metrics.minSoilMoisturePct !== null &&
              metrics.maxSoilMoisturePct !== null
                ? `Min ${formatPercentId(metrics.minSoilMoisturePct)} sampai maks ${formatPercentId(metrics.maxSoilMoisturePct)}`
                : "Rentang belum tersedia"}
            </p>
          </div>

          {/* 5. Ketersediaan 7 hari */}
          <div className="min-w-0 space-y-2 p-4 md:col-span-2 md:border-t md:border-[#C9D3CE] xl:col-span-1 xl:border-t-0">
            <h3 className="text-xs font-bold text-[#435350]">
              Ketersediaan 7 hari
            </h3>
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-telemetry text-lg font-bold text-[#132422]">
                {station.receivedHours7d} / {station.expectedHours7d} jam
              </span>
              <span className="font-telemetry text-xs font-bold text-[#0D4A45]">
                {formatPercentId(station.availabilityPct7d)}
              </span>
            </div>
            <div
              className="grid grid-cols-7 items-end gap-1 pt-1"
              aria-label="Grafik jumlah jam data per hari selama 7 hari"
            >
              {station.dailyCounts7d.map((day) => {
                const ratio = Math.min(1, Math.max(0, day.count / 24));
                const barHeightPx =
                  day.count > 0 ? Math.max(6, Math.round(ratio * 34)) : 2;
                const barColor =
                  day.count >= 20
                    ? "bg-[#166534]"
                    : day.count >= 12
                      ? "bg-[#B45309]"
                      : day.count > 0
                        ? "bg-[#B42318]"
                        : "bg-[#C9D3CE]";
                return (
                  <div
                    key={day.dateIso}
                    className="flex flex-col items-center gap-1"
                    title={`${formatShortDayLabel(day.dateIso)}: ${day.count} dari 24 jam`}
                  >
                    <span className="font-telemetry text-[10px] font-bold text-[#132422]">
                      {day.count}
                    </span>
                    <div className="flex h-[36px] w-full items-end rounded-[2px] border border-[#C9D3CE] bg-[#F6F7F4] p-0.5">
                      <div
                        className={`w-full rounded-[1px] ${barColor}`}
                        style={{ height: `${barHeightPx}px` }}
                      />
                    </div>
                    <span className="max-w-full truncate text-[10px] font-medium text-[#435350]">
                      {formatShortDayLabel(day.dateIso)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </section>

      {/* Explicit Anomaly Alert Cards */}
      {metrics.anomalies.length === 0 ? (
        <section
          aria-label="Status anomali sensor"
          className="rounded-[6px] border border-[#A7DFBE] bg-[#ECFDF5] p-4 text-sm font-medium text-[#166534]"
        >
          Tidak ada anomali sensor yang terdeteksi pada rentang waktu ini.
        </section>
      ) : (
        <section aria-label="Peringatan anomali sensor" className="space-y-3">
          <h2 className="text-lg font-bold text-[#132422]">
            Anomali dan peringatan terdeteksi ({metrics.anomalies.length})
          </h2>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {metrics.anomalies.map((anomaly) => {
              const colors = getAnomalyColors(anomaly.severity);
              return (
                <article
                  key={anomaly.id}
                  className={`space-y-2 rounded-[6px] border p-4 ${colors.container}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center rounded-[4px] px-2 py-0.5 text-xs font-bold ${colors.badge}`}
                    >
                      {ANOMALY_SEVERITY_LABELS[anomaly.severity]}
                    </span>
                    <span className={`text-xs font-semibold ${colors.text}`}>
                      {ANOMALY_KIND_LABELS[anomaly.kind]}
                    </span>
                  </div>
                  <h3 className={`text-base font-bold ${colors.text}`}>
                    {anomaly.title}
                  </h3>
                  <p className={`text-sm leading-relaxed ${colors.text}`}>
                    {anomaly.detail}
                  </p>
                  <div
                    className={`font-telemetry flex flex-wrap items-center gap-3 pt-1 text-xs font-medium ${colors.text}`}
                  >
                    <span>Waktu: {anomaly.labelWib}</span>
                    {anomaly.startValueCm !== undefined &&
                      anomaly.startValueCm !== null && (
                        <span>
                          Awal: {formatDecimalId(anomaly.startValueCm, 1)} cm
                        </span>
                      )}
                    {anomaly.valueCm !== undefined && anomaly.valueCm !== null && (
                      <span>Nilai: {formatDecimalId(anomaly.valueCm, 1)} cm</span>
                    )}
                    {anomaly.deltaCm !== undefined && anomaly.deltaCm !== null && (
                      <span>Perubahan: {formatSignedCm(anomaly.deltaCm, "cm")}</span>
                    )}
                    {anomaly.rainMm !== undefined && anomaly.rainMm !== null && (
                      <span>Hujan: {formatDecimalId(anomaly.rainMm, 1)} mm</span>
                    )}
                    {anomaly.durationHours !== undefined &&
                      anomaly.durationHours !== null && (
                        <span>Durasi: {anomaly.durationHours} jam</span>
                      )}
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
