import type { AnomalyFilterKind, StationSummary, TimeRange } from "./types";

export type { AnomalyFilterKind };

export type OverviewTab = "daftar" | "peta" | "rekap" | "anomali";
export type DetailTab = "grafik" | "analisis" | "riwayat";
export type SortOption =
  | "prioritas"
  | "tmat_terkering"
  | "hujan_terbanyak"
  | "nama_pt";

export interface DirectoryFilters {
  region: string;
  pt: string;
  status: string;
  zone: string;
  gps: string;
  search: string;
  sort: SortOption;
}

export const DEFAULT_DIRECTORY_FILTERS: DirectoryFilters = {
  region: "Semua",
  pt: "Semua",
  status: "Semua",
  zone: "Semua",
  gps: "Semua",
  search: "",
  sort: "prioritas",
};

export interface OverviewUrlState {
  tab: OverviewTab;
  filters: DirectoryFilters;
  compareImeis: string[];
  anomalyKind: AnomalyFilterKind;
}

const VALID_OVERVIEW_TABS = new Set<OverviewTab>([
  "daftar",
  "peta",
  "rekap",
  "anomali",
]);
const VALID_ANOMALY_FILTERS = new Set<AnomalyFilterKind>([
  "all",
  "rise_no_rain",
  "drop_during_rain",
  "rain_no_response",
  "flatline",
  "spike",
  "drop",
  "gap",
  "threshold",
  "gps_unlocked",
]);
const VALID_DETAIL_TABS = new Set<DetailTab>(["grafik", "analisis", "riwayat"]);
const VALID_SORTS = new Set<SortOption>([
  "prioritas",
  "tmat_terkering",
  "hujan_terbanyak",
  "nama_pt",
]);
const VALID_RANGES = new Set<TimeRange>(["24h", "7d", "30d"]);

const STATUS_PRIORITY: Record<StationSummary["status"], number> = {
  "Tidak kirim": 0,
  Terlambat: 1,
  Aktif: 2,
};

function parseImeiList(raw: string | null): string[] {
  if (!raw) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(",")) {
    const clean = part.trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      result.push(clean);
      if (result.length >= 4) break;
    }
  }
  return result;
}

export function parseOverviewTab(raw: string | null): OverviewTab {
  if (raw && VALID_OVERVIEW_TABS.has(raw as OverviewTab)) {
    return raw as OverviewTab;
  }
  return "daftar";
}

export function parseAnomalyFilterKind(
  raw: string | null
): AnomalyFilterKind {
  if (raw && VALID_ANOMALY_FILTERS.has(raw as AnomalyFilterKind)) {
    return raw as AnomalyFilterKind;
  }
  return "all";
}

export function parseDetailTab(raw: string | null): DetailTab {
  if (raw && VALID_DETAIL_TABS.has(raw as DetailTab)) {
    return raw as DetailTab;
  }
  return "grafik";
}

export function parseTimeRangeParam(raw: string | null): TimeRange {
  if (raw && VALID_RANGES.has(raw as TimeRange)) {
    return raw as TimeRange;
  }
  return "7d";
}

/**
 * Parses Ringkasan query parameters into validated tab, filter, and compare state.
 */
export function parseOverviewSearchParams(
  params: Pick<URLSearchParams, "get">
): OverviewUrlState {
  const sortRaw = params.get("sort");
  const sort: SortOption =
    sortRaw && VALID_SORTS.has(sortRaw as SortOption)
      ? (sortRaw as SortOption)
      : DEFAULT_DIRECTORY_FILTERS.sort;

  return {
    tab: parseOverviewTab(params.get("tab")),
    filters: {
      region: params.get("region") || "Semua",
      pt: params.get("pt") || "Semua",
      status: params.get("status") || "Semua",
      zone: params.get("zone") || "Semua",
      gps: params.get("gps") || "Semua",
      search: params.get("q") || "",
      sort,
    },
    compareImeis: parseImeiList(params.get("compare")),
    anomalyKind: parseAnomalyFilterKind(params.get("anomali")),
  };
}

/**
 * Serializes Ringkasan state into compact query parameters, omitting defaults.
 */
export function serializeOverviewSearchParams(
  state: OverviewUrlState
): string {
  const params = new URLSearchParams();

  if (state.tab !== "daftar") {
    params.set("tab", state.tab);
  }
  if (state.filters.search.trim() !== "") {
    params.set("q", state.filters.search.trim());
  }
  if (state.filters.region !== "Semua") {
    params.set("region", state.filters.region);
  }
  if (state.filters.pt !== "Semua") {
    params.set("pt", state.filters.pt);
  }
  if (state.filters.status !== "Semua") {
    params.set("status", state.filters.status);
  }
  if (state.filters.zone !== "Semua") {
    params.set("zone", state.filters.zone);
  }
  if (state.filters.gps !== "Semua") {
    params.set("gps", state.filters.gps);
  }
  if (state.filters.sort !== DEFAULT_DIRECTORY_FILTERS.sort) {
    params.set("sort", state.filters.sort);
  }
  if (state.compareImeis.length > 0) {
    params.set("compare", state.compareImeis.slice(0, 4).join(","));
  }
  if (state.anomalyKind && state.anomalyKind !== "all") {
    params.set("anomali", state.anomalyKind);
  }

  return params.toString();
}

