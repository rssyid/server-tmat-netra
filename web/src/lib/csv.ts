import { formatDecimalId, formatPercentId } from "./format-id";
import type {
  AnomalyItem,
  ComparePayload,
  FleetAnomalyRow,
  HourlyPoint,
  StationSummary,
  TmatZone,
} from "./types";

const UTF8_BOM = "\uFEFF";

function escapeCsvCell(raw: string | number | null | undefined): string {
  if (raw === null || raw === undefined) {
    return "";
  }
  const str = String(raw);
  if (
    str.includes(",") ||
    str.includes('"') ||
    str.includes("\n") ||
    str.includes("\r")
  ) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsvLine(cells: Array<string | number | null | undefined>): string {
  return cells.map(escapeCsvCell).join(",");
}

function classifyZoneForCsv(valueCm: number | null): TmatZone {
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

function formatNumberCsv(
  val: number | null | undefined,
  decimals = 1
): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return "";
  }
  const threshold = 0.5 * Math.pow(10, -decimals);
  const normalized = Math.abs(val) < threshold ? 0 : val;
  return normalized.toFixed(decimals);
}

/**
 * Builds a UTF-8 BOM CSV export of the monitored station directory.
 */
export function buildOverviewCsv(stations: StationSummary[]): string {
  const headers = [
    "PT",
    "Estate",
    "Blok",
    "Nama Stasiun",
    "IMEI",
    "Wilayah",
    "Status Kirim",
    "Perubahan 24 Jam",
    "Waktu Kirim Terakhir (WIB)",
    "Durasi Terakhir",
    "TMAT Terakhir (cm)",
    "Zona PP 57/2016",
    "Curah Hujan Terakhir (mm/jam)",
    "Hujan 24 Jam (mm)",
    "Hujan 7 Hari (mm)",
    "Kelembaban Tanah (%)",
    "Status GPS",
    "Satelit",
    "Latitude Aktif",
    "Longitude Aktif",
    "Ketersediaan 7 Hari (%)",
    "Jam Terisi 7 Hari",
    "Target Jam 7 Hari",
    "Anomali 7 Hari",
    "Tautan Netra360",
  ];

  const rows = stations.map((st) => {
    const gpsLabel = st.gps.isLocked
      ? "GPS aktif"
      : st.gps.coordSource === "reference"
      ? "Referensi Netra360"
      : "Belum ada koordinat";

    return toCsvLine([
      st.meta.pt,
      st.meta.estate,
      st.meta.block,
      st.meta.name,
      st.meta.imei,
      st.meta.region,
      st.status,
      st.changeLabel,
      st.lastTimestampWibLabel,
      st.durationText,
      formatNumberCsv(st.lastValueCm, 1),
      st.tmatZone,
      formatNumberCsv(st.lastRainMmHour, 1),
      formatNumberCsv(st.rain24hMm, 1),
      formatNumberCsv(st.rain7dMm, 1),
      formatNumberCsv(st.lastSoilMoisturePct, 1),
      gpsLabel,
      st.gps.satellites ?? "",
      st.gps.activeLat !== null ? st.gps.activeLat.toFixed(6) : "",
      st.gps.activeLng !== null ? st.gps.activeLng.toFixed(6) : "",
      formatNumberCsv(st.availabilityPct7d, 1),
      st.receivedHours7d,
      st.expectedHours7d,
      st.anomaliesCount7d,
      st.meta.singleViewUrl,
    ]);
  });

  return UTF8_BOM + [toCsvLine(headers), ...rows].join("\r\n");
}

/**
 * Builds a UTF-8 BOM CSV export of hourly sensor series for one station.
 */
export function buildStationSeriesCsv(
  station: StationSummary,
  series: HourlyPoint[]
): string {
  const headers = [
    "PT",
    "Estate",
    "Blok",
    "Nama Stasiun",
    "IMEI",
    "Waktu (WIB)",
    "Timestamp ISO",
    "TMAT (cm)",
    "TMAT Format Indonesia",
    "Zona PP 57/2016",
    "Curah Hujan (mm/jam)",
    "Kelembaban Tanah (%)",
    "Latitude",
    "Longitude",
    "Satelit",
  ];

  const rows = series.map((pt) =>
    toCsvLine([
      station.meta.pt,
      station.meta.estate,
      station.meta.block,
      station.meta.name,
      station.meta.imei,
      pt.labelWib,
      pt.timestampIso,
      formatNumberCsv(pt.valueCm, 1),
      pt.valueCm !== null ? formatDecimalId(pt.valueCm, 1) : "",
      classifyZoneForCsv(pt.valueCm),
      formatNumberCsv(pt.rainMmHour, 1),
      formatNumberCsv(pt.soilMoisturePct, 1),
      pt.latitude !== null ? pt.latitude.toFixed(6) : "",
      pt.longitude !== null ? pt.longitude.toFixed(6) : "",
      pt.satellites ?? "",
    ])
  );

  return UTF8_BOM + [toCsvLine(headers), ...rows].join("\r\n");
}

