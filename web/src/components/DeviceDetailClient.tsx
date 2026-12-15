"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import dynamic from "next/dynamic";
import type {
  AnalysisResponse,
  PlainAnalysisResult,
  StationDetailPayload,
  TimeRange,
  TmatZone,
} from "@/lib/types";
import { buildStationSeriesCsv } from "@/lib/csv";
import {
  formatDecimalId,
  formatDurationId,
  formatPercentId,
  formatTimeId,
} from "@/lib/format-id";
import { Navbar } from "@/components/Navbar";
import {
  DeliveryStatusBadge,
  GpsStatusBadge,
  TmatZoneBadge,
} from "@/components/StatusBadge";
import {
  type RegenerateFeedback,
  StationAnalysisPanel,
} from "@/components/StationAnalysisPanel";
import { SensorCharts } from "@/components/SensorCharts";

const StationLocationCard = dynamic(
  () => import("@/components/StationLocationCard"),
  {
    ssr: false,
    loading: () => (
      <div className="brutal-box p-5 bg-[#FFFFFF] h-[380px] flex items-center justify-center text-sm font-bold text-[#3F3F46]">
        Memuat peta lokasi perangkat...
      </div>
    ),
  }
);

interface DeviceDetailClientProps {
  imei: string;
}

const RANGE_OPTIONS: { value: TimeRange; label: string }[] = [
  { value: "24h", label: "24 jam" },
  { value: "7d", label: "7 hari" },
  { value: "30d", label: "30 hari" },
];

const ROWS_PER_PAGE = 24;

