export type DeliveryStatus = "Aktif" | "Terlambat" | "Tidak kirim";

export type TmatZone =
  | "Sangat dangkal"
  | "Ideal"
  | "Kering"
  | "Belum ada data";

export type TimeRange = "24h" | "7d" | "30d";

export type ChangeLabel =
  | "Baru tidak kirim"
  | "Baru terlambat"
  | "Kembali aktif"
  | "Membaik"
  | "Masih tidak kirim"
  | "Masih terlambat"
  | "Tetap aktif"
  | "Alat baru"
  | "Data pertama";

export interface ReferenceCoords {
  lat: number;
  lng: number;
  precision: "station" | "estate" | "region";
  source: string;
  label?: string;
}

export interface StationMeta {
  name: string;
  imei: string;
  region: string;
  companyCode: string;
  companyFull: string;
  pt: string;
  estate: string;
  block: string;
  locationLabel: string;
  singleViewUrl: string;
  coords: ReferenceCoords | null;
}

export interface GpsStatus {
  lat: number | null;
  lng: number | null;
  satellites: number | null;
  isLocked: boolean;
  coordSource: "gps" | "reference" | "none";
  activeLat: number | null;
  activeLng: number | null;
  googleMapsUrl: string | null;
}

export interface HourlyPoint {
  timestampIso: string;
  timestampMs: number;
  labelWib: string;
  valueCm: number | null;
  rainMmHour: number | null;
  soilMoisturePct: number | null;
  latitude: number | null;
  longitude: number | null;
  satellites: number | null;
}

export interface AnomalyItem {
  id: string;
  timestampIso: string;
  labelWib: string;
  kind:
    | "gap"
    | "spike"
    | "drop"
    | "flatline"
    | "threshold"
    | "rain_no_response"
    | "gps_unlocked"
    | "rise_no_rain"
    | "drop_during_rain";
  severity: "info" | "warning" | "critical";
  title: string;
  detail: string;
  valueCm?: number | null;
  startValueCm?: number | null;
  deltaCm?: number | null;
  rainMm?: number | null;
  durationHours?: number | null;
}

export type AnomalyFilterKind = "all" | AnomalyItem["kind"];

export interface FleetAnomalyRow {
  station: StationSummary;
  anomaly: AnomalyItem;
}

export interface HydrologyMetrics {
  range: TimeRange;
  minCm: number | null;
  maxCm: number | null;
  avgCm: number | null;
  medianCm: number | null;
  latestCm: number | null;
  delta24hCm: number | null;
  deltaRangeCm: number | null;
  trendPerDayCm: number | null;
  trendDirection: "naik" | "turun" | "stabil" | "belum_ada_data";
  zone: TmatZone;
  totalPoints: number;
  expectedPoints: number;
  completenessPct: number;
  gapCount: number;
  maxGapHours: number;
  anomalyCount: number;
  anomalies: AnomalyItem[];
  totalRainMm: number;
  rainHours: number;
  peakRainMmHour: number;
  latestSoilMoisturePct: number | null;
  minSoilMoisturePct: number | null;
  maxSoilMoisturePct: number | null;
  avgSoilMoisturePct: number | null;
  rainResponseNote: string | null;
  latestSatellites: number | null;
}

export interface PlainAnalysisResult {
  ringkasanUtama: string;
  analisisHidrologi: string;
  catatanPerangkat: string;
  langkahLapangan: string[];
  source: "gemini" | "rule";
  model?: string;
  fallbackReason?: string;
  generatedAtIso: string;
}

export interface DailyCount {
  dateIso: string;
  count: number;
}

export interface DailyRain {
  dateIso: string;
  rainMm: number | null;
}

export interface StationSummary {
  meta: StationMeta;
  status: DeliveryStatus;
  changeLabel: ChangeLabel;
  lastTimestampIso: string | null;
  lastTimestampWibLabel: string;
  ageHours: number | null;
  durationText: string;
  lastValueCm: number | null;
  tmatZone: TmatZone;
  sourceWindow: "7d" | "all_time" | "never";
  receivedHours7d: number;
  expectedHours7d: number;
  availabilityPct7d: number;
  dailyCounts7d: DailyCount[];
  sparkline24h?: HourlyPoint[];
  lastRainMmHour: number | null;
  rain24hMm: number;
  rain7dMm: number;
  dailyRain7dMm?: DailyRain[];
  lastSoilMoisturePct: number | null;
  gps: GpsStatus;
  anomaliesCount7d: number;
  anomalies7d: AnomalyItem[];
  hasFlatline7d: boolean;
}

export interface PtSummary {
  pt: string;
  companyFull: string;
  region: string;
  total: number;
  aktif: number;
  terlambat: number;
  tidakKirim: number;
  avgAvailabilityPct7d: number;
  avgTmatCm: number | null;
  minTmatCm: number | null;
  maxTmatCm: number | null;
  coords: ReferenceCoords;
  dryCount: number;
  idealCount: number;
  wetCount: number;
  totalRain7dMm: number;
  avgSoilMoisturePct: number | null;
  gpsLockedCount: number;
}

export interface OverviewTotals {
  total: number;
  aktif: number;
  terlambat: number;
  tidakKirim: number;
  avgAvailabilityPct7d: number;
  avgTmatCm: number | null;
  dryCount: number;
  idealCount: number;
  wetCount: number;
  noDataCount: number;
  rainActive24hCount: number;
  gpsLockedCount: number;
  gpsUnlockedCount: number;
  totalAnomalies7d: number;
  affectedStations7d: number;
  riseNoRainCount7d: number;
  dropDuringRainCount7d: number;
}

export interface OverviewHighlights {
  newlyOffline: StationSummary[];
  newlyLate: StationSummary[];
  recovered: StationSummary[];
}

export interface OverviewPayload {
  generatedAtIso: string;
  generatedAtWibLabel: string;
  range: TimeRange;
  totals: OverviewTotals;
  stations: StationSummary[];
  ptSummaries: PtSummary[];
  highlights: OverviewHighlights;
  stale?: boolean;
  cooldownRemainingSec?: number;
}

export interface StationDetailPayload {
  generatedAtIso: string;
  generatedAtWibLabel: string;
  range: TimeRange;
  station: StationSummary;
  series: HourlyPoint[];
  metrics: HydrologyMetrics;
  analysis: PlainAnalysisResult;
}

export interface CompareStationEntry {
  station: StationSummary;
  series: HourlyPoint[];
  metrics: HydrologyMetrics;
}

export interface ComparePayload {
  generatedAtIso: string;
  generatedAtWibLabel: string;
  range: TimeRange;
  stations: CompareStationEntry[];
}

export interface AnalysisRequest {
  imei?: string;
  imeis?: string[];
  range: TimeRange;
  mode?: "station" | "compare" | "overview" | "anomalies";
  forceRefresh?: boolean;
}

export interface AnalysisResponse {
  ok: boolean;
  analysis: PlainAnalysisResult;
  cached?: boolean;
  error?: string;
}
