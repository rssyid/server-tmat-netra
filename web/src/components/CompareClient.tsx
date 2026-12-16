"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import {
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type {
  AnalysisResponse,
  ComparePayload,
  CompareStationEntry,
  OverviewPayload,
  PlainAnalysisResult,
  StationSummary,
  TimeRange,
} from "@/lib/types";
import { buildCompareCsv } from "@/lib/csv";
import {
  formatCompactDatetimeId,
  formatDatetimeId,
  formatDecimalId,
  formatPercentId,
  formatTimeId,
} from "@/lib/format-id";
import { parseTimeRangeParam } from "@/lib/url-state";
import { Navbar } from "@/components/Navbar";
import {
  DeliveryStatusBadge,
  GpsStatusBadge,
  TmatZoneBadge,
} from "@/components/StatusBadge";

const RANGE_OPTIONS: { value: TimeRange; label: string }[] = [
  { value: "24h", label: "24 jam" },
  { value: "7d", label: "7 hari" },
  { value: "30d", label: "30 hari" },
];

const SERIES_STYLES = [
  { color: "#0D4A45", dash: undefined, patternLabel: "Garis penuh" },
  { color: "#B42318", dash: "6 3", patternLabel: "Putus sedang" },
  { color: "#165B8C", dash: "2 2", patternLabel: "Titik rapat" },
  { color: "#3F6212", dash: "10 3 2 3", patternLabel: "Strip titik" },
] as const;

const TREND_LABELS = {
  naik: "Naik",
  turun: "Turun",
  stabil: "Stabil",
  belum_ada_data: "Belum ada data",
} as const;

interface MergedComparePoint {
  timestampIso: string;
  timestampMs: number;
  labelWib: string;
  shortTick: string;
  [key: string]: string | number | null;
}

function LineSwatch({ color, dash }: { color: string; dash?: string }) {
  return (
    <svg
      width="28"
      height="10"
      viewBox="0 0 28 10"
      className="shrink-0"
      aria-hidden="true"
    >
      <line
        x1="0"
        y1="5"
        x2="28"
        y2="5"
        stroke={color}
        strokeWidth="3"
        strokeDasharray={dash}
      />
    </svg>
  );
}

function parseImeiParam(raw: string | null): string[] {
  if (!raw) {
    return [];
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(",")) {
    const cleaned = part.trim();
    if (cleaned && !seen.has(cleaned)) {
      seen.add(cleaned);
      result.push(cleaned);
      if (result.length >= 4) {
        break;
      }
    }
  }
  return result;
}

