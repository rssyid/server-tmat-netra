import { describe, expect, it } from "vitest";
import {
  computePtSummaryFooter,
  formatLastUpdateDdMmYyyy,
} from "../pt-summary-image";
import type { PtSummary } from "../types";

function makePtSummary(overrides: Partial<PtSummary> = {}): PtSummary {
  return {
    pt: "PT A",
    companyFull: "PT A Full",
    region: "Region 1",
    total: 10,
    aktif: 8,
    terlambat: 1,
    tidakKirim: 1,
    avgAvailabilityPct7d: 90,
    avgTmatCm: -30,
    minTmatCm: -45,
    maxTmatCm: -20,
    coords: { lat: 0, lng: 0, precision: "region", source: "test" },
    dryCount: 2,
    idealCount: 6,
    wetCount: 2,
    totalRain7dMm: 10,
    avgSoilMoisturePct: 50,
    gpsLockedCount: 9,
    ...overrides,
  };
}

describe("computePtSummaryFooter", () => {
  it("sums counts and averages metrics across multiple PTs", () => {
    const rows = [
      makePtSummary({
        pt: "PT A",
        total: 18,
        terlambat: 1,
        tidakKirim: 2,
        dryCount: 3,
        avgTmatCm: -35.2,
        totalRain7dMm: 12.4,
        avgSoilMoisturePct: 48.0,
        avgAvailabilityPct7d: 92.5,
      }),
      makePtSummary({
        pt: "PT B",
        total: 12,
        terlambat: 0,
        tidakKirim: 1,
        dryCount: 1,
        avgTmatCm: -24.7,
        totalRain7dMm: 27.6,
        avgSoilMoisturePct: 62.5,
        avgAvailabilityPct7d: 85.0,
      }),
      makePtSummary({
        pt: "PT C",
        total: 10,
        terlambat: 2,
        tidakKirim: 0,
        dryCount: 0,
        avgTmatCm: -30.1,
        totalRain7dMm: 20.0,
        avgSoilMoisturePct: 54.5,
        avgAvailabilityPct7d: 98.0,
      }),
    ];

    const footer = computePtSummaryFooter(rows);

    expect(footer).toEqual({
      ptCount: 3,
      totalAlat: 40,
      totalTidakKirim: 3,
      totalTerlambat: 3,
      totalBermasalah: 6,
      avgTmatCm: -30,
      totalDryCount: 4,
      avgRain7dMm: 20,
      avgSoilMoisturePct: 55,
      avgAvailabilityPct7d: 91.8,
    });
  });

  it("excludes null avgTmatCm and avgSoilMoisturePct from denominators", () => {
    const rows = [
      makePtSummary({
        total: 5,
        terlambat: 0,
        tidakKirim: 1,
        dryCount: 2,
        avgTmatCm: -40.5,
        totalRain7dMm: 10,
        avgSoilMoisturePct: null,
        avgAvailabilityPct7d: 80,
      }),
      makePtSummary({
        total: 5,
        terlambat: 1,
        tidakKirim: 0,
        dryCount: 0,
        avgTmatCm: null,
        totalRain7dMm: 20,
        avgSoilMoisturePct: 60.4,
        avgAvailabilityPct7d: 100,
      }),
      makePtSummary({
        total: 10,
        terlambat: 0,
        tidakKirim: 0,
        dryCount: 1,
        avgTmatCm: -20.5,
        totalRain7dMm: 30,
        avgSoilMoisturePct: 40.6,
        avgAvailabilityPct7d: 90,
      }),
    ];

    const footer = computePtSummaryFooter(rows);

    expect(footer.avgTmatCm).toBe(-30.5);
    expect(footer.avgSoilMoisturePct).toBe(50.5);
    expect(footer.avgRain7dMm).toBe(20);
    expect(footer.avgAvailabilityPct7d).toBe(90);
    expect(footer.totalAlat).toBe(20);
    expect(footer.totalDryCount).toBe(3);
    expect(footer.totalBermasalah).toBe(2);
  });

  it("returns zeros and null averages cleanly for empty input", () => {
    expect(computePtSummaryFooter([])).toEqual({
      ptCount: 0,
      totalAlat: 0,
      totalTidakKirim: 0,
      totalTerlambat: 0,
      totalBermasalah: 0,
      avgTmatCm: null,
      totalDryCount: 0,
      avgRain7dMm: 0,
      avgSoilMoisturePct: null,
      avgAvailabilityPct7d: 0,
    });
  });

  it("returns null averages when all metric values are null", () => {
    const footer = computePtSummaryFooter([
      makePtSummary({ avgTmatCm: null, avgSoilMoisturePct: null }),
    ]);
    expect(footer.avgTmatCm).toBeNull();
    expect(footer.avgSoilMoisturePct).toBeNull();
  });
});

describe("formatLastUpdateDdMmYyyy", () => {
  it("formats an ISO timestamp in WIB (UTC+7) as DD/MM/YYYY", () => {
    // 2026-12-22T18:30:00Z is 2026-12-23T01:30:00+07:00
    expect(formatLastUpdateDdMmYyyy("2026-12-22T18:30:00Z")).toBe("23/12/2026");
  });

  it("zero-pads single-digit days and months", () => {
    expect(formatLastUpdateDdMmYyyy("2026-03-05T02:00:00Z")).toBe("05/03/2026");
  });
});