export function countActiveFilters(filters: DirectoryFilters): number {
  let count = 0;
  if (filters.region !== "Semua") count += 1;
  if (filters.pt !== "Semua") count += 1;
  if (filters.status !== "Semua") count += 1;
  if (filters.zone !== "Semua") count += 1;
  if (filters.gps !== "Semua") count += 1;
  if (filters.search.trim() !== "") count += 1;
  if (filters.sort !== DEFAULT_DIRECTORY_FILTERS.sort) count += 1;
  return count;
}

export function buildDetailHref(
  imei: string,
  overviewQuery = "",
  tab?: DetailTab,
  range?: TimeRange
): string {
  const params = new URLSearchParams();
  const returnPath = overviewQuery ? `/?${overviewQuery}` : "/";
  if (overviewQuery) {
    params.set("from", returnPath);
  }
  if (tab && tab !== "grafik") {
    params.set("tab", tab);
  }
  if (range && range !== "7d") {
    params.set("range", range);
  }
  const qs = params.toString();
  return `/perangkat/${encodeURIComponent(imei)}${qs ? `?${qs}` : ""}`;
}

/**
 * Validates return path from ?from= to prevent open-redirect URLs.
 */
export function parseReturnHref(fromParam: string | null): string {
  if (!fromParam) return "/";
  const trimmed = fromParam.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
    return "/";
  }
  return trimmed;
}

/**
 * Single source of truth for filtering and sorting stations across Directory & Map.
 */
export function filterAndSortStations(
  stations: StationSummary[],
  filters: DirectoryFilters
): StationSummary[] {
  const query = filters.search.trim().toLowerCase();

  const filtered = stations.filter((s) => {
    if (filters.region !== "Semua" && s.meta.region !== filters.region) {
      return false;
    }
    if (filters.pt !== "Semua" && s.meta.pt !== filters.pt) {
      return false;
    }
    if (filters.status !== "Semua" && s.status !== filters.status) {
      return false;
    }
    if (filters.zone !== "Semua" && s.tmatZone !== filters.zone) {
      return false;
    }
    if (filters.gps === "GPS aktif" && !s.gps.isLocked) {
      return false;
    }
    if (filters.gps === "Belum lock" && s.gps.isLocked) {
      return false;
    }
    if (query) {
      const haystack = [
        s.meta.pt,
        s.meta.estate,
        s.meta.block,
        s.meta.imei,
        s.meta.name,
        s.meta.region,
      ]
        .join(" ")
        .toLowerCase();
      if (!haystack.includes(query)) return false;
    }
    return true;
  });

  const sorted = [...filtered];
  sorted.sort((a, b) => {
    if (filters.sort === "tmat_terkering") {
      const va = a.lastValueCm ?? Number.POSITIVE_INFINITY;
      const vb = b.lastValueCm ?? Number.POSITIVE_INFINITY;
      if (va !== vb) return va - vb;
    } else if (filters.sort === "hujan_terbanyak") {
      if (b.rain24hMm !== a.rain24hMm) return b.rain24hMm - a.rain24hMm;
      if (b.rain7dMm !== a.rain7dMm) return b.rain7dMm - a.rain7dMm;
    } else if (filters.sort === "nama_pt") {
      const ptCmp = a.meta.pt.localeCompare(b.meta.pt, "id");
      if (ptCmp !== 0) return ptCmp;
      return a.meta.block.localeCompare(b.meta.block, "id");
    } else {
      const pDiff = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status];
      if (pDiff !== 0) return pDiff;
      const ageA = a.ageHours ?? Number.POSITIVE_INFINITY;
      const ageB = b.ageHours ?? Number.POSITIVE_INFINITY;
      if (ageB !== ageA) return ageB - ageA;
    }
    return a.meta.name.localeCompare(b.meta.name, "id");
  });

  return sorted;
}

/**
 * Orders stations for Prev/Next stepping on device detail:
 * Tidak kirim (oldest first), Terlambat (oldest first), then Aktif by PT & block.
 */
export function getOrderedStationsForStepper(
  stations: StationSummary[]
): StationSummary[] {
  return [...stations].sort((a, b) => {
    const pDiff = STATUS_PRIORITY[a.status] - STATUS_PRIORITY[b.status];
    if (pDiff !== 0) return pDiff;
    if (a.status !== "Aktif") {
      const ageA = a.ageHours ?? Number.POSITIVE_INFINITY;
      const ageB = b.ageHours ?? Number.POSITIVE_INFINITY;
      if (ageB !== ageA) return ageB - ageA;
    }
    const ptCmp = a.meta.pt.localeCompare(b.meta.pt, "id");
    if (ptCmp !== 0) return ptCmp;
    return a.meta.block.localeCompare(b.meta.block, "id");
  });
}

/**
 * Picks the best 1-click comparison peer for a station (same PT with TMAT data first).
 */
export function pickSmartComparePeer(
  current: StationSummary,
  allStations: StationSummary[]
): StationSummary | null {
  const candidates = allStations.filter(
    (s) => s.meta.imei !== current.meta.imei
  );
  if (candidates.length === 0) return null;

  return (
    candidates.find(
      (s) => s.meta.pt === current.meta.pt && s.lastValueCm !== null
    ) ??
    candidates.find((s) => s.meta.pt === current.meta.pt) ??
    candidates.find(
      (s) => s.meta.region === current.meta.region && s.lastValueCm !== null
    ) ??
    candidates.find((s) => s.meta.region === current.meta.region) ??
    candidates[0] ??
    null
  );
}
