import { beforeEach, describe, expect, it, vi } from "vitest";

const generateContentMock = vi.hoisted(() => vi.fn());

vi.mock("server-only", () => ({}));
vi.mock("@google/genai", () => ({
  Type: {
    OBJECT: "OBJECT",
    STRING: "STRING",
    ARRAY: "ARRAY",
  },
  ThinkingLevel: {
    THINKING_LEVEL_UNSPECIFIED: "THINKING_LEVEL_UNSPECIFIED",
    MINIMAL: "MINIMAL",
    LOW: "LOW",
    MEDIUM: "MEDIUM",
    HIGH: "HIGH",
  },
  GoogleGenAI: vi.fn().mockImplementation(() => ({
    models: {
      generateContent: generateContentMock,
    },
  })),
}));

import {
  buildDeterministicAnomaliesAnalysis,
  buildDeterministicOverviewAnalysis,
  buildOverviewPayload,
  buildPtSummaries,
  buildStationSummary,
  classifyDeliveryStatus,
  classifyTmatZone,
  computeChangeLabel,
  computeDailyCounts7d,
  computeHydrologyMetrics,
  flattenFleetAnomalies,
  infer24hChangeLabel,
  resolveGpsStatus,
} from "../analysis";
import { invalidateAllTmatCache, resetMemoryCacheForTests } from "../cache";
import {
  extractJsonPayload,
  generateAnomaliesAnalysis,
  generateOverviewAnalysis,
  generateStationAnalysis,
  normalizeSignedNumbers,
  sanitizePlainIndonesian,
} from "../gemini-analyst";
import type { HourlyPoint, PlainAnalysisResult, StationMeta } from "../types";

function expectNoEmDash(analysis: PlainAnalysisResult): void {
  expect(analysis.ringkasanUtama).not.toContain("\u2014");
  expect(analysis.analisisHidrologi).not.toContain("\u2014");
  expect(analysis.catatanPerangkat).not.toContain("\u2014");
  for (const step of analysis.langkahLapangan) {
    expect(step).not.toContain("\u2014");
  }
  if (analysis.fallbackReason) {
    expect(analysis.fallbackReason).not.toContain("\u2014");
  }
}

const BASE_META: StationMeta = {
  name: "PLDK - D28",
  imei: "865800051111111",
  region: "Kalbar",
  companyCode: "PLD",
  companyFull: "PLD - PT Putra Lirik Domas",
  pt: "PLD",
  estate: "PLDK",
  block: "D28",
  locationLabel: "PLD · PLDK · Blok D28",
  singleViewUrl:
    "https://datalab.netra360.id/d/tmat-kpn-single/tmat-single-view?orgId=19&var-station=865800051111111",
  coords: {
    lat: -1.25,
    lng: 109.55,
    precision: "station",
    source: "Netra360 Panel 40",
  },
};

function makePoint(
  iso: string,
  overrides: Partial<HourlyPoint> = {}
): HourlyPoint {
  const ts = new Date(iso).getTime();
  return {
    timestampIso: new Date(ts).toISOString(),
    timestampMs: ts,
    labelWib: "15 Des, 00.00",
    valueCm: -25,
    rainMmHour: 0,
    soilMoisturePct: 62,
    latitude: -1.25,
    longitude: 109.55,
    satellites: 7,
    ...overrides,
  };
}

describe("PP 57/2016 zones, delivery status, and 24h change detection", () => {
  it("classifies PP 57/2016 TMAT zones accurately", () => {
    expect(classifyTmatZone(-5)).toBe("Sangat dangkal");
    expect(classifyTmatZone(-10)).toBe("Ideal");
    expect(classifyTmatZone(-32.8)).toBe("Ideal");
    expect(classifyTmatZone(-40)).toBe("Ideal");
    expect(classifyTmatZone(-40.1)).toBe("Kering");
    expect(classifyTmatZone(null)).toBe("Belum ada data");
  });

  it("classifies delivery status using 3h and 24h thresholds", () => {
    expect(classifyDeliveryStatus(0.5, 3, 24)).toBe("Aktif");
    expect(classifyDeliveryStatus(3, 3, 24)).toBe("Aktif");
    expect(classifyDeliveryStatus(3.1, 3, 24)).toBe("Terlambat");
    expect(classifyDeliveryStatus(24, 3, 24)).toBe("Terlambat");
    expect(classifyDeliveryStatus(24.1, 3, 24)).toBe("Tidak kirim");
    expect(classifyDeliveryStatus(null, 3, 24)).toBe("Tidak kirim");
  });

  it("computes all 24h transition labels cleanly", () => {
    expect(computeChangeLabel(null, "Aktif", false)).toBe("Data pertama");
    expect(computeChangeLabel("Aktif", "Tidak kirim", true)).toBe(
      "Baru tidak kirim"
    );
    expect(computeChangeLabel("Tidak kirim", "Tidak kirim", true)).toBe(
      "Masih tidak kirim"
    );
    expect(computeChangeLabel("Aktif", "Terlambat", true)).toBe(
      "Baru terlambat"
    );
    expect(computeChangeLabel("Terlambat", "Terlambat", true)).toBe(
      "Masih terlambat"
    );
    expect(computeChangeLabel("Tidak kirim", "Aktif", true)).toBe(
      "Kembali aktif"
    );
    expect(computeChangeLabel("Aktif", "Aktif", true)).toBe("Tetap aktif");
  });

  it("infers 24h change label from hourly series", () => {
    const checkMs = new Date("2026-12-15T12:00:00+07:00").getTime();
    // Last point was 25h before checkMs (meaning at T-24h it was 1h old -> Aktif, now 25h old -> Tidak kirim)
    const series = [makePoint("2026-12-14T11:00:00+07:00")];
    expect(infer24hChangeLabel(series, checkMs, "Tidak kirim", 3, 24)).toBe(
      "Baru tidak kirim"
    );
  });
});