/**
 * Builds a UTF-8 BOM CSV export aligning hourly sensor readings across 2 to 4 compared stations.
 */
export function buildCompareCsv(payload: ComparePayload): string {
  const headers = ["Waktu (WIB)", "Timestamp ISO"];

  for (const entry of payload.stations) {
    const label = `${entry.station.meta.pt} ${entry.station.meta.estate} ${entry.station.meta.block} (${entry.station.meta.imei})`;
    headers.push(`${label} - TMAT (cm)`);
    headers.push(`${label} - Hujan (mm/jam)`);
    headers.push(`${label} - Kelembaban Tanah (%)`);
  }

  const timelineMap = new Map<
    number,
    { labelWib: string; timestampIso: string; byImei: Map<string, HourlyPoint> }
  >();

  for (const entry of payload.stations) {
    for (const pt of entry.series) {
      let bucket = timelineMap.get(pt.timestampMs);
      if (!bucket) {
        bucket = {
          labelWib: pt.labelWib,
          timestampIso: pt.timestampIso,
          byImei: new Map(),
        };
        timelineMap.set(pt.timestampMs, bucket);
      }
      bucket.byImei.set(entry.station.meta.imei, pt);
    }
  }

  const sortedTimestamps = Array.from(timelineMap.keys()).sort((a, b) => a - b);

  const rows = sortedTimestamps.map((ts) => {
    const bucket = timelineMap.get(ts)!;
    const cells: Array<string | number> = [bucket.labelWib, bucket.timestampIso];

    for (const entry of payload.stations) {
      const pt = bucket.byImei.get(entry.station.meta.imei);
      cells.push(formatNumberCsv(pt?.valueCm, 1));
      cells.push(formatNumberCsv(pt?.rainMmHour, 1));
      cells.push(formatNumberCsv(pt?.soilMoisturePct, 1));
    }

    return toCsvLine(cells);
  });

  // Include a clean summary row at the bottom for quick availability reference
  const summaryCells: string[] = [
    "Ringkasan Ketersediaan 7 Hari",
    payload.generatedAtWibLabel,
  ];
  for (const entry of payload.stations) {
    summaryCells.push(
      entry.metrics.latestCm !== null
        ? formatDecimalId(entry.metrics.latestCm, 1)
        : "Tidak ada"
    );
    summaryCells.push(formatNumberCsv(entry.metrics.totalRainMm, 1));
    summaryCells.push(formatPercentId(entry.station.availabilityPct7d));
  }

  return (
    UTF8_BOM +
    [toCsvLine(headers), ...rows, toCsvLine(summaryCells)].join("\r\n")
  );
}

const CSV_ANOMALY_KIND_LABELS: Record<AnomalyItem["kind"], string> = {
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

const CSV_ANOMALY_SEVERITY_LABELS: Record<AnomalyItem["severity"], string> = {
  critical: "Kritis",
  warning: "Peringatan",
  info: "Informasi",
};

/**
 * Builds a UTF-8 BOM CSV export of fleet anomaly events.
 */
export function buildAnomaliesCsv(rows: FleetAnomalyRow[]): string {
  const headers = [
    "Waktu (WIB)",
    "Timestamp",
    "Kode Stasiun",
    "Nama Alat",
    "PT / Perusahaan",
    "Kategori",
    "Level",
    "TMAT Awal (cm)",
    "TMAT Kejadian (cm)",
    "Perubahan (cm)",
    "Hujan (mm)",
    "Judul",
    "Detail",
    "Link Detail",
  ];

  const csvRows = rows.map(({ station, anomaly }) =>
    toCsvLine([
      anomaly.labelWib,
      anomaly.timestampIso,
      station.meta.imei,
      station.meta.name,
      station.meta.companyFull || station.meta.pt,
      CSV_ANOMALY_KIND_LABELS[anomaly.kind] ?? anomaly.kind,
      CSV_ANOMALY_SEVERITY_LABELS[anomaly.severity] ?? anomaly.severity,
      formatNumberCsv(anomaly.startValueCm, 1),
      formatNumberCsv(anomaly.valueCm, 1),
      formatNumberCsv(anomaly.deltaCm, 1),
      formatNumberCsv(anomaly.rainMm, 1),
      anomaly.title,
      anomaly.detail,
      station.meta.singleViewUrl,
    ])
  );

  return UTF8_BOM + [toCsvLine(headers), ...csvRows].join("\r\n");
}
