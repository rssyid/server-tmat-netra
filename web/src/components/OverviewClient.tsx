"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  DeliveryStatus,
  OverviewPayload,
  PlainAnalysisResult,
  StationSummary,
  TmatZone,
} from "@/lib/types";
import {
  formatDecimalId,
  formatPercentId,
  formatTimeId,
} from "@/lib/format-id";
import { Navbar } from "./Navbar";
import { DeliveryStatusBadge } from "./StatusBadge";
import { PtSummaryTable } from "./PtSummaryTable";
import {
  DEFAULT_DIRECTORY_FILTERS,
  type DirectoryFilters,
  StationDirectory,
} from "./StationDirectory";

const StationMap = dynamic(
  () => import("./StationMap").then((mod) => mod.StationMap),
  {
    ssr: false,
    loading: () => (
      <div className="brutal-box p-4 sm:p-5">
        <div className="mb-3 h-6 w-56 animate-pulse border border-[#111111] bg-[#E7E2D6]" />
        <div className="h-[340px] w-full animate-pulse border-2 border-[#111111] bg-[#E7E2D6] sm:h-[420px]" />
      </div>
    ),
  }
);

function buildClientFallbackAnalysis(
  payload: OverviewPayload
): PlainAnalysisResult {
  const { totals, highlights } = payload;
  const problemTotal = totals.tidakKirim + totals.terlambat;

  const ringkasanUtama =
    problemTotal === 0
      ? `Seluruh ${totals.total} stasiun aktif mengirim data hingga ${payload.generatedAtWibLabel} dengan rata-rata ketersediaan 7 hari sebesar ${formatPercentId(totals.avgAvailabilityPct7d)}.`
      : `Sebanyak ${problemTotal} dari ${totals.total} stasiun perlu pengecekan pengiriman (${totals.tidakKirim} tidak kirim dan ${totals.terlambat} terlambat), sedangkan ${totals.aktif} stasiun aktif mengirim data.`;

  const avgTmatStr =
    totals.avgTmatCm !== null
      ? `${formatDecimalId(totals.avgTmatCm, 1)} cm`
      : "belum tersedia";

  const analisisHidrologi = `Rata-rata TMAT saat ini ${avgTmatStr}. Sebanyak ${totals.dryCount} blok berada di zona kering (< -40 cm), ${totals.idealCount} blok di zona ideal (-40 s.d. -10 cm), dan ${totals.wetCount} blok di zona sangat dangkal (> -10 cm). Dalam 24 jam terakhir tercatat hujan aktif pada ${totals.rainActive24hCount} stasiun.`;

  const newOfflineText =
    highlights.newlyOffline.length > 0
      ? `Terdapat ${highlights.newlyOffline.length} alat baru berhenti kirim dalam 24 jam terakhir.`
      : "Tidak ada tambahan alat baru yang berhenti kirim dalam 24 jam terakhir.";

  const catatanPerangkat = `${newOfflineText} Modul GPS terkunci pada ${totals.gpsLockedCount} alat dan belum lock pada ${totals.gpsUnlockedCount} alat (memakai koordinat referensi Netra360).`;

  const langkahLapangan: string[] = [];
  if (totals.tidakKirim > 0) {
    langkahLapangan.push(
      `Prioritaskan pemeriksaan baterai, panel surya, dan kartu sinyal pada ${totals.tidakKirim} alat berstatus Tidak kirim.`
    );
  }
  if (totals.dryCount > 0) {
    langkahLapangan.push(
      `Pantau blok zona kering (${totals.dryCount} blok) dan pastikan pintu air atau sekat kanal tetap menahan muka air.`
    );
  }
  if (totals.gpsUnlockedCount > 0) {
    langkahLapangan.push(
      `Periksa posisi antena GPS pada ${totals.gpsUnlockedCount} alat yang belum mengunci satelit saat teknisi berada di lokasi.`
    );
  }
  if (langkahLapangan.length === 0) {
    langkahLapangan.push(
      "Lanjutkan pemantauan rutin harian dan verifikasi kebersihan sensor lapangan sesuai jadwal perawatan."
    );
  }

  return {
    ringkasanUtama,
    analisisHidrologi,
    catatanPerangkat,
    langkahLapangan,
    source: "rule",
    generatedAtIso: payload.generatedAtIso,
  };
}