describe("7d calendar availability [D-7, D-1]", () => {
  it("counts unique WIB hours across [D-7, D-1] out of 168h and ignores D readings", () => {
    const checkMs = new Date("2026-12-15T09:00:00+07:00").getTime();
    const series: HourlyPoint[] = [
      // D-8 (should be ignored)
      makePoint("2026-12-07T23:00:00+07:00"),
      // D-7 (2 unique hours + 1 duplicate hour)
      makePoint("2026-12-08T00:00:00+07:00"),
      makePoint("2026-12-08T00:30:00+07:00"),
      makePoint("2026-12-08T01:00:00+07:00"),
      // D-1 (1 hour)
      makePoint("2026-12-14T22:00:00+07:00"),
      // D (today, should be ignored from [D-7, D-1])
      makePoint("2026-12-15T01:00:00+07:00"),
    ];

    const res = computeDailyCounts7d(series, checkMs);
    expect(res.dailyCounts7d).toHaveLength(7);
    expect(res.dailyCounts7d[0]).toEqual({ dateIso: "2026-12-08", count: 2 });
    expect(res.dailyCounts7d[6]).toEqual({ dateIso: "2026-12-14", count: 1 });
    expect(res.receivedHours7d).toBe(3);
    expect(res.expectedHours7d).toBe(168);
    expect(res.availabilityPct7d).toBe(1.8);
  });
});

