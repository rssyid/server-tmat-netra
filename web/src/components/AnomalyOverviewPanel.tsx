"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  buildDeterministicAnomaliesAnalysis,
  flattenFleetAnomalies,
} from "@/lib/analysis";
import { buildAnomaliesCsv } from "@/lib/csv";
import {
  formatDatetimeId,
  formatDecimalId,
  formatTimeId,
} from "@/lib/format-id";
import type {
  AnalysisResponse,
  AnomalyFilterKind,
  AnomalyItem,
  FleetAnomalyRow,
  OverviewPayload,
  PlainAnalysisResult,
  StationSummary,
} from "@/lib/types";
import { buildDetailHref } from "@/lib/url-state";

export const ANOMALY_CATEGORY_OPTIONS: {
  kind: AnomalyFilterKind;
  label: string;
}[] = [
  { kind: "all", label: "Semua" },
  { kind: "rise_no_rain", label: "Naik tanpa hujan" },
  { kind: "drop_during_rain", label: "Turun saat hujan" },
  { kind: "rain_no_response", label: "Hujan tanpa respons" },
  { kind: "flatline", label: "Datar (flatline)" },
  { kind: "spike", label: "Lonjakan" },
  { kind: "drop", label: "Penurunan tajam" },
  { kind: "gap", label: "Jeda kirim" },
  { kind: "threshold", label: "Batas kering" },
  { kind: "gps_unlocked", label: "GPS belum lock" },
];

const ANOMALY_KIND_LABEL_MAP: Record<AnomalyItem["kind"], string> = {
  rise_no_rain: "Naik tanpa hujan",
  drop_during_rain: "Turun saat hujan",
  rain_no_response: "Hujan tanpa respons",
  flatline: "Datar (flatline)",
  spike: "Lonjakan",
  drop: "Penurunan tajam",
  gap: "Jeda kirim",
  threshold: "Batas kering",
  gps_unlocked: "GPS belum lock",
};

const SEVERITY_LABELS: Record<AnomalyItem["severity"], string> = {
  critical: "Kritis",
  warning: "Peringatan",
  info: "Informasi",
};

function getSeverityStyles(severity: AnomalyItem["severity"]): {
  badge: string;
  kindPill: string;
  rowBg: string;
} {
  if (severity === "critical") {
    return {
      badge: "bg-[#B42318] text-[#FFFFFF]",
      kindPill: "border-[#F5B8B4] bg-[#FEF2F2] text-[#912018]",
      rowBg: "bg-[#FEF2F2]/60 hover:bg-[#FEF2F2]",
    };
  }
  if (severity === "warning") {
    return {
      badge: "bg-[#92400E] text-[#FFFFFF]",
      kindPill: "border-[#E7C27B] bg-[#FEF3C7] text-[#92400E]",
      rowBg: "bg-[#FEF3C7]/45 hover:bg-[#FEF3C7]/80",
    };
  }
  return {
    badge: "bg-[#165B8C] text-[#FFFFFF]",
    kindPill: "border-[#9EC5DF] bg-[#EBF4FA] text-[#165B8C]",
    rowBg: "bg-[#FFFFFF] hover:bg-[#F6F7F4]",
  };
}

function formatSignedCm(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return "Kosong";
  }
  const sign = val > 0 ? "+" : "";
  return `${sign}${formatDecimalId(val, 1)} cm`;
}

