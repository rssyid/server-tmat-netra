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
  flatline: "Pembacaan datar (flatline)",
  spike: "Lonjakan mendadak",
  drop: "Penurunan mendadak",
  rain_no_response: "Hujan tanpa respons TMAT",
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
      container: "bg-[#FEE2E2]",
      badge: "bg-[#B91C1C] text-[#FFFFFF]",
      text: "text-[#451A1A]",
    };
  }
  if (severity === "warning") {
    return {
      container: "bg-[#FEF3C7]",
      badge: "bg-[#92400E] text-[#FFFFFF]",
      text: "text-[#451A03]",
    };
  }
  return {
    container: "bg-[#DBEAFE]",
    badge: "bg-[#1D4ED8] text-[#FFFFFF]",
    text: "text-[#111111]",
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
    <div className="space-y-6">
      {/* Narrative Analysis Card */}
      <section
        aria-label="Analisis kondisi alat dan hidrologi"
        className="brutal-box bg-[#FFFFFF] overflow-hidden"
      >
        <div className="bg-[#14332B] text-[#FFFFFF] p-4 sm:p-5 border-b-2 border-[#111111] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div className="space-y-1.5">
            <h2 className="text-lg sm:text-xl font-extrabold text-[#FFFFFF]">
              Analisis kondisi alat dan hidrologi
            </h2>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span
                className={`inline-flex items-center px-2.5 py-1 font-bold border-2 border-[#111111] ${
                  isGemini
                    ? "bg-[#DCFCE7] text-[#14532D]"
                    : "bg-[#FEF3C7] text-[#78350F]"
                }`}
              >
                {isGemini
                  ? `Dibuat oleh AI · ${analysis.model || "gemini-flash-lite-latest"}`
                  : "Dibuat oleh aturan otomatis"}
              </span>
              {isUpgrading && (
                <span className="inline-flex items-center px-2.5 py-1 font-bold bg-[#FEF3C7] text-[#78350F] border-2 border-[#111111]">
                  Menyempurnakan narasi AI...
                </span>
              )}
              <span className="text-[#D8ECE3] font-medium">
                Diperbarui {formatDatetimeId(analysis.generatedAtIso)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={onRegenerate}
            disabled={isRegenerating}
            className="brutal-btn bg-[#FACC15] text-[#111111] shrink-0"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              className={isRegenerating ? "animate-spin" : ""}
              aria-hidden="true"
            >
              <path d="M21 12a9 9 0 1 1-2.64-6.36" />
              <path d="M21 3v6h-6" />
            </svg>
            {isRegenerating ? "Membuat ulang analisis..." : "Buat ulang analisis"}
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-5">
          {regenerateFeedback && (
            <div
              role="status"
              aria-live="polite"
              className={`border-2 border-[#111111] px-3 py-2 text-xs sm:text-sm font-bold ${
                regenerateFeedback.kind === "success"
                  ? "bg-[#DCFCE7] text-[#14532D]"
                  : regenerateFeedback.kind === "fallback"
                  ? "bg-[#FEF3C7] text-[#78350F]"
                  : "bg-[#FEE2E2] text-[#991B1B]"
              }`}
            >
              {regenerateFeedback.message}
            </div>
          )}

          {analysis.source === "rule" && analysis.fallbackReason && (
            <p className="border border-[#111111] bg-[#FEF3C7] px-3 py-1.5 text-xs font-semibold text-[#78350F]">
              Catatan: {analysis.fallbackReason}
            </p>
          )}

          {/* Primary summary */}
          <div className="border-2 border-[#111111] bg-[#F5F2EB] p-4">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-[#14332B] mb-1.5">
              Ringkasan utama
            </h3>
            <p className="text-base sm:text-lg font-bold text-[#111111] leading-relaxed max-w-[72ch]">
              {analysis.ringkasanUtama}
            </p>
          </div>

          {/* Hydrology & Device notes */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <div className="border-2 border-[#111111] bg-[#FFFFFF] p-4 space-y-1.5">
              <h3 className="text-sm font-extrabold text-[#111111]">
                Analisis hidrologi dan respons hujan
              </h3>
              <p className="text-sm text-[#111111] leading-relaxed max-w-[68ch]">
                {analysis.analisisHidrologi}
              </p>
            </div>

            <div className="border-2 border-[#111111] bg-[#FFFFFF] p-4 space-y-1.5">
              <h3 className="text-sm font-extrabold text-[#111111]">
                Catatan kesehatan perangkat
              </h3>
              <p className="text-sm text-[#111111] leading-relaxed max-w-[68ch]">
                {analysis.catatanPerangkat}
              </p>
            </div>
          </div>

          {/* Action steps */}
          {analysis.langkahLapangan.length > 0 && (
            <div className="border-2 border-[#111111] bg-[#FFFFFF] p-4">
              <h3 className="text-sm font-extrabold text-[#111111] mb-2.5">
                Langkah lapangan yang disarankan
              </h3>
              <ul className="space-y-2 text-sm text-[#111111]">
                {analysis.langkahLapangan.map((step, index) => (
                  <li key={index} className="flex items-start gap-2.5">
                    <span className="inline-flex items-center justify-center min-w-[22px] h-[22px] mt-0.5 text-xs font-extrabold bg-[#FACC15] text-[#111111] border-2 border-[#111111] shrink-0 font-telemetry">
                      {index + 1}
                    </span>
                    <span className="leading-relaxed max-w-[72ch]">{step}</span>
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
        className="brutal-box bg-[#FFFFFF]"
      >
        <div className="px-4 py-3 border-b-2 border-[#111111] bg-[#F5F2EB]">
          <h2 className="text-base sm:text-lg font-extrabold text-[#111111]">
            Metrik hidrologi periode dan ketersediaan 7 hari
          </h2>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 divide-y-2 md:divide-y-0 md:divide-x-2 divide-[#111111]">
          {/* 1. Tren TMAT */}
          <div className="p-4 space-y-2 min-w-0">
            <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#3F3F46]">
              Tren TMAT
            </h3>
            <div className="flex items-baseline justify-between gap-2 flex-wrap">
              <span className="text-xl font-extrabold font-telemetry text-[#111111]">
                {formatSignedCm(metrics.trendPerDayCm, "cm/hari")}
              </span>
              <span className="text-xs font-bold px-2 py-0.5 border-2 border-[#111111] bg-[#F5F2EB] text-[#111111]">
                {TREND_LABELS[metrics.trendDirection]}
              </span>
            </div>
            <p className="text-xs text-[#3F3F46] font-telemetry">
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
          <div className="p-4 space-y-2 min-w-0 md:border-t-0">
            <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#3F3F46]">
              Zona PP 57/2016
            </h3>
            <div>
              <TmatZoneBadge zone={metrics.zone} />
            </div>
            <p className="text-xs text-[#3F3F46]">
              Batas ideal gambut berada pada -40 sampai -10 cm. Di bawah -40 cm tergolong kering.
            </p>
          </div>

          {/* 3. Hujan periode */}
          <div className="p-4 space-y-2 min-w-0 md:border-t-2 xl:border-t-0">
            <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#3F3F46]">
              Hujan periode
            </h3>
            <div className="text-xl font-extrabold font-telemetry text-[#1D4ED8]">
              {formatDecimalId(metrics.totalRainMm, 1)} mm
            </div>
            <p className="text-xs text-[#111111] font-telemetry">
              {metrics.rainHours} jam hujan · puncak{" "}
              {formatDecimalId(metrics.peakRainMmHour, 1)} mm/jam
            </p>
            {metrics.rainResponseNote && (
              <p className="text-xs text-[#3F3F46] leading-snug">
                {metrics.rainResponseNote}
              </p>
            )}
          </div>

          {/* 4. Kelembaban tanah */}
          <div className="p-4 space-y-2 min-w-0 md:border-t-2 xl:border-t-0">
            <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#3F3F46]">
              Kelembaban tanah
            </h3>
            <div className="text-xl font-extrabold font-telemetry text-[#14532D]">
              {metrics.latestSoilMoisturePct !== null
                ? formatPercentId(metrics.latestSoilMoisturePct)
                : "Tidak ada data"}
            </div>
            <p className="text-xs text-[#3F3F46] font-telemetry">
              {metrics.minSoilMoisturePct !== null &&
              metrics.maxSoilMoisturePct !== null
                ? `Min ${formatPercentId(metrics.minSoilMoisturePct)} sampai maks ${formatPercentId(metrics.maxSoilMoisturePct)}`
                : "Rentang belum tersedia"}
            </p>
          </div>

          {/* 5. Ketersediaan 7 hari */}
          <div className="p-4 space-y-2 min-w-0 md:col-span-2 xl:col-span-1 md:border-t-2 xl:border-t-0">
            <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#3F3F46]">
              Ketersediaan 7 hari
            </h3>
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-xl font-extrabold font-telemetry text-[#111111]">
                {station.receivedHours7d} / {station.expectedHours7d} jam
              </span>
              <span className="text-xs font-bold font-telemetry text-[#14332B]">
                {formatPercentId(station.availabilityPct7d)}
              </span>
            </div>
            {/* 7-day daily mini bars */}
            <div
              className="grid grid-cols-7 gap-1 pt-1 items-end"
              aria-label="Grafik jumlah jam data per hari selama 7 hari"
            >
              {station.dailyCounts7d.map((day) => {
                const ratio = Math.min(1, Math.max(0, day.count / 24));
                const barHeightPx = day.count > 0 ? Math.max(6, Math.round(ratio * 34)) : 2;
                const barColor =
                  day.count >= 20
                    ? "bg-[#14532D]"
                    : day.count >= 12
                      ? "bg-[#FACC15]"
                      : day.count > 0
                        ? "bg-[#B91C1C]"
                        : "bg-[#D4D4D8]";
                return (
                  <div
                    key={day.dateIso}
                    className="flex flex-col items-center gap-1"
                    title={`${formatShortDayLabel(day.dateIso)}: ${day.count} dari 24 jam`}
                  >
                    <span className="text-[10px] font-telemetry font-bold text-[#111111]">
                      {day.count}
                    </span>
                    <div className="w-full h-[36px] flex items-end border border-[#111111] bg-[#F5F2EB] p-0.5">
                      <div
                        className={`w-full ${barColor}`}
                        style={{ height: `${barHeightPx}px` }}
                      />
                    </div>
                    <span className="text-[10px] font-semibold text-[#3F3F46] truncate max-w-full">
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
      {metrics.anomalies.length > 0 && (
        <section aria-label="Peringatan anomali sensor" className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-extrabold text-[#111111]">
              Anomali dan peringatan terdeteksi ({metrics.anomalies.length})
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {metrics.anomalies.map((anomaly) => {
              const colors = getAnomalyColors(anomaly.severity);
              return (
                <article
                  key={anomaly.id}
                  className={`border-2 border-[#111111] shadow-[4px_4px_0px_#111111] p-4 space-y-2 ${colors.container}`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span
                      className={`inline-flex items-center px-2 py-0.5 text-xs font-extrabold border-2 border-[#111111] ${colors.badge}`}
                    >
                      {ANOMALY_SEVERITY_LABELS[anomaly.severity]}
                    </span>
                    <span className={`text-xs font-bold ${colors.text}`}>
                      {ANOMALY_KIND_LABELS[anomaly.kind]}
                    </span>
                  </div>
                  <h3 className={`text-base font-extrabold ${colors.text}`}>
                    {anomaly.title}
                  </h3>
                  <p className={`text-sm leading-relaxed ${colors.text}`}>
                    {anomaly.detail}
                  </p>
                  <div className={`flex flex-wrap items-center gap-3 pt-1 text-xs font-telemetry font-semibold ${colors.text}`}>
                    <span>Waktu: {anomaly.labelWib}</span>
                    {anomaly.valueCm !== undefined && anomaly.valueCm !== null && (
                      <span>Nilai: {formatDecimalId(anomaly.valueCm, 1)} cm</span>
                    )}
                    {anomaly.deltaCm !== undefined && anomaly.deltaCm !== null && (
                      <span>Perubahan: {formatSignedCm(anomaly.deltaCm, "cm")}</span>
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