describe("Hydrology metrics, rain response, GPS fallback, and anomaly detections", () => {
  it("detects flatline (>= 12h), spike/drop (> 15 cm), gap (> 6h), rain_no_response, and gps_unlocked", () => {
    const startMs = new Date("2026-12-10T00:00:00+07:00").getTime();
    const series: HourlyPoint[] = [];

    // 13 hours of identical TMAT = -25 cm (flatline), with 12 mm rain on hours 2..3 (no TMAT shift!)
    for (let h = 0; h < 13; h += 1) {
      const ts = startMs + h * 3_600_000;
      series.push(
        makePoint(new Date(ts).toISOString(), {
          valueCm: -25,
          rainMmHour: h === 2 || h === 3 ? 6.5 : 0,
          latitude: 0,
          longitude: 0,
          satellites: 0,
        })
      );
    }

    // Single-hour spike of +20 cm at h=13 (-25 -> -5)
    series.push(
      makePoint(new Date(startMs + 13 * 3_600_000).toISOString(), {
        valueCm: -5,
        latitude: 0,
        longitude: 0,
        satellites: 0,
      })
    );

    // Gap of 8 hours -> h=21 with sudden drop of -40 cm (-5 -> -45, though gap is > 6h so drop is only on <=1.5h steps; add 1h drop at h=22)
    series.push(
      makePoint(new Date(startMs + 21 * 3_600_000).toISOString(), {
        valueCm: -20,
        latitude: 0,
        longitude: 0,
        satellites: 0,
      })
    );
    series.push(
      makePoint(new Date(startMs + 22 * 3_600_000).toISOString(), {
        valueCm: -45,
        latitude: 0,
        longitude: 0,
        satellites: 0,
      })
    );

    const gps = resolveGpsStatus(series, BASE_META.coords);
    expect(gps.isLocked).toBe(false);
    expect(gps.coordSource).toBe("reference");
    expect(gps.activeLat).toBe(-1.25);
    expect(gps.activeLng).toBe(109.55);

    const metrics = computeHydrologyMetrics(series, "7d", gps);
    const kinds = new Set(metrics.anomalies.map((a) => a.kind));

    expect(kinds.has("flatline")).toBe(true);
    expect(kinds.has("rain_no_response")).toBe(true);
    expect(kinds.has("spike")).toBe(true);
    expect(kinds.has("gap")).toBe(true);
    expect(kinds.has("drop")).toBe(true);
    expect(kinds.has("gps_unlocked")).toBe(true);
    expect(kinds.has("threshold")).toBe(true);
    expect(metrics.totalRainMm).toBe(13);
    expect(metrics.rainHours).toBe(2);
    expect(metrics.zone).toBe("Kering");
  });

  it("uses live GPS coordinates when satellites > 0 and non-zero coordinates", () => {
    const series = [
      makePoint("2026-12-15T00:00:00+07:00", {
        latitude: -1.3001,
        longitude: 109.6002,
        satellites: 9,
      }),
    ];
    const gps = resolveGpsStatus(series, BASE_META.coords);
    expect(gps.isLocked).toBe(true);
    expect(gps.coordSource).toBe("gps");
    expect(gps.activeLat).toBe(-1.3001);
    expect(gps.activeLng).toBe(109.6002);
  });

  it("computes linear regression trend directions (naik, turun, stabil)", () => {
    const baseMs = new Date("2026-12-10T00:00:00+07:00").getTime();
    const rising = Array.from({ length: 25 }, (_, i) =>
      makePoint(new Date(baseMs + i * 3_600_000).toISOString(), {
        valueCm: -30 + i * 0.2,
      })
    );
    const gps = resolveGpsStatus(rising, BASE_META.coords);
    const mRising = computeHydrologyMetrics(rising, "24h", gps);
    expect(mRising.trendDirection).toBe("naik");
    expect(mRising.trendPerDayCm).toBeGreaterThan(0.5);

    const flat = Array.from({ length: 25 }, (_, i) =>
      makePoint(new Date(baseMs + i * 3_600_000).toISOString(), {
        valueCm: -25,
      })
    );
    const mFlat = computeHydrologyMetrics(flat, "24h", gps);
    expect(mFlat.trendDirection).toBe("stabil");
  });

  it("detects rise_no_rain (>= +5 cm in 1..6h with <= 0.5 mm rain), deduplicates within 12h keeping peak, and ignores missing rain", () => {
    const startMs = new Date("2026-12-10T00:00:00+07:00").getTime();
    const gps = resolveGpsStatus([], BASE_META.coords);

    // Case A: valid rise_no_rain rising across h=14..18 (+7 cm then +13 cm) -> deduplicated to peak +13 cm (critical)
    const seriesA: HourlyPoint[] = [];
    for (let h = 0; h < 20; h += 1) {
      let valueCm = -30;
      if (h === 15) valueCm = -24; // +6 cm (warning)
      if (h === 16) valueCm = -20; // +10 cm (warning)
      if (h === 17) valueCm = -17; // +13 cm (critical, peak)
      if (h === 18) valueCm = -19;
      seriesA.push(
        makePoint(new Date(startMs + h * 3_600_000).toISOString(), {
          valueCm,
          rainMmHour: 0,
        })
      );
    }
    const mA = computeHydrologyMetrics(seriesA, "7d", gps);
    const riseEventsA = mA.anomalies.filter((a) => a.kind === "rise_no_rain");
    expect(riseEventsA).toHaveLength(1);
    expect(riseEventsA[0].severity).toBe("critical");
    expect(riseEventsA[0].startValueCm).toBe(-30);
    expect(riseEventsA[0].valueCm).toBe(-17);
    expect(riseEventsA[0].deltaCm).toBe(13);
    expect(riseEventsA[0].rainMm).toBe(0);
    expect(riseEventsA[0].title).not.toContain("\u2014");
    expect(riseEventsA[0].detail).not.toContain("\u2014");

    // Case B: missing rain (all null rainMmHour) must NOT trigger rise_no_rain
    const seriesMissingRain = seriesA.map((pt) => ({
      ...pt,
      rainMmHour: null,
    }));
    const mMissing = computeHydrologyMetrics(seriesMissingRain, "7d", gps);
    expect(mMissing.anomalies.some((a) => a.kind === "rise_no_rain")).toBe(false);

    // Case C: rain > 0.5 mm before rise must NOT trigger rise_no_rain
    const seriesRainy = seriesA.map((pt, idx) => ({
      ...pt,
      rainMmHour: idx === 10 ? 1.2 : 0,
    }));
    const mRainy = computeHydrologyMetrics(seriesRainy, "7d", gps);
    expect(mRainy.anomalies.some((a) => a.kind === "rise_no_rain")).toBe(false);
  });

  it("detects drop_during_rain on rain clusters, ignores normal post-rain rise, and avoids redundant events", () => {
    const startMs = new Date("2026-12-10T00:00:00+07:00").getTime();
    const gps = resolveGpsStatus([], BASE_META.coords);

    // Case A: cluster of 16 mm rain (critical by rainSum >= 15), TMAT drops -4.5 cm and stays below base + 1
    const seriesDrop: HourlyPoint[] = [];
    for (let h = 0; h < 12; h += 1) {
      let valueCm = -20;
      let rainMmHour = 0;
      if (h === 3) {
        rainMmHour = 8;
        valueCm = -20;
      } else if (h === 4) {
        rainMmHour = 8;
        valueCm = -23;
      } else if (h === 5) {
        valueCm = -24.5;
      } else if (h >= 6) {
        valueCm = -22;
      }
      seriesDrop.push(
        makePoint(new Date(startMs + h * 3_600_000).toISOString(), {
          valueCm,
          rainMmHour,
        })
      );
    }
    const mDrop = computeHydrologyMetrics(seriesDrop, "7d", gps);
    const dropEvents = mDrop.anomalies.filter(
      (a) => a.kind === "drop_during_rain"
    );
    expect(dropEvents).toHaveLength(1);
    expect(dropEvents[0].severity).toBe("critical");
    expect(dropEvents[0].startValueCm).toBe(-20);
    expect(dropEvents[0].valueCm).toBe(-24.5);
    expect(dropEvents[0].deltaCm).toBe(-4.5);
    expect(dropEvents[0].rainMm).toBe(16);
    expect(dropEvents[0].timestampIso).toBe(seriesDrop[5].timestampIso);

    // Case B: temporary -3.5 cm dip followed by +2.0 cm post-rain rise (maxAfter - base >= 1.0) -> NOT drop_during_rain
    const seriesRecovery = seriesDrop.map((pt, idx) =>
      idx === 7 ? { ...pt, valueCm: -18 } : pt
    );
    const mRecovery = computeHydrologyMetrics(seriesRecovery, "7d", gps);
    expect(
      mRecovery.anomalies.some((a) => a.kind === "drop_during_rain")
    ).toBe(false);

    // Case C: prolonged continuous rain spanning 8h (h=2..9) does not emit duplicate drop_during_rain
    const seriesLongRain: HourlyPoint[] = [];
    for (let h = 0; h < 16; h += 1) {
      const rainMmHour = h >= 2 && h <= 9 ? 2 : 0;
      const valueCm = h <= 2 ? -20 : h === 6 ? -26 : -24;
      seriesLongRain.push(
        makePoint(new Date(startMs + h * 3_600_000).toISOString(), {
          valueCm,
          rainMmHour,
        })
      );
    }
    const mLong = computeHydrologyMetrics(seriesLongRain, "7d", gps);
    expect(
      mLong.anomalies.filter((a) => a.kind === "drop_during_rain")
    ).toHaveLength(1);
  });

  it("populates anomalies7d, overview anomaly totals, fleet flattening sort order, and deterministic anomalies analysis", () => {
    const checkMs = new Date("2026-12-15T12:00:00+07:00").getTime();
    const startMs = checkMs - 20 * 3_600_000;

    // Station 1: has rise_no_rain (critical, +14 cm)
    const series1 = Array.from({ length: 12 }, (_, h) =>
      makePoint(new Date(startMs + h * 3_600_000).toISOString(), {
        valueCm: h >= 5 ? -16 : -30,
        rainMmHour: 0,
      })
    );
    const st1 = buildStationSummary(BASE_META, series1, null, "7d", checkMs);
    expect(st1.anomalies7d.some((a) => a.kind === "rise_no_rain")).toBe(true);

    // Station 2: has drop_during_rain (warning, -4 cm with 8 mm rain)
    const meta2: StationMeta = {
      ...BASE_META,
      imei: "865800052222222",
      name: "PLDK - D29",
      block: "D29",
    };
    const series2 = Array.from({ length: 12 }, (_, h) =>
      makePoint(new Date(startMs + h * 3_600_000).toISOString(), {
        valueCm: h >= 4 ? -24 : -20,
        rainMmHour: h === 3 || h === 4 ? 4 : 0,
      })
    );
    const st2 = buildStationSummary(meta2, series2, null, "7d", checkMs);
    expect(st2.anomalies7d.some((a) => a.kind === "drop_during_rain")).toBe(true);

    const overview = buildOverviewPayload([st1, st2], checkMs);
    expect(overview.totals.totalAnomalies7d).toBe(
      st1.anomalies7d.length + st2.anomalies7d.length
    );
    expect(overview.totals.affectedStations7d).toBe(2);
    expect(overview.totals.riseNoRainCount7d).toBe(1);
    expect(overview.totals.dropDuringRainCount7d).toBe(1);

    const flat = flattenFleetAnomalies(overview.stations);
    expect(flat.length).toBe(overview.totals.totalAnomalies7d);
    expect(flat[0].anomaly.severity).toBe("critical");

    const detAnomalies = buildDeterministicAnomaliesAnalysis(overview);
    expectNoEmDash(detAnomalies);
    expect(detAnomalies.ringkasanUtama).toContain(
      String(overview.totals.totalAnomalies7d)
    );
    expect(detAnomalies.analisisHidrologi).toContain("naik tanpa hujan");
    expect(detAnomalies.analisisHidrologi).toContain("turun saat hujan");
    expect(detAnomalies.langkahLapangan.length).toBeGreaterThan(0);

    // Ensure buildDeterministicAnomaliesAnalysis reports true max rise & min drop even when smaller events are newer
    const meta3: StationMeta = {
      ...BASE_META,
      imei: "865800053333333",
      name: "PLDK - D30",
      block: "D30",
    };
    const meta4: StationMeta = {
      ...BASE_META,
      imei: "865800054444444",
      name: "PLDK - D31",
      block: "D31",
    };
    const olderBigRise = buildStationSummary(
      meta3,
      Array.from({ length: 10 }, (_, h) =>
        makePoint(new Date(checkMs - (48 - h) * 3_600_000).toISOString(), {
          valueCm: h >= 4 ? -15 : -50, // +35 cm rise
          rainMmHour: 0,
        })
      ),
      null,
      "7d",
      checkMs
    );
    const newerSmallRise = buildStationSummary(
      BASE_META,
      Array.from({ length: 10 }, (_, h) =>
        makePoint(new Date(checkMs - (12 - h) * 3_600_000).toISOString(), {
          valueCm: h >= 4 ? -18 : -32, // +14 cm rise (newer critical)
          rainMmHour: 0,
        })
      ),
      null,
      "7d",
      checkMs
    );
    const olderDeepDrop = buildStationSummary(
      meta4,
      Array.from({ length: 10 }, (_, h) =>
        makePoint(new Date(checkMs - (48 - h) * 3_600_000).toISOString(), {
          valueCm: h >= 4 ? -32 : -20, // -12 cm drop (older critical)
          rainMmHour: h === 3 || h === 4 ? 8 : 0,
        })
      ),
      null,
      "7d",
      checkMs
    );
    const newerShallowDrop = buildStationSummary(
      meta2,
      Array.from({ length: 10 }, (_, h) =>
        makePoint(new Date(checkMs - (12 - h) * 3_600_000).toISOString(), {
          valueCm: h >= 4 ? -28 : -20, // -8 cm drop (newer critical)
          rainMmHour: h === 3 || h === 4 ? 8 : 0,
        })
      ),
      null,
      "7d",
      checkMs
    );

    const overviewPeak = buildOverviewPayload(
      [olderBigRise, newerSmallRise, olderDeepDrop, newerShallowDrop],
      checkMs
    );
    const detPeak = buildDeterministicAnomaliesAnalysis(overviewPeak);
    expect(detPeak.analisisHidrologi).toContain("D30 sebesar +35,0 cm");
    expect(detPeak.analisisHidrologi).toContain("D31 sebesar -12,0 cm");
  });
});

