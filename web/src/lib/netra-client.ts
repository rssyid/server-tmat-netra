import "server-only";

import {
  buildOverviewPayload,
  buildStationSummary,
  computeHydrologyMetrics,
} from "./analysis";
import { getOrSetCache } from "./cache";
import {
  buildSingleViewUrl,
  formatCompactDatetimeId,
  formatDatetimeId,
  getWibParts,
  parseStationName,
  WIB_OFFSET_MS,
} from "./format-id";
import type {
  ComparePayload,
  CompareStationEntry,
  HourlyPoint,
  OverviewPayload,
  ReferenceCoords,
  StationMeta,
  StationSummary,
  TimeRange,
} from "./types";

const DEFAULT_BASE_URL = "https://datalab.netra360.id";
const DEFAULT_ORG_ID = "19";
const DEFAULT_DASHBOARD_UID = "tmat-kpn-multi";
const DEFAULT_MEASUREMENT = "new_nsense_2_db";
const REQUEST_TIMEOUT_MS = 25_000;

export class StationNotFoundError extends Error {
  constructor(imei: string) {
    super(`Stasiun dengan IMEI ${imei} tidak ditemukan di dashboard Netra360.`);
    this.name = "StationNotFoundError";
  }
}

interface GrafanaDatasource {
  type: string;
  uid: string;
}

export interface DashboardMetadata {
  stations: StationMeta[];
  datasource: GrafanaDatasource;
  measurement: string;
}

interface NetraConfig {
  baseUrl: string;
  orgId: string;
  dashboardUid: string;
  username: string;
  password: string;
  lookbackDays: number;
}

interface SessionJar {
  cookies: Map<string, string>;
}

const globalForNetra = globalThis as unknown as {
  __netraSessionJar?: SessionJar;
};

function getSessionJar(): SessionJar {
  if (!globalForNetra.__netraSessionJar) {
    globalForNetra.__netraSessionJar = {
      cookies: new Map<string, string>(),
    };
  }
  return globalForNetra.__netraSessionJar;
}

function getNetraConfig(): NetraConfig {
  const baseUrl = (process.env.NETRA_BASE_URL || DEFAULT_BASE_URL).replace(
    /\/+$/,
    ""
  );
  const orgId = String(process.env.NETRA_ORG_ID || DEFAULT_ORG_ID).trim();
  const dashboardUid = (
    process.env.NETRA_DASHBOARD_UID || DEFAULT_DASHBOARD_UID
  ).trim();
  const username = (process.env.NETRA_USERNAME || "").trim();
  const password = process.env.NETRA_PASSWORD || "";
  const lookbackRaw = Number(process.env.LOOKBACK_DAYS ?? "7");
  const lookbackDays =
    Number.isFinite(lookbackRaw) && lookbackRaw > 0 ? Math.trunc(lookbackRaw) : 7;

  if (!username || !password) {
    throw new Error(
      "Konfigurasi kredensial Netra360 belum lengkap di environment server."
    );
  }

  return {
    baseUrl,
    orgId,
    dashboardUid,
    username,
    password,
    lookbackDays,
  };
}

function splitGrafanaCustomQuery(query: string): Array<[string, string]> {
  if (!query) return [];
  const placeholder = "\x00COMMA\x00";
  const escaped = query.replaceAll("\\,", placeholder);
  const pairs: Array<[string, string]> = [];

  for (const rawItem of escaped.split(",")) {
    const item = rawItem.replaceAll(placeholder, ",").trim();
    if (!item) continue;
    const colonIdx = item.indexOf(":");
    if (colonIdx !== -1) {
      const label = item.slice(0, colonIdx).trim();
      const value = item.slice(colonIdx + 1).trim();
      pairs.push([label, value]);
    } else {
      pairs.push([item, item]);
    }
  }
  return pairs;
}