function buildFallbackCompareAnalysis(
  payload: ComparePayload
): PlainAnalysisResult {
  const entries = payload.stations;
  const names = entries.map(
    (e) => `${e.station.meta.pt} ${e.station.meta.block}`
  );
  const validTmat = entries.filter((e) => e.metrics.latestCm !== null);
  const driest = [...validTmat].sort(
    (a, b) => (a.metrics.latestCm ?? 0) - (b.metrics.latestCm ?? 0)
  )[0];
  const wettestRain = [...entries].sort(
    (a, b) => b.metrics.totalRainMm - a.metrics.totalRainMm
  )[0];

  const ringkasanUtama =
    driest && driest.metrics.latestCm !== null
      ? `Perbandingan ${entries.length} perangkat (${names.join(", ")}) menunjukkan TMAT paling dalam berada di ${driest.station.meta.pt} ${driest.station.meta.block} sebesar ${formatDecimalId(driest.metrics.latestCm, 1)} cm.`
      : `Perbandingan mencakup ${entries.length} perangkat (${names.join(", ")}), tetapi belum semua perangkat memiliki pembacaan TMAT aktif pada rentang ini.`;

  const analisisHidrologi = wettestRain
    ? `Akumulasi hujan tertinggi pada periode ini tercatat di ${wettestRain.station.meta.pt} ${wettestRain.station.meta.block} sebesar ${formatDecimalId(wettestRain.metrics.totalRainMm, 1)} mm dalam ${wettestRain.metrics.rainHours} jam hujan.`
    : "Belum ada catatan curah hujan yang signifikan pada perangkat yang dibandingkan.";

  const offlineCount = entries.filter(
    (e) => e.station.status !== "Aktif"
  ).length;
  const catatanPerangkat =
    offlineCount > 0
      ? `${offlineCount} dari ${entries.length} perangkat tidak berstatus aktif mengirim data penuh sehingga perlu verifikasi pengiriman di lapangan.`
      : `Seluruh ${entries.length} perangkat aktif mengirim data dan dapat dibandingkan langsung pada sumbu waktu yang sama.`;

  return {
    ringkasanUtama,
    analisisHidrologi,
    catatanPerangkat,
    langkahLapangan: [
      "Prioritaskan pemeriksaan lapangan pada blok dengan TMAT di bawah -40 cm atau status kirim bermasalah.",
      "Cocokkan lonjakan curah hujan terhadap kenaikan TMAT di tiap blok pembanding.",
    ],
    source: "rule",
    generatedAtIso: payload.generatedAtIso,
  };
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

interface CompareTooltipProps {
  active?: boolean;
  payload?: { payload?: MergedComparePoint }[];
  entries: CompareStationEntry[];
  metricType: "tmat" | "rain" | "soil";
}

function CompareTooltip({
  active,
  payload,
  entries,
  metricType,
}: CompareTooltipProps) {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) {
    return null;
  }
  const row = payload[0].payload;

  return (
    <div className="min-w-[230px] max-w-[300px] rounded-[6px] border border-[#6B7E7A] bg-[#FFFFFF] p-3 text-xs text-[#132422] shadow-[var(--shadow-overlay)]">
      <p className="font-telemetry mb-2 border-b border-[#C9D3CE] pb-1.5 font-bold">
        {row.labelWib}
      </p>
      <div className="space-y-1.5">
        {entries.map((entry, idx) => {
          const style = SERIES_STYLES[idx % SERIES_STYLES.length];
          const val = row[`${metricType}_${idx}`];
          const numVal = typeof val === "number" ? val : null;
          let formatted = "Kosong";
          if (numVal !== null) {
            if (metricType === "tmat") {
              formatted = `${formatDecimalId(numVal, 1)} cm`;
            } else if (metricType === "rain") {
              formatted = `${formatDecimalId(numVal, 1)} mm`;
            } else {
              formatted = formatPercentId(numVal);
            }
          }
          return (
            <div
              key={entry.station.meta.imei}
              className="flex items-center justify-between gap-3"
            >
              <span className="inline-flex items-center gap-1.5 truncate font-semibold">
                <LineSwatch color={style.color} dash={style.dash} />
                <span className="truncate">
                  {entry.station.meta.pt} {entry.station.meta.block}
                </span>
              </span>
              <span className="font-telemetry shrink-0 font-bold">
                {formatted}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function CompareClient() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const imeiParam = searchParams.get("imei");
  const rangeParam = searchParams.get("range");

  const [selectedImeis, setSelectedImeis] = useState<string[]>(() =>
    parseImeiParam(imeiParam)
  );
  const [range, setRange] = useState<TimeRange>(() =>
    parseTimeRangeParam(rangeParam)
  );
  const [allStations, setAllStations] = useState<StationSummary[]>([]);
  const [overviewLoading, setOverviewLoading] = useState<boolean>(true);
  const [overviewError, setOverviewError] = useState<string | null>(null);

  const [comparePayload, setComparePayload] = useState<ComparePayload | null>(
    null
  );
  const [compareLoading, setCompareLoading] = useState<boolean>(false);
  const [compareError, setCompareError] = useState<string | null>(null);

  const [analysis, setAnalysis] = useState<PlainAnalysisResult | null>(null);
  const [analysisLoading, setAnalysisLoading] = useState<boolean>(false);
  const [isRegenerating, setIsRegenerating] = useState<boolean>(false);
  const [regenerateFeedback, setRegenerateFeedback] = useState<{
    kind: "success" | "fallback" | "error";
    message: string;
  } | null>(null);

  const [searchQuery, setSearchQuery] = useState<string>("");
  const [regionFilter, setRegionFilter] = useState<string>("Semua");
  // Auto-collapse picker when 2+ stations are already selected so charts lead
  const [isPickerOpen, setIsPickerOpen] = useState<boolean>(
    () => parseImeiParam(imeiParam).length < 2
  );
  const [selectionNotice, setSelectionNotice] = useState<string | null>(null);

  const [isRefreshing, setIsRefreshing] = useState<boolean>(false);
  const [cooldownSec, setCooldownSec] = useState<number>(0);

  const analysisAbortRef = useRef<AbortController | null>(null);

  // Sync if URL query parameter changes via navigation
  useEffect(() => {
    const parsed = parseImeiParam(imeiParam);
    setSelectedImeis((prev) => {
      if (prev.join(",") === parsed.join(",")) {
        return prev;
      }
      return parsed;
    });
    if (parsed.length < 2) {
      setIsPickerOpen(true);
    }
  }, [imeiParam]);

  useEffect(() => {
    setRange(parseTimeRangeParam(rangeParam));
  }, [rangeParam]);

  useEffect(() => {
    if (cooldownSec <= 0) return;
    const timer = setInterval(() => {
      setCooldownSec((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSec]);

  const syncUrl = useCallback(
    (nextImeis: string[], nextRange: TimeRange) => {
      const params = new URLSearchParams();
      if (nextImeis.length > 0) {
        params.set("imei", nextImeis.join(","));
      }
      if (nextRange !== "7d") {
        params.set("range", nextRange);
      }
      const qs = params.toString();
      router.replace(qs ? `/bandingkan?${qs}` : "/bandingkan", {
        scroll: false,
      });
    },
    [router]
  );

  const updateSelectedImeis = useCallback(
    (nextImeis: string[], collapseIfReady = false) => {
      const unique = Array.from(new Set(nextImeis)).slice(0, 4);
      setSelectedImeis(unique);
      setSelectionNotice(null);
      setRegenerateFeedback(null);
      if (unique.length < 2) {
        setIsPickerOpen(true);
      } else if (collapseIfReady) {
        setIsPickerOpen(false);
      }
      syncUrl(unique, range);
    },
    [syncUrl, range]
  );

  const updateRange = useCallback(
    (nextRange: TimeRange) => {
      setRegenerateFeedback(null);
      setRange(nextRange);
      syncUrl(selectedImeis, nextRange);
    },
    [syncUrl, selectedImeis]
  );

  const loadOverviewStations = useCallback(async () => {
    setOverviewLoading(true);
    setOverviewError(null);
    try {
      const res = await fetch("/api/overview", { cache: "no-store" });
      if (!res.ok) {
        throw new Error(`Gagal memuat daftar perangkat (kode ${res.status}).`);
      }
      const data = (await res.json()) as OverviewPayload;
      setAllStations(data.stations ?? []);
    } catch (err) {
      setOverviewError(
        err instanceof Error
          ? err.message
          : "Gagal memuat daftar perangkat dari Netra360."
      );
    } finally {
      setOverviewLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadOverviewStations();
  }, [loadOverviewStations]);

  const runCompareAnalysis = useCallback(
    async (
      imeis: string[],
      targetRange: TimeRange,
      payloadForFallback: ComparePayload,
      forceRefresh: boolean,
      signal?: AbortSignal
    ) => {
      if (forceRefresh) {
        setIsRegenerating(true);
        setRegenerateFeedback(null);
      } else {
        setAnalysisLoading(true);
      }
      try {
        const res = await fetch("/api/analysis", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            mode: "compare",
            imeis,
            range: targetRange,
            forceRefresh,
          }),
          signal,
        });
        if (!res.ok) {
          setAnalysis(
            (prev) => prev ?? buildFallbackCompareAnalysis(payloadForFallback)
          );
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
        } else {
          setAnalysis(
            (prev) => prev ?? buildFallbackCompareAnalysis(payloadForFallback)
          );
          if (forceRefresh) {
            setRegenerateFeedback({
              kind: "error",
              message:
                "Gagal membuat ulang analisis. Periksa koneksi lalu coba lagi.",
            });
          }
        }
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setAnalysis(
            (prev) => prev ?? buildFallbackCompareAnalysis(payloadForFallback)
          );
          if (forceRefresh) {
            setRegenerateFeedback({
              kind: "error",
              message:
                "Gagal membuat ulang analisis. Periksa koneksi lalu coba lagi.",
            });
          }
        }
      } finally {
        if (forceRefresh) {
          setIsRegenerating(false);
        } else {
          setAnalysisLoading(false);
        }
      }
    },
    []
  );

  const loadCompareData = useCallback(
    async (imeis: string[], targetRange: TimeRange) => {
      if (analysisAbortRef.current) {
        analysisAbortRef.current.abort();
      }
      setRegenerateFeedback(null);
      if (imeis.length < 2) {
        setComparePayload(null);
        setCompareError(null);
        setAnalysis(null);
        return;
      }

      setCompareLoading(true);
      setCompareError(null);

      try {
        const res = await fetch(
          `/api/compare?imeis=${encodeURIComponent(imeis.join(","))}&range=${targetRange}`,
          { cache: "no-store" }
        );
        if (!res.ok) {
          const body = await res.json().catch(() => null);
          throw new Error(
            body?.error || `Gagal memuat data perbandingan (kode ${res.status}).`
          );
        }
        const data = (await res.json()) as ComparePayload;
        setComparePayload(data);
        setAnalysis(buildFallbackCompareAnalysis(data));

        const controller = new AbortController();
        analysisAbortRef.current = controller;
        void runCompareAnalysis(
          imeis,
          targetRange,
          data,
          false,
          controller.signal
        );
      } catch (err) {
        setCompareError(
          err instanceof Error
            ? err.message
            : "Terjadi kesalahan saat memuat perbandingan."
        );
      } finally {
        setCompareLoading(false);
      }
    },
    [runCompareAnalysis]
  );

  useEffect(() => {
    void loadCompareData(selectedImeis, range);
    return () => {
      if (analysisAbortRef.current) {
        analysisAbortRef.current.abort();
      }
    };
  }, [selectedImeis, range, loadCompareData]);

  const handleRefresh = useCallback(async () => {
    if (isRefreshing || cooldownSec > 0) return;
    setIsRefreshing(true);
    try {
      const res = await fetch("/api/refresh", { method: "POST" });
      const data = await res.json().catch(() => null);
      if (res.status === 429) {
        setCooldownSec(Number(data?.cooldownRemainingSec ?? 30));
        return;
      }
      setCooldownSec(Number(data?.cooldownRemainingSec ?? 30));
      await Promise.all([
        loadOverviewStations(),
        loadCompareData(selectedImeis, range),
      ]);
    } finally {
      setIsRefreshing(false);
    }
  }, [
    isRefreshing,
    cooldownSec,
    loadOverviewStations,
    loadCompareData,
    selectedImeis,
    range,
  ]);

  const stationMap = useMemo(() => {
    const map = new Map<string, StationSummary>();
    for (const st of allStations) {
      map.set(st.meta.imei, st);
    }
    return map;
  }, [allStations]);

  const regionOptions = useMemo(() => {
    const set = new Set<string>();
    for (const st of allStations) {
      if (st.meta.region) {
        set.add(st.meta.region);
      }
    }
    return ["Semua", ...Array.from(set).sort()];
  }, [allStations]);

  const filteredStations = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return allStations.filter((st) => {
      if (regionFilter !== "Semua" && st.meta.region !== regionFilter) {
        return false;
      }
      if (!q) {
        return true;
      }
      const haystack = [
        st.meta.pt,
        st.meta.estate,
        st.meta.block,
        st.meta.name,
        st.meta.region,
        st.meta.imei,
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(q);
    });
  }, [allStations, searchQuery, regionFilter]);

  const toggleStation = useCallback(
    (imei: string) => {
      if (selectedImeis.includes(imei)) {
        updateSelectedImeis(selectedImeis.filter((item) => item !== imei));
        return;
      }
      if (selectedImeis.length >= 4) {
        setSelectionNotice(
          "Maksimal 4 perangkat dapat dibandingkan sekaligus. Hapus satu perangkat terlebih dahulu."
        );
        return;
      }
      updateSelectedImeis([...selectedImeis, imei]);
    },
    [selectedImeis, updateSelectedImeis]
  );

  const quickPresets = useMemo(() => {
    if (allStations.length < 2) {
      return [];
    }
    const presets: {
      id: string;
      label: string;
      description: string;
      imeis: string[];
    }[] = [];

    const driest = [...allStations]
      .filter((s) => s.lastValueCm !== null)
      .sort((a, b) => (a.lastValueCm ?? 0) - (b.lastValueCm ?? 0))
      .slice(0, 3)
      .map((s) => s.meta.imei);
    if (driest.length >= 2) {
      presets.push({
        id: "driest",
        label: `Blok terkering (${driest.length} alat)`,
        description: "Bandingkan blok dengan muka air tanah paling dalam.",
        imeis: driest,
      });
    }

    const rainiest = [...allStations]
      .sort((a, b) => b.rain7dMm - a.rain7dMm)
      .slice(0, 3)
      .map((s) => s.meta.imei);
    if (rainiest.length >= 2) {
      presets.push({
        id: "rainiest",
        label: `Curah hujan tertinggi (${rainiest.length} alat)`,
        description: "Bandingkan respons TMAT pada blok berhujan lebat.",
        imeis: rainiest,
      });
    }

    const kalbarActive = allStations.find(
      (s) =>
        s.meta.region.toLowerCase().includes("kalbar") && s.status === "Aktif"
    );
    const riauActive = allStations.find(
      (s) =>
        s.meta.region.toLowerCase().includes("riau") && s.status === "Aktif"
    );
    if (kalbarActive && riauActive) {
      presets.push({
        id: "cross-region",
        label: "Kalbar dan Riau (2 alat aktif)",
        description: `${kalbarActive.meta.pt} ${kalbarActive.meta.block} dan ${riauActive.meta.pt} ${riauActive.meta.block}.`,
        imeis: [kalbarActive.meta.imei, riauActive.meta.imei],
      });
    }

    if (selectedImeis.length === 1) {
      const current = stationMap.get(selectedImeis[0]);
      if (current) {
        const peer = allStations.find(
          (s) =>
            s.meta.imei !== current.meta.imei &&
            (s.meta.pt === current.meta.pt ||
              s.meta.region === current.meta.region)
        );
        if (peer) {
          presets.unshift({
            id: "peer",
            label: `Bandingkan dengan ${peer.meta.pt} ${peer.meta.block}`,
            description: `Pasangkan perangkat terpilih dengan alat pembanding dari ${peer.meta.region}.`,
            imeis: [current.meta.imei, peer.meta.imei],
          });
        }
      }
    }

    return presets;
  }, [allStations, selectedImeis, stationMap]);

  const mergedChartData = useMemo<MergedComparePoint[]>(() => {
    if (!comparePayload || comparePayload.stations.length === 0) {
      return [];
    }

    const bucketMap = new Map<string, MergedComparePoint>();

    comparePayload.stations.forEach((entry, idx) => {
      for (const pt of entry.series) {
        let row = bucketMap.get(pt.timestampIso);
        if (!row) {
          const d = new Date(pt.timestampIso);
          const compact = Number.isNaN(d.getTime())
            ? pt.labelWib
            : formatCompactDatetimeId(d);
          const shortTick =
            range === "24h"
              ? (compact.split(" ").pop() ?? compact)
              : compact;
          row = {
            timestampIso: pt.timestampIso,
            timestampMs: pt.timestampMs,
            labelWib: pt.labelWib,
            shortTick,
          };
          bucketMap.set(pt.timestampIso, row);
        }
        row[`tmat_${idx}`] = pt.valueCm;
        row[`rain_${idx}`] = pt.rainMmHour;
        row[`soil_${idx}`] = pt.soilMoisturePct;
      }
    });

    return Array.from(bucketMap.values()).sort(
      (a, b) => a.timestampMs - b.timestampMs
    );
  }, [comparePayload, range]);

  const tmatDomain = useMemo<[number, number]>(() => {
    if (!comparePayload) {
      return [-60, 10];
    }
    const vals: number[] = [];
    for (const entry of comparePayload.stations) {
      for (const pt of entry.series) {
        if (pt.valueCm !== null && Number.isFinite(pt.valueCm)) {
          vals.push(pt.valueCm);
        }
      }
    }
    if (vals.length === 0) {
      return [-60, 10];
    }
    return [
      Math.floor(Math.min(...vals, -45) - 5),
      Math.ceil(Math.max(...vals, 0) + 5),
    ];
  }, [comparePayload]);

  const rainMax = useMemo<number>(() => {
    if (!comparePayload) {
      return 10;
    }
    const vals: number[] = [];
    for (const entry of comparePayload.stations) {
      for (const pt of entry.series) {
        if (pt.rainMmHour !== null && Number.isFinite(pt.rainMmHour)) {
          vals.push(pt.rainMmHour);
        }
      }
    }
    if (vals.length === 0) {
      return 10;
    }
    return Math.ceil(Math.max(...vals, 5) * 1.15);
  }, [comparePayload]);

  const handleDownloadCsv = useCallback(() => {
    if (!comparePayload) {
      return;
    }
    const csv = buildCompareCsv(comparePayload);
    downloadCsvFile(`perbandingan-tmat-${range}.csv`, csv);
  }, [comparePayload, range]);

  const entries = comparePayload?.stations ?? [];

  return (
    <div className="min-h-screen bg-[#F6F7F4] text-[#132422]">
      <Navbar
        lastCheckedWib={comparePayload?.generatedAtWibLabel}
        onRefresh={handleRefresh}
        isRefreshing={isRefreshing}
        cooldownSec={cooldownSec}
        compareCount={selectedImeis.length}
      />

      <main
        id="main-content"
        className="mx-auto w-full max-w-7xl space-y-4 px-3 py-4 sm:px-6 sm:py-6"
      >
        {/* Page Header & Range Controls */}
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-end">
          <div className="space-y-1.5">
            <Link href="/" className="btn-secondary text-xs sm:text-sm">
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
            <h1 className="text-xl font-bold text-[#132422] sm:text-2xl">
              Bandingkan perangkat TMAT
            </h1>
            <p className="max-w-[68ch] text-xs text-[#435350] sm:text-sm">
              Pilih 2 sampai 4 perangkat untuk membandingkan tren kedalaman air tanah, curah hujan, kelembaban tanah, dan kesehatan sensor dalam satu sumbu waktu.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Pilih rentang waktu perbandingan"
              className="inline-flex flex-wrap gap-1.5"
            >
              {RANGE_OPTIONS.map((opt) => {
                const isSelected = range === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={isSelected}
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

            {comparePayload && (
              <button
                type="button"
                onClick={handleDownloadCsv}
                className="btn-secondary text-xs sm:text-sm"
              >
                Unduh CSV gabungan
              </button>
            )}
          </div>
        </div>

        {/* Compact Selected Chips & Auto-Collapsed Picker */}
        <section
          aria-label="Pemilih perangkat untuk dibandingkan"
          className="survey-panel space-y-3 p-3.5 sm:p-4"
        >
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-bold text-[#132422]">
                Perangkat terpilih ({selectedImeis.length} dari 4)
              </h2>
              <p className="text-xs text-[#435350]">
                Setiap perangkat memakai warna dan pola garis berbeda agar tetap terbaca jelas.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {selectedImeis.length > 0 && (
                <button
                  type="button"
                  onClick={() => updateSelectedImeis([])}
                  className="btn-secondary text-xs text-[#912018] hover:border-[#B42318] hover:bg-[#FEF2F2]"
                >
                  Kosongkan pilihan
                </button>
              )}
              <button
                type="button"
                aria-expanded={isPickerOpen}
                onClick={() => setIsPickerOpen((prev) => !prev)}
                className="btn-secondary text-xs sm:text-sm"
              >
                {isPickerOpen ? "Tutup daftar alat" : "Ubah pilihan alat"}
              </button>
            </div>
          </div>

          {selectionNotice && (
            <div
              role="status"
              className="rounded-[4px] border border-[#E7C27B] bg-[#FEF3C7] px-3 py-2 text-xs font-semibold text-[#92400E] sm:text-sm"
            >
              {selectionNotice}
            </div>
          )}

          {selectedImeis.length > 0 && (
            <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
              {selectedImeis.map((imei, idx) => {
                const style = SERIES_STYLES[idx % SERIES_STYLES.length];
                const st =
                  stationMap.get(imei) ??
                  entries.find((e) => e.station.meta.imei === imei)?.station;
                const displayName = st
                  ? `${st.meta.pt} · ${st.meta.estate} · ${st.meta.block}`
                  : `IMEI ${imei}`;

                return (
                  <div
                    key={imei}
                    className="flex items-center justify-between gap-2 rounded-[4px] border border-[#C9D3CE] bg-[#F6F7F4] px-3 py-2"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="flex items-center gap-2">
                        <LineSwatch color={style.color} dash={style.dash} />
                        <span className="text-[11px] font-medium text-[#435350]">
                          {style.patternLabel}
                        </span>
                      </div>
                      <p className="truncate text-sm font-bold text-[#132422]">
                        {displayName}
                      </p>
                      <p className="font-telemetry text-xs text-[#435350]">
                        {imei}
                        {st && st.lastValueCm !== null
                          ? ` · ${formatDecimalId(st.lastValueCm, 1)} cm`
                          : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleStation(imei)}
                      aria-label={`Hapus ${displayName} dari perbandingan`}
                      className="inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[4px] border border-[#6B7E7A] bg-[#FFFFFF] px-2 text-xs font-semibold text-[#132422] transition-colors hover:border-[#B42318] hover:bg-[#FEF2F2] hover:text-[#912018]"
                    >
                      Hapus
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {isPickerOpen && (
            <div className="space-y-3 rounded-[4px] border border-[#C9D3CE] bg-[#EDF1EE] p-3 sm:p-4">
              <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                <div className="md:col-span-2">
                  <label
                    htmlFor="compare-station-search"
                    className="mb-1 block text-xs font-semibold text-[#132422]"
                  >
                    Cari perangkat (PT, estate, blok, wilayah, atau IMEI)
                  </label>
                  <input
                    id="compare-station-search"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Ketik nama blok, PT, atau nomor IMEI..."
                    className="survey-input w-full"
                  />
                </div>
                <div>
                  <label
                    htmlFor="compare-region-filter"
                    className="mb-1 block text-xs font-semibold text-[#132422]"
                  >
                    Filter wilayah
                  </label>
                  <select
                    id="compare-region-filter"
                    value={regionFilter}
                    onChange={(e) => setRegionFilter(e.target.value)}
                    className="survey-input w-full"
                  >
                    {regionOptions.map((reg) => (
                      <option key={reg} value={reg}>
                        {reg}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {overviewLoading ? (
                <p className="py-3 text-sm font-medium text-[#435350]">
                  Memuat daftar 57 stasiun dari Netra360...
                </p>
              ) : overviewError ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-[4px] border border-[#F5B8B4] bg-[#FEF2F2] p-3 text-sm font-semibold text-[#912018]">
                  <span>{overviewError}</span>
                  <button
                    type="button"
                    onClick={() => void loadOverviewStations()}
                    className="btn-secondary text-xs"
                  >
                    Muat ulang daftar
                  </button>
                </div>
              ) : filteredStations.length === 0 ? (
                <p className="py-3 text-sm font-medium text-[#435350]">
                  Tidak ada perangkat yang cocok dengan pencarian Anda.
                </p>
              ) : (
                <div className="max-h-[260px] divide-y divide-[#C9D3CE] overflow-y-auto rounded-[4px] border border-[#C9D3CE] bg-[#FFFFFF]">
                  {filteredStations.map((st) => {
                    const isSelected = selectedImeis.includes(st.meta.imei);
                    const isDisabled =
                      !isSelected && selectedImeis.length >= 4;
                    return (
                      <button
                        key={st.meta.imei}
                        type="button"
                        disabled={isDisabled}
                        onClick={() => toggleStation(st.meta.imei)}
                        className={`flex min-h-[48px] w-full flex-col justify-between gap-2 px-3 py-2 text-left transition-colors sm:flex-row sm:items-center ${
                          isSelected
                            ? "bg-[#E6F2F0]"
                            : "bg-[#FFFFFF] hover:bg-[#F6F7F4]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="truncate text-sm font-bold text-[#132422]">
                            {st.meta.pt} · {st.meta.estate} · {st.meta.block}
                          </div>
                          <div className="font-telemetry flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-[#435350]">
                            <span>{st.meta.region}</span>
                            <span>{st.meta.imei}</span>
                            <span>
                              TMAT:{" "}
                              {st.lastValueCm !== null
                                ? `${formatDecimalId(st.lastValueCm, 1)} cm`
                                : "Kosong"}
                            </span>
                            <span>{st.status}</span>
                          </div>
                        </div>
                        <span
                          className={`inline-flex shrink-0 items-center justify-center rounded-[4px] border px-3 py-1 text-xs font-semibold ${
                            isSelected
                              ? "border-[#0D4A45] bg-[#0D4A45] text-[#FFFFFF]"
                              : "border-[#6B7E7A] bg-[#FFFFFF] text-[#132422]"
                          }`}
                        >
                          {isSelected ? "Terpilih (klik batal)" : "+ Tambah"}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </section>

        {/* Empty State when < 2 stations selected */}
        {selectedImeis.length < 2 && (
          <section
            aria-label="Pilih minimal dua perangkat"
            className="survey-panel space-y-4 p-5"
          >
            <h2 className="text-lg font-bold text-[#132422]">
              {selectedImeis.length === 1
                ? "Pilih minimal 1 perangkat lagi untuk memulai perbandingan"
                : "Pilih minimal 2 perangkat untuk dibandingkan"}
            </h2>
            <p className="max-w-[68ch] text-sm text-[#435350]">
              Gunakan daftar pemilih di atas atau klik salah satu kombinasi cepat berikut berdasarkan data terbaru dari 57 stasiun.
            </p>

            {quickPresets.length > 0 && (
              <div className="grid grid-cols-1 gap-3 pt-1 md:grid-cols-3">
                {quickPresets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => updateSelectedImeis(preset.imeis, true)}
                    className="flex min-h-[88px] flex-col justify-between gap-2 rounded-[6px] border border-[#6B7E7A] bg-[#F6F7F4] p-4 text-left transition-colors hover:border-[#0D4A45] hover:bg-[#E6F2F0]"
                  >
                    <span className="text-sm font-bold text-[#132422]">
                      {preset.label}
                    </span>
                    <span className="text-xs text-[#435350]">
                      {preset.description}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Loading Compare Data */}
        {selectedImeis.length >= 2 && compareLoading && !comparePayload && (
          <div
            aria-busy="true"
            className="survey-panel p-8 text-center text-sm font-semibold text-[#435350]"
          >
            Mengambil data deret waktu untuk {selectedImeis.length} perangkat...
          </div>
        )}

        {/* Error Compare Data */}
        {selectedImeis.length >= 2 && compareError && (
          <section
            role="alert"
            className="space-y-3 rounded-[6px] border border-[#F5B8B4] bg-[#FEF2F2] p-5 text-[#912018]"
          >
            <h2 className="text-lg font-bold text-[#912018]">
              Gagal memuat data perbandingan
            </h2>
            <p className="text-sm font-medium">{compareError}</p>
            <button
              type="button"
              onClick={() => void loadCompareData(selectedImeis, range)}
              className="btn-danger"
            >
              Coba lagi
            </button>
          </section>
        )}

        {/* Compare Results: Charts FIRST, Matrix SECOND, Analysis THIRD */}
        {selectedImeis.length >= 2 && comparePayload && entries.length >= 2 && (
          <div className="space-y-4">
            {/* 1. 3 Synchronized Overlay Charts */}
            <section
              aria-label="Grafik perbandingan 3 sensor"
              className="survey-panel space-y-5 p-4 sm:p-5"
            >
              <div className="flex flex-col gap-3 border-b border-[#C9D3CE] pb-3">
                <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                  <h2 className="text-lg font-bold text-[#132422]">
                    Grafik perbandingan tersinkronisasi
                  </h2>
                  {compareLoading && (
                    <span className="self-start rounded-[4px] border border-[#E7C27B] bg-[#FEF3C7] px-2.5 py-1 text-xs font-semibold text-[#92400E]">
                      Memperbarui grafik...
                    </span>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {entries.map((entry, idx) => {
                    const style = SERIES_STYLES[idx % SERIES_STYLES.length];
                    return (
                      <div
                        key={entry.station.meta.imei}
                        className="inline-flex items-center gap-2 rounded-[4px] border border-[#C9D3CE] bg-[#F6F7F4] px-3 py-1 text-xs font-semibold text-[#132422]"
                      >
                        <LineSwatch color={style.color} dash={style.dash} />
                        <span>
                          {entry.station.meta.pt} · {entry.station.meta.block}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {mergedChartData.length === 0 ? (
                <div className="rounded-[4px] border border-[#C9D3CE] bg-[#F6F7F4] p-5 text-sm font-medium text-[#132422]">
                  Belum ada data sensor pada rentang waktu yang dipilih untuk perangkat ini.
                </div>
              ) : (
                <>
                  {/* Chart 1: TMAT Overlay */}
                  <div className="space-y-2">
                    <h3 className="text-sm font-bold text-[#132422] sm:text-base">
                      Kedalaman air tanah (cm)
                    </h3>
                    <div className="h-[240px] w-full min-w-0 sm:h-[260px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={mergedChartData}
                          syncId="compare-sync"
                          margin={{ top: 12, right: 12, left: -6, bottom: 4 }}
                        >
                          <CartesianGrid stroke="#DDE3E0" strokeDasharray="3 3" />
                          <XAxis
                            dataKey="timestampIso"
                            tickFormatter={(_v, idx) =>
                              mergedChartData[idx]?.shortTick ?? ""
                            }
                            minTickGap={36}
                            tick={{
                              fontSize: 11,
                              fill: "#435350",
                              fontFamily: "var(--font-azeret-mono)",
                            }}
                            stroke="#6B7E7A"
                          />
                          <YAxis
                            domain={tmatDomain}
                            tickFormatter={(v) => formatDecimalId(Number(v), 0)}
                            tick={{
                              fontSize: 11,
                              fill: "#435350",
                              fontFamily: "var(--font-azeret-mono)",
                            }}
                            stroke="#6B7E7A"
                            width={48}
                          />
                          <Tooltip
                            content={
                              <CompareTooltip
                                entries={entries}
                                metricType="tmat"
                              />
                            }
                          />
                          <ReferenceLine
                            y={-10}
                            stroke="#165B8C"
                            strokeWidth={1.75}
                            strokeDasharray="6 3"
                            label={{
                              value: "Batas dangkal -10 cm",
                              position: "insideTopRight",
                              fill: "#165B8C",
                              fontSize: 11,
                              fontWeight: 700,
                            }}
                          />
                          <ReferenceLine
                            y={-40}
                            stroke="#B42318"
                            strokeWidth={1.75}
                            strokeDasharray="6 3"
                            label={{
                              value: "Batas kering -40 cm",
                              position: "insideBottomRight",
                              fill: "#B42318",
                              fontSize: 11,
                              fontWeight: 700,
                            }}
                          />
                          {entries.map((entry, idx) => {
                            const style =
                              SERIES_STYLES[idx % SERIES_STYLES.length];
                            return (
                              <Line
                                key={entry.station.meta.imei}
                                type="monotone"
                                dataKey={`tmat_${idx}`}
                                name={`${entry.station.meta.pt} ${entry.station.meta.block}`}
                                stroke={style.color}
                                strokeWidth={2.25}
                                strokeDasharray={style.dash}
                                dot={false}
                                connectNulls={false}
                                isAnimationActive={false}
                                activeDot={{
                                  r: 5,
                                  fill: style.color,
                                  stroke: "#FFFFFF",
                                  strokeWidth: 2,
                                }}
                              />
                            );
                          })}
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* Chart 2: Rainfall Overlay */}
                  <div className="space-y-2 border-t border-[#C9D3CE] pt-4">
                    <h3 className="text-sm font-bold text-[#132422] sm:text-base">
                      Curah hujan per jam (mm)
                    </h3>
                    <div className="h-[185px] w-full min-w-0 sm:h-[200px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={mergedChartData}
                          syncId="compare-sync"
                          margin={{ top: 8, right: 12, left: -6, bottom: 4 }}
                        >
                          <CartesianGrid stroke="#DDE3E0" strokeDasharray="3 3" />
                          <XAxis
                            dataKey="timestampIso"
                            tickFormatter={(_v, idx) =>
                              mergedChartData[idx]?.shortTick ?? ""
                            }
                            minTickGap={36}
                            tick={{
                              fontSize: 11,
                              fill: "#435350",
                              fontFamily: "var(--font-azeret-mono)",
                            }}
                            stroke="#6B7E7A"
                          />
                          <YAxis
                            domain={[0, rainMax]}
                            tickFormatter={(v) => formatDecimalId(Number(v), 0)}
                            tick={{
                              fontSize: 11,
                              fill: "#435350",
                              fontFamily: "var(--font-azeret-mono)",
                            }}
                            stroke="#6B7E7A"
                            width={48}
                          />
                          <Tooltip
                            content={
                              <CompareTooltip
                                entries={entries}
                                metricType="rain"
                              />
                            }
                          />
                          {entries.map((entry, idx) => {
                            const style =
                              SERIES_STYLES[idx % SERIES_STYLES.length];
                            return (
                              <Line
                                key={entry.station.meta.imei}
                                type="monotone"
                                dataKey={`rain_${idx}`}
                                name={`${entry.station.meta.pt} ${entry.station.meta.block}`}
                                stroke={style.color}
                                strokeWidth={2.25}
                                strokeDasharray={style.dash}
                                dot={false}
                                connectNulls={false}
                                isAnimationActive={false}
                                activeDot={{
                                  r: 5,
                                  fill: style.color,
                                  stroke: "#FFFFFF",
                                  strokeWidth: 2,
                                }}
                              />
                            );
                          })}
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>

                  {/* Chart 3: Soil Moisture Overlay */}
                  <div className="space-y-2 border-t border-[#C9D3CE] pt-4">
                    <h3 className="text-sm font-bold text-[#132422] sm:text-base">
                      Kelembaban tanah (%)
                    </h3>
                    <div className="h-[185px] w-full min-w-0 sm:h-[200px]">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={mergedChartData}
                          syncId="compare-sync"
                          margin={{ top: 8, right: 12, left: -6, bottom: 4 }}
                        >
                          <CartesianGrid stroke="#DDE3E0" strokeDasharray="3 3" />
                          <XAxis
                            dataKey="timestampIso"
                            tickFormatter={(_v, idx) =>
                              mergedChartData[idx]?.shortTick ?? ""
                            }
                            minTickGap={36}
                            tick={{
                              fontSize: 11,
                              fill: "#435350",
                              fontFamily: "var(--font-azeret-mono)",
                            }}
                            stroke="#6B7E7A"
                          />
                          <YAxis
                            domain={[0, 100]}
                            tickFormatter={(v) => `${v}%`}
                            tick={{
                              fontSize: 11,
                              fill: "#435350",
                              fontFamily: "var(--font-azeret-mono)",
                            }}
                            stroke="#6B7E7A"
                            width={48}
                          />
                          <Tooltip
                            content={
                              <CompareTooltip
                                entries={entries}
                                metricType="soil"
                              />
                            }
                          />
                          {entries.map((entry, idx) => {
                            const style =
                              SERIES_STYLES[idx % SERIES_STYLES.length];
                            return (
                              <Line
                                key={entry.station.meta.imei}
                                type="monotone"
                                dataKey={`soil_${idx}`}
                                name={`${entry.station.meta.pt} ${entry.station.meta.block}`}
                                stroke={style.color}
                                strokeWidth={2.25}
                                strokeDasharray={style.dash}
                                dot={false}
                                connectNulls={false}
                                isAnimationActive={false}
                                activeDot={{
                                  r: 5,
                                  fill: style.color,
                                  stroke: "#FFFFFF",
                                  strokeWidth: 2,
                                }}
                              />
                            );
                          })}
                        </LineChart>
                      </ResponsiveContainer>
                    </div>
                  </div>
                </>
              )}
            </section>

            {/* 2. Side-by-side Comparison Matrix */}
            <section
              aria-label="Tabel matriks perbandingan perangkat"
              className="survey-panel overflow-hidden"
            >
              <div className="border-b border-[#C9D3CE] bg-[#EDF1EE] p-4 sm:p-5">
                <h2 className="text-lg font-bold text-[#132422]">
                  Matriks perbandingan metrik perangkat
                </h2>
              </div>

              {/* Desktop Matrix Table */}
              <div className="hidden overflow-x-auto md:block">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#C9D3CE] bg-[#FFFFFF]">
                      <th className="w-[210px] px-4 py-3 font-bold text-[#132422]">
                        Parameter
                      </th>
                      {entries.map((entry, idx) => {
                        const style = SERIES_STYLES[idx % SERIES_STYLES.length];
                        return (
                          <th
                            key={entry.station.meta.imei}
                            className="px-4 py-3 font-bold text-[#132422]"
                          >
                            <div className="mb-1 flex items-center gap-2">
                              <LineSwatch
                                color={style.color}
                                dash={style.dash}
                              />
                              <span>
                                {entry.station.meta.pt} ·{" "}
                                {entry.station.meta.block}
                              </span>
                            </div>
                            <span className="font-telemetry text-xs font-normal text-[#435350]">
                              {entry.station.meta.estate} ·{" "}
                              {entry.station.meta.region}
                            </span>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#C9D3CE]">
                    <tr>
                      <td className="px-4 py-3 font-semibold text-[#132422]">
                        Status kirim
                      </td>
                      {entries.map((e) => (
                        <td key={e.station.meta.imei} className="px-4 py-3">
                          <DeliveryStatusBadge status={e.station.status} />
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-semibold text-[#132422]">
                        Zona PP 57/2016
                      </td>
                      {entries.map((e) => (
                        <td key={e.station.meta.imei} className="px-4 py-3">
                          <TmatZoneBadge zone={e.metrics.zone} />
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-semibold text-[#132422]">
                        TMAT terkini
                      </td>
                      {entries.map((e) => (
                        <td
                          key={e.station.meta.imei}
                          className="font-telemetry px-4 py-3 font-bold text-[#132422]"
                        >
                          {e.metrics.latestCm !== null
                            ? `${formatDecimalId(e.metrics.latestCm, 1)} cm`
                            : "Kosong"}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-semibold text-[#132422]">
                        Tren TMAT periode
                      </td>
                      {entries.map((e) => (
                        <td
                          key={e.station.meta.imei}
                          className="font-telemetry px-4 py-3 text-[#132422]"
                        >
                          {e.metrics.trendPerDayCm !== null
                            ? `${e.metrics.trendPerDayCm > 0 ? "+" : ""}${formatDecimalId(e.metrics.trendPerDayCm, 1)} cm/hari (${TREND_LABELS[e.metrics.trendDirection]})`
                            : "Belum ada data"}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-semibold text-[#132422]">
                        Rentang TMAT (min sampai maks)
                      </td>
                      {entries.map((e) => (
                        <td
                          key={e.station.meta.imei}
                          className="font-telemetry px-4 py-3 text-[#132422]"
                        >
                          {e.metrics.minCm !== null && e.metrics.maxCm !== null
                            ? `${formatDecimalId(e.metrics.minCm, 1)} sampai ${formatDecimalId(e.metrics.maxCm, 1)} cm`
                            : "Belum ada data"}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-semibold text-[#132422]">
                        Total hujan periode
                      </td>
                      {entries.map((e) => (
                        <td
                          key={e.station.meta.imei}
                          className="font-telemetry px-4 py-3 font-bold text-[#165B8C]"
                        >
                          {formatDecimalId(e.metrics.totalRainMm, 1)} mm (
                          {e.metrics.rainHours} jam)
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-semibold text-[#132422]">
                        Kelembaban tanah terkini
                      </td>
                      {entries.map((e) => (
                        <td
                          key={e.station.meta.imei}
                          className="font-telemetry px-4 py-3 font-bold text-[#166534]"
                        >
                          {e.metrics.latestSoilMoisturePct !== null
                            ? formatPercentId(e.metrics.latestSoilMoisturePct)
                            : "Kosong"}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-semibold text-[#132422]">
                        Ketersediaan 7 hari
                      </td>
                      {entries.map((e) => (
                        <td
                          key={e.station.meta.imei}
                          className="font-telemetry px-4 py-3 text-[#132422]"
                        >
                          {formatPercentId(e.station.availabilityPct7d)} (
                          {e.station.receivedHours7d}/{e.station.expectedHours7d}{" "}
                          jam)
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-semibold text-[#132422]">
                        Status GPS
                      </td>
                      {entries.map((e) => (
                        <td key={e.station.meta.imei} className="px-4 py-3">
                          <GpsStatusBadge gps={e.station.gps} />
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-semibold text-[#132422]">
                        Anomali periode
                      </td>
                      {entries.map((e) => (
                        <td
                          key={e.station.meta.imei}
                          className="font-telemetry px-4 py-3 font-bold"
                        >
                          {e.metrics.anomalyCount > 0 ? (
                            <span className="text-[#912018]">
                              {e.metrics.anomalyCount} anomali
                            </span>
                          ) : (
                            <span className="text-[#166534]">Tidak ada</span>
                          )}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="px-4 py-3 font-semibold text-[#132422]">
                        Detail perangkat
                      </td>
                      {entries.map((e) => (
                        <td key={e.station.meta.imei} className="px-4 py-3">
                          <Link
                            href={`/perangkat/${encodeURIComponent(e.station.meta.imei)}`}
                            className="btn-secondary text-xs"
                          >
                            Lihat detail
                          </Link>
                        </td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>

              {/* Mobile Stacked Comparison Cards */}
              <div className="divide-y divide-[#C9D3CE] md:hidden">
                {entries.map((e, idx) => {
                  const style = SERIES_STYLES[idx % SERIES_STYLES.length];
                  return (
                    <article
                      key={e.station.meta.imei}
                      className="space-y-3 bg-[#FFFFFF] p-4"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <LineSwatch color={style.color} dash={style.dash} />
                          <h3 className="text-base font-bold text-[#132422]">
                            {e.station.meta.pt} · {e.station.meta.estate} ·{" "}
                            {e.station.meta.block}
                          </h3>
                        </div>
                        <p className="font-telemetry text-xs text-[#435350]">
                          {e.station.meta.region} · {e.station.meta.imei}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-1.5">
                        <DeliveryStatusBadge status={e.station.status} />
                        <TmatZoneBadge zone={e.metrics.zone} />
                        <GpsStatusBadge gps={e.station.gps} />
                      </div>

                      <dl className="grid grid-cols-2 gap-3 pt-1 text-xs">
                        <div>
                          <dt className="font-semibold text-[#435350]">
                            TMAT terkini
                          </dt>
                          <dd className="font-telemetry text-sm font-bold text-[#132422]">
                            {e.metrics.latestCm !== null
                              ? `${formatDecimalId(e.metrics.latestCm, 1)} cm`
                              : "Kosong"}
                          </dd>
                        </div>
                        <div>
                          <dt className="font-semibold text-[#435350]">
                            Tren periode
                          </dt>
                          <dd className="font-telemetry text-sm font-bold text-[#132422]">
                            {e.metrics.trendPerDayCm !== null
                              ? `${e.metrics.trendPerDayCm > 0 ? "+" : ""}${formatDecimalId(e.metrics.trendPerDayCm, 1)} cm/hari`
                              : "Kosong"}
                          </dd>
                        </div>
                        <div>
                          <dt className="font-semibold text-[#435350]">
                            Hujan periode
                          </dt>
                          <dd className="font-telemetry text-sm font-bold text-[#165B8C]">
                            {formatDecimalId(e.metrics.totalRainMm, 1)} mm
                          </dd>
                        </div>
                        <div>
                          <dt className="font-semibold text-[#435350]">
                            Kelembaban
                          </dt>
                          <dd className="font-telemetry text-sm font-bold text-[#166534]">
                            {e.metrics.latestSoilMoisturePct !== null
                              ? formatPercentId(e.metrics.latestSoilMoisturePct)
                              : "Kosong"}
                          </dd>
                        </div>
                        <div>
                          <dt className="font-semibold text-[#435350]">
                            Ketersediaan 7 hari
                          </dt>
                          <dd className="font-telemetry text-sm font-bold text-[#132422]">
                            {formatPercentId(e.station.availabilityPct7d)}
                          </dd>
                        </div>
                        <div>
                          <dt className="font-semibold text-[#435350]">
                            Anomali
                          </dt>
                          <dd className="font-telemetry text-sm font-bold text-[#132422]">
                            {e.metrics.anomalyCount > 0
                              ? `${e.metrics.anomalyCount} anomali`
                              : "Tidak ada"}
                          </dd>
                        </div>
                      </dl>

                      <Link
                        href={`/perangkat/${encodeURIComponent(e.station.meta.imei)}`}
                        className="btn-secondary w-full text-xs"
                      >
                        Lihat detail perangkat
                      </Link>
                    </article>
                  );
                })}
              </div>
            </section>

            {/* 3. Compare Narrative Analysis Card */}
            {analysis && (
              <section
                aria-label="Analisis perbandingan perangkat"
                className="survey-panel overflow-hidden"
              >
                <div className="flex flex-col justify-between gap-3 border-b border-[#C9D3CE] bg-[#EDF1EE] p-4 sm:flex-row sm:items-center sm:p-5">
                  <div className="space-y-1.5">
                    <h2 className="text-lg font-bold text-[#132422]">
                      Analisis perbandingan kondisi antarblok
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`inline-flex items-center rounded-[4px] border px-2 py-0.5 font-semibold ${
                          analysis.source === "gemini"
                            ? "border-[#9EC5DF] bg-[#EBF4FA] text-[#165B8C]"
                            : "border-[#E7C27B] bg-[#FEF3C7] text-[#92400E]"
                        }`}
                      >
                        {analysis.source === "gemini"
                          ? `Dibuat oleh AI · ${analysis.model || "gemini-flash-lite-latest"}`
                          : "Dibuat oleh aturan otomatis"}
                      </span>
                      {analysisLoading && (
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
                    disabled={isRegenerating}
                    onClick={() =>
                      void runCompareAnalysis(
                        selectedImeis,
                        range,
                        comparePayload,
                        true
                      )
                    }
                    className="btn-secondary shrink-0 text-xs sm:text-sm"
                  >
                    {isRegenerating
                      ? "Membuat ulang analisis..."
                      : "Buat ulang analisis"}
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

                  <div className="rounded-[4px] border border-[#C9D3CE] bg-[#F6F7F4] p-4">
                    <p className="max-w-[75ch] text-base font-semibold leading-relaxed text-[#132422]">
                      {analysis.ringkasanUtama}
                    </p>
                  </div>
                  <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                    <div className="space-y-1.5 rounded-[4px] border border-[#C9D3CE] p-4">
                      <h3 className="text-sm font-bold text-[#132422]">
                        Perbandingan hidrologi
                      </h3>
                      <p className="text-sm leading-relaxed text-[#132422]">
                        {analysis.analisisHidrologi}
                      </p>
                    </div>
                    <div className="space-y-1.5 rounded-[4px] border border-[#C9D3CE] p-4">
                      <h3 className="text-sm font-bold text-[#132422]">
                        Catatan kesehatan perangkat
                      </h3>
                      <p className="text-sm leading-relaxed text-[#132422]">
                        {analysis.catatanPerangkat}
                      </p>
                    </div>
                  </div>
                  {analysis.langkahLapangan.length > 0 && (
                    <div className="rounded-[4px] border border-[#C9D3CE] p-4">
                      <h3 className="mb-2 text-sm font-bold text-[#132422]">
                        Prioritas tindak lanjut lapangan
                      </h3>
                      <ul className="space-y-1.5 text-sm text-[#132422]">
                        {analysis.langkahLapangan.map((step, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="font-telemetry inline-flex h-[22px] min-w-[22px] shrink-0 items-center justify-center rounded-[4px] border border-[#0D4A45] bg-[#E6F2F0] text-xs font-bold text-[#0D4A45]">
                              {i + 1}
                            </span>
                            <span>{step}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              </section>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
