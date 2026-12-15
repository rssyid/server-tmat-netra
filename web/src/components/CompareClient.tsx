"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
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
  { color: "#111111", dash: undefined, patternLabel: "Garis penuh" },
  { color: "#B91C1C", dash: "6 3", patternLabel: "Putus sedang" },
  { color: "#1D4ED8", dash: "2 2", patternLabel: "Titik rapat" },
  { color: "#14532D", dash: "10 3 2 3", patternLabel: "Strip titik" },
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
    <div className="border-2 border-[#111111] bg-[#FFFFFF] p-3 shadow-[4px_4px_0px_#111111] text-xs text-[#111111] min-w-[230px] max-w-[300px]">
      <p className="font-telemetry font-bold border-b-2 border-[#111111] pb-1.5 mb-2">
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
              <span className="inline-flex items-center gap-1.5 font-semibold truncate">
                <LineSwatch color={style.color} dash={style.dash} />
                <span className="truncate">
                  {entry.station.meta.pt} {entry.station.meta.block}
                </span>
              </span>
              <span className="font-telemetry font-bold shrink-0">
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

  const [selectedImeis, setSelectedImeis] = useState<string[]>(() =>
    parseImeiParam(imeiParam)
  );
  const [range, setRange] = useState<TimeRange>("7d");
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
  const [isPickerOpen, setIsPickerOpen] = useState<boolean>(true);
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
  }, [imeiParam]);

  useEffect(() => {
    if (cooldownSec <= 0) {
      return;
    }
    const timer = setInterval(() => {
      setCooldownSec((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownSec]);

  const updateSelectedImeis = useCallback(
    (nextImeis: string[]) => {
      const unique = Array.from(new Set(nextImeis)).slice(0, 4);
      setSelectedImeis(unique);
      setSelectionNotice(null);
      setRegenerateFeedback(null);
      const nextUrl =
        unique.length > 0
          ? `/bandingkan?imei=${encodeURIComponent(unique.join(","))}`
          : "/bandingkan";
      router.replace(nextUrl, { scroll: false });
    },
    [router]
  );

  // Load 57 stations list for picker & presets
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
          setAnalysis((prev) => prev ?? buildFallbackCompareAnalysis(payloadForFallback));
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
          setAnalysis((prev) => prev ?? buildFallbackCompareAnalysis(payloadForFallback));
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
          setAnalysis((prev) => prev ?? buildFallbackCompareAnalysis(payloadForFallback));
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

  // Fetch comparison series when >= 2 stations selected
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
    if (isRefreshing || cooldownSec > 0) {
      return;
    }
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

  // Quick 1-click preset combinations
  const quickPresets = useMemo(() => {
    if (allStations.length < 2) {
      return [];
    }
    const presets: { id: string; label: string; description: string; imeis: string[] }[] = [];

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
      (s) => s.meta.region.toLowerCase().includes("kalbar") && s.status === "Aktif"
    );
    const riauActive = allStations.find(
      (s) => s.meta.region.toLowerCase().includes("riau") && s.status === "Aktif"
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
            (s.meta.pt === current.meta.pt || s.meta.region === current.meta.region)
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

  // Merge time-series across selected stations for synchronized Recharts overlay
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
    <div className="min-h-screen bg-[#F5F2EB] text-[#111111]">
      <Navbar
        lastCheckedWib={comparePayload?.generatedAtWibLabel}
        onRefresh={handleRefresh}
        isRefreshing={isRefreshing}
        cooldownSec={cooldownSec}
      />

      <main
        id="main-content"
        className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 space-y-6"
      >
        {/* Page Header & Range Controls */}
        <div className="flex flex-col lg:flex-row lg:items-end lg:justify-between gap-4">
          <div className="space-y-2">
            <Link
              href="/"
              className="brutal-btn bg-[#FFFFFF] text-[#111111] hover:bg-[#FACC15] no-underline mb-2"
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
            <h1 className="text-2xl sm:text-3xl font-extrabold text-[#111111]">
              Bandingkan perangkat TMAT
            </h1>
            <p className="text-sm text-[#3F3F46] max-w-[68ch]">
              Pilih 2 sampai 4 perangkat untuk membandingkan tren kedalaman air tanah, curah hujan, kelembaban tanah, dan kesehatan sensor dalam satu layar.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div
              role="group"
              aria-label="Pilih rentang waktu perbandingan"
              className="inline-flex flex-wrap gap-2"
            >
              {RANGE_OPTIONS.map((opt) => {
                const isSelected = range === opt.value;
                return (
                  <button
                    key={opt.value}
                    type="button"
                    aria-pressed={isSelected}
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

            {comparePayload && (
              <button
                type="button"
                onClick={handleDownloadCsv}
                className="brutal-btn bg-[#FACC15] text-[#111111]"
              >
                Unduh CSV gabungan
              </button>
            )}
          </div>
        </div>

        {/* Station Picker Section */}
        <section
          aria-label="Pemilih perangkat untuk dibandingkan"
          className="brutal-box bg-[#FFFFFF] p-4 sm:p-5 space-y-4"
        >
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div>
              <h2 className="text-lg font-extrabold text-[#111111]">
                Perangkat terpilih ({selectedImeis.length} dari 4)
              </h2>
              <p className="text-xs sm:text-sm text-[#3F3F46]">
                Setiap perangkat memiliki warna dan pola garis berbeda agar mudah dibedakan.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {selectedImeis.length > 0 && (
                <button
                  type="button"
                  onClick={() => updateSelectedImeis([])}
                  className="brutal-btn bg-[#FFFFFF] text-[#B91C1C] hover:bg-[#FEE2E2]"
                >
                  Kosongkan pilihan
                </button>
              )}
              <button
                type="button"
                aria-expanded={isPickerOpen}
                onClick={() => setIsPickerOpen((prev) => !prev)}
                className="brutal-btn bg-[#F5F2EB] text-[#111111] hover:bg-[#FACC15]"
              >
                {isPickerOpen ? "Tutup daftar alat" : "Pilih perangkat"}
              </button>
            </div>
          </div>

          {selectionNotice && (
            <div
              role="status"
              className="border-2 border-[#111111] bg-[#FEF3C7] text-[#92400E] px-3 py-2 text-xs sm:text-sm font-bold"
            >
              {selectionNotice}
            </div>
          )}

          {/* Selected Chips */}
          {selectedImeis.length > 0 && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              {selectedImeis.map((imei, idx) => {
                const style = SERIES_STYLES[idx % SERIES_STYLES.length];
                const st =
                  stationMap.get(imei) ??
                  entries.find((e) => e.station.meta.imei === imei)?.station;
                return (
                  <div
                    key={imei}
                    className="border-2 border-[#111111] bg-[#F5F2EB] p-3 flex items-start justify-between gap-2"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-2">
                        <LineSwatch color={style.color} dash={style.dash} />
                        <span className="text-[11px] font-bold text-[#3F3F46]">
                          {style.patternLabel}
                        </span>
                      </div>
                      <p className="text-sm font-extrabold text-[#111111] truncate">
                        {st
                          ? `${st.meta.pt} · ${st.meta.estate} · ${st.meta.block}`
                          : `IMEI ${imei}`}
                      </p>
                      <p className="text-xs font-telemetry text-[#3F3F46]">
                        {imei}
                        {st && st.lastValueCm !== null
                          ? ` · ${formatDecimalId(st.lastValueCm, 1)} cm`
                          : ""}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => toggleStation(imei)}
                      aria-label={`Hapus ${st ? `${st.meta.pt} ${st.meta.block}` : imei} dari perbandingan`}
                      className="min-w-[44px] min-h-[44px] inline-flex items-center justify-center border-2 border-[#111111] bg-[#FFFFFF] text-[#111111] hover:bg-[#FEE2E2] hover:text-[#B91C1C] font-extrabold text-xs shrink-0"
                    >
                      Hapus
                    </button>
                  </div>
                );
              })}
            </div>
          )}

          {/* Searchable Device Selector */}
          {isPickerOpen && (
            <div className="border-2 border-[#111111] bg-[#F5F2EB] p-3 sm:p-4 space-y-3">
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div className="md:col-span-2">
                  <label
                    htmlFor="compare-station-search"
                    className="block text-xs font-extrabold text-[#111111] mb-1"
                  >
                    Cari perangkat (PT, estate, blok, wilayah, atau IMEI)
                  </label>
                  <input
                    id="compare-station-search"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Ketik nama blok, PT, atau nomor IMEI..."
                    className="w-full min-h-[44px] px-3 py-2 border-2 border-[#111111] bg-[#FFFFFF] text-sm text-[#111111] font-medium"
                  />
                </div>
                <div>
                  <label
                    htmlFor="compare-region-filter"
                    className="block text-xs font-extrabold text-[#111111] mb-1"
                  >
                    Filter wilayah
                  </label>
                  <select
                    id="compare-region-filter"
                    value={regionFilter}
                    onChange={(e) => setRegionFilter(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 border-2 border-[#111111] bg-[#FFFFFF] text-sm font-bold text-[#111111]"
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
                <p className="text-sm font-semibold text-[#3F3F46] py-3">
                  Memuat daftar 57 stasiun dari Netra360...
                </p>
              ) : overviewError ? (
                <div className="flex flex-wrap items-center justify-between gap-2 bg-[#FEE2E2] border-2 border-[#111111] p-3 text-sm text-[#B91C1C] font-bold">
                  <span>{overviewError}</span>
                  <button
                    type="button"
                    onClick={() => void loadOverviewStations()}
                    className="brutal-btn bg-[#FFFFFF] text-[#111111]"
                  >
                    Muat ulang daftar
                  </button>
                </div>
              ) : filteredStations.length === 0 ? (
                <p className="text-sm font-semibold text-[#3F3F46] py-3">
                  Tidak ada perangkat yang cocok dengan pencarian Anda.
                </p>
              ) : (
                <div className="max-h-[280px] overflow-y-auto border-2 border-[#111111] bg-[#FFFFFF] divide-y divide-[#D4D4D8]">
                  {filteredStations.map((st) => {
                    const isSelected = selectedImeis.includes(st.meta.imei);
                    const isDisabled = !isSelected && selectedImeis.length >= 4;
                    return (
                      <button
                        key={st.meta.imei}
                        type="button"
                        disabled={isDisabled}
                        onClick={() => toggleStation(st.meta.imei)}
                        className={`w-full min-h-[48px] px-3 py-2.5 text-left flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 transition-colors ${
                          isSelected
                            ? "bg-[#DCFCE7]"
                            : "bg-[#FFFFFF] hover:bg-[#F5F2EB]"
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-extrabold text-[#111111] truncate">
                            {st.meta.pt} · {st.meta.estate} · {st.meta.block}
                          </div>
                          <div className="text-xs text-[#3F3F46] flex flex-wrap items-center gap-x-3 gap-y-0.5 font-telemetry">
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
                          className={`inline-flex items-center justify-center px-3 py-1.5 text-xs font-extrabold border-2 border-[#111111] shrink-0 ${
                            isSelected
                              ? "bg-[#14532D] text-[#FFFFFF]"
                              : "bg-[#FACC15] text-[#111111]"
                          }`}
                        >
                          {isSelected ? "Terpilih (klik batal)" : "Tambah"}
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
            className="brutal-box bg-[#FFFFFF] p-5 sm:p-6 space-y-4"
          >
            <h2 className="text-lg sm:text-xl font-extrabold text-[#111111]">
              {selectedImeis.length === 1
                ? "Pilih minimal 1 perangkat lagi untuk memulai perbandingan"
                : "Pilih minimal 2 perangkat untuk dibandingkan"}
            </h2>
            <p className="text-sm text-[#3F3F46] max-w-[68ch]">
              Gunakan daftar pemilih di atas atau klik salah satu kombinasi cepat berikut berdasarkan data terbaru dari 57 stasiun.
            </p>

            {quickPresets.length > 0 && (
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3 pt-1">
                {quickPresets.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => {
                      updateSelectedImeis(preset.imeis);
                      setIsPickerOpen(false);
                    }}
                    className="border-2 border-[#111111] shadow-[3px_3px_0px_#111111] bg-[#F5F2EB] hover:bg-[#FACC15] p-4 text-left flex flex-col justify-between gap-2 min-h-[88px] transition-colors"
                  >
                    <span className="text-sm font-extrabold text-[#111111]">
                      {preset.label}
                    </span>
                    <span className="text-xs text-[#3F3F46]">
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
            className="brutal-box bg-[#FFFFFF] p-8 text-center text-sm font-bold text-[#3F3F46]"
          >
            Mengambil data deret waktu untuk {selectedImeis.length} perangkat...
          </div>
        )}

        {/* Error Compare Data */}
        {selectedImeis.length >= 2 && compareError && (
          <section
            role="alert"
            className="brutal-box bg-[#FEE2E2] p-5 space-y-3 text-[#451A1A]"
          >
            <h2 className="text-lg font-extrabold text-[#B91C1C]">
              Gagal memuat data perbandingan
            </h2>
            <p className="text-sm font-semibold">{compareError}</p>
            <button
              type="button"
              onClick={() => void loadCompareData(selectedImeis, range)}
              className="brutal-btn bg-[#FACC15] text-[#111111]"
            >
              Coba lagi
            </button>
          </section>
        )}

        {/* Compare Results */}
        {selectedImeis.length >= 2 && comparePayload && entries.length >= 2 && (
          <div className="space-y-6">
            {/* Compare Narrative Analysis Card */}
            {analysis && (
              <section
                aria-label="Analisis perbandingan perangkat"
                className="brutal-box bg-[#FFFFFF] overflow-hidden"
              >
                <div className="bg-[#14332B] text-[#FFFFFF] p-4 sm:p-5 border-b-2 border-[#111111] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div className="space-y-1.5">
                    <h2 className="text-lg sm:text-xl font-extrabold text-[#FFFFFF]">
                      Analisis perbandingan kondisi antarblok
                    </h2>
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span
                        className={`inline-flex items-center px-2.5 py-1 font-bold border-2 border-[#111111] ${
                          analysis.source === "gemini"
                            ? "bg-[#DCFCE7] text-[#14532D]"
                            : "bg-[#FEF3C7] text-[#78350F]"
                        }`}
                      >
                        {analysis.source === "gemini"
                          ? `Dibuat oleh AI · ${analysis.model || "gemini-flash-lite-latest"}`
                          : "Dibuat oleh aturan otomatis"}
                      </span>
                      {analysisLoading && (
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
                    disabled={isRegenerating}
                    onClick={() =>
                      void runCompareAnalysis(
                        selectedImeis,
                        range,
                        comparePayload,
                        true
                      )
                    }
                    className="brutal-btn bg-[#FACC15] text-[#111111] shrink-0"
                  >
                    {isRegenerating ? "Membuat ulang analisis..." : "Buat ulang analisis"}
                  </button>
                </div>

                <div className="p-4 sm:p-6 space-y-4">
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

                  <div className="border-2 border-[#111111] bg-[#F5F2EB] p-4">
                    <p className="text-base font-bold text-[#111111] leading-relaxed max-w-[75ch]">
                      {analysis.ringkasanUtama}
                    </p>
                  </div>
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    <div className="border-2 border-[#111111] p-4 space-y-1.5">
                      <h3 className="text-sm font-extrabold text-[#111111]">
                        Perbandingan hidrologi
                      </h3>
                      <p className="text-sm text-[#111111] leading-relaxed">
                        {analysis.analisisHidrologi}
                      </p>
                    </div>
                    <div className="border-2 border-[#111111] p-4 space-y-1.5">
                      <h3 className="text-sm font-extrabold text-[#111111]">
                        Catatan kesehatan perangkat
                      </h3>
                      <p className="text-sm text-[#111111] leading-relaxed">
                        {analysis.catatanPerangkat}
                      </p>
                    </div>
                  </div>
                  {analysis.langkahLapangan.length > 0 && (
                    <div className="border-2 border-[#111111] p-4">
                      <h3 className="text-sm font-extrabold text-[#111111] mb-2">
                        Prioritas tindak lanjut lapangan
                      </h3>
                      <ul className="space-y-1.5 text-sm text-[#111111]">
                        {analysis.langkahLapangan.map((step, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="inline-flex items-center justify-center min-w-[22px] h-[22px] text-xs font-extrabold bg-[#FACC15] border-2 border-[#111111] font-telemetry shrink-0">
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

            {/* 3 Synchronized Overlay Charts */}
            <section
              aria-label="Grafik perbandingan 3 sensor"
              className="brutal-box bg-[#FFFFFF] p-4 sm:p-5 space-y-6"
            >
              <div className="flex flex-col gap-3 border-b-2 border-[#111111] pb-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                  <h2 className="text-lg sm:text-xl font-extrabold text-[#111111]">
                    Grafik perbandingan tersinkronisasi
                  </h2>
                  {compareLoading && (
                    <span className="text-xs font-bold px-2.5 py-1 border-2 border-[#111111] bg-[#FEF3C7] text-[#92400E] self-start">
                      Memperbarui grafik...
                    </span>
                  )}
                </div>

                {/* High-contrast color + dash pattern legend */}
                <div className="flex flex-wrap gap-3">
                  {entries.map((entry, idx) => {
                    const style = SERIES_STYLES[idx % SERIES_STYLES.length];
                    return (
                      <div
                        key={entry.station.meta.imei}
                        className="inline-flex items-center gap-2 px-3 py-1.5 border-2 border-[#111111] bg-[#F5F2EB] text-xs font-bold"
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
                <div className="border-2 border-[#111111] bg-[#F5F2EB] p-5 text-sm font-semibold text-[#111111]">
                  Belum ada data sensor pada rentang waktu yang dipilih untuk perangkat ini.
                </div>
              ) : (
                <>
                  {/* Chart 1: TMAT Overlay */}
                  <div className="space-y-2">
                    <h3 className="text-sm sm:text-base font-bold text-[#111111]">
                      Kedalaman air tanah (cm)
                    </h3>
                    <div className="w-full h-[240px] sm:h-[260px] min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={mergedChartData}
                          syncId="compare-sync"
                          margin={{ top: 12, right: 12, left: -6, bottom: 4 }}
                        >
                          <CartesianGrid stroke="#D4D4D8" strokeDasharray="3 3" />
                          <XAxis
                            dataKey="timestampIso"
                            tickFormatter={(_v, idx) =>
                              mergedChartData[idx]?.shortTick ?? ""
                            }
                            minTickGap={36}
                            tick={{
                              fontSize: 11,
                              fill: "#111111",
                              fontFamily: "var(--font-azeret-mono)",
                            }}
                            stroke="#111111"
                          />
                          <YAxis
                            domain={tmatDomain}
                            tickFormatter={(v) => formatDecimalId(Number(v), 0)}
                            tick={{
                              fontSize: 11,
                              fill: "#111111",
                              fontFamily: "var(--font-azeret-mono)",
                            }}
                            stroke="#111111"
                            width={48}
                          />
                          <Tooltip
                            content={
                              <CompareTooltip entries={entries} metricType="tmat" />
                            }
                          />
                          <ReferenceLine
                            y={-10}
                            stroke="#1D4ED8"
                            strokeWidth={2}
                            strokeDasharray="6 3"
                            label={{
                              value: "Batas dangkal -10 cm",
                              position: "insideTopRight",
                              fill: "#1D4ED8",
                              fontSize: 11,
                              fontWeight: 700,
                            }}
                          />
                          <ReferenceLine
                            y={-40}
                            stroke="#B91C1C"
                            strokeWidth={2}
                            strokeDasharray="6 3"
                            label={{
                              value: "Batas kering -40 cm",
                              position: "insideBottomRight",
                              fill: "#B91C1C",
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
                                strokeWidth={2.5}
                                strokeDasharray={style.dash}
                                dot={false}
                                connectNulls={false}
                                isAnimationActive={false}
                                activeDot={{
                                  r: 5,
                                  fill: "#FACC15",
                                  stroke: "#111111",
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
                  <div className="space-y-2 border-t-2 border-[#111111] pt-5">
                    <h3 className="text-sm sm:text-base font-bold text-[#111111]">
                      Curah hujan per jam (mm)
                    </h3>
                    <div className="w-full h-[185px] sm:h-[200px] min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={mergedChartData}
                          syncId="compare-sync"
                          margin={{ top: 8, right: 12, left: -6, bottom: 4 }}
                        >
                          <CartesianGrid stroke="#D4D4D8" strokeDasharray="3 3" />
                          <XAxis
                            dataKey="timestampIso"
                            tickFormatter={(_v, idx) =>
                              mergedChartData[idx]?.shortTick ?? ""
                            }
                            minTickGap={36}
                            tick={{
                              fontSize: 11,
                              fill: "#111111",
                              fontFamily: "var(--font-azeret-mono)",
                            }}
                            stroke="#111111"
                          />
                          <YAxis
                            domain={[0, rainMax]}
                            tickFormatter={(v) => formatDecimalId(Number(v), 0)}
                            tick={{
                              fontSize: 11,
                              fill: "#111111",
                              fontFamily: "var(--font-azeret-mono)",
                            }}
                            stroke="#111111"
                            width={48}
                          />
                          <Tooltip
                            content={
                              <CompareTooltip entries={entries} metricType="rain" />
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
                                strokeWidth={2.5}
                                strokeDasharray={style.dash}
                                dot={false}
                                connectNulls={false}
                                isAnimationActive={false}
                                activeDot={{
                                  r: 5,
                                  fill: "#FACC15",
                                  stroke: "#111111",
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
                  <div className="space-y-2 border-t-2 border-[#111111] pt-5">
                    <h3 className="text-sm sm:text-base font-bold text-[#111111]">
                      Kelembaban tanah (%)
                    </h3>
                    <div className="w-full h-[185px] sm:h-[200px] min-w-0">
                      <ResponsiveContainer width="100%" height="100%">
                        <LineChart
                          data={mergedChartData}
                          syncId="compare-sync"
                          margin={{ top: 8, right: 12, left: -6, bottom: 4 }}
                        >
                          <CartesianGrid stroke="#D4D4D8" strokeDasharray="3 3" />
                          <XAxis
                            dataKey="timestampIso"
                            tickFormatter={(_v, idx) =>
                              mergedChartData[idx]?.shortTick ?? ""
                            }
                            minTickGap={36}
                            tick={{
                              fontSize: 11,
                              fill: "#111111",
                              fontFamily: "var(--font-azeret-mono)",
                            }}
                            stroke="#111111"
                          />
                          <YAxis
                            domain={[0, 100]}
                            tickFormatter={(v) => `${v}%`}
                            tick={{
                              fontSize: 11,
                              fill: "#111111",
                              fontFamily: "var(--font-azeret-mono)",
                            }}
                            stroke="#111111"
                            width={48}
                          />
                          <Tooltip
                            content={
                              <CompareTooltip entries={entries} metricType="soil" />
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
                                strokeWidth={2.5}
                                strokeDasharray={style.dash}
                                dot={false}
                                connectNulls={false}
                                isAnimationActive={false}
                                activeDot={{
                                  r: 5,
                                  fill: "#FACC15",
                                  stroke: "#111111",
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

            {/* Side-by-side Comparison Matrix */}
            <section
              aria-label="Tabel matriks perbandingan perangkat"
              className="brutal-box bg-[#FFFFFF] overflow-hidden"
            >
              <div className="p-4 sm:p-5 border-b-2 border-[#111111] bg-[#F5F2EB]">
                <h2 className="text-lg font-extrabold text-[#111111]">
                  Matriks perbandingan metrik perangkat
                </h2>
              </div>

              {/* Desktop Matrix Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b-2 border-[#111111] bg-[#FFFFFF]">
                      <th className="py-3 px-4 font-extrabold text-[#111111] w-[200px]">
                        Parameter
                      </th>
                      {entries.map((entry, idx) => {
                        const style = SERIES_STYLES[idx % SERIES_STYLES.length];
                        return (
                          <th
                            key={entry.station.meta.imei}
                            className="py-3 px-4 font-extrabold text-[#111111]"
                          >
                            <div className="flex items-center gap-2 mb-1">
                              <LineSwatch color={style.color} dash={style.dash} />
                              <span>
                                {entry.station.meta.pt} · {entry.station.meta.block}
                              </span>
                            </div>
                            <span className="text-xs font-telemetry font-normal text-[#3F3F46]">
                              {entry.station.meta.estate} · {entry.station.meta.region}
                            </span>
                          </th>
                        );
                      })}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#D4D4D8]">
                    <tr>
                      <td className="py-3 px-4 font-bold text-[#111111]">
                        Status kirim
                      </td>
                      {entries.map((e) => (
                        <td key={e.station.meta.imei} className="py-3 px-4">
                          <DeliveryStatusBadge status={e.station.status} />
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 px-4 font-bold text-[#111111]">
                        Zona PP 57/2016
                      </td>
                      {entries.map((e) => (
                        <td key={e.station.meta.imei} className="py-3 px-4">
                          <TmatZoneBadge zone={e.metrics.zone} />
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 px-4 font-bold text-[#111111]">
                        TMAT terkini
                      </td>
                      {entries.map((e) => (
                        <td
                          key={e.station.meta.imei}
                          className="py-3 px-4 font-telemetry font-bold"
                        >
                          {e.metrics.latestCm !== null
                            ? `${formatDecimalId(e.metrics.latestCm, 1)} cm`
                            : "Kosong"}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 px-4 font-bold text-[#111111]">
                        Tren TMAT periode
                      </td>
                      {entries.map((e) => (
                        <td
                          key={e.station.meta.imei}
                          className="py-3 px-4 font-telemetry"
                        >
                          {e.metrics.trendPerDayCm !== null
                            ? `${e.metrics.trendPerDayCm > 0 ? "+" : ""}${formatDecimalId(e.metrics.trendPerDayCm, 1)} cm/hari (${TREND_LABELS[e.metrics.trendDirection]})`
                            : "Belum ada data"}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 px-4 font-bold text-[#111111]">
                        Rentang TMAT (min sampai maks)
                      </td>
                      {entries.map((e) => (
                        <td
                          key={e.station.meta.imei}
                          className="py-3 px-4 font-telemetry"
                        >
                          {e.metrics.minCm !== null && e.metrics.maxCm !== null
                            ? `${formatDecimalId(e.metrics.minCm, 1)} sampai ${formatDecimalId(e.metrics.maxCm, 1)} cm`
                            : "Belum ada data"}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 px-4 font-bold text-[#111111]">
                        Total hujan periode
                      </td>
                      {entries.map((e) => (
                        <td
                          key={e.station.meta.imei}
                          className="py-3 px-4 font-telemetry font-bold text-[#1D4ED8]"
                        >
                          {formatDecimalId(e.metrics.totalRainMm, 1)} mm ({e.metrics.rainHours} jam)
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 px-4 font-bold text-[#111111]">
                        Kelembaban tanah terkini
                      </td>
                      {entries.map((e) => (
                        <td
                          key={e.station.meta.imei}
                          className="py-3 px-4 font-telemetry font-bold text-[#14532D]"
                        >
                          {e.metrics.latestSoilMoisturePct !== null
                            ? formatPercentId(e.metrics.latestSoilMoisturePct)
                            : "Kosong"}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 px-4 font-bold text-[#111111]">
                        Ketersediaan 7 hari
                      </td>
                      {entries.map((e) => (
                        <td
                          key={e.station.meta.imei}
                          className="py-3 px-4 font-telemetry"
                        >
                          {formatPercentId(e.station.availabilityPct7d)} ({e.station.receivedHours7d}/{e.station.expectedHours7d} jam)
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 px-4 font-bold text-[#111111]">
                        Status GPS
                      </td>
                      {entries.map((e) => (
                        <td key={e.station.meta.imei} className="py-3 px-4">
                          <GpsStatusBadge gps={e.station.gps} />
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 px-4 font-bold text-[#111111]">
                        Anomali periode
                      </td>
                      {entries.map((e) => (
                        <td
                          key={e.station.meta.imei}
                          className="py-3 px-4 font-telemetry font-bold"
                        >
                          {e.metrics.anomalyCount > 0 ? (
                            <span className="text-[#B91C1C]">
                              {e.metrics.anomalyCount} anomali
                            </span>
                          ) : (
                            <span className="text-[#14532D]">Tidak ada</span>
                          )}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <td className="py-3 px-4 font-bold text-[#111111]">
                        Detail perangkat
                      </td>
                      {entries.map((e) => (
                        <td key={e.station.meta.imei} className="py-3 px-4">
                          <Link
                            href={`/perangkat/${encodeURIComponent(e.station.meta.imei)}`}
                            className="brutal-btn bg-[#FFFFFF] text-[#111111] hover:bg-[#FACC15] no-underline"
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
              <div className="md:hidden divide-y-2 divide-[#111111]">
                {entries.map((e, idx) => {
                  const style = SERIES_STYLES[idx % SERIES_STYLES.length];
                  return (
                    <article
                      key={e.station.meta.imei}
                      className="p-4 space-y-3 bg-[#FFFFFF]"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <LineSwatch color={style.color} dash={style.dash} />
                          <h3 className="text-base font-extrabold text-[#111111]">
                            {e.station.meta.pt} · {e.station.meta.estate} ·{" "}
                            {e.station.meta.block}
                          </h3>
                        </div>
                        <p className="text-xs font-telemetry text-[#3F3F46]">
                          {e.station.meta.region} · {e.station.meta.imei}
                        </p>
                      </div>

                      <div className="flex flex-wrap gap-2">
                        <DeliveryStatusBadge status={e.station.status} />
                        <TmatZoneBadge zone={e.metrics.zone} />
                        <GpsStatusBadge gps={e.station.gps} />
                      </div>

                      <dl className="grid grid-cols-2 gap-3 text-xs pt-1">
                        <div>
                          <dt className="text-[#3F3F46] font-semibold">TMAT terkini</dt>
                          <dd className="font-telemetry font-bold text-sm text-[#111111]">
                            {e.metrics.latestCm !== null
                              ? `${formatDecimalId(e.metrics.latestCm, 1)} cm`
                              : "Kosong"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#3F3F46] font-semibold">Tren periode</dt>
                          <dd className="font-telemetry font-bold text-sm text-[#111111]">
                            {e.metrics.trendPerDayCm !== null
                              ? `${e.metrics.trendPerDayCm > 0 ? "+" : ""}${formatDecimalId(e.metrics.trendPerDayCm, 1)} cm/hari`
                              : "Kosong"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#3F3F46] font-semibold">Hujan periode</dt>
                          <dd className="font-telemetry font-bold text-sm text-[#1D4ED8]">
                            {formatDecimalId(e.metrics.totalRainMm, 1)} mm
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#3F3F46] font-semibold">Kelembaban</dt>
                          <dd className="font-telemetry font-bold text-sm text-[#14532D]">
                            {e.metrics.latestSoilMoisturePct !== null
                              ? formatPercentId(e.metrics.latestSoilMoisturePct)
                              : "Kosong"}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#3F3F46] font-semibold">Ketersediaan 7 hari</dt>
                          <dd className="font-telemetry font-bold text-sm text-[#111111]">
                            {formatPercentId(e.station.availabilityPct7d)}
                          </dd>
                        </div>
                        <div>
                          <dt className="text-[#3F3F46] font-semibold">Anomali</dt>
                          <dd className="font-telemetry font-bold text-sm text-[#111111]">
                            {e.metrics.anomalyCount > 0
                              ? `${e.metrics.anomalyCount} anomali`
                              : "Tidak ada"}
                          </dd>
                        </div>
                      </dl>

                      <Link
                        href={`/perangkat/${encodeURIComponent(e.station.meta.imei)}`}
                        className="brutal-btn w-full bg-[#FFFFFF] text-[#111111] hover:bg-[#FACC15] no-underline"
                      >
                        Lihat detail perangkat
                      </Link>
                    </article>
                  );
                })}
              </div>
            </section>
          </div>
        )}
      </main>
    </div>
  );
}
