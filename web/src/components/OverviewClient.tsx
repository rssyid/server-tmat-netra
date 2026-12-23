"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
} from "react";
import type {
  AnomalyFilterKind,
  DeliveryStatus,
  OverviewPayload,
  PlainAnalysisResult,
  StationSummary,
  TmatZone,
} from "@/lib/types";
import { flattenFleetAnomalies } from "@/lib/analysis";
import {
  formatDecimalId,
  formatPercentId,
  formatTimeId,
} from "@/lib/format-id";
import {
  buildDetailHref,
  countActiveFilters,
  DEFAULT_DIRECTORY_FILTERS,
  filterAndSortStations,
  parseOverviewSearchParams,
  serializeOverviewSearchParams,
  type DirectoryFilters,
  type OverviewTab,
  type SortOption,
} from "@/lib/url-state";
import { AnomalyOverviewPanel } from "./AnomalyOverviewPanel";
import { CompareDock } from "./CompareDock";
import { Navbar } from "./Navbar";
import { PtSummaryTable } from "./PtSummaryTable";
import { StationDirectory } from "./StationDirectory";
import { DeliveryStatusBadge } from "./StatusBadge";
import { TmatDepthScale } from "./TmatDepthScale";

const StationMap = dynamic(
  () => import("./StationMap").then((mod) => mod.StationMap),
  {
    ssr: false,
    loading: () => (
      <div className="survey-panel p-4 sm:p-5">
        <div className="mb-3 h-6 w-56 animate-pulse rounded-[4px] bg-[#EDF1EE]" />
        <div className="h-[360px] w-full animate-pulse rounded-[6px] border border-[#C9D3CE] bg-[#EDF1EE] sm:h-[440px]" />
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
    <div className="space-y-4" aria-busy="true" aria-label="Memuat data pantauan">
      <div className="survey-panel p-4 sm:p-5">
        <div className="h-5 w-56 animate-pulse rounded-[4px] bg-[#EDF1EE]" />
        <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="h-28 animate-pulse rounded-[4px] border border-[#C9D3CE] bg-[#F6F7F4]" />
          <div className="h-28 animate-pulse rounded-[4px] border border-[#C9D3CE] bg-[#F6F7F4]" />
        </div>
      </div>

      <div className="survey-panel p-4">
        <div className="h-11 w-full animate-pulse rounded-[4px] bg-[#EDF1EE]" />
      </div>

      <div className="survey-panel p-5">
        <div className="h-[320px] w-full animate-pulse rounded-[4px] bg-[#EDF1EE]" />
      </div>
    </div>
  );
}

const OVERVIEW_TABS: { id: OverviewTab; label: string }[] = [
  { id: "daftar", label: "Daftar perangkat" },
  { id: "peta", label: "Peta sebaran" },
  { id: "rekap", label: "Rekap PT" },
  { id: "anomali", label: "Anomali" },
];

export function OverviewClient({
  initialData = null,
}: {
  initialData?: OverviewPayload | null;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialUrlState = useMemo(
    () => parseOverviewSearchParams(searchParams),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    []
  );

  const [tab, setTab] = useState<OverviewTab>(initialUrlState.tab);
  const [filters, setFilters] = useState<DirectoryFilters>(
    initialUrlState.filters
  );
  const [compareImeis, setCompareImeis] = useState<string[]>(
    initialUrlState.compareImeis
  );
  const [anomalyKind, setAnomalyKind] = useState<AnomalyFilterKind>(
    initialUrlState.anomalyKind
  );
  const [isAnalysisExpanded, setIsAnalysisExpanded] = useState<boolean>(false);
  const [isMobileFiltersOpen, setIsMobileFiltersOpen] = useState<boolean>(false);
  const [compareNotice, setCompareNotice] = useState<string | null>(null);

  const lastSerializedRef = useRef<string>(
    serializeOverviewSearchParams(initialUrlState)
  );
  const workspaceRef = useRef<HTMLElement | null>(null);
  const tabRefs = useRef<Record<OverviewTab, HTMLButtonElement | null>>({
    daftar: null,
    peta: null,
    rekap: null,
    anomali: null,
  });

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

  // Sync when URL changes externally (browser back/forward)
  const searchParamsStr = searchParams.toString();
  useEffect(() => {
    const parsed = parseOverviewSearchParams(searchParams);
    const canonical = serializeOverviewSearchParams(parsed);
    if (canonical !== lastSerializedRef.current) {
      lastSerializedRef.current = canonical;
      setTab(parsed.tab);
      setFilters(parsed.filters);
      setCompareImeis(parsed.compareImeis);
      setAnomalyKind(parsed.anomalyKind);
    }
  }, [searchParams, searchParamsStr]);

  const commitUrlState = useCallback(
    (
      nextTab: OverviewTab,
      nextFilters: DirectoryFilters,
      nextCompare: string[],
      nextAnomalyKind: AnomalyFilterKind
    ) => {
      const qs = serializeOverviewSearchParams({
        tab: nextTab,
        filters: nextFilters,
        compareImeis: nextCompare,
        anomalyKind: nextAnomalyKind,
      });
      if (qs === lastSerializedRef.current) return;
      lastSerializedRef.current = qs;
      router.replace(qs ? `/?${qs}` : "/", { scroll: false });
    },
    [router]
  );

  const updateTab = useCallback(
    (nextTab: OverviewTab) => {
      setTab(nextTab);
      commitUrlState(nextTab, filters, compareImeis, anomalyKind);
    },
    [commitUrlState, filters, compareImeis, anomalyKind]
  );

  const updateFilters = useCallback(
    (nextFilters: DirectoryFilters) => {
      setFilters(nextFilters);
      commitUrlState(tab, nextFilters, compareImeis, anomalyKind);
    },
    [commitUrlState, tab, compareImeis, anomalyKind]
  );

  const updateFilterField = useCallback(
    <K extends keyof DirectoryFilters>(key: K, value: DirectoryFilters[K]) => {
      const next = { ...filters, [key]: value };
      updateFilters(next);
    },
    [filters, updateFilters]
  );

  const resetFilters = useCallback(() => {
    setFilters(DEFAULT_DIRECTORY_FILTERS);
    commitUrlState(tab, DEFAULT_DIRECTORY_FILTERS, compareImeis, anomalyKind);
  }, [commitUrlState, tab, compareImeis, anomalyKind]);

  const updateAnomalyKind = useCallback(
    (nextKind: AnomalyFilterKind) => {
      setAnomalyKind(nextKind);
      commitUrlState(tab, filters, compareImeis, nextKind);
    },
    [commitUrlState, tab, filters, compareImeis]
  );

  const toggleCompareImei = useCallback(
    (imei: string) => {
      setCompareNotice(null);
      if (compareImeis.includes(imei)) {
        const next = compareImeis.filter((item) => item !== imei);
        setCompareImeis(next);
        commitUrlState(tab, filters, next, anomalyKind);
        return;
      }
      if (compareImeis.length >= 4) {
        setCompareNotice(
          "Maksimal 4 alat dapat dipilih untuk perbandingan. Hapus salah satu dari baki di bawah terlebih dahulu."
        );
        return;
      }
      const next = [...compareImeis, imei];
      setCompareImeis(next);
      commitUrlState(tab, filters, next, anomalyKind);
    },
    [compareImeis, commitUrlState, tab, filters, anomalyKind]
  );

  const clearCompare = useCallback(() => {
    setCompareNotice(null);
    setCompareImeis([]);
    commitUrlState(tab, filters, [], anomalyKind);
  }, [commitUrlState, tab, filters, anomalyKind]);

  const currentOverviewQuery = useMemo(
    () =>
      serializeOverviewSearchParams({
        tab,
        filters,
        compareImeis,
        anomalyKind,
      }),
    [tab, filters, compareImeis, anomalyKind]
  );

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = window.setInterval(() => {
      setCooldownSec((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldownSec]);

  const fetchAnalysis = useCallback(async (forceRefresh = false) => {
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
  }, []);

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

  const stationMap = useMemo(() => {
    const map = new Map<string, StationSummary>();
    if (!payload) return map;
    for (const s of payload.stations) {
      map.set(s.meta.imei, s);
    }
    return map;
  }, [payload]);

  const regionOptions = useMemo(() => {
    if (!payload) return [];
    const set = new Set<string>();
    for (const s of payload.stations) {
      if (s.meta.region) set.add(s.meta.region);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "id"));
  }, [payload]);

  const ptOptions = useMemo(() => {
    if (!payload) return [];
    const set = new Set<string>();
    for (const s of payload.stations) {
      if (s.meta.pt) set.add(s.meta.pt);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b, "id"));
  }, [payload]);

  const filteredStations = useMemo(() => {
    if (!payload) return [];
    return filterAndSortStations(payload.stations, filters);
  }, [payload, filters]);

  const filteredAnomalyCount = useMemo(
    () => flattenFleetAnomalies(filteredStations).length,
    [filteredStations]
  );

  const activeFilterCount = useMemo(
    () => countActiveFilters(filters),
    [filters]
  );

  const handleToggleStatusChip = (status: DeliveryStatus) => {
    const nextStatus = filters.status === status ? "Semua" : status;
    updateFilterField("status", nextStatus);
  };

  const handleToggleZoneChip = (zone: TmatZone) => {
    const nextZone = filters.zone === zone ? "Semua" : zone;
    updateFilterField("zone", nextZone);
  };

  const handleJumpToAnomalies = () => {
    setTab("anomali");
    commitUrlState("anomali", filters, compareImeis, anomalyKind);
    workspaceRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "start",
    });
    window.setTimeout(() => {
      tabRefs.current.anomali?.focus({ preventScroll: true });
    }, 150);
  };

  const handleViewPtInWorkspace = (pt: string, targetTab: OverviewTab) => {
    const nextPt = filters.pt === pt && tab === targetTab ? "Semua" : pt;
    const nextFilters = { ...filters, pt: nextPt };
    setFilters(nextFilters);
    setTab(targetTab);
    commitUrlState(targetTab, nextFilters, compareImeis, anomalyKind);
  };

  const handleTabKeyDown = (
    e: KeyboardEvent<HTMLButtonElement>,
    currentIndex: number
  ) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const dir = e.key === "ArrowRight" ? 1 : -1;
    const nextIdx =
      (currentIndex + dir + OVERVIEW_TABS.length) % OVERVIEW_TABS.length;
    const nextTab = OVERVIEW_TABS[nextIdx].id;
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
        compareCount={compareImeis.length}
      />

      <main
        id="main-content"
        className={`mx-auto w-full max-w-7xl space-y-4 px-3 py-4 sm:px-6 sm:py-6 ${
          compareImeis.length > 0 ? "pb-44 sm:pb-32" : ""
        }`}
      >
        {/* Page Heading + Clickable Operational Summary Strip */}
        <div className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <h1 className="text-xl font-bold text-[#132422] sm:text-2xl">
              Pantauan operasional TMAT KPN
            </h1>
            <p className="mt-0.5 text-sm text-[#435350]">
              Pemantauan {payload ? payload.totals.total : 57} stasiun tinggi muka air tanah, curah hujan, kelembaban tanah, dan GPS di Kalimantan Barat dan Riau.
            </p>
          </div>

          {payload && (
            <div
              role="group"
              aria-label="Ringkasan dan pintasan saring status"
              className="flex flex-wrap items-center gap-1.5"
            >
              <button
                type="button"
                onClick={() => handleToggleStatusChip("Tidak kirim")}
                aria-pressed={filters.status === "Tidak kirim"}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  filters.status === "Tidak kirim"
                    ? "border-[#B42318] bg-[#B42318] text-[#FFFFFF]"
                    : "border-[#F5B8B4] bg-[#FEF2F2] text-[#912018] hover:border-[#B42318]"
                }`}
              >
                <span className="font-telemetry font-bold">
                  {payload.totals.tidakKirim}
                </span>
                <span>Tidak kirim</span>
              </button>

              <button
                type="button"
                onClick={() => handleToggleStatusChip("Terlambat")}
                aria-pressed={filters.status === "Terlambat"}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  filters.status === "Terlambat"
                    ? "border-[#92400E] bg-[#92400E] text-[#FFFFFF]"
                    : "border-[#E7C27B] bg-[#FEF3C7] text-[#92400E] hover:border-[#92400E]"
                }`}
              >
                <span className="font-telemetry font-bold">
                  {payload.totals.terlambat}
                </span>
                <span>Terlambat</span>
              </button>

              <button
                type="button"
                onClick={() => handleToggleStatusChip("Aktif")}
                aria-pressed={filters.status === "Aktif"}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  filters.status === "Aktif"
                    ? "border-[#166534] bg-[#166534] text-[#FFFFFF]"
                    : "border-[#A7DFBE] bg-[#ECFDF5] text-[#166534] hover:border-[#166534]"
                }`}
              >
                <span className="font-telemetry font-bold">
                  {payload.totals.aktif}
                </span>
                <span>Aktif</span>
              </button>

              <button
                type="button"
                onClick={() => handleToggleZoneChip("Kering")}
                aria-pressed={filters.zone === "Kering"}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  filters.zone === "Kering"
                    ? "border-[#0D4A45] bg-[#0D4A45] text-[#FFFFFF]"
                    : "border-[#6B7E7A] bg-[#FFFFFF] text-[#132422] hover:bg-[#EDF1EE]"
                }`}
              >
                <span className="font-telemetry font-bold">
                  {payload.totals.dryCount}
                </span>
                <span>Blok kering</span>
              </button>

              <button
                type="button"
                onClick={handleJumpToAnomalies}
                aria-pressed={tab === "anomali"}
                className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  tab === "anomali"
                    ? "border-[#0D4A45] bg-[#0D4A45] text-[#FFFFFF]"
                    : payload.totals.totalAnomalies7d > 0
                      ? "border-[#E7C27B] bg-[#FEF3C7] text-[#92400E] hover:border-[#92400E]"
                      : "border-[#6B7E7A] bg-[#FFFFFF] text-[#132422] hover:bg-[#EDF1EE]"
                }`}
              >
                <span className="font-telemetry font-bold">
                  {payload.totals.totalAnomalies7d}
                </span>
                <span>Anomali</span>
              </button>

              <span className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[4px] border border-[#C9D3CE] bg-[#FFFFFF] px-3 py-1.5 text-xs text-[#435350]">
                <span>Rata-rata TMAT</span>
                <strong className="font-telemetry text-[#132422]">
                  {payload.totals.avgTmatCm !== null
                    ? `${formatDecimalId(payload.totals.avgTmatCm, 1)} cm`
                    : "Kosong"}
                </strong>
              </span>
            </div>
          )}
        </div>

        {payload?.stale && (
          <div
            role="status"
            className="rounded-[6px] border border-[#E7C27B] bg-[#FEF3C7] px-4 py-3 text-sm font-semibold text-[#92400E]"
          >
            Server Netra360 sedang lambat. Halaman menampilkan data tersimpan terakhir pada {payload.generatedAtWibLabel}.
          </div>
        )}

        {error && (
          <div
            role="alert"
            className="flex flex-col gap-3 rounded-[6px] border border-[#F5B8B4] bg-[#FEF2F2] p-4 text-[#912018] sm:flex-row sm:items-center sm:justify-between"
          >
            <div>
              <p className="text-base font-bold text-[#912018]">
                Gagal memuat data pantauan
              </p>
              <p className="mt-1 text-sm text-[#912018]">{error}</p>
            </div>
            <button
              type="button"
              onClick={() => void fetchOverview()}
              className="btn-danger shrink-0"
            >
              Coba lagi
            </button>
          </div>
        )}

        {compareNotice && (
          <div
            role="status"
            className="flex items-center justify-between gap-3 rounded-[6px] border border-[#E7C27B] bg-[#FEF3C7] px-4 py-2.5 text-xs font-semibold text-[#92400E] sm:text-sm"
          >
            <span>{compareNotice}</span>
            <button
              type="button"
              onClick={() => setCompareNotice(null)}
              className="btn-secondary min-h-[36px] px-2.5 py-1 text-xs"
            >
              Tutup
            </button>
          </div>
        )}

        {loading && !payload ? (
          <OverviewSkeleton />
        ) : payload ? (
          <>
            {/* LAPIS 1: Pita Triage Alat Bermasalah + Ringkasan Analisis AI Lipat */}
            {problemStations.length === 0 ? (
              <section
                aria-labelledby="heading-prioritas-aman"
                className="rounded-[6px] border border-[#A7DFBE] bg-[#ECFDF5] p-4"
              >
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2
                      id="heading-prioritas-aman"
                      className="text-base font-bold text-[#166534] sm:text-lg"
                    >
                      Semua {payload.totals.total} alat aktif mengirim data
                    </h2>
                    <p className="mt-0.5 text-sm text-[#166534]">
                      Tidak ada alat yang terlambat atau berhenti kirim pada pembaruan {payload.generatedAtWibLabel}.
                    </p>
                  </div>
                  <span className="inline-flex min-h-[36px] shrink-0 items-center rounded-[4px] border border-[#A7DFBE] bg-[#FFFFFF] px-3 py-1 text-xs font-semibold text-[#166534]">
                    Ketersediaan 7 hari: {formatPercentId(payload.totals.avgAvailabilityPct7d)}
                  </span>
                </div>
              </section>
            ) : (
              <section
                aria-labelledby="heading-prioritas-masalah"
                className={`rounded-[6px] border p-3.5 sm:p-4 ${
                  payload.totals.tidakKirim > 0
                    ? "border-[#F5B8B4] bg-[#FEF2F2]"
                    : "border-[#E7C27B] bg-[#FEF3C7]"
                }`}
              >
                <div className="mb-3 flex flex-col gap-2 border-b border-[#C9D3CE] pb-2.5 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <h2
                      id="heading-prioritas-masalah"
                      className={`text-base font-bold sm:text-lg ${
                        payload.totals.tidakKirim > 0
                          ? "text-[#912018]"
                          : "text-[#92400E]"
                      }`}
                    >
                      Perlu tindakan: {problemStations.length} dari {payload.totals.total} alat bermasalah
                    </h2>
                    <p
                      className={`mt-0.5 text-xs font-medium sm:text-sm ${
                        payload.totals.tidakKirim > 0
                          ? "text-[#912018]"
                          : "text-[#92400E]"
                      }`}
                    >
                      {payload.totals.tidakKirim} alat Tidak kirim dan {payload.totals.terlambat} alat Terlambat. Periksa baterai, panel surya, atau sinyal di blok berikut.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const targetStatus =
                        payload.totals.tidakKirim > 0
                          ? "Tidak kirim"
                          : "Terlambat";
                      const nextFilters = { ...filters, status: targetStatus };
                      setFilters(nextFilters);
                      setTab("daftar");
                      commitUrlState(
                        "daftar",
                        nextFilters,
                        compareImeis,
                        anomalyKind
                      );
                    }}
                    className="btn-secondary shrink-0 text-xs sm:text-sm"
                  >
                    Tampilkan hanya di daftar
                  </button>
                </div>

                <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                  {problemStations.map((station) => {
                    const isOffline = station.status === "Tidak kirim";
                    const isSelectedCompare = compareImeis.includes(
                      station.meta.imei
                    );

                    return (
                      <article
                        key={station.meta.imei}
                        className="flex flex-col justify-between rounded-[6px] border border-[#C9D3CE] bg-[#FFFFFF] p-3.5"
                      >
                        <div>
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div className="min-w-0">
                              <h3 className="font-[family-name:var(--font-archivo)] text-base font-bold text-[#132422]">
                                {station.meta.pt} · {station.meta.estate} · {station.meta.block}
                              </h3>
                              <p className="mt-0.5 text-xs text-[#435350]">
                                {station.meta.region} · IMEI{" "}
                                <span className="font-telemetry font-medium text-[#132422]">
                                  {station.meta.imei}
                                </span>
                              </p>
                            </div>
                            <DeliveryStatusBadge status={station.status} />
                          </div>

                          <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
                            <span
                              className={`rounded-[4px] border px-2 py-0.5 font-semibold ${
                                isOffline
                                  ? "border-[#F5B8B4] bg-[#FEF2F2] text-[#912018]"
                                  : "border-[#E7C27B] bg-[#FEF3C7] text-[#92400E]"
                              }`}
                            >
                              {station.durationText}
                            </span>
                            <span className="rounded-[4px] border border-[#C9D3CE] bg-[#EDF1EE] px-2 py-0.5 font-medium text-[#132422]">
                              {station.changeLabel}
                            </span>
                            <span className="font-telemetry text-[#435350]">
                              Terakhir: {station.lastTimestampWibLabel}
                            </span>
                          </div>

                          <div className="mt-3 grid grid-cols-3 gap-2 rounded-[4px] border border-[#C9D3CE] bg-[#F6F7F4] p-2.5 text-xs">
                            <div>
                              <div className="text-[#435350]">TMAT</div>
                              <div className="font-telemetry font-bold text-[#132422]">
                                {station.lastValueCm !== null
                                  ? `${formatDecimalId(station.lastValueCm, 1)} cm`
                                  : "Kosong"}
                              </div>
                            </div>
                            <div>
                              <div className="text-[#435350]">Hujan 24 jam</div>
                              <div className="font-telemetry font-bold text-[#165B8C]">
                                {formatDecimalId(station.rain24hMm, 1)} mm
                              </div>
                            </div>
                            <div>
                              <div className="text-[#435350]">Kelembaban</div>
                              <div className="font-telemetry font-bold text-[#166534]">
                                {station.lastSoilMoisturePct !== null
                                  ? formatPercentId(station.lastSoilMoisturePct)
                                  : "Kosong"}
                              </div>
                            </div>
                            <div className="col-span-3 pt-1">
                              <TmatDepthScale
                                valueCm={station.lastValueCm}
                                zone={station.tmatZone}
                                size="compact"
                              />
                            </div>
                          </div>
                        </div>

                        <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
                          <Link
                            href={buildDetailHref(
                              station.meta.imei,
                              currentOverviewQuery
                            )}
                            className="btn-primary col-span-2 whitespace-nowrap text-xs sm:flex-1 sm:text-sm"
                          >
                            Lihat detail
                          </Link>
                          <button
                            type="button"
                            onClick={() => toggleCompareImei(station.meta.imei)}
                            aria-pressed={isSelectedCompare}
                            className={`btn-secondary whitespace-nowrap text-xs sm:text-sm ${
                              isSelectedCompare
                                ? "border-[#0D4A45] bg-[#E6F2F0] text-[#0D4A45]"
                                : ""
                            }`}
                          >
                            {isSelectedCompare ? "Terpilih" : "+ Bandingkan"}
                          </button>
                          <a
                            href={station.meta.singleViewUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="btn-secondary whitespace-nowrap text-xs sm:text-sm"
                          >
                            Netra360
                          </a>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </section>
            )}

            {/* Strip Ringkasan Analisis AI/Aturan yang Bisa Dibuka-Tutup */}
            {analysis && (
              <section
                aria-label="Ringkasan analisis kondisi harian"
                className="survey-panel overflow-hidden"
              >
                <div className="flex flex-col gap-2.5 p-3.5 sm:flex-row sm:items-center sm:justify-between sm:px-4">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`inline-flex items-center rounded-[4px] border px-2 py-0.5 text-xs font-semibold ${
                          analysis.source === "gemini"
                            ? "border-[#9EC5DF] bg-[#EBF4FA] text-[#165B8C]"
                            : "border-[#E7C27B] bg-[#FEF3C7] text-[#92400E]"
                        }`}
                      >
                        {analysis.source === "gemini"
                          ? `Analisis AI · ${analysis.model || "gemini-flash-lite-latest"}`
                          : "Ringkasan aturan otomatis"}
                      </span>
                      {isAnalyzing && !isRegenerating && (
                        <span className="rounded-[4px] border border-[#E7C27B] bg-[#FEF3C7] px-2 py-0.5 text-xs font-medium text-[#92400E]">
                          Menyusun ringkasan AI...
                        </span>
                      )}
                      <span className="font-telemetry text-xs text-[#435350]">
                        {formatTimeId(analysis.generatedAtIso)}
                      </span>
                    </div>
                    <p className="text-sm font-medium leading-snug text-[#132422]">
                      {analysis.ringkasanUtama}
                    </p>
                  </div>

                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <button
                      type="button"
                      aria-expanded={isAnalysisExpanded}
                      onClick={() => setIsAnalysisExpanded((prev) => !prev)}
                      className="btn-secondary text-xs sm:text-sm"
                    >
                      {isAnalysisExpanded
                        ? "Tutup analisis"
                        : "Lihat analisis lengkap"}
                    </button>
                  </div>
                </div>

                {isAnalysisExpanded && (
                  <div className="space-y-3 border-t border-[#C9D3CE] bg-[#F6F7F4] p-4">
                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <h2 className="text-sm font-bold text-[#132422]">
                        Detail analisis hidrologi dan perangkat
                      </h2>
                      <button
                        type="button"
                        onClick={() => void fetchAnalysis(true)}
                        disabled={isRegenerating}
                        className="btn-secondary text-xs sm:text-sm"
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

                    <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                      <div className="rounded-[4px] border border-[#C9D3CE] bg-[#FFFFFF] p-3.5">
                        <h3 className="text-xs font-bold text-[#435350]">
                          Kondisi hidrologi
                        </h3>
                        <p className="mt-1 text-sm leading-relaxed text-[#132422]">
                          {analysis.analisisHidrologi}
                        </p>
                      </div>
                      <div className="rounded-[4px] border border-[#C9D3CE] bg-[#FFFFFF] p-3.5">
                        <h3 className="text-xs font-bold text-[#435350]">
                          Catatan perangkat dan GPS
                        </h3>
                        <p className="mt-1 text-sm leading-relaxed text-[#132422]">
                          {analysis.catatanPerangkat}
                        </p>
                      </div>
                    </div>

                    {analysis.langkahLapangan.length > 0 && (
                      <div className="rounded-[4px] border border-[#C9D3CE] bg-[#FFFFFF] p-3.5">
                        <h3 className="text-xs font-bold text-[#435350]">
                          Langkah lapangan yang disarankan
                        </h3>
                        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-[#132422]">
                          {analysis.langkahLapangan.map((step, idx) => (
                            <li key={idx}>{step}</li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </div>
                )}
              </section>
            )}

            {/* LAPIS 2: Bilah Filter Global (Tersinkron URL untuk Daftar & Peta) */}
            <section
              aria-label="Filter global perangkat"
              className="survey-panel bg-[#EDF1EE] p-3.5 sm:p-4"
            >
              <div className="flex flex-col gap-3">
                <div className="flex flex-col gap-2.5 md:flex-row md:items-end">
                  <div className="flex-1">
                    <label
                      htmlFor="global-filter-search"
                      className="mb-1 block text-xs font-semibold text-[#132422]"
                    >
                      Cari blok, estate, PT, atau IMEI
                    </label>
                    <input
                      id="global-filter-search"
                      type="search"
                      value={filters.search}
                      onChange={(e) =>
                        updateFilterField("search", e.target.value)
                      }
                      placeholder="Contoh: EBO, PLDK, atau nomor IMEI"
                      className="survey-input w-full"
                    />
                  </div>

                  {/* Quick filter row on mobile + toggle for advanced selects */}
                  <div className="flex flex-wrap items-center gap-2 md:hidden">
                    <button
                      type="button"
                      onClick={() => updateFilterField("status", "Semua")}
                      aria-pressed={filters.status === "Semua"}
                      className={`min-h-[44px] rounded-[4px] border px-3 py-1.5 text-xs font-semibold ${
                        filters.status === "Semua"
                          ? "border-[#0D4A45] bg-[#0D4A45] text-[#FFFFFF]"
                          : "border-[#6B7E7A] bg-[#FFFFFF] text-[#132422]"
                      }`}
                    >
                      Semua
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleStatusChip("Tidak kirim")}
                      aria-pressed={filters.status === "Tidak kirim"}
                      className={`min-h-[44px] rounded-[4px] border px-3 py-1.5 text-xs font-semibold ${
                        filters.status === "Tidak kirim"
                          ? "border-[#B42318] bg-[#B42318] text-[#FFFFFF]"
                          : "border-[#6B7E7A] bg-[#FFFFFF] text-[#132422]"
                      }`}
                    >
                      Tidak kirim
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleZoneChip("Kering")}
                      aria-pressed={filters.zone === "Kering"}
                      className={`min-h-[44px] rounded-[4px] border px-3 py-1.5 text-xs font-semibold ${
                        filters.zone === "Kering"
                          ? "border-[#0D4A45] bg-[#0D4A45] text-[#FFFFFF]"
                          : "border-[#6B7E7A] bg-[#FFFFFF] text-[#132422]"
                      }`}
                    >
                      Kering
                    </button>
                    <button
                      type="button"
                      aria-expanded={isMobileFiltersOpen}
                      onClick={() => setIsMobileFiltersOpen((prev) => !prev)}
                      className="btn-secondary ml-auto text-xs"
                    >
                      {isMobileFiltersOpen
                        ? "Tutup filter"
                        : `Filter lanjutan${activeFilterCount > 0 ? ` (${activeFilterCount})` : ""}`}
                    </button>
                  </div>

                  {activeFilterCount > 0 && (
                    <button
                      type="button"
                      onClick={resetFilters}
                      className="btn-secondary hidden shrink-0 md:inline-flex"
                    >
                      Reset filter ({activeFilterCount})
                    </button>
                  )}
                </div>

                {/* Dropdown grid: always visible on md+, collapsible on mobile */}
                <div
                  className={`${
                    isMobileFiltersOpen ? "grid" : "hidden md:grid"
                  } grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6`}
                >
                  <div>
                    <label
                      htmlFor="filter-region"
                      className="mb-1 block text-xs font-semibold text-[#132422]"
                    >
                      Wilayah
                    </label>
                    <select
                      id="filter-region"
                      value={filters.region}
                      onChange={(e) =>
                        updateFilterField("region", e.target.value)
                      }
                      className="survey-input w-full"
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
                      className="mb-1 block text-xs font-semibold text-[#132422]"
                    >
                      Perusahaan (PT)
                    </label>
                    <select
                      id="filter-pt"
                      value={filters.pt}
                      onChange={(e) => updateFilterField("pt", e.target.value)}
                      className="survey-input w-full"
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
                      className="mb-1 block text-xs font-semibold text-[#132422]"
                    >
                      Status kirim
                    </label>
                    <select
                      id="filter-status"
                      value={filters.status}
                      onChange={(e) =>
                        updateFilterField("status", e.target.value)
                      }
                      className="survey-input w-full"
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
                      className="mb-1 block text-xs font-semibold text-[#132422]"
                    >
                      Zona TMAT
                    </label>
                    <select
                      id="filter-zone"
                      value={filters.zone}
                      onChange={(e) =>
                        updateFilterField("zone", e.target.value)
                      }
                      className="survey-input w-full"
                    >
                      <option value="Semua">Semua zona</option>
                      <option value="Kering">Kering (&lt; -40 cm)</option>
                      <option value="Ideal">Ideal (-40 s.d. -10 cm)</option>
                      <option value="Sangat dangkal">
                        Sangat dangkal (&gt; -10 cm)
                      </option>
                      <option value="Belum ada data">Belum ada data</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="filter-gps"
                      className="mb-1 block text-xs font-semibold text-[#132422]"
                    >
                      Status GPS
                    </label>
                    <select
                      id="filter-gps"
                      value={filters.gps}
                      onChange={(e) => updateFilterField("gps", e.target.value)}
                      className="survey-input w-full"
                    >
                      <option value="Semua">Semua GPS</option>
                      <option value="GPS aktif">GPS aktif</option>
                      <option value="Belum lock">Belum lock</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="filter-sort"
                      className="mb-1 block text-xs font-semibold text-[#132422]"
                    >
                      Urutkan menurut
                    </label>
                    <select
                      id="filter-sort"
                      value={filters.sort}
                      onChange={(e) =>
                        updateFilterField("sort", e.target.value as SortOption)
                      }
                      className="survey-input w-full"
                    >
                      <option value="prioritas">Prioritas masalah</option>
                      <option value="tmat_terkering">TMAT terkering</option>
                      <option value="hujan_terbanyak">Hujan terbanyak</option>
                      <option value="nama_pt">Nama PT</option>
                    </select>
                  </div>

                  {activeFilterCount > 0 && (
                    <div className="md:hidden">
                      <button
                        type="button"
                        onClick={resetFilters}
                        className="btn-secondary w-full"
                      >
                        Reset semua filter ({activeFilterCount})
                      </button>
                    </div>
                  )}
                </div>

                {/* Active filter pills */}
                {activeFilterCount > 0 && (
                  <div className="flex flex-wrap items-center gap-1.5 text-xs">
                    <span className="font-semibold text-[#435350]">
                      Filter aktif:
                    </span>
                    {filters.search.trim() !== "" && (
                      <button
                        type="button"
                        onClick={() => updateFilterField("search", "")}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-[4px] border border-[#0D4A45] bg-[#E6F2F0] px-2.5 py-1 font-semibold text-[#0D4A45]"
                      >
                        <span>Cari: {filters.search.trim()}</span>
                        <span aria-hidden="true">×</span>
                      </button>
                    )}
                    {filters.region !== "Semua" && (
                      <button
                        type="button"
                        onClick={() => updateFilterField("region", "Semua")}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-[4px] border border-[#0D4A45] bg-[#E6F2F0] px-2.5 py-1 font-semibold text-[#0D4A45]"
                      >
                        <span>Wilayah: {filters.region}</span>
                        <span aria-hidden="true">×</span>
                      </button>
                    )}
                    {filters.pt !== "Semua" && (
                      <button
                        type="button"
                        onClick={() => updateFilterField("pt", "Semua")}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-[4px] border border-[#0D4A45] bg-[#E6F2F0] px-2.5 py-1 font-semibold text-[#0D4A45]"
                      >
                        <span>PT: {filters.pt}</span>
                        <span aria-hidden="true">×</span>
                      </button>
                    )}
                    {filters.status !== "Semua" && (
                      <button
                        type="button"
                        onClick={() => updateFilterField("status", "Semua")}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-[4px] border border-[#0D4A45] bg-[#E6F2F0] px-2.5 py-1 font-semibold text-[#0D4A45]"
                      >
                        <span>Status: {filters.status}</span>
                        <span aria-hidden="true">×</span>
                      </button>
                    )}
                    {filters.zone !== "Semua" && (
                      <button
                        type="button"
                        onClick={() => updateFilterField("zone", "Semua")}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-[4px] border border-[#0D4A45] bg-[#E6F2F0] px-2.5 py-1 font-semibold text-[#0D4A45]"
                      >
                        <span>Zona: {filters.zone}</span>
                        <span aria-hidden="true">×</span>
                      </button>
                    )}
                    {filters.gps !== "Semua" && (
                      <button
                        type="button"
                        onClick={() => updateFilterField("gps", "Semua")}
                        className="inline-flex min-h-[36px] items-center gap-1 rounded-[4px] border border-[#0D4A45] bg-[#E6F2F0] px-2.5 py-1 font-semibold text-[#0D4A45]"
                      >
                        <span>GPS: {filters.gps}</span>
                        <span aria-hidden="true">×</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            </section>

            {/* LAPIS 3: Ruang Kerja Bertab (Daftar, Peta, Rekap PT, Anomali) */}
            <section
              ref={workspaceRef}
              aria-label="Ruang kerja pantauan stasiun"
            >
              <div
                role="tablist"
                aria-label="Tampilan data stasiun"
                className="flex flex-wrap items-center gap-1.5 border-b border-[#C9D3CE] pb-2"
              >
                {OVERVIEW_TABS.map((item, idx) => {
                  const isActive = tab === item.id;
                  const labelText =
                    item.id === "daftar"
                      ? `Daftar perangkat (${filteredStations.length})`
                      : item.id === "peta"
                        ? `Peta sebaran (${filteredStations.length})`
                        : item.id === "rekap"
                          ? `Rekap ${payload.ptSummaries.length} PT`
                          : `Anomali (${filteredAnomalyCount})`;

                  return (
                    <button
                      key={item.id}
                      ref={(el) => {
                        tabRefs.current[item.id] = el;
                      }}
                      id={`tab-${item.id}`}
                      role="tab"
                      type="button"
                      aria-selected={isActive}
                      aria-controls={`panel-${item.id}`}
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
                {tab === "daftar" && (
                  <div
                    id="panel-daftar"
                    role="tabpanel"
                    aria-labelledby="tab-daftar"
                  >
                    <StationDirectory
                      stations={filteredStations}
                      totalCount={payload.stations.length}
                      hasActiveFilters={activeFilterCount > 0}
                      onResetFilters={resetFilters}
                      selectedCompareImeis={compareImeis}
                      onToggleCompare={toggleCompareImei}
                      returnQuery={currentOverviewQuery}
                    />
                  </div>
                )}

                {tab === "peta" && (
                  <div
                    id="panel-peta"
                    role="tabpanel"
                    aria-labelledby="tab-peta"
                  >
                    <StationMap
                      stations={filteredStations}
                      totalStationsCount={payload.stations.length}
                      hasActiveFilters={activeFilterCount > 0}
                      onResetFilters={resetFilters}
                      selectedCompareImeis={compareImeis}
                      onToggleCompare={toggleCompareImei}
                      returnQuery={currentOverviewQuery}
                    />
                  </div>
                )}

                {tab === "rekap" && (
                  <div
                    id="panel-rekap"
                    role="tabpanel"
                    aria-labelledby="tab-rekap"
                  >
                    <PtSummaryTable
                      ptSummaries={payload.ptSummaries}
                      activePt={filters.pt}
                      generatedAtIso={payload.generatedAtIso}
                      onViewPtInList={(pt) =>
                        handleViewPtInWorkspace(pt, "daftar")
                      }
                      onViewPtInMap={(pt) =>
                        handleViewPtInWorkspace(pt, "peta")
                      }
                      onClearPt={() => updateFilterField("pt", "Semua")}
                    />
                  </div>
                )}

                {tab === "anomali" && (
                  <div
                    id="panel-anomali"
                    role="tabpanel"
                    aria-labelledby="tab-anomali"
                  >
                    <AnomalyOverviewPanel
                      overview={payload}
                      filteredStations={filteredStations}
                      anomalyKind={anomalyKind}
                      onAnomalyKindChange={updateAnomalyKind}
                      selectedCompareImeis={compareImeis}
                      onToggleCompare={toggleCompareImei}
                      returnQuery={currentOverviewQuery}
                      hasActiveFilters={activeFilterCount > 0}
                      onResetFilters={resetFilters}
                      isRefreshing={isRefreshing}
                    />
                  </div>
                )}
              </div>
            </section>
          </>
        ) : null}
      </main>

      <CompareDock
        selectedImeis={compareImeis}
        stationMap={stationMap}
        onRemove={toggleCompareImei}
        onClear={clearCompare}
      />
    </div>
  );
}