function downloadCsvFile(filename: string, csvContent: string) {
  const blob = new Blob([csvContent], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

interface AnomalyOverviewPanelProps {
  overview: OverviewPayload;
  filteredStations: StationSummary[];
  anomalyKind: AnomalyFilterKind;
  onAnomalyKindChange: (kind: AnomalyFilterKind) => void;
  selectedCompareImeis: string[];
  onToggleCompare: (imei: string) => void;
  returnQuery: string;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  isRefreshing?: boolean;
}

export function AnomalyOverviewPanel({
  overview,
  filteredStations,
  anomalyKind,
  onAnomalyKindChange,
  selectedCompareImeis,
  onToggleCompare,
  returnQuery,
  hasActiveFilters,
  onResetFilters,
  isRefreshing = false,
}: AnomalyOverviewPanelProps) {
  const [analysis, setAnalysis] = useState<PlainAnalysisResult>(() =>
    buildDeterministicAnomaliesAnalysis(overview)
  );
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [isRegenerating, setIsRegenerating] = useState<boolean>(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [regenerateFeedback, setRegenerateFeedback] = useState<{
    kind: "success" | "fallback" | "error";
    message: string;
  } | null>(null);

  const abortRef = useRef<AbortController | null>(null);

  const fetchAnomaliesAnalysis = useCallback(
    async (forceRefresh = false) => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      if (forceRefresh) {
        setIsRegenerating(true);
        setRegenerateFeedback(null);
      } else {
        setIsAnalyzing(true);
      }
      setAnalysisError(null);

      try {
        const res = await fetch("/api/analysis", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "anomalies",
            range: "7d",
            forceRefresh,
          }),
          signal: controller.signal,
        });
        if (!res.ok) {
          throw new Error(`Status ${res.status}`);
        }
        const data = (await res.json()) as Partial<AnalysisResponse>;
        if (controller.signal.aborted) return;

        if (data.ok && data.analysis) {
          setAnalysis(data.analysis);
          if (forceRefresh) {
            if (data.analysis.source === "gemini") {
              setRegenerateFeedback({
                kind: "success",
                message: `Berhasil: analisis anomali diperbarui oleh AI (${data.analysis.model || "gemini-flash-lite-latest"}) pada ${formatTimeId(data.analysis.generatedAtIso)}.`,
              });
            } else {
              setRegenerateFeedback({
                kind: "fallback",
                message: `Gagal memakai AI (${data.analysis.fallbackReason || "layanan tidak merespons"}). Analisis diperbarui dengan aturan otomatis.`,
              });
            }
          }
        } else if (forceRefresh) {
          setRegenerateFeedback({
            kind: "error",
            message:
              "Gagal membuat ulang analisis anomali. Periksa koneksi lalu coba lagi.",
          });
        } else if (data.error) {
          setAnalysisError(data.error);
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") {
          return;
        }
        if (forceRefresh) {
          setRegenerateFeedback({
            kind: "error",
            message:
              "Gagal membuat ulang analisis anomali. Periksa koneksi lalu coba lagi.",
          });
        } else {
          setAnalysisError(
            "Analisis AI anomali belum tersedia saat ini. Menampilkan ringkasan berbasis aturan."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          if (forceRefresh) {
            setIsRegenerating(false);
          } else {
            setIsAnalyzing(false);
          }
        }
      }
    },
    []
  );

  useEffect(() => {
    setAnalysis(buildDeterministicAnomaliesAnalysis(overview));
    setRegenerateFeedback(null);
    void fetchAnomaliesAnalysis(false);
    return () => {
      abortRef.current?.abort();
    };
  }, [overview, fetchAnomaliesAnalysis]);

  const allFilteredRows = useMemo<FleetAnomalyRow[]>(
    () => flattenFleetAnomalies(filteredStations),
    [filteredStations]
  );

  const countsByKind = useMemo(() => {
    const map = new Map<AnomalyFilterKind, number>();
    map.set("all", allFilteredRows.length);
    for (const row of allFilteredRows) {
      map.set(row.anomaly.kind, (map.get(row.anomaly.kind) ?? 0) + 1);
    }
    return map;
  }, [allFilteredRows]);

  const visibleRows = useMemo<FleetAnomalyRow[]>(() => {
    if (anomalyKind === "all") return allFilteredRows;
    return allFilteredRows.filter((row) => row.anomaly.kind === anomalyKind);
  }, [allFilteredRows, anomalyKind]);

  const summaryStats = useMemo(() => {
    const affectedImeis = new Set<string>();
    const riseImeis = new Set<string>();
    const dropImeis = new Set<string>();
    let criticalCount = 0;
    let riseCount = 0;
    let dropCount = 0;
    let maxRiseCm: number | null = null;
    let maxDropCm: number | null = null;

    for (const { station, anomaly } of allFilteredRows) {
      affectedImeis.add(station.meta.imei);
      if (anomaly.severity === "critical") criticalCount += 1;

      if (anomaly.kind === "rise_no_rain") {
        riseCount += 1;
        riseImeis.add(station.meta.imei);
        if (
          anomaly.deltaCm !== null &&
          anomaly.deltaCm !== undefined &&
          Number.isFinite(anomaly.deltaCm)
        ) {
          if (maxRiseCm === null || anomaly.deltaCm > maxRiseCm) {
            maxRiseCm = anomaly.deltaCm;
          }
        }
      } else if (anomaly.kind === "drop_during_rain") {
        dropCount += 1;
        dropImeis.add(station.meta.imei);
        if (
          anomaly.deltaCm !== null &&
          anomaly.deltaCm !== undefined &&
          Number.isFinite(anomaly.deltaCm)
        ) {
          if (maxDropCm === null || anomaly.deltaCm < maxDropCm) {
            maxDropCm = anomaly.deltaCm;
          }
        }
      }
    }

    return {
      totalCount: allFilteredRows.length,
      affectedStationsCount: affectedImeis.size,
      criticalCount,
      riseCount,
      riseStationsCount: riseImeis.size,
      maxRiseCm,
      dropCount,
      dropStationsCount: dropImeis.size,
      maxDropCm,
    };
  }, [allFilteredRows]);

  const handleExportCsv = () => {
    if (visibleRows.length === 0) return;
    const csv = buildAnomaliesCsv(visibleRows);
    const suffix = anomalyKind === "all" ? "semua" : anomalyKind;
    downloadCsvFile(`anomali-tmat-7hari-${suffix}.csv`, csv);
  };

  const isGemini = analysis.source === "gemini";

  return (
    <div className="space-y-4">
      {/* 1. AI & Deterministic Anomaly Analysis Panel */}
      <section
        aria-labelledby="heading-analisis-anomali"
        className="survey-panel overflow-hidden"
      >
        <div className="flex flex-col justify-between gap-3 border-b border-[#C9D3CE] bg-[#EDF1EE] p-4 sm:flex-row sm:items-center sm:p-5">
          <div className="space-y-1.5">
            <h2
              id="heading-analisis-anomali"
              className="text-lg font-bold text-[#132422]"
            >
              Analisis anomali armada (7 hari)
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
              {isAnalyzing && !isRegenerating && (
                <span className="inline-flex items-center rounded-[4px] border border-[#E7C27B] bg-[#FEF3C7] px-2 py-0.5 font-semibold text-[#92400E]">
                  Menyusun ringkasan AI...
                </span>
              )}
              {isRefreshing && (
                <span className="inline-flex items-center rounded-[4px] border border-[#9EC5DF] bg-[#EBF4FA] px-2 py-0.5 font-semibold text-[#165B8C]">
                  Menyegarkan data...
                </span>
              )}
              <span className="font-telemetry font-medium text-[#435350]">
                Diperbarui {formatDatetimeId(analysis.generatedAtIso)}
              </span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void fetchAnomaliesAnalysis(true)}
            disabled={isRegenerating}
            className="btn-secondary min-h-[44px] shrink-0 text-xs sm:text-sm"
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

        <div className="space-y-3.5 p-4 sm:p-5">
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

          {!regenerateFeedback && analysisError && (
            <p className="rounded-[4px] border border-[#E7C27B] bg-[#FEF3C7] px-3 py-2 text-xs font-medium text-[#92400E]">
              {analysisError}
            </p>
          )}

          {analysis.source === "rule" && analysis.fallbackReason && (
            <p className="rounded-[4px] border border-[#E7C27B] bg-[#FEF3C7] px-3 py-1.5 text-xs font-medium text-[#92400E]">
              Catatan: {analysis.fallbackReason}
            </p>
          )}

          <div className="rounded-[4px] border border-[#C9D3CE] bg-[#F6F7F4] p-3.5 sm:p-4">
            <h3 className="mb-1 text-xs font-bold text-[#0D4A45]">
              Ringkasan utama
            </h3>
            <p className="max-w-[74ch] text-sm font-semibold leading-relaxed text-[#132422] sm:text-base">
              {analysis.ringkasanUtama}
            </p>

            {/* Key metrics strip */}
            <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-telemetry inline-flex items-center gap-1 rounded-[4px] border border-[#C9D3CE] bg-[#FFFFFF] px-2.5 py-1 font-semibold text-[#132422]">
                {overview.totals.totalAnomalies7d} kejadian total
              </span>
              <span className="font-telemetry inline-flex items-center gap-1 rounded-[4px] border border-[#C9D3CE] bg-[#FFFFFF] px-2.5 py-1 font-semibold text-[#132422]">
                {overview.totals.affectedStations7d} dari {overview.totals.total} stasiun terdampak
              </span>
              <span className="font-telemetry inline-flex items-center gap-1 rounded-[4px] border border-[#F5B8B4] bg-[#FEF2F2] px-2.5 py-1 font-semibold text-[#912018]">
                {summaryStats.criticalCount} kritis (sesuai filter)
              </span>
              <span className="font-telemetry inline-flex items-center gap-1 rounded-[4px] border border-[#E7C27B] bg-[#FEF3C7] px-2.5 py-1 font-semibold text-[#92400E]">
                {overview.totals.riseNoRainCount7d} naik tanpa hujan
              </span>
              <span className="font-telemetry inline-flex items-center gap-1 rounded-[4px] border border-[#9EC5DF] bg-[#EBF4FA] px-2.5 py-1 font-semibold text-[#165B8C]">
                {overview.totals.dropDuringRainCount7d} turun saat hujan
              </span>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
            <div className="space-y-1.5 rounded-[4px] border border-[#C9D3CE] bg-[#FFFFFF] p-3.5 sm:p-4">
              <h3 className="text-sm font-bold text-[#132422]">
                Pola TMAT dan curah hujan
              </h3>
              <p className="max-w-[68ch] text-sm leading-relaxed text-[#132422]">
                {analysis.analisisHidrologi}
              </p>
            </div>
            <div className="space-y-1.5 rounded-[4px] border border-[#C9D3CE] bg-[#FFFFFF] p-3.5 sm:p-4">
              <h3 className="text-sm font-bold text-[#132422]">
                Catatan anomali perangkat
              </h3>
              <p className="max-w-[68ch] text-sm leading-relaxed text-[#132422]">
                {analysis.catatanPerangkat}
              </p>
            </div>
          </div>

          {analysis.langkahLapangan.length > 0 && (
            <div className="rounded-[4px] border border-[#C9D3CE] bg-[#FFFFFF] p-3.5 sm:p-4">
              <h3 className="mb-2 text-sm font-bold text-[#132422]">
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

      {/* 2. Two Highlight Summary Cards */}
      <section
        aria-label="Sorotan anomali hidrologi utama"
        className="grid grid-cols-1 gap-3 md:grid-cols-2"
      >
        <button
          type="button"
          onClick={() =>
            onAnomalyKindChange(
              anomalyKind === "rise_no_rain" ? "all" : "rise_no_rain"
            )
          }
          aria-pressed={anomalyKind === "rise_no_rain"}
          className={`flex min-h-[44px] flex-col justify-between rounded-[6px] border p-4 text-left transition-colors ${
            anomalyKind === "rise_no_rain"
              ? "border-[#0D4A45] bg-[#E6F2F0]"
              : "border-[#C9D3CE] bg-[#FFFFFF] hover:border-[#0D4A45] hover:bg-[#F6F7F4]"
          }`}
        >
          <div className="flex w-full items-start justify-between gap-2">
            <div>
              <span className="text-xs font-bold uppercase tracking-wide text-[#92400E]">
                Pola aliran masuk / sensor hujan
              </span>
              <h3 className="mt-0.5 text-base font-bold text-[#132422]">
                TMAT naik tanpa hujan
              </h3>
            </div>
            <span
              className={`font-telemetry inline-flex items-center rounded-[4px] border px-2.5 py-1 text-xs font-bold ${
                summaryStats.riseCount > 0
                  ? "border-[#E7C27B] bg-[#FEF3C7] text-[#92400E]"
                  : "border-[#A7DFBE] bg-[#ECFDF5] text-[#166534]"
              }`}
            >
              {summaryStats.riseCount} kejadian
            </span>
          </div>

          <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2 border-t border-[#C9D3CE] pt-2.5 text-xs">
            <span className="font-telemetry font-semibold text-[#132422]">
              {summaryStats.riseStationsCount} stasiun terdampak
            </span>
            <span className="font-telemetry font-bold text-[#0D4A45]">
              Kenaikan maks:{" "}
              {summaryStats.maxRiseCm !== null
                ? formatSignedCm(summaryStats.maxRiseCm)
                : "0 cm"}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-[#435350]">
            {anomalyKind === "rise_no_rain"
              ? "Filter aktif. Klik lagi untuk menampilkan semua kategori."
              : "Klik untuk menyaring tabel hanya kejadian naik tanpa hujan."}
          </p>
        </button>

        <button
          type="button"
          onClick={() =>
            onAnomalyKindChange(
              anomalyKind === "drop_during_rain" ? "all" : "drop_during_rain"
            )
          }
          aria-pressed={anomalyKind === "drop_during_rain"}
          className={`flex min-h-[44px] flex-col justify-between rounded-[6px] border p-4 text-left transition-colors ${
            anomalyKind === "drop_during_rain"
              ? "border-[#0D4A45] bg-[#E6F2F0]"
              : "border-[#C9D3CE] bg-[#FFFFFF] hover:border-[#0D4A45] hover:bg-[#F6F7F4]"
          }`}
        >
          <div className="flex w-full items-start justify-between gap-2">
            <div>
              <span className="text-xs font-bold uppercase tracking-wide text-[#165B8C]">
                Pola drainase / kebocoran pintu air
              </span>
              <h3 className="mt-0.5 text-base font-bold text-[#132422]">
                TMAT turun saat hujan
              </h3>
            </div>
            <span
              className={`font-telemetry inline-flex items-center rounded-[4px] border px-2.5 py-1 text-xs font-bold ${
                summaryStats.dropCount > 0
                  ? "border-[#9EC5DF] bg-[#EBF4FA] text-[#165B8C]"
                  : "border-[#A7DFBE] bg-[#ECFDF5] text-[#166534]"
              }`}
            >
              {summaryStats.dropCount} kejadian
            </span>
          </div>

          <div className="mt-3 flex flex-wrap items-baseline justify-between gap-2 border-t border-[#C9D3CE] pt-2.5 text-xs">
            <span className="font-telemetry font-semibold text-[#132422]">
              {summaryStats.dropStationsCount} stasiun terdampak
            </span>
            <span className="font-telemetry font-bold text-[#912018]">
              Penurunan maks:{" "}
              {summaryStats.maxDropCm !== null
                ? formatSignedCm(summaryStats.maxDropCm)
                : "0 cm"}
            </span>
          </div>
          <p className="mt-1.5 text-xs text-[#435350]">
            {anomalyKind === "drop_during_rain"
              ? "Filter aktif. Klik lagi untuk menampilkan semua kategori."
              : "Klik untuk menyaring tabel hanya kejadian turun saat hujan."}
          </p>
        </button>
      </section>

      {/* 3. Category Filter Chips, CSV Export, and Flat Event Table */}
      <section
        aria-labelledby="heading-daftar-anomali"
        className="survey-panel p-4 sm:p-5"
      >
        <div className="mb-3 flex flex-col gap-3 border-b border-[#C9D3CE] pb-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2
              id="heading-daftar-anomali"
              className="text-lg font-bold text-[#132422]"
            >
              Daftar kejadian anomali ({visibleRows.length} dari{" "}
              {allFilteredRows.length})
            </h2>
            <p className="mt-0.5 text-xs text-[#435350] sm:text-sm">
              1 baris menampilkan 1 kejadian dalam 7 hari terakhir, diurutkan dari tingkat kritis dan waktu terbaru.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {hasActiveFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                className="btn-secondary min-h-[44px] text-xs sm:text-sm"
              >
                Reset filter stasiun
              </button>
            )}
            <button
              type="button"
              onClick={handleExportCsv}
              disabled={visibleRows.length === 0}
              className="btn-secondary min-h-[44px] text-xs sm:text-sm"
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
              <span>Ekspor CSV Anomali</span>
            </button>
          </div>
        </div>

        {/* Category filter chips */}
        <div
          role="group"
          aria-label="Filter kategori anomali"
          className="mb-4 flex flex-wrap items-center gap-1.5"
        >
          {ANOMALY_CATEGORY_OPTIONS.map((option) => {
            const count = countsByKind.get(option.kind) ?? 0;
            const isSelected = anomalyKind === option.kind;

            return (
              <button
                key={option.kind}
                type="button"
                onClick={() => onAnomalyKindChange(option.kind)}
                aria-pressed={isSelected}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  isSelected
                    ? "border-[#0D4A45] bg-[#0D4A45] text-[#FFFFFF]"
                    : "border-[#6B7E7A] bg-[#FFFFFF] text-[#132422] hover:border-[#0D4A45] hover:bg-[#EDF1EE]"
                }`}
              >
                <span>{option.label}</span>
                <span
                  className={`font-telemetry rounded-[3px] px-1.5 py-0.5 text-[11px] font-bold ${
                    isSelected
                      ? "bg-[#093632] text-[#FFFFFF]"
                      : "bg-[#EDF1EE] text-[#132422]"
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </div>

        {visibleRows.length === 0 ? (
          <div className="rounded-[6px] border border-[#C9D3CE] bg-[#F6F7F4] p-6 text-center">
            <p className="text-base font-bold text-[#132422]">
              Tidak ada kejadian anomali yang cocok dengan filter saat ini.
            </p>
            <p className="mt-1 text-sm text-[#435350]">
              {anomalyKind !== "all"
                ? "Ubah kategori anomali ke Semua atau sesuaikan filter stasiun di atas."
                : "Seluruh stasiun pada filter saat ini tidak mencatat anomali dalam 7 hari terakhir."}
            </p>
            <div className="mt-4 flex flex-wrap justify-center gap-2">
              {anomalyKind !== "all" && (
                <button
                  type="button"
                  onClick={() => onAnomalyKindChange("all")}
                  className="btn-primary min-h-[44px]"
                >
                  Tampilkan semua kategori
                </button>
              )}
              {hasActiveFilters && (
                <button
                  type="button"
                  onClick={onResetFilters}
                  className="btn-secondary min-h-[44px]"
                >
                  Reset filter stasiun
                </button>
              )}
            </div>
          </div>
        ) : (
          <>
            {/* Mobile cards (< md) */}
            <div className="grid grid-cols-1 gap-3 md:hidden">
              {visibleRows.map(({ station, anomaly }) => {
                const styles = getSeverityStyles(anomaly.severity);
                const isSelectedCompare = selectedCompareImeis.includes(
                  station.meta.imei
                );
                const disableCompare =
                  !isSelectedCompare && selectedCompareImeis.length >= 4;
                const detailHref = buildDetailHref(
                  station.meta.imei,
                  returnQuery,
                  "analisis"
                );

                return (
                  <article
                    key={`${station.meta.imei}-${anomaly.id}`}
                    className="rounded-[6px] border border-[#C9D3CE] bg-[#FFFFFF] p-3.5"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2 border-b border-[#C9D3CE] pb-2.5">
                      <div className="min-w-0">
                        <Link
                          href={detailHref}
                          className="font-[family-name:var(--font-archivo)] text-base font-bold text-[#0D4A45] underline-offset-2 hover:underline"
                        >
                          {station.meta.pt} · {station.meta.estate} ·{" "}
                          {station.meta.block}
                        </Link>
                        <div className="font-telemetry mt-0.5 text-xs text-[#435350]">
                          {anomaly.labelWib}
                        </div>
                      </div>
                      <span
                        className={`inline-flex items-center rounded-[4px] px-2 py-0.5 text-xs font-bold ${styles.badge}`}
                      >
                        {SEVERITY_LABELS[anomaly.severity]}
                      </span>
                    </div>

                    <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center rounded-[4px] border px-2 py-0.5 text-xs font-semibold ${styles.kindPill}`}
                      >
                        {ANOMALY_KIND_LABEL_MAP[anomaly.kind]}
                      </span>
                      {anomaly.deltaCm !== null &&
                        anomaly.deltaCm !== undefined && (
                          <span className="font-telemetry inline-flex items-center rounded-[4px] border border-[#C9D3CE] bg-[#F6F7F4] px-2 py-0.5 text-xs font-bold text-[#132422]">
                            {formatSignedCm(anomaly.deltaCm)}
                          </span>
                        )}
                      {anomaly.rainMm !== null &&
                        anomaly.rainMm !== undefined && (
                          <span className="font-telemetry inline-flex items-center rounded-[4px] border border-[#9EC5DF] bg-[#EBF4FA] px-2 py-0.5 text-xs font-semibold text-[#165B8C]">
                            Hujan {formatDecimalId(anomaly.rainMm, 1)} mm
                          </span>
                        )}
                    </div>

                    <div className="mt-2.5 space-y-1 text-xs">
                      <p className="font-bold text-[#132422]">{anomaly.title}</p>
                      <p className="leading-relaxed text-[#435350]">
                        {anomaly.detail}
                      </p>
                      {(anomaly.startValueCm !== null &&
                        anomaly.startValueCm !== undefined) ||
                      (anomaly.valueCm !== null &&
                        anomaly.valueCm !== undefined) ? (
                        <p className="font-telemetry pt-1 font-semibold text-[#132422]">
                          TMAT:{" "}
                          {anomaly.startValueCm !== null &&
                          anomaly.startValueCm !== undefined
                            ? `${formatDecimalId(anomaly.startValueCm, 1)} cm ke `
                            : ""}
                          {anomaly.valueCm !== null &&
                          anomaly.valueCm !== undefined
                            ? `${formatDecimalId(anomaly.valueCm, 1)} cm`
                            : "Kosong"}
                        </p>
                      ) : null}
                    </div>

                    <div className="mt-3 flex flex-wrap gap-2">
                      <Link
                        href={detailHref}
                        className="btn-primary min-h-[44px] flex-1 text-xs"
                      >
                        Lihat detail
                      </Link>
                      <button
                        type="button"
                        disabled={disableCompare}
                        onClick={() => onToggleCompare(station.meta.imei)}
                        aria-pressed={isSelectedCompare}
                        className={`btn-secondary min-h-[44px] flex-1 text-xs ${
                          isSelectedCompare
                            ? "border-[#0D4A45] bg-[#0D4A45] text-[#FFFFFF]"
                            : ""
                        }`}
                      >
                        {isSelectedCompare ? "Terpilih" : "+ Bandingkan"}
                      </button>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Desktop flat table (>= md) */}
            <div className="hidden overflow-x-auto rounded-[4px] border border-[#C9D3CE] md:block">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#C9D3CE] bg-[#EDF1EE] text-xs font-bold text-[#132422]">
                    <th scope="col" className="whitespace-nowrap px-3 py-3">
                      Waktu
                    </th>
                    <th scope="col" className="px-3 py-3">
                      Stasiun &amp; PT
                    </th>
                    <th scope="col" className="px-3 py-3">
                      Kategori
                    </th>
                    <th scope="col" className="px-3 py-3">
                      Perubahan TMAT
                    </th>
                    <th scope="col" className="px-3 py-3">
                      Keterangan
                    </th>
                    <th scope="col" className="px-3 py-3 text-right">
                      Aksi
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#C9D3CE]">
                  {visibleRows.map(({ station, anomaly }) => {
                    const styles = getSeverityStyles(anomaly.severity);
                    const isSelectedCompare = selectedCompareImeis.includes(
                      station.meta.imei
                    );
                    const disableCompare =
                      !isSelectedCompare && selectedCompareImeis.length >= 4;
                    const detailHref = buildDetailHref(
                      station.meta.imei,
                      returnQuery,
                      "analisis"
                    );

                    const hasStart =
                      anomaly.startValueCm !== null &&
                      anomaly.startValueCm !== undefined;
                    const hasVal =
                      anomaly.valueCm !== null && anomaly.valueCm !== undefined;
                    const hasDelta =
                      anomaly.deltaCm !== null && anomaly.deltaCm !== undefined;
                    const hasRain =
                      anomaly.rainMm !== null && anomaly.rainMm !== undefined;

                    return (
                      <tr
                        key={`${station.meta.imei}-${anomaly.id}`}
                        className={`align-top transition-colors ${styles.rowBg}`}
                      >
                        <td className="font-telemetry whitespace-nowrap px-3 py-3 text-xs font-medium text-[#132422]">
                          {anomaly.labelWib}
                        </td>
                        <td className="px-3 py-3">
                          <Link
                            href={detailHref}
                            className="font-[family-name:var(--font-archivo)] font-bold text-[#0D4A45] underline-offset-2 hover:underline"
                          >
                            {station.meta.pt} · {station.meta.estate} ·{" "}
                            {station.meta.block}
                          </Link>
                          <div className="mt-0.5 text-xs text-[#435350]">
                            {station.meta.companyFull || station.meta.pt} ·{" "}
                            <span className="font-telemetry">
                              {station.meta.imei}
                            </span>
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="flex flex-col items-start gap-1">
                            <span
                              className={`inline-flex items-center rounded-[4px] px-2 py-0.5 text-[11px] font-bold ${styles.badge}`}
                            >
                              {SEVERITY_LABELS[anomaly.severity]}
                            </span>
                            <span
                              className={`inline-flex items-center whitespace-nowrap rounded-[4px] border px-2 py-0.5 text-xs font-semibold ${styles.kindPill}`}
                            >
                              {ANOMALY_KIND_LABEL_MAP[anomaly.kind]}
                            </span>
                          </div>
                        </td>
                        <td className="font-telemetry px-3 py-3 text-xs">
                          <div className="space-y-1">
                            {hasStart && hasVal ? (
                              <div className="whitespace-nowrap font-semibold text-[#132422]">
                                {formatDecimalId(anomaly.startValueCm, 1)} cm{" "}
                                <span aria-hidden="true">→</span>{" "}
                                {formatDecimalId(anomaly.valueCm, 1)} cm
                              </div>
                            ) : hasVal ? (
                              <div className="whitespace-nowrap font-semibold text-[#132422]">
                                {formatDecimalId(anomaly.valueCm, 1)} cm
                              </div>
                            ) : (
                              <div className="text-[#435350]">
                                Tidak ada TMAT
                              </div>
                            )}

                            {hasDelta && (
                              <div
                                className={`whitespace-nowrap font-bold ${
                                  (anomaly.deltaCm ?? 0) < 0
                                    ? "text-[#912018]"
                                    : "text-[#0D4A45]"
                                }`}
                              >
                                Selisih: {formatSignedCm(anomaly.deltaCm)}
                              </div>
                            )}

                            {hasRain && (
                              <div className="whitespace-nowrap font-semibold text-[#165B8C]">
                                Hujan: {formatDecimalId(anomaly.rainMm, 1)} mm
                              </div>
                            )}

                            {anomaly.durationHours !== null &&
                              anomaly.durationHours !== undefined && (
                                <div className="whitespace-nowrap text-[#435350]">
                                  Durasi: {anomaly.durationHours} jam
                                </div>
                              )}
                          </div>
                        </td>
                        <td className="px-3 py-3">
                          <div className="max-w-[40ch] text-xs font-bold text-[#132422]">
                            {anomaly.title}
                          </div>
                          <p className="mt-0.5 max-w-[44ch] text-xs leading-relaxed text-[#435350]">
                            {anomaly.detail}
                          </p>
                        </td>
                        <td className="px-3 py-3 text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            <Link
                              href={detailHref}
                              className="btn-secondary min-h-[44px] whitespace-nowrap px-3 py-1.5 text-xs"
                            >
                              Detail
                            </Link>
                            <button
                              type="button"
                              disabled={disableCompare}
                              onClick={() => onToggleCompare(station.meta.imei)}
                              aria-pressed={isSelectedCompare}
                              className={`btn-secondary min-h-[44px] whitespace-nowrap px-3 py-1.5 text-xs ${
                                isSelectedCompare
                                  ? "border-[#0D4A45] bg-[#0D4A45] text-[#FFFFFF] hover:bg-[#093632]"
                                  : ""
                              }`}
                            >
                              {isSelectedCompare ? "Terpilih" : "+ Bandingkan"}
                            </button>
                          </div>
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
    </div>
  );
}