function parseSetCookieHeaders(headers: Headers): string[] {
  const withGetSetCookie = headers as Headers & {
    getSetCookie?: () => string[];
  };
  if (typeof withGetSetCookie.getSetCookie === "function") {
    return withGetSetCookie.getSetCookie();
  }
  const single = headers.get("set-cookie");
  if (!single) return [];
  return single.split(/,(?=\s*[A-Za-z0-9_.-]+=)/);
}

function updateCookieJar(headers: Headers): void {
  const jar = getSessionJar();
  const rawCookies = parseSetCookieHeaders(headers);
  for (const raw of rawCookies) {
    const firstPart = raw.split(";")[0]?.trim();
    if (!firstPart) continue;
    const eqIdx = firstPart.indexOf("=");
    if (eqIdx > 0) {
      const name = firstPart.slice(0, eqIdx).trim();
      const value = firstPart.slice(eqIdx + 1).trim();
      if (value) {
        jar.cookies.set(name, value);
      }
    }
  }
}

function buildCookieHeader(): string {
  const jar = getSessionJar();
  if (jar.cookies.size === 0) return "";
  return Array.from(jar.cookies.entries())
    .map(([k, v]) => `${k}=${v}`)
    .join("; ");
}

async function loginToNetra(cfg: NetraConfig): Promise<void> {
  const jar = getSessionJar();
  jar.cookies.clear();

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const resp = await fetch(`${cfg.baseUrl}/login`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        user: cfg.username,
        password: cfg.password,
      }),
      signal: controller.signal,
      cache: "no-store",
    });

    if (!resp.ok) {
      throw new Error(`Login Netra360 gagal (HTTP ${resp.status}).`);
    }
    updateCookieJar(resp.headers);
  } finally {
    clearTimeout(timer);
  }
}

