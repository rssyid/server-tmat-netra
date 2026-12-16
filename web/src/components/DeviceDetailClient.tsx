"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import type {
  AnalysisResponse,
  OverviewPayload,
  PlainAnalysisResult,
  StationDetailPayload,
  StationSummary,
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
import {
  getOrderedStationsForStepper,
  parseDetailTab,
  parseReturnHref,
  parseTimeRangeParam,
  pickSmartComparePeer,
  type DetailTab,
} from "@/lib/url-state";
import { Navbar } from "@/components/Navbar";
import { SensorCharts } from "@/components/SensorCharts";
import {
  type RegenerateFeedback,
  StationAnalysisPanel,
} from "@/components/StationAnalysisPanel";
import {
  DeliveryStatusBadge,
  GpsStatusBadge,
  TmatZoneBadge,
} from "@/components/StatusBadge";
import { TmatDepthScale } from "@/components/TmatDepthScale";

const StationLocationCard = dynamic(
  () => import("@/components/StationLocationCard"),
  {
    ssr: false,
    loading: () => (
      <div className="survey-panel flex h-[360px] items-center justify-center p-5 text-sm font-semibold text-[#435350]">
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

const DETAIL_TABS: { id: DetailTab; label: string }[] = [
  { id: "grafik", label: "Ringkasan dan grafik" },
  { id: "analisis", label: "Analisis dan anomali" },
  { id: "riwayat", label: "Riwayat per jam" },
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
  const router = useRouter();
  const searchParams = useSearchParams();

  const fromParam = searchParams.get("from");
  const returnHref = useMemo(() => parseReturnHref(fromParam), [fromParam]);

  const [range, setRange] = useState<TimeRange>(() =>
    parseTimeRangeParam(searchParams.get("range"))
  );
  const [activeTab, setActiveTab] = useState<DetailTab>(() =>
    parseDetailTab(searchParams.get("tab"))
  );

  const [payload, setPayload] = useState<StationDetailPayload | null>(null);
  const [allStations, setAllStations] = useState<StationSummary[]>([]);
  const [analysis, setAnalysis] = useState<PlainAnalysisResult | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isUpgradingAnalysis, setIsUpgradingAnalysis] = useState<boolean>(false);
  const [isRegeneratingAnalysis, setIsRegeneratingAnalysis] =
    useState<boolean>(false);
  const [regenerateFeedback, setRegenerateFeedback] =
    useState<RegenerateFeedback | null>(null);
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [cooldownSec, setCooldownSec] = useState<number>(0);
  const [refreshNotice, setRefreshNotice] = useState<string | null>(null);
  const [currentPage, setCurrentPage] = useState<number>(1);

  const [isJumpOpen, setIsJumpOpen] = useState<boolean>(false);
  const [jumpQuery, setJumpQuery] = useState<string>("");

  const upgradeAbortRef = useRef<AbortController | null>(null);
  const analysisReqIdRef = useRef<number>(0);
  const jumpContainerRef = useRef<HTMLDivElement | null>(null);
  const jumpTriggerRef = useRef<HTMLButtonElement | null>(null);
  const jumpInputRef = useRef<HTMLInputElement | null>(null);
  const tabRefs = useRef<Record<DetailTab, HTMLButtonElement | null>>({
    grafik: null,
    analisis: null,
    riwayat: null,
  });

  // Sync URL query params when navigating between devices
  const tabParam = searchParams.get("tab");
  const rangeParam = searchParams.get("range");
  useEffect(() => {
    setActiveTab(parseDetailTab(tabParam));
    setRange(parseTimeRangeParam(rangeParam));
  }, [tabParam, rangeParam]);

  const buildStationRoute = useCallback(
    (
      targetImei: string,
      targetTab: DetailTab = activeTab,
      targetRange: TimeRange = range
    ) => {
      const params = new URLSearchParams();
      if (fromParam) {
        params.set("from", returnHref);
      }
      if (targetTab !== "grafik") {
        params.set("tab", targetTab);
      }
      if (targetRange !== "7d") {
        params.set("range", targetRange);
      }
      const qs = params.toString();
      return `/perangkat/${encodeURIComponent(targetImei)}${qs ? `?${qs}` : ""}`;
    },
    [activeTab, range, fromParam, returnHref]
  );

  const updateTab = useCallback(
    (nextTab: DetailTab) => {
      setActiveTab(nextTab);
      router.replace(buildStationRoute(imei, nextTab, range), {
        scroll: false,
      });
    },
    [router, buildStationRoute, imei, range]
  );

  const updateRange = useCallback(
    (nextRange: TimeRange) => {
      setRegenerateFeedback(null);
      setRange(nextRange);
      router.replace(buildStationRoute(imei, activeTab, nextRange), {
        scroll: false,
      });
    },
    [router, buildStationRoute, imei, activeTab]
  );

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = setInterval(() => {
      setCooldownSec((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSec]);

  // Load 57 stations once for Prev/Next stepper, Quick Jump, and Smart Compare Peer
  useEffect(() => {
    let active = true;
    fetch("/api/overview", { cache: "no-store" })
      .then((res) => (res.ok ? (res.json() as Promise<OverviewPayload>) : null))
      .then((data) => {
        if (active && data?.stations) {
          setAllStations(data.stations);
        }
      })
      .catch(() => {
        // Non-blocking: detail view stays fully usable without stepper list
      });
    return () => {
      active = false;
    };
  }, []);

  // Quick Jump keyboard Escape and click-outside dismissal
  useEffect(() => {
    if (!isJumpOpen) return;
    jumpInputRef.current?.focus();

    const handleKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape") {
        setIsJumpOpen(false);
        jumpTriggerRef.current?.focus();
      }
    };
    const handleClickOutside = (e: MouseEvent) => {
      if (
        jumpContainerRef.current &&
        !jumpContainerRef.current.contains(e.target as Node)
      ) {
        setIsJumpOpen(false);
      }
    };

    window.addEventListener("keydown", handleKey);
    document.addEventListener("mousedown", handleClickOutside);
    return () => {
      window.removeEventListener("keydown", handleKey);
      document.removeEventListener("mousedown", handleClickOutside);
    };
  }, [isJumpOpen]);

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
        if (reqId !== analysisReqIdRef.current) return;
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
        if (reqId !== analysisReqIdRef.current) return;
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
          setError(
            `Perangkat dengan IMEI ${imei} tidak ditemukan di Netra360.`
          );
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
    if (isRefreshing || cooldownSec > 0) return;
    setIsRefreshing(true);
    setRefreshNotice(null);

    try {
      const res = await fetch("/api/refresh", { method: "POST" });
      const data = await res.json().catch(() => null);
      if (res.status === 429) {
        const waitSec = Number(data?.cooldownRemainingSec ?? 30);
        setCooldownSec(waitSec);
        setRefreshNotice(
          `Tunggu ${waitSec} detik sebelum menyegarkan data lagi.`
        );
        return;
      }
      if (!res.ok) {
        setRefreshNotice(
          "Penyegaran cache belum berhasil. Menampilkan data terakhir."
        );
        return;
      }
      setCooldownSec(Number(data?.cooldownRemainingSec ?? 30));
      await loadStation(range);
    } catch {
      setRefreshNotice("Gagal terhubung ke server saat menyegarkan data.");
    } finally {
      setIsRefreshing(false);
    }
  }, [isRefreshing, cooldownSec, loadStation, range]);

  const handleDownloadCsv = useCallback(() => {
    if (!payload) return;
    const csv = buildStationSeriesCsv(payload.station, payload.series);
    downloadCsvFile(`tmat-${payload.station.meta.imei}-${range}.csv`, csv);
  }, [payload, range]);

  const orderedStations = useMemo(
    () => getOrderedStationsForStepper(allStations),
    [allStations]
  );

  const stepperNeighbors = useMemo(() => {
    const idx = orderedStations.findIndex((s) => s.meta.imei === imei);
    if (idx < 0 || orderedStations.length < 2) {
      return { prev: null, next: null, positionText: null };
    }
    const prev = idx > 0 ? orderedStations[idx - 1] : null;
    const next =
      idx < orderedStations.length - 1 ? orderedStations[idx + 1] : null;
    return {
      prev,
      next,
      positionText: `${idx + 1} / ${orderedStations.length}`,
    };
  }, [orderedStations, imei]);

  const jumpCandidates = useMemo(() => {
    const q = jumpQuery.trim().toLowerCase();
    if (!q) return orderedStations;
    return orderedStations.filter((s) =>
      [
        s.meta.pt,
        s.meta.estate,
        s.meta.block,
        s.meta.region,
        s.meta.imei,
      ]
        .join(" ")
        .toLowerCase()
        .includes(q)
    );
  }, [orderedStations, jumpQuery]);

  const smartPeer = useMemo(() => {
    if (!payload || allStations.length < 2) return null;
    return pickSmartComparePeer(payload.station, allStations);
  }, [payload, allStations]);

  const reversedSeries = useMemo(() => {
    if (!payload) return [];
    return [...payload.series].reverse();
  }, [payload]);

  const totalPages = Math.max(
    1,
    Math.ceil(reversedSeries.length / ROWS_PER_PAGE)
  );
  const safePage = Math.min(currentPage, totalPages);
  const paginatedRows = useMemo(() => {
    const startIdx = (safePage - 1) * ROWS_PER_PAGE;
    return reversedSeries.slice(startIdx, startIdx + ROWS_PER_PAGE);
  }, [reversedSeries, safePage]);

  const activeAnalysis = analysis ?? payload?.analysis ?? null;

  const handleTabKeyDown = (
    e: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number
  ) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const dir = e.key === "ArrowRight" ? 1 : -1;
    const nextIdx =
      (currentIndex + dir + DETAIL_TABS.length) % DETAIL_TABS.length;
    const nextTab = DETAIL_TABS[nextIdx].id;
    updateTab(nextTab);
    tabRefs.current[nextTab]?.focus();
  };

  return (
    <div className="min-h-screen bg-[#F6F7F4] text-[#132422]">
      <Navbar
        lastCheckedWib={payload?.generatedAtWibLabel}
        onRefresh={handleRefresh}
        isRefreshing={isRefreshing}
        cooldownSec={cooldownSec}
      />

      <main
        id="main-content"
        className="mx-auto w-full max-w-7xl space-y-4 px-3 py-4 sm:px-6 sm:py-6"
      >
        {/* Top Quick-Switch & Time Range Bar */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
          <div className="flex flex-wrap items-center gap-2">
            <Link href={returnHref} className="btn-secondary text-xs sm:text-sm">
              <svg
                width="16"
                height="16"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.1"
                aria-hidden="true"
              >
                <path d="M19 12H5" />
                <path d="m12 19-7-7 7-7" />
              </svg>
              <span>Kembali ke ringkasan</span>
            </Link>

            {orderedStations.length > 1 && (
              <div className="flex flex-wrap items-center gap-1.5">
                {stepperNeighbors.prev ? (
                  <Link
                    href={buildStationRoute(stepperNeighbors.prev.meta.imei)}
                    title={`Alat sebelumnya: ${stepperNeighbors.prev.meta.pt} ${stepperNeighbors.prev.meta.block}`}
                    className="btn-secondary text-xs"
                  >
                    <span aria-hidden="true">&lsaquo;</span>
                    <span>
                      {stepperNeighbors.prev.meta.pt}{" "}
                      {stepperNeighbors.prev.meta.block}
                    </span>
                  </Link>
                ) : (
                  <button type="button" disabled className="btn-secondary text-xs">
                    &lsaquo; Awal daftar
                  </button>
                )}

                {stepperNeighbors.next ? (
                  <Link
                    href={buildStationRoute(stepperNeighbors.next.meta.imei)}
                    title={`Alat berikutnya: ${stepperNeighbors.next.meta.pt} ${stepperNeighbors.next.meta.block} (${stepperNeighbors.next.status})`}
                    className={`btn-secondary text-xs ${
                      stepperNeighbors.next.status !== "Aktif"
                        ? "border-[#B42318] bg-[#FEF2F2] text-[#912018] hover:bg-[#FEF2F2]"
                        : ""
                    }`}
                  >
                    <span>
                      {stepperNeighbors.next.meta.pt}{" "}
                      {stepperNeighbors.next.meta.block}
                    </span>
                    {stepperNeighbors.next.status !== "Aktif" && (
                      <span className="rounded-[3px] bg-[#B42318] px-1.5 py-0.5 text-[10px] font-bold text-[#FFFFFF]">
                        {stepperNeighbors.next.status}
                      </span>
                    )}
                    <span aria-hidden="true">&rsaquo;</span>
                  </Link>
                ) : (
                  <button type="button" disabled className="btn-secondary text-xs">
                    Akhir daftar &rsaquo;
                  </button>
                )}

                {/* Quick Jump Popover */}
                <div ref={jumpContainerRef} className="relative">
                  <button
                    ref={jumpTriggerRef}
                    type="button"
                    aria-expanded={isJumpOpen}
                    aria-haspopup="dialog"
                    onClick={() => setIsJumpOpen((prev) => !prev)}
                    className="btn-secondary text-xs"
                  >
                    <span>Pindah stasiun</span>
                    {stepperNeighbors.positionText && (
                      <span className="font-telemetry text-[#435350]">
                        ({stepperNeighbors.positionText})
                      </span>
                    )}
                  </button>

                  {isJumpOpen && (
                    <div
                      role="dialog"
                      aria-label="Pilih stasiun untuk dibuka"
                      className="absolute left-0 z-30 mt-1.5 w-[min(340px,calc(100vw-24px))] rounded-[6px] border border-[#6B7E7A] bg-[#FFFFFF] p-3 shadow-[var(--shadow-overlay)]"
                    >
                      <label
                        htmlFor="quick-jump-search"
                        className="mb-1 block text-xs font-semibold text-[#132422]"
                      >
                        Cari PT, estate, blok, atau IMEI
                      </label>
                      <input
                        ref={jumpInputRef}
                        id="quick-jump-search"
                        type="search"
                        value={jumpQuery}
                        onChange={(e) => setJumpQuery(e.target.value)}
                        placeholder="Ketik kode blok atau PT..."
                        className="survey-input w-full"
                      />
                      <div className="mt-2 max-h-[260px] divide-y divide-[#C9D3CE] overflow-y-auto rounded-[4px] border border-[#C9D3CE]">
                        {jumpCandidates.length === 0 ? (
                          <p className="p-3 text-xs text-[#435350]">
                            Tidak ada stasiun cocok.
                          </p>
                        ) : (
                          jumpCandidates.map((st) => {
                            const isCurrent = st.meta.imei === imei;
                            return (
                              <Link
                                key={st.meta.imei}
                                href={buildStationRoute(st.meta.imei)}
                                onClick={() => setIsJumpOpen(false)}
                                className={`flex min-h-[44px] items-center justify-between gap-2 px-3 py-2 text-xs no-underline transition-colors ${
                                  isCurrent
                                    ? "bg-[#E6F2F0] font-bold text-[#0D4A45]"
                                    : "bg-[#FFFFFF] text-[#132422] hover:bg-[#F6F7F4]"
                                }`}
                              >
                                <span className="truncate">
                                  {st.meta.pt} · {st.meta.estate} ·{" "}
                                  {st.meta.block}
                                </span>
                                <span
                                  className={`shrink-0 rounded-[3px] px-1.5 py-0.5 text-[11px] font-semibold ${
                                    st.status === "Tidak kirim"
                                      ? "bg-[#FEF2F2] text-[#912018]"
                                      : st.status === "Terlambat"
                                        ? "bg-[#FEF3C7] text-[#92400E]"
                                        : "bg-[#ECFDF5] text-[#166534]"
                                  }`}
                                >
                                  {st.status}
                                </span>
                              </Link>
                            );
                          })
                        )}
                      </div>
                    </div>
                  )}
                </div>
              </div>
            )}
          </div>

          <div
            role="group"
            aria-label="Pilih rentang waktu data"
            className="inline-flex flex-wrap gap-1.5"
          >
            {RANGE_OPTIONS.map((opt) => {
              const isSelected = range === opt.value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  aria-pressed={isSelected}
                  disabled={loading && isSelected}
                  onClick={() => updateRange(opt.value)}
                  className={
                    isSelected
                      ? "btn-primary text-xs sm:text-sm"
                      : "btn-secondary text-xs sm:text-sm"
                  }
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
            className="rounded-[6px] border border-[#E7C27B] bg-[#FEF3C7] px-4 py-3 text-sm font-semibold text-[#92400E]"
          >
            {refreshNotice}
          </div>
        )}

        {/* Loading state */}
        {loading && !payload && (
          <div className="space-y-4" aria-busy="true" aria-live="polite">
            <div className="survey-panel space-y-3 p-5">
              <div className="h-7 w-2/3 animate-pulse rounded-[4px] bg-[#EDF1EE]" />
              <div className="h-5 w-1/2 animate-pulse rounded-[4px] bg-[#F6F7F4]" />
              <div className="grid grid-cols-2 gap-3 pt-2 lg:grid-cols-4">
                <div className="h-20 animate-pulse rounded-[4px] bg-[#EDF1EE]" />
                <div className="h-20 animate-pulse rounded-[4px] bg-[#EDF1EE]" />
                <div className="h-20 animate-pulse rounded-[4px] bg-[#EDF1EE]" />
                <div className="h-20 animate-pulse rounded-[4px] bg-[#EDF1EE]" />
              </div>
            </div>
            <div className="survey-panel flex h-[240px] items-center justify-center p-6 text-sm font-semibold text-[#435350]">
              Memuat data perangkat dari Netra360...
            </div>
          </div>
        )}

        {/* Error state */}
        {error && !loading && (
          <section
            role="alert"
            className="space-y-4 rounded-[6px] border border-[#F5B8B4] bg-[#FEF2F2] p-5 text-[#912018]"
          >
            <h1 className="text-xl font-bold text-[#912018]">
              Data perangkat tidak dapat dimuat
            </h1>
            <p className="text-sm font-medium">{error}</p>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => void loadStation(range)}
                className="btn-danger"
              >
                Coba lagi
              </button>
              <Link href={returnHref} className="btn-secondary">
                Kembali ke ringkasan
              </Link>
            </div>
          </section>
        )}

        {/* Loaded content */}
        {payload && (
          <div className="space-y-4">
            {/* Unified Device Header */}
            <header className="survey-panel space-y-4 p-4 sm:p-5">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                <div className="min-w-0 space-y-2">
                  <h1 className="break-words text-2xl font-bold text-[#132422] sm:text-3xl">
                    {payload.station.meta.pt} · {payload.station.meta.estate} ·{" "}
                    {payload.station.meta.block}
                  </h1>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs font-medium text-[#435350] sm:text-sm">
                    <span>
                      Wilayah:{" "}
                      <strong className="text-[#132422]">
                        {payload.station.meta.region}
                      </strong>
                    </span>
                    <span>
                      Perusahaan:{" "}
                      <strong className="text-[#132422]">
                        {payload.station.meta.companyFull}
                      </strong>
                    </span>
                    <span>
                      IMEI:{" "}
                      <strong className="font-telemetry text-[#132422]">
                        {payload.station.meta.imei}
                      </strong>
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <DeliveryStatusBadge status={payload.station.status} />
                    <TmatZoneBadge zone={payload.station.tmatZone} />
                    <GpsStatusBadge gps={payload.station.gps} />
                    {loading && (
                      <span className="inline-flex items-center rounded-[4px] border border-[#E7C27B] bg-[#FEF3C7] px-2.5 py-0.5 text-xs font-semibold text-[#92400E]">
                        Memuat rentang baru...
                      </span>
                    )}
                  </div>
                </div>

                {/* Action bar */}
                <div className="flex shrink-0 flex-wrap gap-2">
                  <Link
                    href={
                      smartPeer
                        ? `/bandingkan?imei=${encodeURIComponent(`${payload.station.meta.imei},${smartPeer.meta.imei}`)}&range=${range}`
                        : `/bandingkan?imei=${encodeURIComponent(payload.station.meta.imei)}&range=${range}`
                    }
                    className="btn-primary text-xs sm:text-sm"
                  >
                    {smartPeer
                      ? `Bandingkan dgn ${smartPeer.meta.pt} ${smartPeer.meta.block}`
                      : "Bandingkan alat ini"}
                  </Link>
                  <button
                    type="button"
                    onClick={handleDownloadCsv}
                    className="btn-secondary text-xs sm:text-sm"
                  >
                    Unduh CSV
                  </button>
                  <a
                    href={payload.station.meta.singleViewUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-secondary text-xs sm:text-sm"
                  >
                    Buka Netra360
                  </a>
                </div>
              </div>

              {/* Latest Telemetry Strip + Full Depth Gauge */}
              <div className="space-y-3 border-t border-[#C9D3CE] pt-4">
                <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                  <div className="rounded-[4px] border border-[#C9D3CE] bg-[#F6F7F4] p-3">
                    <p className="text-xs font-semibold text-[#435350]">
                      Kiriman terakhir
                    </p>
                    <p className="mt-1 text-sm font-bold text-[#132422]">
                      {payload.station.lastTimestampWibLabel}
                    </p>
                    <p className="font-telemetry mt-0.5 text-xs text-[#435350]">
                      {payload.station.ageHours !== null
                        ? `${formatDurationId(payload.station.ageHours)} lalu (${payload.station.changeLabel})`
                        : payload.station.durationText}
                    </p>
                  </div>

                  <div className="rounded-[4px] border border-[#C9D3CE] bg-[#F6F7F4] p-3">
                    <p className="text-xs font-semibold text-[#435350]">
                      TMAT terkini
                    </p>
                    <p className="font-telemetry mt-1 text-lg font-bold text-[#132422]">
                      {payload.station.lastValueCm !== null
                        ? `${formatDecimalId(payload.station.lastValueCm, 1)} cm`
                        : "Tidak ada data"}
                    </p>
                    <p className="mt-0.5 text-xs text-[#435350]">
                      Zona {payload.station.tmatZone}
                    </p>
                  </div>

                  <div className="rounded-[4px] border border-[#C9D3CE] bg-[#F6F7F4] p-3">
                    <p className="text-xs font-semibold text-[#435350]">
                      Hujan 24 jam
                    </p>
                    <p className="font-telemetry mt-1 text-lg font-bold text-[#165B8C]">
                      {formatDecimalId(payload.station.rain24hMm, 1)} mm
                    </p>
                    <p className="font-telemetry mt-0.5 text-xs text-[#435350]">
                      7 hari: {formatDecimalId(payload.station.rain7dMm, 1)} mm
                    </p>
                  </div>

                  <div className="rounded-[4px] border border-[#C9D3CE] bg-[#F6F7F4] p-3">
                    <p className="text-xs font-semibold text-[#435350]">
                      Kelembaban tanah
                    </p>
                    <p className="font-telemetry mt-1 text-lg font-bold text-[#166534]">
                      {payload.station.lastSoilMoisturePct !== null
                        ? formatPercentId(payload.station.lastSoilMoisturePct)
                        : "Tidak ada data"}
                    </p>
                    <p className="font-telemetry mt-0.5 text-xs text-[#435350]">
                      7 hari: {formatPercentId(payload.station.availabilityPct7d)}
                    </p>
                  </div>
                </div>

                <div className="rounded-[4px] border border-[#C9D3CE] bg-[#FFFFFF] px-3.5 py-2.5">
                  <div className="mb-1.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[#132422]">
                      Posisi kedalaman TMAT terhadap batas PP 57/2016 (-40 cm s.d. -10 cm)
                    </span>
                    <span className="font-telemetry font-bold text-[#132422]">
                      {payload.station.lastValueCm !== null
                        ? `${formatDecimalId(payload.station.lastValueCm, 1)} cm`
                        : "Kosong"}
                    </span>
                  </div>
                  <TmatDepthScale
                    valueCm={payload.station.lastValueCm}
                    zone={payload.station.tmatZone}
                    size="full"
                  />
                </div>
              </div>
            </header>

            {/* Structured Detail Tabs */}
            <section aria-label="Ruang kerja detail perangkat">
              <div
                role="tablist"
                aria-label="Bagian detail perangkat"
                className="flex flex-wrap items-center gap-1.5 border-b border-[#C9D3CE] pb-2"
              >
                {DETAIL_TABS.map((item, idx) => {
                  const isActive = activeTab === item.id;
                  const anomalyCount = payload.metrics.anomalies.length;
                  const labelText =
                    item.id === "analisis" && anomalyCount > 0
                      ? `${item.label} (${anomalyCount})`
                      : item.id === "riwayat"
                        ? `${item.label} (${reversedSeries.length})`
                        : item.label;

                  return (
                    <button
                      key={item.id}
                      ref={(el) => {
                        tabRefs.current[item.id] = el;
                      }}
                      id={`detail-tab-${item.id}`}
                      role="tab"
                      type="button"
                      aria-selected={isActive}
                      aria-controls={`detail-panel-${item.id}`}
                      tabIndex={isActive ? 0 : -1}
                      onClick={() => updateTab(item.id)}
                      onKeyDown={(e) => handleTabKeyDown(e, idx)}
                      className={`inline-flex min-h-[44px] items-center rounded-[4px] border px-4 py-2 text-sm font-semibold transition-colors ${
                        isActive
                          ? "border-[#0D4A45] bg-[#0D4A45] text-[#FFFFFF]"
                          : "border-[#C9D3CE] bg-[#FFFFFF] text-[#132422] hover:border-[#0D4A45] hover:bg-[#EDF1EE]"
                      }`}
                    >
                      {labelText}
                    </button>
                  );
                })}
              </div>

              <div className="mt-3">
                {activeTab === "grafik" && (
                  <div
                    id="detail-panel-grafik"
                    role="tabpanel"
                    aria-labelledby="detail-tab-grafik"
                    className="space-y-4"
                  >
                    <SensorCharts series={payload.series} range={range} />
                    <StationLocationCard
                      station={payload.station}
                      latestSatellites={payload.metrics.latestSatellites}
                    />
                  </div>
                )}

                {activeTab === "analisis" && (
                  <div
                    id="detail-panel-analisis"
                    role="tabpanel"
                    aria-labelledby="detail-tab-analisis"
                  >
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
                  </div>
                )}

                {activeTab === "riwayat" && (
                  <div
                    id="detail-panel-riwayat"
                    role="tabpanel"
                    aria-labelledby="detail-tab-riwayat"
                  >
                    <section
                      aria-label="Tabel pembacaan sensor per jam"
                      className="survey-panel overflow-hidden"
                    >
                      <div className="flex flex-col justify-between gap-2 border-b border-[#C9D3CE] bg-[#EDF1EE] p-4 sm:flex-row sm:items-center sm:p-5">
                        <div>
                          <h2 className="text-base font-bold text-[#132422] sm:text-lg">
                            Riwayat pembacaan per jam
                          </h2>
                          <p className="text-xs text-[#435350] sm:text-sm">
                            Menampilkan {reversedSeries.length} baris terbaru (24 baris per halaman).
                          </p>
                        </div>
                        <div className="flex items-center gap-2 self-start sm:self-auto">
                          <span className="font-telemetry rounded-[4px] border border-[#C9D3CE] bg-[#FFFFFF] px-2.5 py-1 text-xs font-semibold text-[#132422]">
                            Halaman {safePage} dari {totalPages}
                          </span>
                          <button
                            type="button"
                            onClick={handleDownloadCsv}
                            className="btn-secondary text-xs"
                          >
                            Unduh CSV
                          </button>
                        </div>
                      </div>

                      {reversedSeries.length === 0 ? (
                        <div className="p-6 text-sm font-medium text-[#435350]">
                          Belum ada catatan data per jam pada rentang waktu ini.
                        </div>
                      ) : (
                        <>
                          {/* Desktop Table */}
                          <div className="hidden overflow-x-auto md:block">
                            <table className="w-full border-collapse text-left text-sm">
                              <thead>
                                <tr className="border-b border-[#C9D3CE] bg-[#FFFFFF] text-xs font-bold text-[#132422]">
                                  <th className="px-4 py-3">Waktu (WIB)</th>
                                  <th className="px-4 py-3 text-right">
                                    TMAT (cm)
                                  </th>
                                  <th className="px-4 py-3">
                                    Zona PP 57/2016
                                  </th>
                                  <th className="px-4 py-3 text-right">
                                    Hujan (mm/jam)
                                  </th>
                                  <th className="px-4 py-3 text-right">
                                    Kelembaban tanah
                                  </th>
                                  <th className="px-4 py-3 text-right">
                                    Satelit GPS
                                  </th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-[#C9D3CE]">
                                {paginatedRows.map((row) => (
                                  <tr
                                    key={row.timestampIso}
                                    className="transition-colors hover:bg-[#F6F7F4]"
                                  >
                                    <td className="font-telemetry px-4 py-2.5 text-xs font-semibold text-[#132422]">
                                      {row.labelWib}
                                    </td>
                                    <td className="font-telemetry px-4 py-2.5 text-right font-bold text-[#132422]">
                                      {row.valueCm !== null
                                        ? `${formatDecimalId(row.valueCm, 1)} cm`
                                        : "Kosong"}
                                    </td>
                                    <td className="px-4 py-2.5">
                                      <TmatZoneBadge
                                        zone={classifyTmatPoint(row.valueCm)}
                                      />
                                    </td>
                                    <td className="font-telemetry px-4 py-2.5 text-right font-bold text-[#165B8C]">
                                      {row.rainMmHour !== null
                                        ? `${formatDecimalId(row.rainMmHour, 1)} mm`
                                        : "Kosong"}
                                    </td>
                                    <td className="font-telemetry px-4 py-2.5 text-right font-bold text-[#166534]">
                                      {row.soilMoisturePct !== null
                                        ? formatPercentId(row.soilMoisturePct)
                                        : "Kosong"}
                                    </td>
                                    <td className="font-telemetry px-4 py-2.5 text-right text-xs font-semibold text-[#132422]">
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
                          <div className="divide-y divide-[#C9D3CE] md:hidden">
                            {paginatedRows.map((row) => (
                              <div
                                key={row.timestampIso}
                                className="space-y-2 bg-[#FFFFFF] p-4"
                              >
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                  <span className="font-telemetry text-xs font-bold text-[#132422]">
                                    {row.labelWib}
                                  </span>
                                  <TmatZoneBadge
                                    zone={classifyTmatPoint(row.valueCm)}
                                  />
                                </div>
                                <dl className="grid grid-cols-2 gap-2 text-xs">
                                  <div>
                                    <dt className="font-semibold text-[#435350]">
                                      TMAT
                                    </dt>
                                    <dd className="font-telemetry text-sm font-bold text-[#132422]">
                                      {row.valueCm !== null
                                        ? `${formatDecimalId(row.valueCm, 1)} cm`
                                        : "Kosong"}
                                    </dd>
                                  </div>
                                  <div>
                                    <dt className="font-semibold text-[#435350]">
                                      Hujan
                                    </dt>
                                    <dd className="font-telemetry text-sm font-bold text-[#165B8C]">
                                      {row.rainMmHour !== null
                                        ? `${formatDecimalId(row.rainMmHour, 1)} mm`
                                        : "Kosong"}
                                    </dd>
                                  </div>
                                  <div>
                                    <dt className="font-semibold text-[#435350]">
                                      Kelembaban
                                    </dt>
                                    <dd className="font-telemetry text-sm font-bold text-[#166534]">
                                      {row.soilMoisturePct !== null
                                        ? formatPercentId(row.soilMoisturePct)
                                        : "Kosong"}
                                    </dd>
                                  </div>
                                  <div>
                                    <dt className="font-semibold text-[#435350]">
                                      Satelit GPS
                                    </dt>
                                    <dd className="font-telemetry text-sm font-bold text-[#132422]">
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
                            <div className="flex flex-col items-center justify-between gap-3 border-t border-[#C9D3CE] bg-[#EDF1EE] p-4 sm:flex-row">
                              <p className="text-xs font-medium text-[#132422]">
                                Baris {(safePage - 1) * ROWS_PER_PAGE + 1} sampai{" "}
                                {Math.min(
                                  safePage * ROWS_PER_PAGE,
                                  reversedSeries.length
                                )}{" "}
                                dari {reversedSeries.length} pembacaan
                              </p>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={safePage <= 1}
                                  onClick={() =>
                                    setCurrentPage((p) => Math.max(1, p - 1))
                                  }
                                  className="btn-secondary text-xs"
                                >
                                  Sebelumnya
                                </button>
                                <button
                                  type="button"
                                  disabled={safePage >= totalPages}
                                  onClick={() =>
                                    setCurrentPage((p) =>
                                      Math.min(totalPages, p + 1)
                                    )
                                  }
                                  className="btn-secondary text-xs"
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
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
