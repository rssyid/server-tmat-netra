import { describe, expect, it } from "vitest";
import { computeHydrologyMetrics, resolveGpsStatus } from "../analysis";
import {
  buildAnomaliesCsv,
  buildCompareCsv,
  buildOverviewCsv,
  buildStationSeriesCsv,
} from "../csv";
import type {
  AnomalyItem,
  ComparePayload,
  FleetAnomalyRow,
  HourlyPoint,
  StationSummary,
} from "../types";

const SAMPLE_SERIES: HourlyPoint[] = [
  {
    timestampIso: "2026-12-15T00:00:00.000Z",
    timestampMs: Date.parse("2026-12-15T00:00:00.000Z"),
    labelWib: "15 Des, 07.00",
    valueCm: -32.8,
    rainMmHour: 2.5,
    soilMoisturePct: 66.8,
    latitude: -1.23456,
    longitude: 109.65432,
    satellites: 8,
  },
];

function makeStation(
  pt: string,
  estate: string,
  block: string,
  imei: string
): StationSummary {
  return {
    meta: {
      name: `${estate} - ${block}`,
      imei,
      region: "Kalbar",
      companyCode: pt,
      companyFull: `${pt} - PT Contoh, Tbk`,
      pt,
      estate,
      block,
      locationLabel: `${pt} · ${estate} · Blok ${block}`,
      singleViewUrl: `https://datalab.netra360.id/d/tmat-kpn-single/tmat-single-view?orgId=19&var-station=${imei}`,
      coords: {
        lat: -1.23456,
        lng: 109.65432,
        precision: "station",
        source: "Netra360 Panel 40",
      },
    },
    status: "Aktif",
    changeLabel: "Tetap aktif",
    lastTimestampIso: "2026-12-15T00:00:00.000Z",
    lastTimestampWibLabel: "15 Desember 2026 pukul 07.00 WIB",
    ageHours: 0.5,
    durationText: "30 menit",
    lastValueCm: -32.8,
    tmatZone: "Ideal",
    sourceWindow: "7d",
    receivedHours7d: 160,
    expectedHours7d: 168,
    availabilityPct7d: 95.2,
    dailyCounts7d: [{ dateIso: "2026-12-14", count: 24 }],
    lastRainMmHour: 2.5,
    rain24hMm: 10.0,
    rain7dMm: 24.5,
    lastSoilMoisturePct: 66.8,
    gps: resolveGpsStatus(SAMPLE_SERIES, null),
    anomaliesCount7d: 0,
    anomalies7d: [],
    hasFlatline7d: false,
  };
}

describe("CSV export builders (UTF-8 BOM & RFC 4180 escaping)", () => {
  it("builds overview CSV with UTF-8 BOM, headers, and proper comma escaping", () => {
    const st = makeStation("PLD", 'PLDK "Utama"', "D28, Timur", "865800051111111");
    const csv = buildOverviewCsv([st]);

    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain("PT,Estate,Blok,Nama Stasiun,IMEI");
    expect(lines[1]).toContain('"PLDK ""Utama"""');
    expect(lines[1]).toContain('"D28, Timur"');
    expect(lines[1]).toContain("-32.8");
  });

  it("builds station hourly series CSV with UTF-8 BOM and all 4 sensor columns", () => {
    const st = makeStation("BAS", "BAS", "A07", "865800052222222");
    const csv = buildStationSeriesCsv(st, SAMPLE_SERIES);

    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toContain(
      "TMAT (cm),TMAT Format Indonesia,Zona PP 57/2016,Curah Hujan (mm/jam),Kelembaban Tanah (%)"
    );
    expect(lines[1]).toContain('"-32,8"');
    expect(lines[1]).toContain("Ideal");
    expect(lines[1]).toContain("66.8");
  });

  it("builds multi-station compare CSV aligned by timestamp", () => {
    const st1 = makeStation("PLD", "PLDK", "D28", "865800051111111");
    const st2 = makeStation("BAS", "BAS", "A07", "865800052222222");
    const payload: ComparePayload = {
      generatedAtIso: "2026-12-15T00:00:00.000Z",
      generatedAtWibLabel: "15 Desember 2026 pukul 07.00 WIB",
      range: "7d",
      stations: [
        {
          station: st1,
          series: SAMPLE_SERIES,
          metrics: computeHydrologyMetrics(SAMPLE_SERIES, "7d", st1.gps),
        },
        {
          station: st2,
          series: SAMPLE_SERIES,
          metrics: computeHydrologyMetrics(SAMPLE_SERIES, "7d", st2.gps),
        },
      ],
    };

    const csv = buildCompareCsv(payload);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines).toHaveLength(3); // header + 1 timestamp row + 1 summary row
    expect(lines[0]).toContain("PLD PLDK D28 (865800051111111) - TMAT (cm)");
    expect(lines[0]).toContain("BAS BAS A07 (865800052222222) - Kelembaban Tanah (%)");
  });

  it("builds fleet anomalies CSV with BOM, headers, and escaped fields", () => {
    const st = makeStation("PLD", "PLDK", "D28", "865800051111111");
    const anomaly: AnomalyItem = {
      id: "rise-no-rain-1",
      timestampIso: "2026-12-15T06:00:00.000Z",
      labelWib: "15 Des, 13.00",
      kind: "rise_no_rain",
      severity: "critical",
      title: 'TMAT naik tanpa hujan, "prioritas"',
      detail: "TMAT naik 12,5 cm dalam 4 jam tanpa hujan.",
      startValueCm: -38.0,
      valueCm: -25.5,
      deltaCm: 12.5,
      rainMm: 0.0,
    };
    const rows: FleetAnomalyRow[] = [{ station: st, anomaly }];

    const csv = buildAnomaliesCsv(rows);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const lines = csv.slice(1).split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[0]).toBe(
      "Waktu (WIB),Timestamp,Kode Stasiun,Nama Alat,PT / Perusahaan,Kategori,Level,TMAT Awal (cm),TMAT Kejadian (cm),Perubahan (cm),Hujan (mm),Judul,Detail,Link Detail"
    );
    expect(lines[1]).toContain("865800051111111");
    expect(lines[1]).toContain("Naik tanpa hujan");
    expect(lines[1]).toContain("Kritis");
    expect(lines[1]).toContain("-38.0,-25.5,12.5,0.0");
    expect(lines[1]).toContain('"TMAT naik tanpa hujan, ""prioritas"""');

    const emptyCsv = buildAnomaliesCsv([]);
    expect(emptyCsv.startsWith("\uFEFF")).toBe(true);
    expect(emptyCsv.slice(1).split("\r\n")).toHaveLength(1);
  });
});