function OverviewSkeleton() {
  return (
    <div className="space-y-6" aria-busy="true" aria-label="Memuat data pantauan">
      <div className="border-[3px] border-[#111111] bg-[#FFFFFF] p-5 shadow-[4px_4px_0px_#111111]">
        <div className="h-6 w-64 animate-pulse bg-[#E7E2D6]" />
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="h-32 animate-pulse border-2 border-[#111111] bg-[#F5F2EB]" />
          <div className="h-32 animate-pulse border-2 border-[#111111] bg-[#F5F2EB]" />
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="brutal-box p-5 lg:col-span-7">
          <div className="h-6 w-48 animate-pulse bg-[#E7E2D6]" />
          <div className="mt-4 space-y-2">
            <div className="h-4 w-full animate-pulse bg-[#F5F2EB]" />
            <div className="h-4 w-5/6 animate-pulse bg-[#F5F2EB]" />
            <div className="h-4 w-4/6 animate-pulse bg-[#F5F2EB]" />
          </div>
        </div>
        <div className="brutal-box p-5 lg:col-span-5">
          <div className="h-6 w-48 animate-pulse bg-[#E7E2D6]" />
          <div className="mt-4 space-y-3">
            <div className="h-11 w-full animate-pulse bg-[#F5F2EB]" />
            <div className="h-11 w-full animate-pulse bg-[#F5F2EB]" />
            <div className="h-11 w-full animate-pulse bg-[#F5F2EB]" />
          </div>
        </div>
      </div>

      <div className="brutal-box p-5">
        <div className="h-[360px] w-full animate-pulse border-2 border-[#111111] bg-[#E7E2D6]" />
      </div>
    </div>
  );
}