async function netraFetch(
  cfg: NetraConfig,
  path: string,
  init: RequestInit
): Promise<Response> {
  const jar = getSessionJar();
  if (jar.cookies.size === 0) {
    await loginToNetra(cfg);
  }

  const doRequest = async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    try {
      const headers = new Headers(init.headers);
      headers.set("X-Grafana-Org-Id", cfg.orgId);
      const cookie = buildCookieHeader();
      if (cookie) {
        headers.set("Cookie", cookie);
      }
      return await fetch(`${cfg.baseUrl}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
        cache: "no-store",
      });
    } finally {
      clearTimeout(timer);
    }
  };

  let resp = await doRequest();
  if (resp.status === 401 || resp.status === 403) {
    await loginToNetra(cfg);
    resp = await doRequest();
  }
  return resp;
}

interface GrafanaPanelTarget {
  query?: string;
}

interface GrafanaPanel {
  id?: number;
  type?: string;
  title?: string;
  datasource?: string | GrafanaDatasource;
  targets?: GrafanaPanelTarget[];
}

interface GrafanaTemplateVar {
  name?: string;
  query?: string;
}

export interface GrafanaDashboardJson {
  templating?: {
    list?: GrafanaTemplateVar[];
  };
  panels?: GrafanaPanel[];
}

/**
 * Pure parser for Grafana dashboard metadata, including Panel 60 datasource/measurement
 * and Panel 40 reference station coordinates. Exported for unit tests.
 */
export function parseDashboardMetadata(
  dashboard: GrafanaDashboardJson,
  baseUrl = DEFAULT_BASE_URL,
  orgId = DEFAULT_ORG_ID
): DashboardMetadata {
  const templatingMap = new Map<string, GrafanaTemplateVar>();
  for (const v of dashboard.templating?.list ?? []) {
    if (v.name) {
      templatingMap.set(v.name, v);
    }
  }

  const imeiToRegion = new Map<string, string>();
  const regionQuery = String(templatingMap.get("region")?.query ?? "");
  for (const [regionLabel, imeiPipe] of splitGrafanaCustomQuery(regionQuery)) {
    for (const rawImei of imeiPipe.split("|")) {
      const cleaned = rawImei.trim();
      if (cleaned) {
        imeiToRegion.set(cleaned, regionLabel);
      }
    }
  }

  const imeiToCompanyCode = new Map<string, string>();
  const imeiToCompanyFull = new Map<string, string>();
  const companyQuery = String(templatingMap.get("company")?.query ?? "");
  for (const [compLabel, imeiPipe] of splitGrafanaCustomQuery(companyQuery)) {
    const compCode = compLabel.split(" - ", 1)[0].trim();
    for (const rawImei of imeiPipe.split("|")) {
      const cleaned = rawImei.trim();
      if (cleaned) {
        imeiToCompanyCode.set(cleaned, compCode);
        imeiToCompanyFull.set(cleaned, compLabel);
      }
    }
  }

  // Extract Panel 40 reference coordinates
  const panel40 = (dashboard.panels ?? []).find(
    (p) =>
      p.id === 40 ||
      (p.targets ?? []).some((t) => /AS\s+"Latitude"/i.test(String(t.query ?? "")))
  );

  const imeiToRefCoords = new Map<string, ReferenceCoords>();
  if (panel40) {
    for (const target of panel40.targets ?? []) {
      const queryText = String(target.query ?? "");
      const imeiMatch = /\^(\d+)\$/.exec(queryText);
      const latMatch = /\+\s*(-?\d+(?:\.\d+)?)\s+AS\s+"Latitude"/i.exec(
        queryText
      );
      const lngMatch = /\+\s*(-?\d+(?:\.\d+)?)\s+AS\s+"Longitude"/i.exec(
        queryText
      );
      if (imeiMatch && latMatch && lngMatch) {
        const imei = imeiMatch[1];
        const lat = Number(latMatch[1]);
        const lng = Number(lngMatch[1]);
        if (Number.isFinite(lat) && Number.isFinite(lng)) {
          imeiToRefCoords.set(imei, {
            lat,
            lng,
            precision: "station",
            source: "Netra360 Panel 40",
          });
        }
      }
    }
  }

  const rawStations = splitGrafanaCustomQuery(
    String(templatingMap.get("station")?.query ?? "")
  ).filter(([, imei]) => Boolean(imei));

  if (rawStations.length === 0) {
    throw new Error("Daftar stasiun kosong pada metadata dashboard Netra360.");
  }

  const knownCompanyCodes = new Set<string>(imeiToCompanyCode.values());

  const stations: StationMeta[] = rawStations.map(([stName, imei]) => {
    const region = imeiToRegion.get(imei) ?? "-";
    const companyCode = imeiToCompanyCode.get(imei) ?? "";
    const companyFull = imeiToCompanyFull.get(imei) ?? "";
    const { pt, estate, block } = parseStationName(
      stName,
      companyCode,
      knownCompanyCodes
    );
    const locationLabel =
      estate === pt
        ? `${pt} · Blok ${block}`
        : `${pt} · ${estate} · Blok ${block}`;
    const refCoords = imeiToRefCoords.get(imei) ?? null;
    const coords: ReferenceCoords | null = refCoords
      ? { ...refCoords, label: stName }
      : null;

    return {
      name: stName,
      imei,
      region,
      companyCode,
      companyFull,
      pt,
      estate,
      block,
      locationLabel,
      singleViewUrl: buildSingleViewUrl(baseUrl, orgId, imei),
      coords,
    };
  });

  // Panel 60 datasource and measurement
  const panels = dashboard.panels ?? [];
  const panel60 =
    panels.find((p) => p.id === 60) ??
    panels.find(
      (p) =>
        p.type === "table" &&
        String(p.title ?? "").includes("Historical")
    );

  if (!panel60 || !panel60.datasource) {
    throw new Error(
      "Panel tabel Historical TMAT (ID 60) tidak ditemukan di dashboard."
    );
  }

  const datasource: GrafanaDatasource =
    typeof panel60.datasource === "string"
      ? { type: "influxdb", uid: panel60.datasource }
      : {
          type: panel60.datasource.type || "influxdb",
          uid: panel60.datasource.uid,
        };

  let measurement = DEFAULT_MEASUREMENT;
  const firstTargetQuery = String(panel60.targets?.[0]?.query ?? "");
  const measMatch = /FROM\s+"([^"]+)"/i.exec(firstTargetQuery);
  if (measMatch) {
    measurement = measMatch[1];
  }

  return {
    stations,
    datasource,
    measurement,
  };
}

function roundSensor(val: unknown, decimals = 1): number | null {
  if (val === null || val === undefined) return null;
  const num = Number(val);
  if (!Number.isFinite(num)) return null;
  const factor = Math.pow(10, decimals);
  const rounded = Math.round(num * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

interface GrafanaFrame {
  schema?: {
    fields?: Array<{ name?: string; type?: string }>;
  };
  data?: {
    values?: Array<Array<unknown>>;
  };
}

interface GrafanaQueryResult {
  frames?: GrafanaFrame[];
}

export function parseGrafanaSeries(
  resultObj: GrafanaQueryResult | undefined
): HourlyPoint[] {
  const frames = resultObj?.frames ?? [];
  const pointsByMs = new Map<number, HourlyPoint>();

  for (const frame of frames) {
    const fields = frame.schema?.fields ?? [];
    const values = frame.data?.values ?? [];
    if (fields.length === 0 || values.length < 2) continue;

    let timeIdx = -1;
    let tmatIdx = -1;
    let rainIdx = -1;
    let soilIdx = -1;
    let latIdx = -1;
    let lonIdx = -1;
    let satIdx = -1;

    fields.forEach((f, idx) => {
      const fname = String(f.name ?? "").toLowerCase();
      const ftype = String(f.type ?? "").toLowerCase();
      if (fname === "time" || ftype === "time") {
        timeIdx = idx;
      } else if (fname === "tmat" || fname === "p01") {
        tmatIdx = idx;
      } else if (fname === "rain") {
        rainIdx = idx;
      } else if (fname === "soil") {
        soilIdx = idx;
      } else if (fname === "lat") {
        latIdx = idx;
      } else if (fname === "lon") {
        lonIdx = idx;
      } else if (fname === "sat") {
        satIdx = idx;
      }
    });

    if (timeIdx === -1 || timeIdx >= values.length) continue;
    const times = values[timeIdx] ?? [];

    for (let i = 0; i < times.length; i += 1) {
      const rawTs = times[i];
      if (rawTs === null || rawTs === undefined) continue;
      const tsMs = Number(rawTs);
      if (!Number.isFinite(tsMs) || tsMs <= 0) continue;

      const valueCm =
        tmatIdx >= 0 && tmatIdx < values.length
          ? roundSensor(values[tmatIdx][i], 1)
          : null;
      const rainMmHour =
        rainIdx >= 0 && rainIdx < values.length
          ? roundSensor(values[rainIdx][i], 1)
          : null;
      const soilMoisturePct =
        soilIdx >= 0 && soilIdx < values.length
          ? roundSensor(values[soilIdx][i], 1)
          : null;
      const latitude =
        latIdx >= 0 && latIdx < values.length
          ? roundSensor(values[latIdx][i], 6)
          : null;
      const longitude =
        lonIdx >= 0 && lonIdx < values.length
          ? roundSensor(values[lonIdx][i], 6)
          : null;
      const satRaw =
        satIdx >= 0 && satIdx < values.length
          ? roundSensor(values[satIdx][i], 0)
          : null;
      const satellites = satRaw !== null ? Math.round(satRaw) : null;

      if (
        valueCm === null &&
        rainMmHour === null &&
        soilMoisturePct === null &&
        latitude === null &&
        longitude === null &&
        satellites === null
      ) {
        continue;
      }

      const iso = new Date(tsMs).toISOString();
      pointsByMs.set(tsMs, {
        timestampIso: iso,
        timestampMs: tsMs,
        labelWib: formatCompactDatetimeId(iso),
        valueCm,
        rainMmHour,
        soilMoisturePct,
        latitude,
        longitude,
        satellites,
      });
    }
  }

  return Array.from(pointsByMs.values()).sort(
    (a, b) => a.timestampMs - b.timestampMs
  );
}

export function buildFourSensorSelect(
  measurement: string,
  imei: string,
  hourly: boolean
): string {
  if (hourly) {
    const selectFields = [
      'last("calc_water_table_B") * -1 AS "tmat"',
      'last("rain_mm_delta_hour") AS "rain"',
      'last("soil_moisture_pct") AS "soil"',
      'last("latitude") AS "lat"',
      'last("longitude") AS "lon"',
      'last("satellites") AS "sat"',
    ].join(", ");
    return `SELECT ${selectFields} FROM "${measurement}" WHERE ("imei"::tag = '${imei}') AND $timeFilter GROUP BY time(1h) fill(none)`;
  }

  const rawFields = [
    '"calc_water_table_B" * -1 AS "tmat"',
    '"rain_mm_delta_hour" AS "rain"',
    '"soil_moisture_pct" AS "soil"',
    '"latitude" AS "lat"',
    '"longitude" AS "lon"',
    '"satellites" AS "sat"',
  ].join(", ");
  return `SELECT ${rawFields} FROM "${measurement}" WHERE ("imei"::tag = '${imei}') AND $timeFilter ORDER BY time DESC LIMIT 10`;
}

async function queryBatchInflux(
  cfg: NetraConfig,
  datasource: GrafanaDatasource,
  fromMs: number,
  toMs: number,
  queries: Array<{ refId: string; query: string }>
): Promise<Record<string, GrafanaQueryResult>> {
  if (queries.length === 0) return {};

  const payload = {
    from: String(fromMs),
    to: String(toMs),
    queries: queries.map((q) => ({
      refId: q.refId,
      datasource,
      rawQuery: true,
      policy: "default",
      resultFormat: "table",
      query: q.query,
    })),
  };

  const resp = await netraFetch(cfg, "/api/ds/query?ds_type=influxdb", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });

  if (!resp.ok) {
    throw new Error(`Query InfluxDB Netra360 gagal (HTTP ${resp.status}).`);
  }

  const data = (await resp.json()) as {
    results?: Record<string, GrafanaQueryResult>;
  };
  if (!data || !data.results) {
    throw new Error("Respons /api/ds/query tidak memiliki field results.");
  }
  return data.results;
}

export async function fetchDashboardMetadata(options?: {
  forceRefresh?: boolean;
}): Promise<DashboardMetadata> {
  const cfg = getNetraConfig();
  const { value } = await getOrSetCache<DashboardMetadata>(
    `dashboard:meta:${cfg.dashboardUid}`,
    600,
    ["tmat-all"],
    async () => {
      const resp = await netraFetch(
        cfg,
        `/api/dashboards/uid/${encodeURIComponent(cfg.dashboardUid)}`,
        { method: "GET" }
      );
      if (!resp.ok) {
        throw new Error(
          `Gagal mengambil metadata dashboard Netra360 (HTTP ${resp.status}).`
        );
      }
      const body = (await resp.json()) as {
        dashboard?: GrafanaDashboardJson;
      };
      if (!body?.dashboard) {
        throw new Error("Metadata dashboard Netra360 kosong.");
      }
      return parseDashboardMetadata(body.dashboard, cfg.baseUrl, cfg.orgId);
    },
    options
  );
  return value;
}

function get7dQueryStartMs(checkTimeMs: number, lookbackDays: number): number {
  const parts = getWibParts(checkTimeMs);
  const midnightWibMs =
    Date.UTC(parts.year, parts.month - 1, parts.day) - WIB_OFFSET_MS;
  const availStartMs = midnightWibMs - 7 * 86_400_000;
  return Math.min(checkTimeMs - lookbackDays * 86_400_000, availStartMs);
}

/**
 * Fetches 7-day hourly data for all 57 stations (plus 5y fallback for empty stations),
 * cached for 5 minutes under tag "tmat-all".
 */
export async function fetchOverviewData(options?: {
  forceRefresh?: boolean;
}): Promise<OverviewPayload> {
  const cfg = getNetraConfig();
  const { value } = await getOrSetCache<OverviewPayload>(
    `overview:${cfg.dashboardUid}`,
    300,
    ["tmat-all"],
    async () => {
      const metadata = await fetchDashboardMetadata(options);
      const checkTimeMs = Date.now();
      const from7dMs = get7dQueryStartMs(checkTimeMs, cfg.lookbackDays);

      const stage1Queries = metadata.stations.map((st) => ({
        refId: st.imei,
        query: buildFourSensorSelect(metadata.measurement, st.imei, true),
      }));

      const stage1Results = await queryBatchInflux(
        cfg,
        metadata.datasource,
        from7dMs,
        checkTimeMs,
        stage1Queries
      );

      const seriesByImei = new Map<string, HourlyPoint[]>();
      const missingStations: StationMeta[] = [];

      for (const st of metadata.stations) {
        const parsed = parseGrafanaSeries(stage1Results[st.imei]);
        seriesByImei.set(st.imei, parsed);
        const hasValidPoint = parsed.some((p) => p.valueCm !== null);
        if (!hasValidPoint) {
          missingStations.push(st);
        }
      }

      const fallbackByImei = new Map<string, HourlyPoint | null>();
      if (missingStations.length > 0) {
        const from5yMs = checkTimeMs - 5 * 365 * 86_400_000;
        const fallbackQueries = missingStations.map((st) => ({
          refId: st.imei,
          query: buildFourSensorSelect(metadata.measurement, st.imei, false),
        }));
        const fallbackResults = await queryBatchInflux(
          cfg,
          metadata.datasource,
          from5yMs,
          checkTimeMs,
          fallbackQueries
        );

        for (const st of missingStations) {
          const pts = parseGrafanaSeries(fallbackResults[st.imei]);
          const latest =
            [...pts].reverse().find((p) => p.valueCm !== null) ??
            (pts.length > 0 ? pts[pts.length - 1] : null);
          fallbackByImei.set(st.imei, latest);
        }
      }

      const summaries: StationSummary[] = metadata.stations.map((st) => {
        const series = seriesByImei.get(st.imei) ?? [];
        const has7dTmat = series.some((p) => p.valueCm !== null);
        const fallbackPt = fallbackByImei.get(st.imei) ?? null;
        const sourceWindow: StationSummary["sourceWindow"] = has7dTmat
          ? "7d"
          : fallbackPt !== null
          ? "all_time"
          : "never";

        return buildStationSummary(
          st,
          series,
          fallbackPt,
          sourceWindow,
          checkTimeMs
        );
      });

      return buildOverviewPayload(summaries, checkTimeMs);
    },
    options
  );

  return value;
}

function getRangeStartMs(checkTimeMs: number, range: TimeRange): number {
  if (range === "24h") {
    return checkTimeMs - 24 * 3_600_000;
  }
  if (range === "30d") {
    return checkTimeMs - 30 * 86_400_000;
  }
  return get7dQueryStartMs(checkTimeMs, 7);
}

/**
 * Fetches hourly time series for one station and range ("24h" | "7d" | "30d"),
 * cached for 3 minutes under ["tmat-all", "tmat-station:<imei>"].
 */
export async function fetchStationSeries(
  imei: string,
  range: TimeRange,
  options?: { forceRefresh?: boolean }
): Promise<{
  station: StationSummary;
  series: HourlyPoint[];
  generatedAtIso: string;
  generatedAtWibLabel: string;
}> {
  const metadata = await fetchDashboardMetadata(options);
  const stationMeta = metadata.stations.find((s) => s.imei === imei);
  if (!stationMeta) {
    throw new StationNotFoundError(imei);
  }

  const overview = await fetchOverviewData(options);
  const overviewStation =
    overview.stations.find((s) => s.meta.imei === imei) ??
    buildStationSummary(stationMeta, [], null, "never", Date.now());

  const { value: series } = await getOrSetCache<HourlyPoint[]>(
    `station:series:${imei}:${range}`,
    180,
    ["tmat-all", `tmat-station:${imei}`],
    async () => {
      const cfg = getNetraConfig();
      const nowMs = Date.now();
      const fromMs = getRangeStartMs(nowMs, range);

      const results = await queryBatchInflux(
        cfg,
        metadata.datasource,
        fromMs,
        nowMs,
        [
          {
            refId: imei,
            query: buildFourSensorSelect(metadata.measurement, imei, true),
          },
        ]
      );

      let parsed = parseGrafanaSeries(results[imei]);
      if (parsed.length === 0) {
        const from5yMs = nowMs - 5 * 365 * 86_400_000;
        const fallbackResults = await queryBatchInflux(
          cfg,
          metadata.datasource,
          from5yMs,
          nowMs,
          [
            {
              refId: imei,
              query: buildFourSensorSelect(metadata.measurement, imei, false),
            },
          ]
        );
        parsed = parseGrafanaSeries(fallbackResults[imei]);
      }
      return parsed;
    },
    options
  );

  const nowMs = Date.now();
  return {
    station: overviewStation,
    series,
    generatedAtIso: new Date(nowMs).toISOString(),
    generatedAtWibLabel: formatDatetimeId(new Date(nowMs)),
  };
}

/**
 * Fetches hourly series for 2 to 4 stations in a single InfluxDB batch query,
 * cached for 3 minutes under tag "tmat-all".
 */
export async function fetchCompareSeries(
  imeis: string[],
  range: TimeRange,
  options?: { forceRefresh?: boolean }
): Promise<ComparePayload> {
  const uniqueImeis = Array.from(new Set(imeis.map((i) => i.trim()).filter(Boolean)));
  const metadata = await fetchDashboardMetadata(options);

  for (const imei of uniqueImeis) {
    if (!metadata.stations.some((s) => s.imei === imei)) {
      throw new StationNotFoundError(imei);
    }
  }

  const overview = await fetchOverviewData(options);
  const cacheKey = `compare:${[...uniqueImeis].sort().join(",")}:${range}`;

  const { value } = await getOrSetCache<ComparePayload>(
    cacheKey,
    180,
    ["tmat-all"],
    async () => {
      const cfg = getNetraConfig();
      const nowMs = Date.now();
      const fromMs = getRangeStartMs(nowMs, range);

      const queries = uniqueImeis.map((imei) => ({
        refId: imei,
        query: buildFourSensorSelect(metadata.measurement, imei, true),
      }));

      const batchResults = await queryBatchInflux(
        cfg,
        metadata.datasource,
        fromMs,
        nowMs,
        queries
      );

      const entries: CompareStationEntry[] = uniqueImeis.map((imei) => {
        const stSummary = overview.stations.find((s) => s.meta.imei === imei)!;
        const series = parseGrafanaSeries(batchResults[imei]);
        const metrics = computeHydrologyMetrics(series, range, stSummary.gps);
        return {
          station: stSummary,
          series,
          metrics,
        };
      });

      return {
        generatedAtIso: new Date(nowMs).toISOString(),
        generatedAtWibLabel: formatDatetimeId(new Date(nowMs)),
        range,
        stations: entries,
      };
    },
    options
  );

  return value;
}
