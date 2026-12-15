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
  buildDeterministicOverviewAnalysis,
  buildOverviewPayload,
  buildStationSummary,
  classifyDeliveryStatus,
  classifyTmatZone,
  computeChangeLabel,
  computeDailyCounts7d,
  computeHydrologyMetrics,
  infer24hChangeLabel,
  resolveGpsStatus,
} from "../analysis";
import { invalidateAllTmatCache, resetMemoryCacheForTests } from "../cache";
import {
  extractJsonPayload,
  generateOverviewAnalysis,
  generateStationAnalysis,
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

  it("defaults to gemini-2.5-flash, sets model on success, and populates secret-safe fallbackReason on errors and timeout", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    const prevModel = process.env.GEMINI_MODEL;
    process.env.GEMINI_API_KEY = "dummy-test-key-secret-value";
    delete process.env.GEMINI_MODEL;

    try {
      const checkMs = new Date("2026-12-15T10:00:00+07:00").getTime();
      const series = [makePoint("2026-12-15T09:00:00+07:00")];
      const summary = buildStationSummary(BASE_META, series, null, "7d", checkMs);
      const overview = buildOverviewPayload([summary], checkMs);

      // 1. Quota error across all 3 models (429) -> secret-safe quota reason
      generateContentMock
        .mockRejectedValueOnce(
          new Error("429 quota exceeded for dummy-test-key-secret-value")
        )
        .mockRejectedValueOnce(
          new Error("429 quota exceeded for dummy-test-key-secret-value")
        )
        .mockRejectedValueOnce(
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

      // 2. Invalid / incomplete JSON response across all 3 models
      generateContentMock
        .mockResolvedValueOnce({
          text: JSON.stringify({ ringkasanUtama: "Hanya satu kunci" }),
        })
        .mockResolvedValueOnce({
          text: JSON.stringify({ ringkasanUtama: "Hanya satu kunci cadangan 1" }),
        })
        .mockResolvedValueOnce({
          text: JSON.stringify({ ringkasanUtama: "Hanya satu kunci cadangan 2" }),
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

      // 5. Timeout across all 3 models (12s + 12s + 10s within 34s budget)
      vi.useFakeTimers();
      try {
        generateContentMock
          .mockImplementationOnce(() => new Promise(() => {}))
          .mockImplementationOnce(() => new Promise(() => {}))
          .mockImplementationOnce(() => new Promise(() => {}));
        const pending = generateOverviewAnalysis(overview, {
          forceRefresh: true,
        });
        await vi.advanceTimersByTimeAsync(12_000);
        await vi.advanceTimersByTimeAsync(12_000);
        await vi.advanceTimersByTimeAsync(10_000);
        const timeoutRes = await pending;
        expect(timeoutRes.analysis.source).toBe("rule");
        expect(timeoutRes.analysis.fallbackReason).toBe(
          "Waktu tunggu respons AI habis"
        );
        expectNoEmDash(timeoutRes.analysis);
      } finally {
        vi.useRealTimers();
      }

      // 6. Gemini success defaults to gemini-2.5-flash with thinkingBudget 0 and maxOutputTokens 4096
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
          model: "gemini-2.5-flash",
          config: expect.objectContaining({
            maxOutputTokens: 4096,
            thinkingConfig: { thinkingBudget: 0 },
          }),
        })
      );
      expect(okRes.analysis.source).toBe("gemini");
      expect(okRes.analysis.model).toBe("gemini-2.5-flash");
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

  it("falls back across the 3-model chain on 503/429/timeout and returns overloaded reason when all fail with 503", async () => {
    const prevKey = process.env.GEMINI_API_KEY;
    const prevModel = process.env.GEMINI_MODEL;
    process.env.GEMINI_API_KEY = "dummy-test-key-secret-value";
    delete process.env.GEMINI_MODEL;

    try {
      const checkMs = new Date("2026-12-15T10:00:00+07:00").getTime();
      const series = [makePoint("2026-12-15T09:00:00+07:00")];
      const summary = buildStationSummary(BASE_META, series, null, "7d", checkMs);
      const overview = buildOverviewPayload([summary], checkMs);

      // 1. 503 on gemini-2.5-flash + 429 on gemini-2.5-flash-lite -> succeeds on gemini-flash-lite-latest
      generateContentMock
        .mockRejectedValueOnce(
          Object.assign(new Error("503 Service Unavailable: high demand"), {
            status: 503,
          })
        )
        .mockRejectedValueOnce(
          Object.assign(new Error("429 quota exceeded"), { status: 429 })
        )
        .mockResolvedValueOnce({
          text: JSON.stringify({
            ringkasanUtama: "Semua alat aktif lewat model cadangan ketiga.",
            analisisHidrologi: "TMAT berada di -25,0 cm dalam batas aman.",
            catatanPerangkat: "GPS aktif 7 satelit.",
            langkahLapangan: ["Pantau blok A07 secara berkala."],
          }),
        });

      const thirdOkRes = await generateOverviewAnalysis(overview, {
        forceRefresh: true,
      });
      expect(generateContentMock).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({ model: "gemini-2.5-flash" })
      );
      expect(generateContentMock).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ model: "gemini-2.5-flash-lite" })
      );
      expect(generateContentMock).toHaveBeenNthCalledWith(
        3,
        expect.objectContaining({ model: "gemini-flash-lite-latest" })
      );
      expect(thirdOkRes.analysis.source).toBe("gemini");
      expect(thirdOkRes.analysis.model).toBe("gemini-flash-lite-latest");
      expect(thirdOkRes.analysis.fallbackReason).toBeUndefined();
      expectNoEmDash(thirdOkRes.analysis);

      // 2. All 3 models return 503 -> rule fallback with overloaded reason
      generateContentMock.mockReset();
      const err503 = Object.assign(new Error("503 Service Unavailable"), {
        status: 503,
      });
      generateContentMock
        .mockRejectedValueOnce(err503)
        .mockRejectedValueOnce(err503)
        .mockRejectedValueOnce(err503);

      const all503Res = await generateOverviewAnalysis(overview, {
        forceRefresh: true,
      });
      expect(generateContentMock).toHaveBeenCalledTimes(3);
      expect(all503Res.analysis.source).toBe("rule");
      expect(all503Res.analysis.fallbackReason).toBe(
        "Server AI Gemini sedang sibuk"
      );
      expectNoEmDash(all503Res.analysis);

      // 3. Timeout on primary triggers secondary gemini-2.5-flash-lite with a fresh non-aborted signal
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
        await vi.advanceTimersByTimeAsync(12_000);
        const timeoutFallbackRes = await timeoutFallbackPromise;
        expect(timeoutFallbackRes.analysis.source).toBe("gemini");
        expect(timeoutFallbackRes.analysis.model).toBe("gemini-2.5-flash-lite");
        expectNoEmDash(timeoutFallbackRes.analysis);
      } finally {
        vi.useRealTimers();
      }

      // 4. Custom GEMINI_MODEL="gemini-flash-latest" tries MINIMAL first and falls back to gemini-2.5-flash
      process.env.GEMINI_MODEL = "gemini-flash-latest";
      generateContentMock.mockReset();
      generateContentMock
        .mockRejectedValueOnce(
          Object.assign(new Error("429 quota exceeded on flash-latest"), {
            status: 429,
          })
        )
        .mockResolvedValueOnce({
          text: JSON.stringify({
            ringkasanUtama: "Fallback dari flash-latest ke 2.5 Flash sukses.",
            analisisHidrologi: "TMAT berada di -25,0 cm dalam batas ideal.",
            catatanPerangkat: "GPS aktif 7 satelit.",
            langkahLapangan: ["Pantau blok A07 secara berkala."],
          }),
        });
      const customFallbackRes = await generateOverviewAnalysis(overview, {
        forceRefresh: true,
      });
      expect(generateContentMock).toHaveBeenNthCalledWith(
        1,
        expect.objectContaining({
          model: "gemini-flash-latest",
          config: expect.objectContaining({
            thinkingConfig: { thinkingLevel: "MINIMAL" },
          }),
        })
      );
      expect(generateContentMock).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          model: "gemini-2.5-flash",
          config: expect.objectContaining({
            thinkingConfig: { thinkingBudget: 0 },
          }),
        })
      );
      expect(customFallbackRes.analysis.source).toBe("gemini");
      expect(customFallbackRes.analysis.model).toBe("gemini-2.5-flash");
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

      // 2. Empty/invalid primary output automatically falls back to gemini-2.5-flash-lite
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
            ringkasanUtama: "Cadangan 2.5 flash-lite berhasil.",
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
        expect.objectContaining({ model: "gemini-2.5-flash" })
      );
      expect(generateContentMock).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({ model: "gemini-2.5-flash-lite" })
      );
      expect(fallbackLiteRes.analysis.source).toBe("gemini");
      expect(fallbackLiteRes.analysis.model).toBe("gemini-2.5-flash-lite");

      // 3. 400 thinking_level error on gemini-flash-latest retries { thinkingBudget: 0 } before undefined
      process.env.GEMINI_MODEL = "gemini-flash-latest";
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
          model: "gemini-flash-latest",
          config: expect.objectContaining({
            thinkingConfig: { thinkingLevel: "MINIMAL" },
          }),
        })
      );
      expect(generateContentMock).toHaveBeenNthCalledWith(
        2,
        expect.objectContaining({
          model: "gemini-flash-latest",
          config: expect.objectContaining({
            thinkingConfig: { thinkingBudget: 0 },
          }),
        })
      );
      expect(thinkingRetryRes.analysis.source).toBe("gemini");

      // 4. Rule fallback is NOT cached; subsequent non-forced call retries Gemini and caches gemini result
      delete process.env.GEMINI_MODEL;
      resetMemoryCacheForTests();
      generateContentMock.mockReset();
      generateContentMock
        .mockResolvedValueOnce({ text: "" })
        .mockResolvedValueOnce({ text: "" })
        .mockResolvedValueOnce({ text: "" })
        .mockResolvedValueOnce({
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
      expect(generateContentMock).toHaveBeenCalledTimes(4);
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