export function OverviewClient({
  initialData = null,
}: {
  initialData?: OverviewPayload | null;
}) {
  const [payload, setPayload] = useState<OverviewPayload | null>(initialData);
  const [loading, setLoading] = useState<boolean>(initialData === null);
  const [error, setError] = useState<string | null>(null);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [cooldownSec, setCooldownSec] = useState<number>(
    initialData?.cooldownRemainingSec ?? 0
  );

  const [analysis, setAnalysis] = useState<PlainAnalysisResult | null>(() =>
    initialData ? buildClientFallbackAnalysis(initialData) : null
  );
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [isRegenerating, setIsRegenerating] = useState<boolean>(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [regenerateFeedback, setRegenerateFeedback] = useState<{
    kind: "success" | "fallback" | "error";
    message: string;
  } | null>(null);

  const [filters, setFilters] = useState<DirectoryFilters>(
    DEFAULT_DIRECTORY_FILTERS
  );

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSec((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSec]);

  const fetchAnalysis = useCallback(
    async (forceRefresh = false) => {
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
            mode: "overview",
            range: "7d",
            forceRefresh,
          }),
        });
        if (!res.ok) {
          throw new Error(`Status ${res.status}`);
        }
        const data = (await res.json()) as {
          ok?: boolean;
          analysis?: PlainAnalysisResult;
          error?: string;
        };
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
        } else if (data.error) {
          setAnalysisError(data.error);
        }
      } catch {
        if (forceRefresh) {
          setRegenerateFeedback({
            kind: "error",
            message:
              "Gagal membuat ulang analisis. Periksa koneksi lalu coba lagi.",
          });
        } else {
          setAnalysisError(
            "Analisis otomatis belum tersedia saat ini. Menampilkan ringkasan berbasis aturan."
          );
        }
      } finally {
        if (forceRefresh) {
          setIsRegenerating(false);
        } else {
          setIsAnalyzing(false);
        }
      }
    },
    []
  );

  const fetchOverview = useCallback(async () => {
    setLoading(true);
    setError(null);
    setRegenerateFeedback(null);
    try {
      const res = await fetch("/api/overview", { cache: "no-store" });
      if (!res.ok) {
        throw new Error(`Gagal memuat data ringkasan (kode ${res.status}).`);
      }
      const data = (await res.json()) as OverviewPayload;
      setPayload(data);
      setAnalysis(buildClientFallbackAnalysis(data));
      if (data.cooldownRemainingSec) {
        setCooldownSec(data.cooldownRemainingSec);
      }
      void fetchAnalysis(false);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : "Gagal terhubung ke server pantauan TMAT.";
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [fetchAnalysis]);

  useEffect(() => {
    if (!initialData) {
      void fetchOverview();
    } else {
      void fetchAnalysis(false);
    }
  }, [initialData, fetchOverview, fetchAnalysis]);

  const handleRefresh = async () => {
    if (isRefreshing || cooldownSec > 0) return;
    setIsRefreshing(true);
    setError(null);
    try {
      const res = await fetch("/api/refresh", { method: "POST" });
      const body = (await res.json().catch(() => ({}))) as {
        cooldownRemainingSec?: number;
        error?: string;
      };
      if (res.status === 429) {
        setCooldownSec(body.cooldownRemainingSec ?? 30);
        return;
      }
      if (!res.ok) {
        throw new Error(body.error || "Gagal menyegarkan data Netra360.");
      }
      setCooldownSec(body.cooldownRemainingSec ?? 30);
      await fetchOverview();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Gagal menyegarkan data dari Netra360."
      );
    } finally {
      setIsRefreshing(false);
    }
  };

  const problemStations = useMemo<StationSummary[]>(() => {
    if (!payload) return [];
    const list = payload.stations.filter(
      (s) => s.status === "Tidak kirim" || s.status === "Terlambat"
    );
    return list.sort((a, b) => {
      if (a.status !== b.status) {
        return a.status === "Tidak kirim" ? -1 : 1;
      }
      const ageA = a.ageHours ?? Number.POSITIVE_INFINITY;
      const ageB = b.ageHours ?? Number.POSITIVE_INFINITY;
      return ageB - ageA;
    });
  }, [payload]);

  const scrollToDirectory = () => {
    const el = document.getElementById("direktori-stasiun");
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  };

  const handleFilterByStatus = (status: DeliveryStatus) => {
    setFilters((prev) => ({
      ...prev,
      status: prev.status === status ? "Semua" : status,
    }));
    scrollToDirectory();
  };

  const handleFilterByZone = (zone: TmatZone) => {
    setFilters((prev) => ({
      ...prev,
      zone: prev.zone === zone ? "Semua" : zone,
    }));
    scrollToDirectory();
  };

  const handleFilterByPt = (pt: string) => {
    setFilters((prev) => ({
      ...prev,
      pt,
    }));
    if (pt !== "Semua") {
      scrollToDirectory();
    }
  };

  const mapStations = useMemo(() => {
    if (!payload) return [];
    if (filters.pt === "Semua") return payload.stations;
    return payload.stations.filter((s) => s.meta.pt === filters.pt);
  }, [payload, filters.pt]);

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
        className="mx-auto w-full max-w-7xl space-y-6 px-3 py-5 sm:px-6 sm:py-7"
      >
        <div className="flex flex-col gap-1">
          <h1 className="text-2xl font-extrabold tracking-tight text-[#111111] sm:text-3xl">
            Pantauan operasional TMAT KPN
          </h1>
          <p className="max-w-3xl text-sm text-[#3F3F46] sm:text-base">
            Pemantauan pengiriman data 57 stasiun tinggi muka air tanah, curah hujan, kelembaban tanah, dan lokasi GPS di Kalimantan Barat dan Riau.
          </p>
        </div>

        {payload?.stale && (
          <div
            role="status"
            className="border-2 border-[#111111] bg-[#FEF3C7] px-4 py-3 text-sm font-bold text-[#78350F] shadow-[3px_3px_0px_#111111]"
          >
            Server Netra360 sedang lambat. Halaman menampilkan data tersimpan terakhir pada {payload.generatedAtWibLabel}.
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex flex-col gap-3 border-[3px] border-[#111111] bg-[#FEE2E2] p-4 text-[#7F1D1D] shadow-[4px_4px_0px_#111111] sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <p className="text-base font-extrabold text-[#991B1B]">
                Gagal memuat data pantauan
              </p>
              <p className="mt-1 text-sm text-[#7F1D1D]">{error}</p>
            </div>
            <button
              type="button"
              onClick={() => void fetchOverview()}
              className="brutal-btn shrink-0 bg-[#FACC15] text-[#111111]"
            >
              Coba lagi
            </button>
          </div>
        )}

        {loading && !payload ? (
          <OverviewSkeleton />
        ) : payload ? (
          <>
            {/* 1. Pita Prioritas Alat Bermasalah */}
            {problemStations.length === 0 ? (
              <section
                aria-labelledby="heading-prioritas-aman"
                className="border-[3px] border-[#111111] bg-[#DCFCE7] p-5 shadow-[4px_4px_0px_#111111]"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2
                      id="heading-prioritas-aman"
                      className="text-xl font-extrabold text-[#14532D]"
                    >
                      Semua {payload.totals.total} alat aktif mengirim data
                    </h2>
                    <p className="mt-1 text-sm font-medium text-[#14532D]">
                      Tidak ada alat yang terlambat atau berhenti kirim pada pembaruan {payload.generatedAtWibLabel}.
                    </p>
                  </div>
                  <span className="inline-flex min-h-[44px] items-center border-2 border-[#111111] bg-[#FFFFFF] px-4 py-2 text-sm font-bold text-[#14532D]">
                    Status lapangan normal
                  </span>
                </div>
              </section>
            ) : (
              <section
                aria-labelledby="heading-prioritas-masalah"
                className={`border-[3px] border-[#111111] p-4 shadow-[4px_4px_0px_#111111] sm:p-5 ${
                  payload.totals.tidakKirim > 0
                    ? "bg-[#FEE2E2]"
                    : "bg-[#FEF3C7]"
                }`}
              >
                <div className="mb-4 flex flex-col gap-2 border-b-2 border-[#111111] pb-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2
                      id="heading-prioritas-masalah"
                      className={`text-xl font-extrabold ${
                        payload.totals.tidakKirim > 0
                          ? "text-[#991B1B]"
                          : "text-[#92400E]"
                      }`}
                    >
                      Perlu tindakan: {problemStations.length} dari {payload.totals.total} alat bermasalah
                    </h2>
                    <p
                      className={`mt-1 text-sm font-semibold ${
                        payload.totals.tidakKirim > 0
                          ? "text-[#7F1D1D]"
                          : "text-[#78350F]"
                      }`}
                    >
                      {payload.totals.tidakKirim} alat berstatus Tidak kirim dan {payload.totals.terlambat} alat berstatus Terlambat. Periksa baterai, panel surya, atau sinyal seluler di blok berikut.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      setFilters((prev) => ({
                        ...prev,
                        status:
                          payload.totals.tidakKirim > 0
                            ? "Tidak kirim"
                            : "Terlambat",
                      }));
                      scrollToDirectory();
                    }}
                    className="brutal-btn shrink-0 bg-[#FFFFFF] text-[#111111]"
                  >
                    Saring di tabel bawah
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                  {problemStations.map((station) => {
                    const isOffline = station.status === "Tidak kirim";

                    return (
                      <article
                        key={station.meta.imei}
                        className="flex flex-col justify-between border-2 border-[#111111] bg-[#FFFFFF] p-4 shadow-[3px_3px_0px_#111111]"
                      >
                        <div>
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <h3 className="text-base font-extrabold text-[#111111] sm:text-lg">
                                {station.meta.pt} · {station.meta.estate} · {station.meta.block}
                              </h3>
                              <p className="mt-0.5 text-xs font-medium text-[#3F3F46]">
                                {station.meta.region} · IMEI{" "}
                                <span className="font-telemetry font-semibold text-[#111111]">
                                  {station.meta.imei}
                                </span>
                              </p>
                            </div>
                            <DeliveryStatusBadge status={station.status} />
                          </div>

                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <span
                              className={`border-2 border-[#111111] px-2.5 py-1 text-sm font-extrabold ${
                                isOffline
                                  ? "bg-[#FEE2E2] text-[#991B1B]"
                                  : "bg-[#FEF3C7] text-[#92400E]"
                              }`}
                            >
                              {station.durationText}
                            </span>
                            <span
                              className={`border-2 border-[#111111] px-2.5 py-1 text-xs font-bold ${
                                isOffline
                                  ? "bg-[#FEF2F2] text-[#7F1D1D]"
                                  : "bg-[#FFFBEB] text-[#78350F]"
                              }`}
                            >
                              {station.changeLabel}
                            </span>
                          </div>

                          <p className="mt-2.5 text-xs text-[#3F3F46]">
                            Data terakhir masuk:{" "}
                            <span className="font-telemetry font-bold text-[#111111]">
                              {station.lastTimestampWibLabel}
                            </span>
                          </p>

                          <div className="mt-3 grid grid-cols-3 gap-2 border-2 border-[#111111] bg-[#F5F2EB] p-2.5 text-xs">
                            <div>
                              <div className="text-[#3F3F46]">TMAT</div>
                              <div className="font-telemetry font-extrabold text-[#111111]">
                                {station.lastValueCm !== null
                                  ? `${formatDecimalId(station.lastValueCm, 1)} cm`
                                  : "Kosong"}
                              </div>
                            </div>
                            <div>
                              <div className="text-[#3F3F46]">Hujan 24 jam</div>
                              <div className="font-telemetry font-extrabold text-[#111111]">
                                {formatDecimalId(station.rain24hMm, 1)} mm
                              </div>
                            </div>
                            <div>
                              <div className="text-[#3F3F46]">Kelembaban</div>
                              <div className="font-telemetry font-extrabold text-[#111111]">
                                {station.lastSoilMoisturePct !== null
                                  ? formatPercentId(station.lastSoilMoisturePct)
                                  : "Kosong"}
                              </div>
                            </div>
                          </div>
                        </div>

                        <div className="mt-4 flex flex-col gap-2 sm:flex-row">
                          <Link
                            href={`/perangkat/${encodeURIComponent(station.meta.imei)}`}
                            className="brutal-btn flex-1 bg-[#FACC15] text-[#111111] no-underline hover:bg-[#FDE047]"
                          >
                            Lihat analisis alat
                          </Link>
                          <a
                            href={station.meta.singleViewUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="brutal-btn flex-1 bg-[#FFFFFF] text-[#111111] no-underline hover:bg-[#F5F2EB]"
                          >
                            Buka Netra360
                          </a>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            )}

            {/* 2. Papan Ringkasan Operasional dan Hidrologi (Grid asimetris) */}
            <section
              aria-label="Ringkasan operasional dan hidrologi"
              className="grid grid-cols-1 gap-6 lg:grid-cols-12"
            >
              {/* Kiri: Analisis kondisi harian */}
              <div className="brutal-box flex min-w-0 flex-col justify-between p-4 sm:p-5 lg:col-span-7">
                <div>
                  <div className="flex flex-col gap-3 border-b-2 border-[#111111] pb-3 sm:flex-row sm:items-center sm:justify-between">
                    <div className="flex flex-wrap items-center gap-2.5">
                      <h2 className="text-xl font-extrabold text-[#111111]">
                        Analisis kondisi harian
                      </h2>
                      <span
                        className={`border-2 border-[#111111] px-2.5 py-0.5 text-xs font-bold ${
                          analysis?.source === "gemini"
                            ? "bg-[#DBEAFE] text-[#1E40AF]"
                            : "bg-[#FEF3C7] text-[#78350F]"
                        }`}
                      >
                        {analysis?.source === "gemini"
                          ? `Dibuat oleh AI · ${analysis.model || "gemini-flash-lite-latest"}`
                          : "Dibuat oleh aturan otomatis"}
                      </span>
                      {isAnalyzing && !isRegenerating && (
                        <span className="border-2 border-[#111111] bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-bold text-[#78350F]">
                          Menyempurnakan narasi AI...
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => void fetchAnalysis(true)}
                      disabled={isRegenerating}
                      className="brutal-btn shrink-0 bg-[#FFFFFF] text-[#111111] hover:bg-[#FACC15]"
                    >
                      {isRegenerating
                        ? "Membuat ulang analisis..."
                        : "Buat ulang analisis"}
                    </button>
                  </div>

                  {regenerateFeedback && (
                    <div
                      role="status"
                      aria-live="polite"
                      className={`mt-3 border-2 border-[#111111] px-3 py-2 text-xs sm:text-sm font-bold ${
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

                  {!regenerateFeedback && analysisError && (
                    <p className="mt-3 border-2 border-[#111111] bg-[#FEF3C7] px-3 py-2 text-xs font-semibold text-[#78350F]">
                      {analysisError}
                    </p>
                  )}

                  {analysis && (
                    <div className="mt-4 space-y-3 text-sm leading-relaxed text-[#111111]">
                      {analysis.source === "rule" && analysis.fallbackReason && (
                        <p className="border border-[#111111] bg-[#FEF3C7] px-3 py-1.5 text-xs font-semibold text-[#78350F]">
                          Catatan: {analysis.fallbackReason}
                        </p>
                      )}
                      <p className="font-semibold text-[#111111]">
                        {analysis.ringkasanUtama}
                      </p>
                      <p className="text-[#111111]">
                        {analysis.analisisHidrologi}
                      </p>
                      <p className="text-[#3F3F46]">
                        {analysis.catatanPerangkat}
                      </p>

                      {analysis.langkahLapangan.length > 0 && (
                        <div className="border-2 border-[#111111] bg-[#F5F2EB] p-3.5">
                          <h3 className="text-xs font-extrabold uppercase tracking-wide text-[#111111]">
                            Langkah lapangan yang disarankan
                          </h3>
                          <ul className="mt-2 list-disc space-y-1.5 pl-5 text-sm text-[#111111]">
                            {analysis.langkahLapangan.map((step, idx) => (
                              <li key={idx}>{step}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {analysis && (
                  <div className="mt-4 border-t border-[#111111]/25 pt-2.5 text-xs text-[#3F3F46]">
                    Disusun pada{" "}
                    <span className="font-telemetry font-semibold text-[#111111]">
                      {formatTimeId(analysis.generatedAtIso)}
                    </span>
                  </div>
                )}
              </div>

              {/* Kanan: Distribusi interaktif status kirim dan zona TMAT */}
              <div className="brutal-box flex min-w-0 flex-col justify-between space-y-5 p-4 sm:p-5 lg:col-span-5">
                <div>
                  <h2 className="text-xl font-extrabold text-[#111111]">
                    Sebaran status dan zona TMAT
                  </h2>
                  <p className="mt-1 text-xs text-[#3F3F46]">
                    Klik salah satu baris untuk menyaring daftar perangkat di bawah.
                  </p>

                  {/* Batang Status Kirim */}
                  <div className="mt-4 space-y-2">
                    <div className="text-xs font-extrabold uppercase tracking-wide text-[#111111]">
                      Status kirim data
                    </div>
                    {(
                      [
                        {
                          key: "Tidak kirim" as DeliveryStatus,
                          count: payload.totals.tidakKirim,
                          barColor: "bg-[#B91C1C]",
                          tintBg: "bg-[#FEE2E2]",
                          textColor: "text-[#991B1B]",
                        },
                        {
                          key: "Terlambat" as DeliveryStatus,
                          count: payload.totals.terlambat,
                          barColor: "bg-[#D97706]",
                          tintBg: "bg-[#FEF3C7]",
                          textColor: "text-[#92400E]",
                        },
                        {
                          key: "Aktif" as DeliveryStatus,
                          count: payload.totals.aktif,
                          barColor: "bg-[#14532D]",
                          tintBg: "bg-[#DCFCE7]",
                          textColor: "text-[#14532D]",
                        },
                      ] as const
                    ).map((item) => {
                      const pct =
                        payload.totals.total > 0
                          ? (item.count / payload.totals.total) * 100
                          : 0;
                      const isActive = filters.status === item.key;

                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => handleFilterByStatus(item.key)}
                          aria-pressed={isActive}
                          className={`min-h-[44px] w-full border-2 border-[#111111] p-2.5 text-left transition-colors ${
                            isActive
                              ? "bg-[#FEF9C3] shadow-[3px_3px_0px_#111111]"
                              : "bg-[#FFFFFF] hover:bg-[#F5F2EB]"
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs font-bold">
                            <span className={item.textColor}>{item.key}</span>
                            <span className="font-telemetry text-[#111111]">
                              {item.count} alat ({formatPercentId(pct)})
                            </span>
                          </div>
                          <div className="mt-1.5 h-3 w-full border border-[#111111] bg-[#F5F2EB]">
                            <div
                              className={`h-full ${item.barColor}`}
                              style={{ width: `${Math.max(pct, item.count > 0 ? 4 : 0)}%` }}
                            />
                          </div>
                        </button>
                      );
                    })}
                  </div>

                  {/* Batang Zona TMAT PP 57/2016 */}
                  <div className="mt-5 space-y-2">
                    <div className="text-xs font-extrabold uppercase tracking-wide text-[#111111]">
                      Zona TMAT (PP 57/2016)
                    </div>
                    {(
                      [
                        {
                          key: "Kering" as TmatZone,
                          label: "Kering (< -40 cm)",
                          count: payload.totals.dryCount,
                          barColor: "bg-[#B91C1C]",
                          textColor: "text-[#991B1B]",
                        },
                        {
                          key: "Ideal" as TmatZone,
                          label: "Ideal (-40 s.d. -10 cm)",
                          count: payload.totals.idealCount,
                          barColor: "bg-[#14532D]",
                          textColor: "text-[#14532D]",
                        },
                        {
                          key: "Sangat dangkal" as TmatZone,
                          label: "Sangat dangkal (> -10 cm)",
                          count: payload.totals.wetCount,
                          barColor: "bg-[#1D4ED8]",
                          textColor: "text-[#1D4ED8]",
                        },
                      ] as const
                    ).map((item) => {
                      const pct =
                        payload.totals.total > 0
                          ? (item.count / payload.totals.total) * 100
                          : 0;
                      const isActive = filters.zone === item.key;

                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => handleFilterByZone(item.key)}
                          aria-pressed={isActive}
                          className={`min-h-[44px] w-full border-2 border-[#111111] p-2.5 text-left transition-colors ${
                            isActive
                              ? "bg-[#FEF9C3] shadow-[3px_3px_0px_#111111]"
                              : "bg-[#FFFFFF] hover:bg-[#F5F2EB]"
                          }`}
                        >
                          <div className="flex items-center justify-between text-xs font-bold">
                            <span className={item.textColor}>{item.label}</span>
                            <span className="font-telemetry text-[#111111]">
                              {item.count} blok ({formatPercentId(pct)})
                            </span>
                          </div>
                          <div className="mt-1.5 h-3 w-full border border-[#111111] bg-[#F5F2EB]">
                            <div
                              className={`h-full ${item.barColor}`}
                              style={{ width: `${Math.max(pct, item.count > 0 ? 4 : 0)}%` }}
                            />
                          </div>
                        </button>
                      );
                    })}

                    {payload.totals.noDataCount > 0 && (
                      <button
                        type="button"
                        onClick={() => handleFilterByZone("Belum ada data")}
                        aria-pressed={filters.zone === "Belum ada data"}
                        className={`flex min-h-[44px] w-full items-center justify-between border-2 border-[#111111] px-2.5 py-2 text-xs font-bold ${
                          filters.zone === "Belum ada data"
                            ? "bg-[#FEF9C3]"
                            : "bg-[#F5F2EB] hover:bg-[#E7E2D6]"
                        }`}
                      >
                        <span>Belum ada data TMAT</span>
                        <span className="font-telemetry">
                          {payload.totals.noDataCount} blok
                        </span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Ringkasan ketersediaan 7 hari dan GPS */}
                <div className="grid grid-cols-2 gap-2 border-t-2 border-[#111111] pt-3 text-xs">
                  <div className="border-2 border-[#111111] bg-[#F5F2EB] p-2.5">
                    <div className="text-[#3F3F46]">Ketersediaan 7 hari</div>
                    <div className="font-telemetry mt-0.5 text-base font-extrabold text-[#111111]">
                      {formatPercentId(payload.totals.avgAvailabilityPct7d)}
                    </div>
                  </div>
                  <div className="border-2 border-[#111111] bg-[#F5F2EB] p-2.5">
                    <div className="text-[#3F3F46]">GPS terkunci</div>
                    <div className="font-telemetry mt-0.5 text-base font-extrabold text-[#111111]">
                      {payload.totals.gpsLockedCount} / {payload.totals.total} alat
                    </div>
                  </div>
                  <div className="border-2 border-[#111111] bg-[#F5F2EB] p-2.5">
                    <div className="text-[#3F3F46]">Rata-rata TMAT</div>
                    <div className="font-telemetry mt-0.5 text-base font-extrabold text-[#111111]">
                      {payload.totals.avgTmatCm !== null
                        ? `${formatDecimalId(payload.totals.avgTmatCm, 1)} cm`
                        : "Kosong"}
                    </div>
                  </div>
                  <div className="border-2 border-[#111111] bg-[#F5F2EB] p-2.5">
                    <div className="text-[#3F3F46]">Hujan 24 jam</div>
                    <div className="font-telemetry mt-0.5 text-base font-extrabold text-[#111111]">
                      {payload.totals.rainActive24hCount} stasiun
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* 3. Peta Sebaran 57 Stasiun */}
            <StationMap stations={mapStations} activePtLabel={filters.pt} />

            {/* 4. Rekap per PT */}
            <PtSummaryTable
              ptSummaries={payload.ptSummaries}
              activePt={filters.pt}
              onSelectPt={handleFilterByPt}
            />

            {/* 5. Semua Perangkat Terpantau */}
            <StationDirectory
              stations={payload.stations}
              filters={filters}
              onFiltersChange={setFilters}
              onResetFilters={() => setFilters(DEFAULT_DIRECTORY_FILTERS)}
            />
          </>
        ) : null}
      </main>
    </div>
  );
}