function classifyTmatPoint(valueCm: number | null): TmatZone {
  if (valueCm === null || !Number.isFinite(valueCm)) {
    return "Belum ada data";
  }
  if (valueCm > -10) {
    return "Sangat dangkal";
  }
  if (valueCm >= -40) {
    return "Ideal";
  }
  return "Kering";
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

export function DeviceDetailClient({ imei }: DeviceDetailClientProps) {
  const [range, setRange] = useState<TimeRange>("7d");
  const [payload, setPayload] = useState<StationDetailPayload | null>(null);
  const [analysis, setAnalysis] = useState<PlainAnalysisResult | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isUpgradingAnalysis, setIsUpgradingAnalysis] = useState<boolean>(false);
  const [isRegeneratingAnalysis, setIsRegeneratingAnalysis] = useState<boolean>(false);
  const [regenerateFeedback, setRegenerateFeedback] =
    useState<RegenerateFeedback | null>(null);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [cooldownSec, setCooldownSec] = useState<number>(0);
  const [refreshNotice, setRefreshNotice] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);

  const upgradeAbortRef = useRef<AbortController | null>(null);
  const analysisReqIdRef = useRef<number>(0);

  useEffect(() => {
    if (cooldownSec <= 0) {
      return;
    }
    const timer = setInterval(() => {
      setCooldownSec((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSec]);

  const runAnalysisUpgrade = useCallback(
    async (
      targetRange: TimeRange,
      forceRefresh: boolean,
      signal?: AbortSignal
    ) => {
      const reqId = ++analysisReqIdRef.current;
      let activeSignal = signal;

      if (forceRefresh) {
        if (upgradeAbortRef.current) {
          upgradeAbortRef.current.abort();
        }
        const controller = new AbortController();
        upgradeAbortRef.current = controller;
        activeSignal = signal ?? controller.signal;
        setIsUpgradingAnalysis(false);
        setIsRegeneratingAnalysis(true);
        setRegenerateFeedback(null);
      } else {
        setIsUpgradingAnalysis(true);
      }

      try {
        const res = await fetch("/api/analysis", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "station",
            imei,
            range: targetRange,
            forceRefresh,
          }),
          signal: activeSignal,
        });
        if (reqId !== analysisReqIdRef.current) {
          return;
        }
        if (!res.ok) {
          if (forceRefresh) {
            setRegenerateFeedback({
              kind: "error",
              message:
                "Gagal membuat ulang analisis. Periksa koneksi lalu coba lagi.",
            });
          }
          return;
        }
        const data = (await res.json()) as AnalysisResponse;
        if (reqId !== analysisReqIdRef.current) {
          return;
        }
        if (data.ok && data.analysis) {
          setAnalysis(data.analysis);
          if (forceRefresh) {
            if (data.analysis.source === "gemini") {
              setRegenerateFeedback({
                kind: "success",
                message: `Berhasil: analisis diperbarui oleh AI (${data.analysis.model || "gemini-flash-lite-latest"}) pada ${formatTimeId(data.analysis.generatedAtIso)}.`,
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
              "Gagal membuat ulang analisis. Periksa koneksi lalu coba lagi.",
          });
        }
      } catch (err) {
        if (
          reqId === analysisReqIdRef.current &&
          (err as Error).name !== "AbortError"
        ) {
          if (forceRefresh) {
            setRegenerateFeedback({
              kind: "error",
              message:
                "Gagal membuat ulang analisis. Periksa koneksi lalu coba lagi.",
            });
          }
        }
      } finally {
        if (reqId === analysisReqIdRef.current) {
          if (forceRefresh) {
            setIsRegeneratingAnalysis(false);
          } else {
            setIsUpgradingAnalysis(false);
          }
        }
      }
    },
    [imei]
  );

  const loadStation = useCallback(
    async (targetRange: TimeRange) => {
      analysisReqIdRef.current += 1;
      if (upgradeAbortRef.current) {
        upgradeAbortRef.current.abort();
      }

      setLoading(true);
      setError(null);
      setIsUpgradingAnalysis(false);
      setRegenerateFeedback(null);

      try {
        const res = await fetch(
          `/api/stations/${encodeURIComponent(imei)}?range=${targetRange}`,
          { cache: "no-store" }
        );
        if (res.status === 404) {
          setPayload(null);
          setError(`Perangkat dengan IMEI ${imei} tidak ditemukan di Netra360.`);
          return;
        }
        if (!res.ok) {
          const body = await res.json().catch(() => null);
          throw new Error(
            body?.error || `Gagal memuat data perangkat (kode ${res.status}).`
          );
        }

        const data = (await res.json()) as StationDetailPayload;
        setPayload(data);
        setAnalysis(data.analysis);
        setCurrentPage(1);

        if (data.analysis.source === "rule") {
          const controller = new AbortController();
          upgradeAbortRef.current = controller;
          void runAnalysisUpgrade(targetRange, false, controller.signal);
        }
      } catch (err) {
        setError(
          err instanceof Error
            ? err.message
            : "Terjadi kesalahan saat memuat data perangkat."
        );
      } finally {
        setLoading(false);
      }
    },
    [imei, runAnalysisUpgrade]
  );

  useEffect(() => {
    void loadStation(range);
    return () => {
      if (upgradeAbortRef.current) {
        upgradeAbortRef.current.abort();
      }
    };
  }, [range, loadStation]);

  const handleRefresh = useCallback(async () => {
    if (isRefreshing || cooldownSec > 0) {
      return;
    }
    setIsRefreshing(true);
    setRefreshNotice(null);

    try {
      const res = await fetch("/api/refresh", { method: "POST" });
      const data = await res.json().catch(() => null);
      if (res.status === 429) {
        const waitSec = Number(data?.cooldownRemainingSec ?? 30);
        setCooldownSec(waitSec);
        setRefreshNotice(`Tunggu ${waitSec} detik sebelum menyegarkan data lagi.`);
        return;
      }
      if (!res.ok) {
        setRefreshNotice("Penyegaran cache belum berhasil. Menampilkan data terakhir.");
        return;
      }
      if (data?.cooldownRemainingSec) {
        setCooldownSec(Number(data.cooldownRemainingSec));
      } else {
        setCooldownSec(30);
      }
      await loadStation(range);
    } catch {
      setRefreshNotice("Gagal terhubung ke server saat menyegarkan data.");
    } finally {
      setIsRefreshing(false);
    }
  }, [isRefreshing, cooldownSec, loadStation, range]);

  const handleDownloadCsv = useCallback(() => {
    if (!payload) {
      return;
    }
    const csv = buildStationSeriesCsv(payload.station, payload.series);
    downloadCsvFile(`tmat-${payload.station.meta.imei}-${range}.csv`, csv);
  }, [payload, range]);

  const reversedSeries = useMemo(() => {
    if (!payload) {
      return [];
    }
    return [...payload.series].reverse();
  }, [payload]);

  const totalPages = Math.max(1, Math.ceil(reversedSeries.length / ROWS_PER_PAGE));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(() => {
    const startIdx = (safePage - 1) * ROWS_PER_PAGE;
    return reversedSeries.slice(startIdx, startIdx + ROWS_PER_PAGE);
  }, [reversedSeries, safePage]);

  const activeAnalysis = analysis ?? payload?.analysis ?? null;

  return (
    <div className="min-h-screen bg-[#F5F2EB] text-[#111111]">
      <Navbar
        lastCheckedWib={payload?.generatedAtWibLabel}
        onRefresh={handleRefresh}
        isRefreshing={isRefreshing}
        cooldownSec={cooldownSec}
      />

      <main
        id="main-content"
        className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6"
      >
        {/* Top Navigation & Range Switcher */}
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <Link
            href="/"
            className="brutal-btn bg-[#FFFFFF] text-[#111111] hover:bg-[#FACC15] no-underline self-start"
          >
            <svg
              width="16"
              height="16"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.4"
              aria-hidden="true"
            >
              <path d="M19 12H5" />
              <path d="m12 19-7-7 7-7" />
            </svg>
            Kembali ke ringkasan
          </Link>

          <div
            role="group"
            aria-label="Pilih rentang waktu data"
            className="inline-flex flex-wrap gap-2"
          >
            {RANGE_OPTIONS.map((opt) => {
              const isSelected = range === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={isSelected}
                  disabled={loading && isSelected}
                  onClick={() => {
                    setRegenerateFeedback(null);
                    setRange(opt.value);
                  }}
                  className={`brutal-btn ${
                    isSelected
                      ? "bg-[#14332B] text-[#FFFFFF]"
                      : "bg-[#FFFFFF] text-[#111111] hover:bg-[#FACC15]"
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {refreshNotice && (
          <div
            role="status"
            className="border-2 border-[#111111] bg-[#FEF3C7] text-[#92400E] px-4 py-3 text-sm font-bold"
          >
            {refreshNotice}
          </div>
        )}

        {/* Loading state (initial or range switch) */}
        {loading && !payload && (
          <div className="space-y-4" aria-busy="true" aria-live="polite">
            <div className="brutal-box p-6 bg-[#FFFFFF] space-y-3">
              <div className="h-7 w-2/3 bg-[#E5E7EB] border border-[#111111]" />
              <div className="h-5 w-1/2 bg-[#F5F2EB] border border-[#111111]" />
              <div className="flex gap-3 pt-2">
                <div className="h-11 w-36 bg-[#F5F2EB] border-2 border-[#111111]" />
                <div className="h-11 w-32 bg-[#F5F2EB] border-2 border-[#111111]" />
              </div>
            </div>
            <div className="brutal-box p-6 bg-[#FFFFFF] h-[260px] flex items-center justify-center font-bold text-[#3F3F46]">
              Memuat data perangkat dari Netra360...
            </div>
          </div>
        )}

        {/* Error state */}
        {error && !loading && (
          <section
            role="alert"
            className="brutal-box bg-[#FEE2E2] p-6 space-y-4 text-[#451A1A]"
          >
            <h1 className="text-xl font-extrabold text-[#B91C1C]">
              Data perangkat tidak dapat dimuat
            </h1>
            <p className="text-sm font-semibold">{error}</p>
            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => void loadStation(range)}
                className="brutal-btn bg-[#FACC15] text-[#111111]"
              >
                Coba lagi
              </button>
              <Link
                href="/"
                className="brutal-btn bg-[#FFFFFF] text-[#111111] no-underline"
              >
                Kembali ke ringkasan
              </Link>
            </div>
          </section>
        )}

        {/* Loaded content */}
        {payload && (
          <div className="space-y-6">
            {/* Device Header Card */}
            <header className="brutal-box bg-[#FFFFFF] p-4 sm:p-6 space-y-4">
              <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                <div className="space-y-2 min-w-0">
                  <h1 className="text-2xl sm:text-3xl font-extrabold text-[#111111] break-words">
                    {payload.station.meta.pt} · {payload.station.meta.estate} ·{" "}
                    {payload.station.meta.block}
                  </h1>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-[#3F3F46] font-medium">
                    <span>
                      Wilayah:{" "}
                      <strong className="text-[#111111]">
                        {payload.station.meta.region}
                      </strong>
                    </span>
                    <span>
                      Perusahaan:{" "}
                      <strong className="text-[#111111]">
                        {payload.station.meta.companyFull}
                      </strong>
                    </span>
                    <span>
                      IMEI:{" "}
                      <strong className="font-telemetry text-[#111111]">
                        {payload.station.meta.imei}
                      </strong>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    <DeliveryStatusBadge status={payload.station.status} />
                    <TmatZoneBadge zone={payload.station.tmatZone} />
                    <GpsStatusBadge gps={payload.station.gps} />
                    {loading && (
                      <span className="inline-flex items-center px-2.5 py-1 text-xs font-bold border-2 border-[#111111] bg-[#FEF3C7] text-[#92400E]">
                        Memuat rentang baru...
                      </span>
                    )}
                  </div>
                </div>

                {/* Action bar */}
                <div className="flex flex-wrap gap-2.5 shrink-0">
                  <Link
                    href={`/bandingkan?imei=${encodeURIComponent(payload.station.meta.imei)}`}
                    className="brutal-btn bg-[#FACC15] text-[#111111] no-underline"
                  >
                    Bandingkan alat ini
                  </Link>
                  <button
                    type="button"
                    onClick={handleDownloadCsv}
                    className="brutal-btn bg-[#FFFFFF] text-[#111111] hover:bg-[#F5F2EB]"
                  >
                    Unduh CSV
                  </button>
                  <a
                    href={payload.station.meta.singleViewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="brutal-btn bg-[#14332B] text-[#FFFFFF] no-underline"
                  >
                    Buka Netra360
                  </a>
                </div>
              </div>

              {/* Latest Telemetry Summary Strip */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 pt-4 border-t-2 border-[#111111]">
                <div className="border-2 border-[#111111] bg-[#F5F2EB] p-3">
                  <p className="text-xs font-bold text-[#3F3F46]">Kiriman terakhir</p>
                  <p className="text-sm font-extrabold text-[#111111] mt-1">
                    {payload.station.lastTimestampWibLabel}
                  </p>
                  <p className="text-xs font-telemetry text-[#3F3F46] mt-0.5">
                    {payload.station.ageHours !== null
                      ? `${formatDurationId(payload.station.ageHours)} lalu (${payload.station.changeLabel})`
                      : payload.station.durationText}
                  </p>
                </div>

                <div className="border-2 border-[#111111] bg-[#F5F2EB] p-3">
                  <p className="text-xs font-bold text-[#3F3F46]">TMAT terkini</p>
                  <p className="text-lg font-extrabold font-telemetry text-[#111111] mt-1">
                    {payload.station.lastValueCm !== null
                      ? `${formatDecimalId(payload.station.lastValueCm, 1)} cm`
                      : "Tidak ada data"}
                  </p>
                  <p className="text-xs text-[#3F3F46] mt-0.5">
                    Zona {payload.station.tmatZone}
                  </p>
                </div>

                <div className="border-2 border-[#111111] bg-[#F5F2EB] p-3">
                  <p className="text-xs font-bold text-[#3F3F46]">Hujan 24 jam</p>
                  <p className="text-lg font-extrabold font-telemetry text-[#1D4ED8] mt-1">
                    {formatDecimalId(payload.station.rain24hMm, 1)} mm
                  </p>
                  <p className="text-xs font-telemetry text-[#3F3F46] mt-0.5">
                    7 hari: {formatDecimalId(payload.station.rain7dMm, 1)} mm
                  </p>
                </div>

                <div className="border-2 border-[#111111] bg-[#F5F2EB] p-3">
                  <p className="text-xs font-bold text-[#3F3F46]">Kelembaban tanah</p>
                  <p className="text-lg font-extrabold font-telemetry text-[#14532D] mt-1">
                    {payload.station.lastSoilMoisturePct !== null
                      ? formatPercentId(payload.station.lastSoilMoisturePct)
                      : "Tidak ada data"}
                  </p>
                  <p className="text-xs font-telemetry text-[#3F3F46] mt-0.5">
                    Ketersediaan 7 hari: {formatPercentId(payload.station.availabilityPct7d)}
                  </p>
                </div>
              </div>
            </header>

            {/* Analysis & Metrics Panel */}
            {activeAnalysis && (
              <StationAnalysisPanel
                station={payload.station}
                metrics={payload.metrics}
                analysis={activeAnalysis}
                isUpgrading={isUpgradingAnalysis}
                isRegenerating={isRegeneratingAnalysis}
                regenerateFeedback={regenerateFeedback}
                onRegenerate={() => void runAnalysisUpgrade(range, true)}
              />
            )}

            {/* 3 Synchronized Charts */}
            <SensorCharts series={payload.series} range={range} />

            {/* Location Card */}
            <StationLocationCard
              station={payload.station}
              latestSatellites={payload.metrics.latestSatellites}
            />

            {/* Paginated Hourly Readings Table */}
            <section
              aria-label="Tabel pembacaan sensor per jam"
              className="brutal-box bg-[#FFFFFF] overflow-hidden"
            >
              <div className="p-4 sm:p-5 border-b-2 border-[#111111] bg-[#F5F2EB] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                <div>
                  <h2 className="text-lg font-extrabold text-[#111111]">
                    Riwayat pembacaan per jam
                  </h2>
                  <p className="text-xs sm:text-sm text-[#3F3F46]">
                    Menampilkan {reversedSeries.length} baris terbaru (24 baris per halaman).
                  </p>
                </div>
                <span className="text-xs font-telemetry font-bold px-2.5 py-1 border-2 border-[#111111] bg-[#FFFFFF] self-start sm:self-auto">
                  Halaman {safePage} dari {totalPages}
                </span>
              </div>

              {reversedSeries.length === 0 ? (
                <div className="p-6 text-sm font-semibold text-[#3F3F46]">
                  Belum ada catatan data per jam pada rentang waktu ini.
                </div>
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="hidden md:block overflow-x-auto">
                    <table className="w-full border-collapse text-left text-sm">
                      <thead>
                        <tr className="border-b-2 border-[#111111] bg-[#FFFFFF]">
                          <th className="py-3 px-4 font-extrabold text-[#111111]">
                            Waktu (WIB)
                          </th>
                          <th className="py-3 px-4 font-extrabold text-[#111111]">
                            TMAT (cm)
                          </th>
                          <th className="py-3 px-4 font-extrabold text-[#111111]">
                            Zona PP 57/2016
                          </th>
                          <th className="py-3 px-4 font-extrabold text-[#111111]">
                            Hujan (mm/jam)
                          </th>
                          <th className="py-3 px-4 font-extrabold text-[#111111]">
                            Kelembaban tanah
                          </th>
                          <th className="py-3 px-4 font-extrabold text-[#111111]">
                            Satelit GPS
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#D4D4D8]">
                        {paginatedRows.map((row) => (
                          <tr
                            key={row.timestampIso}
                            className="hover:bg-[#F5F2EB] transition-colors"
                          >
                            <td className="py-2.5 px-4 font-telemetry text-xs font-semibold text-[#111111]">
                              {row.labelWib}
                            </td>
                            <td className="py-2.5 px-4 font-telemetry font-bold text-[#111111]">
                              {row.valueCm !== null
                                ? `${formatDecimalId(row.valueCm, 1)} cm`
                                : "Kosong"}
                            </td>
                            <td className="py-2.5 px-4">
                              <TmatZoneBadge zone={classifyTmatPoint(row.valueCm)} />
                            </td>
                            <td className="py-2.5 px-4 font-telemetry font-bold text-[#1D4ED8]">
                              {row.rainMmHour !== null
                                ? `${formatDecimalId(row.rainMmHour, 1)} mm`
                                : "Kosong"}
                            </td>
                            <td className="py-2.5 px-4 font-telemetry font-bold text-[#14532D]">
                              {row.soilMoisturePct !== null
                                ? formatPercentId(row.soilMoisturePct)
                                : "Kosong"}
                            </td>
                            <td className="py-2.5 px-4 font-telemetry text-xs font-semibold text-[#111111]">
                              {row.satellites !== null
                                ? `${row.satellites} satelit`
                                : "Tidak ada"}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Card Fallback */}
                  <div className="md:hidden divide-y-2 divide-[#111111]">
                    {paginatedRows.map((row) => (
                      <div key={row.timestampIso} className="p-4 space-y-2 bg-[#FFFFFF]">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="font-telemetry text-xs font-bold text-[#111111]">
                            {row.labelWib}
                          </span>
                          <TmatZoneBadge zone={classifyTmatPoint(row.valueCm)} />
                        </div>
                        <dl className="grid grid-cols-2 gap-2 text-xs">
                          <div>
                            <dt className="text-[#3F3F46] font-semibold">TMAT</dt>
                            <dd className="font-telemetry font-bold text-sm text-[#111111]">
                              {row.valueCm !== null
                                ? `${formatDecimalId(row.valueCm, 1)} cm`
                                : "Kosong"}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[#3F3F46] font-semibold">Hujan</dt>
                            <dd className="font-telemetry font-bold text-sm text-[#1D4ED8]">
                              {row.rainMmHour !== null
                                ? `${formatDecimalId(row.rainMmHour, 1)} mm`
                                : "Kosong"}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[#3F3F46] font-semibold">Kelembaban</dt>
                            <dd className="font-telemetry font-bold text-sm text-[#14532D]">
                              {row.soilMoisturePct !== null
                                ? formatPercentId(row.soilMoisturePct)
                                : "Kosong"}
                            </dd>
                          </div>
                          <div>
                            <dt className="text-[#3F3F46] font-semibold">Satelit GPS</dt>
                            <dd className="font-telemetry font-bold text-sm text-[#111111]">
                              {row.satellites !== null
                                ? `${row.satellites} satelit`
                                : "Tidak ada"}
                            </dd>
                          </div>
                        </dl>
                      </div>
                    ))}
                  </div>

                  {/* Pagination Footer */}
                  {totalPages > 1 && (
                    <div className="p-4 border-t-2 border-[#111111] bg-[#F5F2EB] flex flex-col sm:flex-row items-center justify-between gap-3">
                      <p className="text-xs font-semibold text-[#111111]">
                        Baris {(safePage - 1) * ROWS_PER_PAGE + 1} sampai{" "}
                        {Math.min(safePage * ROWS_PER_PAGE, reversedSeries.length)} dari{" "}
                        {reversedSeries.length} pembacaan
                      </p>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={safePage <= 1}
                          onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
                          className="brutal-btn bg-[#FFFFFF] text-[#111111]"
                        >
                          Sebelumnya
                        </button>
                        <button
                          type="button"
                          disabled={safePage >= totalPages}
                          onClick={() =>
                            setCurrentPage((p) => Math.min(totalPages, p + 1))
                          }
                          className="brutal-btn bg-[#FFFFFF] text-[#111111]"
                        >
                          Berikutnya
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