describe("Bahasa Indonesia polos sanitizer, Gemini fallback, and cache cooldown", () => {
  beforeEach(() => {
    resetMemoryCacheForTests();
    generateContentMock.mockReset();
  });

  it("sanitizePlainIndonesian removes em dashes, normalizes %, and cleans Latin abbreviations", () => {
    const dirty =
      "TMAT turun \u2014 sekitar 66,8 % -- perlu dicek mis. sumbatan dll. & baterai";
    const clean = sanitizePlainIndonesian(dirty);
    expect(clean).not.toContain("\u2014");
    expect(clean).not.toContain("--");
    expect(clean).not.toContain("&");
    expect(clean).not.toMatch(/\bmis\./i);
    expect(clean).not.toMatch(/\bdll\./i);
    expect(clean).toContain("66,8%");
    expect(clean).toContain("misalnya");
    expect(clean).toContain("dan lainnya");
    expect(clean).toContain("dan baterai");
  });

  it("sanitizePlainIndonesian converts spelled-out Indonesian count words to numeric digits while keeping idioms intact", () => {
    const input =
      "Sebanyak dua alat tidak kirim selama tiga hari, lima puluh tujuh stasiun dipantau dua puluh empat jam dan satu satelit. Salah satu blok tetap dipantau rutin dua kali.";
    const clean = sanitizePlainIndonesian(input);
    expect(clean).toBe(
      "Sebanyak 2 alat tidak kirim selama 3 hari, 57 stasiun dipantau 24 jam dan 1 satelit. Salah satu blok tetap dipantau rutin 2 kali."
    );
  });

  it("sanitizePlainIndonesian converts spelled-out negative and positive words to signed symbols attached to digits", () => {
    const exactCase =
      "Blok K67 berada pada zona kering dengan TMAT minus 45,1 cm dan melewati ambang batas PP 57/2016. Blok G72 berada pada zona ideal dengan TMAT minus 28,3 cm.";
    expect(sanitizePlainIndonesian(exactCase)).toBe(
      "Blok K67 berada pada zona kering dengan TMAT -45,1 cm dan melewati ambang batas PP 57/2016. Blok G72 berada pada zona ideal dengan TMAT -28,3 cm."
    );

    const variants =
      "Ambang batas minus 40 cm sampai minus 10 cm, stasiun A negatif 32,5 cm, kemarin minus empat puluh lima cm, naik plus 12,4 cm, tren positif 2,5 cm/hari, dan naik positif 12,5%. Pembacaan \u221245,1 cm perlu cek. Dampak positif 3 langkah dan TMAT min 45,1 cm tetap aman.";
    expect(normalizeSignedNumbers(sanitizePlainIndonesian(variants))).toBe(
      "Ambang batas -40 cm sampai -10 cm, stasiun A -32,5 cm, kemarin -45 cm, naik +12,4 cm, tren +2,5 cm/hari, dan naik +12,5%. Pembacaan -45,1 cm perlu cek. Dampak positif 3 langkah dan TMAT min 45,1 cm tetap aman."
    );
  });

  it("passes explicit numeric-digit and signed-number instructions in Gemini systemInstruction and prompt contents", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    process.env.GEMINI_API_KEY = "dummy-test-key";
    try {
      const checkMs = new Date("2026-12-15T10:00:00+07:00").getTime();
      const series = [makePoint("2026-12-15T09:00:00+07:00")];
      const summary = buildStationSummary(BASE_META, series, null, "7d", checkMs);
      const overview = buildOverviewPayload([summary], checkMs);

      generateContentMock.mockResolvedValueOnce({
        text: JSON.stringify({
          ringkasanUtama:
            "Sebanyak dua alat perlu dicek selama tujuh hari dengan TMAT minus 45,1 cm.",
          analisisHidrologi:
            "Blok G72 berada pada zona ideal dengan TMAT minus 28,3 cm dan naik plus 5,2 cm.",
          catatanPerangkat: "1 stasiun aktif.",
          langkahLapangan: ["Periksa dua blok prioritas pada kedalaman minus 40 cm."],
        }),
      });

      const res = await generateOverviewAnalysis(overview, { forceRefresh: true });
      const callArg = generateContentMock.mock.calls[0]?.[0] as {
        contents?: string;
        config?: { systemInstruction?: string };
      };
      expect(callArg.config?.systemInstruction).toContain("digit numerik");
      expect(callArg.config?.systemInstruction).toContain("DILARANG mengeja tanda angka");
      expect(callArg.contents).toContain("digit numerik");
      expect(callArg.contents).toContain("bukan kata minus atau negatif");
      expect(res.analysis.ringkasanUtama).toContain("2 alat");
      expect(res.analysis.ringkasanUtama).toContain("7 hari");
      expect(res.analysis.ringkasanUtama).toContain("TMAT -45,1 cm");
      expect(res.analysis.analisisHidrologi).toContain("TMAT -28,3 cm");
      expect(res.analysis.analisisHidrologi).toContain("+5,2 cm");
      expect(res.analysis.langkahLapangan[0]).toContain("2 blok");
      expect(res.analysis.langkahLapangan[0]).toContain("-40 cm");
    } finally {
      if (prevKey !== undefined) {
        process.env.GEMINI_API_KEY = prevKey;
      } else {
        delete process.env.GEMINI_API_KEY;
      }
    }
  });

  it("falls back to rule-based PlainAnalysisResult without em dashes when GEMINI_API_KEY is missing", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    delete process.env.GEMINI_API_KEY;

    try {
      const checkMs = new Date("2026-12-15T10:00:00+07:00").getTime();
      const series = [makePoint("2026-12-15T09:00:00+07:00")];
      const summary = buildStationSummary(BASE_META, series, null, "7d", checkMs);
      const overview = buildOverviewPayload([summary], checkMs);
      const det = buildDeterministicOverviewAnalysis(overview);
      expect(det.ringkasanUtama).not.toContain("\u2014");

      const resOverview = await generateOverviewAnalysis(overview);
      expect(resOverview.analysis.source).toBe("rule");
      expect(resOverview.analysis.fallbackReason).toBe(
        "API key Gemini belum diatur di server"
      );
      expectNoEmDash(resOverview.analysis);

      const metrics = computeHydrologyMetrics(series, "7d", summary.gps);
      const resStation = await generateStationAnalysis(
        summary,
        metrics,
        series[0].timestampIso
      );
      expect(resStation.analysis.source).toBe("rule");
      expect(resStation.analysis.fallbackReason).toBe(
        "API key Gemini belum diatur di server"
      );
      expectNoEmDash(resStation.analysis);
      expect(resStation.analysis.langkahLapangan.length).toBeGreaterThan(0);
    } finally {
      if (prevKey !== undefined) {
        process.env.GEMINI_API_KEY = prevKey;
      }
    }
  });

  it("defaults to gemini-flash-lite-latest, sets model on success, and populates secret-safe fallbackReason on errors and timeout", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    const prevModel = process.env.GEMINI_MODEL;
    process.env.GEMINI_API_KEY = "dummy-test-key-secret-value";
    delete process.env.GEMINI_MODEL;

    try {
      const checkMs = new Date("2026-12-15T10:00:00+07:00").getTime();
      const series = [makePoint("2026-12-15T09:00:00+07:00")];
      const summary = buildStationSummary(BASE_META, series, null, "7d", checkMs);
      const overview = buildOverviewPayload([summary], checkMs);

      // 1. Quota error across all fallback models (429) -> secret-safe quota reason
      generateContentMock.mockRejectedValue(
        new Error("429 quota exceeded for dummy-test-key-secret-value")
      );
      const quotaRes = await generateOverviewAnalysis(overview, {
        forceRefresh: true,
      });
      expect(quotaRes.analysis.source).toBe("rule");
      expect(quotaRes.analysis.fallbackReason).toBe(
        "Batas kuota atau izin API Gemini tercapai"
      );
      expect(quotaRes.analysis.fallbackReason).not.toContain(
        "dummy-test-key-secret-value"
      );
      expectNoEmDash(quotaRes.analysis);

      // 2. Invalid / incomplete JSON response across all fallback models
      generateContentMock.mockReset();
      generateContentMock.mockResolvedValue({
        text: JSON.stringify({ ringkasanUtama: "Hanya satu kunci" }),
      });
      const invalidJsonRes = await generateOverviewAnalysis(overview, {
        forceRefresh: true,
      });
      expect(invalidJsonRes.analysis.source).toBe("rule");
      expect(invalidJsonRes.analysis.fallbackReason).toBe(
        "Format jawaban AI tidak lengkap"
      );
      expectNoEmDash(invalidJsonRes.analysis);

      // 3. 401 unauthorized key fails fast on first model (no unnecessary fallback retries)
      generateContentMock.mockReset();
      generateContentMock.mockRejectedValueOnce(
        Object.assign(new Error("401 Unauthorized API key"), { status: 401 })
      );
      const authRes = await generateOverviewAnalysis(overview, {
        forceRefresh: true,
      });
      expect(generateContentMock).toHaveBeenCalledTimes(1);
      expect(authRes.analysis.source).toBe("rule");
      expect(authRes.analysis.fallbackReason).toBe(
        "Batas kuota atau izin API Gemini tercapai"
      );
      expectNoEmDash(authRes.analysis);

      // 4. Generic non-retryable client error
      generateContentMock.mockReset();
      generateContentMock.mockRejectedValueOnce(new Error("Unexpected failure"));
      const connRes = await generateOverviewAnalysis(overview, {
        forceRefresh: true,
      });
      expect(connRes.analysis.source).toBe("rule");
      expect(connRes.analysis.fallbackReason).toBe("Koneksi ke API Gemini gagal");
      expectNoEmDash(connRes.analysis);

      // 5. Timeout across fallback models within 34s budget
      generateContentMock.mockReset();
      vi.useFakeTimers();
      try {
        generateContentMock.mockImplementation(() => new Promise(() => {}));
        const pending = generateOverviewAnalysis(overview, {
          forceRefresh: true,
        });
        await vi.advanceTimersByTimeAsync(10_000);
        await vi.advanceTimersByTimeAsync(10_000);
        await vi.advanceTimersByTimeAsync(10_000);
        await vi.advanceTimersByTimeAsync(4_000);
        const timeoutRes = await pending;
        expect(timeoutRes.analysis.source).toBe("rule");
        expect(timeoutRes.analysis.fallbackReason).toBe(
          "Waktu tunggu respons AI habis"
        );
        expectNoEmDash(timeoutRes.analysis);
      } finally {
        vi.useRealTimers();
      }

      // 6. Gemini success defaults to gemini-flash-lite-latest with MINIMAL thinkingConfig and maxOutputTokens 4096
      generateContentMock.mockReset();
      generateContentMock.mockResolvedValueOnce({
        text: JSON.stringify({
          ringkasanUtama: "Semua alat aktif \u2014 ketersediaan 95 %.",
          analisisHidrologi: "TMAT ideal mis. -25,0 cm & hujan 0,0 mm.",
          catatanPerangkat: "GPS aktif 7 satelit.",
          langkahLapangan: ["Pantau rutin blok A07 dll."],
        }),
      });
      const okRes = await generateOverviewAnalysis(overview, {
        forceRefresh: true,
      });
      expect(generateContentMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          model: "gemini-flash-lite-latest",
          config: expect.objectContaining({
            maxOutputTokens: 4096,
            thinkingConfig: { thinkingLevel: "MINIMAL" },
          }),
        })
      );
      expect(okRes.analysis.source).toBe("gemini");
      expect(okRes.analysis.model).toBe("gemini-flash-lite-latest");
      expect(okRes.analysis.fallbackReason).toBeUndefined();
      expectNoEmDash(okRes.analysis);
      expect(okRes.analysis.ringkasanUtama).toContain("95%");
      expect(okRes.analysis.analisisHidrologi).toContain("misalnya");
      expect(okRes.analysis.analisisHidrologi).toContain("dan hujan");
      expect(okRes.analysis.langkahLapangan[0]).toContain("dan lainnya");
    } finally {
      if (prevKey !== undefined) {
        process.env.GEMINI_API_KEY = prevKey;
      } else {
        delete process.env.GEMINI_API_KEY;
      }
      if (prevModel !== undefined) {
        process.env.GEMINI_MODEL = prevModel;
      } else {
        delete process.env.GEMINI_MODEL;
      }
    }
  });

  it("falls back across the 6-model active 2026 chain and retries once after brief delay on 503 overload", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    const prevModel = process.env.GEMINI_MODEL;
    process.env.GEMINI_API_KEY = "dummy-test-key-secret-value";
    delete process.env.GEMINI_MODEL;

    try {
      const checkMs = new Date("2026-12-15T10:00:00+07:00").getTime();
      const series = [makePoint("2026-12-15T09:00:00+07:00")];
      const summary = buildStationSummary(BASE_META, series, null, "7d", checkMs);
      const overview = buildOverviewPayload([summary], checkMs);

      // 1. 503 on gemini-flash-lite-latest immediately fails over to gemini-3.5-flash-lite
      generateContentMock
        .mockRejectedValueOnce(
          Object.assign(new Error("503 Service Unavailable: high demand"), {
            status: 503,
          })
        )
        .mockResolvedValueOnce({
          text: JSON.stringify({
            ringkasanUtama: "Semua alat aktif lewat gemini-3.5-flash-lite.",
            analisisHidrologi: "TMAT berada di -25,0 cm dalam batas aman.",
            catatanPerangkat: "GPS aktif 7 satelit.",
            langkahLapangan: ["Pantau blok A07 secara berkala."],
          }),
        });

      const secondOkRes = await generateOverviewAnalysis(overview, {
        forceRefresh: true,
      });
      expect(generateContentMock).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ model: "gemini-flash-lite-latest" })
      );
      expect(generateContentMock).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ model: "gemini-3.5-flash-lite" })
      );
      expect(secondOkRes.analysis.source).toBe("gemini");
      expect(secondOkRes.analysis.model).toBe("gemini-3.5-flash-lite");
      expectNoEmDash(secondOkRes.analysis);

      // 2. 404 + 503 across early models fails over cleanly to gemini-3.1-flash-lite
      generateContentMock.mockReset();
      generateContentMock
        .mockRejectedValueOnce(
          Object.assign(new Error("404 model not found"), { status: 404 })
        )
        .mockRejectedValueOnce(
          Object.assign(new Error("503 overloaded"), { status: 503 })
        )
        .mockResolvedValueOnce({
          text: JSON.stringify({
            ringkasanUtama: "Failover ke gemini-3.1-flash-lite berhasil.",
            analisisHidrologi: "TMAT berada di -25,0 cm dalam batas ideal.",
            catatanPerangkat: "GPS aktif 7 satelit.",
            langkahLapangan: ["Pantau blok A07 secara berkala."],
          }),
        });

      const thirdOkRes = await generateOverviewAnalysis(overview, {
        forceRefresh: true,
      });
      expect(generateContentMock).toHaveBeenNthCalledWith(
        3,
        expect.objectContaining({ model: "gemini-3.1-flash-lite" })
      );
      expect(thirdOkRes.analysis.source).toBe("gemini");
      expect(thirdOkRes.analysis.model).toBe("gemini-3.1-flash-lite");
      expectNoEmDash(thirdOkRes.analysis);

      // 3. When all 6 models return 503, waits 600ms and retries models[0] once (succeeds if retry passes)
      generateContentMock.mockReset();
      vi.useFakeTimers();
      try {
        const err503 = Object.assign(new Error("503 Service Unavailable"), {
          status: 503,
        });
        for (let i = 0; i < 6; i += 1) {
          generateContentMock.mockRejectedValueOnce(err503);
        }
        generateContentMock.mockResolvedValueOnce({
          text: JSON.stringify({
            ringkasanUtama: "Retry setelah jeda 503 berhasil.",
            analisisHidrologi: "TMAT berada di -25,0 cm dalam batas ideal.",
            catatanPerangkat: "GPS aktif 7 satelit.",
            langkahLapangan: ["Pantau blok A07 secara berkala."],
          }),
        });

        const retryPromise = generateOverviewAnalysis(overview, {
          forceRefresh: true,
        });
        await vi.advanceTimersByTimeAsync(700);
        const retryOkRes = await retryPromise;
        expect(generateContentMock).toHaveBeenCalledTimes(7);
        expect(generateContentMock).toHaveBeenNthCalledWith(
          7,
          expect.objectContaining({ model: "gemini-flash-lite-latest" })
        );
        expect(retryOkRes.analysis.source).toBe("gemini");
        expect(retryOkRes.analysis.model).toBe("gemini-flash-lite-latest");
      } finally {
        vi.useRealTimers();
      }

      // 4. When all 6 models + retry return 503 -> rule fallback with overloaded reason
      generateContentMock.mockReset();
      vi.useFakeTimers();
      try {
        const err503 = Object.assign(new Error("503 Service Unavailable"), {
          status: 503,
        });
        generateContentMock.mockRejectedValue(err503);

        const all503Promise = generateOverviewAnalysis(overview, {
          forceRefresh: true,
        });
        await vi.advanceTimersByTimeAsync(700);
        const all503Res = await all503Promise;
        expect(generateContentMock).toHaveBeenCalledTimes(7);
        expect(all503Res.analysis.source).toBe("rule");
        expect(all503Res.analysis.fallbackReason).toBe(
          "Server AI Gemini sedang sibuk"
        );
        expectNoEmDash(all503Res.analysis);
      } finally {
        vi.useRealTimers();
      }

      // 5. Timeout on primary triggers secondary gemini-3.5-flash-lite with a fresh non-aborted signal
      generateContentMock.mockReset();
      vi.useFakeTimers();
      try {
        generateContentMock
          .mockImplementationOnce(() => new Promise(() => {}))
          .mockImplementationOnce(async (req: { config?: { abortSignal?: AbortSignal } }) => {
            expect(req.config?.abortSignal?.aborted).toBe(false);
            return {
              text: JSON.stringify({
                ringkasanUtama: "Analisis selesai lewat model cadangan kedua.",
                analisisHidrologi: "TMAT berada di -25,0 cm dalam batas ideal.",
                catatanPerangkat: "GPS aktif 7 satelit.",
                langkahLapangan: ["Pantau blok A07 secara berkala."],
              }),
            };
          });

        const timeoutFallbackPromise = generateOverviewAnalysis(overview, {
          forceRefresh: true,
        });
        await vi.advanceTimersByTimeAsync(10_000);
        const timeoutFallbackRes = await timeoutFallbackPromise;
        expect(timeoutFallbackRes.analysis.source).toBe("gemini");
        expect(timeoutFallbackRes.analysis.model).toBe("gemini-3.5-flash-lite");
        expectNoEmDash(timeoutFallbackRes.analysis);
      } finally {
        vi.useRealTimers();
      }
    } finally {
      if (prevKey !== undefined) {
        process.env.GEMINI_API_KEY = prevKey;
      } else {
        delete process.env.GEMINI_API_KEY;
      }
      if (prevModel !== undefined) {
        process.env.GEMINI_MODEL = prevModel;
      } else {
        delete process.env.GEMINI_MODEL;
      }
    }
  });

  it("enforces refresh cooldown between cache invalidations", async () => {
    const first = await invalidateAllTmatCache();
    expect(first.ok).toBe(true);
    expect(first.cooldownRemainingSec).toBe(0);

    const second = await invalidateAllTmatCache();
    expect(second.ok).toBe(false);
    expect(second.cooldownRemainingSec).toBeGreaterThan(0);
  });

  it("extracts markdown-fenced JSON, falls back on candidate parts, handles invalid JSON fallback, retries thinkingBudget 0, and skips caching rule fallbacks", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    const prevModel = process.env.GEMINI_MODEL;
    process.env.GEMINI_API_KEY = "dummy-test-key-secret-value";
    delete process.env.GEMINI_MODEL;

    try {
      const checkMs = new Date("2026-12-15T10:00:00+07:00").getTime();
      const series = [makePoint("2026-12-15T09:00:00+07:00")];
      const summary = buildStationSummary(BASE_META, series, null, "7d", checkMs);
      const overview = buildOverviewPayload([summary], checkMs);

      // Helper unit check for fenced and prose-wrapped JSON
      expect(
        extractJsonPayload(
          'Pengantar singkat:\n```json\n{"ringkasanUtama":"A","analisisHidrologi":"B"}\n```'
        )
      ).toEqual({ ringkasanUtama: "A", analisisHidrologi: "B" });

      // 1. Candidate parts fallback (response.text empty, skips thought: true part) + fenced JSON
      generateContentMock.mockResolvedValueOnce({
        text: undefined,
        candidates: [
          {
            finishReason: "STOP",
            content: {
              parts: [
                { thought: true, text: "Internal thinking prose" },
                {
                  text: '```json\n{"ringkasanUtama":"Kondisi stabil di blok D28.","analisisHidrologi":"TMAT -25,0 cm masih aman.","catatanPerangkat":"GPS aktif 7 satelit.","langkahLapangan":["Pantau pintu air blok D28."]}\n```',
                },
              ],
            },
          },
        ],
      });
      const fencedRes = await generateOverviewAnalysis(overview, {
        forceRefresh: true,
      });
      expect(fencedRes.analysis.source).toBe("gemini");
      expect(fencedRes.analysis.ringkasanUtama).toBe(
        "Kondisi stabil di blok D28."
      );

      // 2. Empty/invalid primary output automatically falls back to gemini-3.5-flash-lite
      generateContentMock.mockReset();
      generateContentMock
        .mockResolvedValueOnce({
          text: "",
          candidates: [
            {
              finishReason: "MAX_TOKENS",
              content: { parts: [{ thought: true, text: "Hanya berpikir" }] },
            },
          ],
          usageMetadata: { thoughtsTokenCount: 890, candidatesTokenCount: 0 },
        })
        .mockResolvedValueOnce({
          text: JSON.stringify({
            ringkasanUtama: "Cadangan 3.5 flash-lite berhasil.",
            analisisHidrologi: "TMAT -25,0 cm di zona ideal.",
            catatanPerangkat: "GPS aktif 7 satelit.",
            langkahLapangan: ["Pertahankan level pintu air."],
          }),
        });
      const fallbackLiteRes = await generateOverviewAnalysis(overview, {
        forceRefresh: true,
      });
      expect(generateContentMock).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ model: "gemini-flash-lite-latest" })
      );
      expect(generateContentMock).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ model: "gemini-3.5-flash-lite" })
      );
      expect(fallbackLiteRes.analysis.source).toBe("gemini");
      expect(fallbackLiteRes.analysis.model).toBe("gemini-3.5-flash-lite");

      // 3. 400 thinking_level error retries { thinkingBudget: 0 } before undefined
      generateContentMock.mockReset();
      const thinkingErr = Object.assign(
        new Error("400 Invalid argument: thinking_level is not supported"),
        { status: 400 }
      );
      generateContentMock
        .mockRejectedValueOnce(thinkingErr)
        .mockResolvedValueOnce({
          text: JSON.stringify({
            ringkasanUtama: "Retry dengan thinkingBudget 0 sukses.",
            analisisHidrologi: "TMAT -25,0 cm di zona ideal.",
            catatanPerangkat: "GPS aktif 7 satelit.",
            langkahLapangan: ["Pantau blok D28."],
          }),
        });
      const thinkingRetryRes = await generateOverviewAnalysis(overview, {
        forceRefresh: true,
      });
      expect(generateContentMock).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          model: "gemini-flash-lite-latest",
          config: expect.objectContaining({
            thinkingConfig: { thinkingLevel: "MINIMAL" },
          }),
        })
      );
      expect(generateContentMock).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          model: "gemini-flash-lite-latest",
          config: expect.objectContaining({
            thinkingConfig: { thinkingBudget: 0 },
          }),
        })
      );
      expect(thinkingRetryRes.analysis.source).toBe("gemini");

      // 4. Rule fallback is NOT cached; subsequent non-forced call retries Gemini and caches gemini result
      resetMemoryCacheForTests();
      generateContentMock.mockReset();
      for (let i = 0; i < 6; i += 1) {
        generateContentMock.mockResolvedValueOnce({ text: "" });
      }
      generateContentMock.mockResolvedValueOnce({
        text: JSON.stringify({
          ringkasanUtama: "Percobaan berikutnya sukses memakai AI.",
          analisisHidrologi: "TMAT -25,0 cm berada di zona ideal.",
          catatanPerangkat: "GPS aktif 7 satelit.",
          langkahLapangan: ["Lanjutkan inspeksi rutin."],
        }),
      });

      const firstRule = await generateOverviewAnalysis(overview);
      expect(firstRule.analysis.source).toBe("rule");
      expect(firstRule.cached).toBe(false);

      const secondGemini = await generateOverviewAnalysis(overview);
      expect(secondGemini.analysis.source).toBe("gemini");
      expect(secondGemini.cached).toBe(false);

      const thirdCached = await generateOverviewAnalysis(overview);
      expect(thirdCached.analysis.source).toBe("gemini");
      expect(thirdCached.cached).toBe(true);
      expect(generateContentMock).toHaveBeenCalledTimes(7);

      // 5. generateAnomaliesAnalysis uses separate 6h cache and sanitizes Gemini output
      generateContentMock.mockReset();
      generateContentMock.mockResolvedValueOnce({
        text: JSON.stringify({
          ringkasanUtama: "Dua stasiun memiliki anomali utama — perlu cek.",
          analisisHidrologi: "Tidak ditemukan lonjakan tanpa hujan.",
          catatanPerangkat: "Semua perangkat aktif.",
          langkahLapangan: ["Periksa dua titik sensor prioritas."],
        }),
      });
      const anomFirst = await generateAnomaliesAnalysis(overview);
      expect(anomFirst.analysis.source).toBe("gemini");
      expect(anomFirst.cached).toBe(false);
      expectNoEmDash(anomFirst.analysis);
      expect(anomFirst.analysis.ringkasanUtama).toContain("2 stasiun");
      expect(anomFirst.analysis.langkahLapangan[0]).toContain("2 titik");

      const anomSecond = await generateAnomaliesAnalysis(overview);
      expect(anomSecond.cached).toBe(true);
      expect(generateContentMock).toHaveBeenCalledTimes(1);
    } finally {
      if (prevKey !== undefined) {
        process.env.GEMINI_API_KEY = prevKey;
      } else {
        delete process.env.GEMINI_API_KEY;
      }
      if (prevModel !== undefined) {
        process.env.GEMINI_MODEL = prevModel;
      } else {
        delete process.env.GEMINI_MODEL;
      }
    }
  });
});

describe("buildPtSummaries daily-averaged 7d rainfall", () => {
  it("sums daily averages across devices, excludes offline days from denominator, keeps 0 mm, and excludes H-0", () => {
    // Check date in WIB: 2026-12-15 -> 7 full days H-7..H-1 are 2026-12-08..2026-12-14
    const checkMs = new Date("2026-12-15T10:00:00+07:00").getTime();
    const metaA = { ...BASE_META, name: "PT A E1 - A1", imei: "111", pt: "PT A" };
    const metaB = { ...BASE_META, name: "PT A E1 - A2", imei: "222", pt: "PT A" };

    const seriesA = [
      // 2026-12-08: 10 mm
      makePoint("2026-12-08T08:00:00+07:00", { rainMmHour: 4 }),
      makePoint("2026-12-08T09:00:00+07:00", { rainMmHour: 6 }),
      // 2026-12-09: 20 mm (device B offline on this day -> avg = 20)
      makePoint("2026-12-09T08:00:00+07:00", { rainMmHour: 20 }),
      // 2026-12-10: 12 mm (device B reports 0 mm -> avg = (12 + 0)/2 = 6)
      makePoint("2026-12-10T08:00:00+07:00", { rainMmHour: 12 }),
      // 2026-12-15 (H-0, today): 100 mm -> MUST be excluded from H-7..H-1
      makePoint("2026-12-15T08:00:00+07:00", { rainMmHour: 100 }),
    ];

    const seriesB = [
      // 2026-12-08: 6 mm -> avg with A = (10 + 6)/2 = 8
      makePoint("2026-12-08T10:00:00+07:00", { rainMmHour: 6 }),
      // 2026-12-09: null only (offline for rain) -> excluded from denominator
      makePoint("2026-12-09T10:00:00+07:00", { rainMmHour: null }),
      // 2026-12-10: 0 mm (active report) -> INCLUDED in denominator
      makePoint("2026-12-10T10:00:00+07:00", { rainMmHour: 0 }),
      // 2026-12-14: 5 mm (device A has no rain data) -> avg = 5
      makePoint("2026-12-14T10:00:00+07:00", { rainMmHour: 5 }),
      // 2026-12-15 (H-0, today): 50 mm -> MUST be excluded from H-7..H-1
      makePoint("2026-12-15T09:00:00+07:00", { rainMmHour: 50 }),
    ];

    const stA = buildStationSummary(metaA, seriesA, null, "7d", checkMs);
    const stB = buildStationSummary(metaB, seriesB, null, "7d", checkMs);

    const summaries = buildPtSummaries([stA, stB]);
    expect(summaries).toHaveLength(1);
    // Expected: 8 (Dec 8) + 20 (Dec 9) + 6 (Dec 10) + 5 (Dec 14) = 39.0 mm
    expect(summaries[0].totalRain7dMm).toBe(39);
  });
});
