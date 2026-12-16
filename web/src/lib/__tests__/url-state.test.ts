import { describe, expect, it } from "vitest";
import {
  buildDetailHref,
  countActiveFilters,
  DEFAULT_DIRECTORY_FILTERS,
  filterAndSortStations,
  getOrderedStationsForStepper,
  parseOverviewSearchParams,
  parseReturnHref,
  pickSmartComparePeer,
  serializeOverviewSearchParams,
} from "../url-state";
import type { StationSummary } from "../types";

function makeStation(
  imei: string,
  pt: string,
  block: string,
  overrides: Partial<StationSummary> = {}
): StationSummary {
  const region = pt === "THIP" ? "Riau" : "Kalbar";
  return {
    meta: {
      name: `${pt} - ${block}`,
      imei,
      region,
      companyCode: pt,
      companyFull: `${pt} Full`,
      pt,
      estate: `${pt}E`,
      block,
      locationLabel: `${pt} · ${pt}E · ${block}`,
      singleViewUrl: `https://datalab.netra360.id/?var-station=${imei}`,
      coords: null,
    },
    status: "Aktif",
    changeLabel: "Tetap aktif",
    lastTimestampIso: "2026-12-16T01:00:00Z",
    lastTimestampWibLabel: "16 Des, 08.00 WIB",
    ageHours: 0.5,
    durationText: "30 menit lalu",
    lastValueCm: -25,
    tmatZone: "Ideal",
    sourceWindow: "7d",
    receivedHours7d: 168,
    expectedHours7d: 168,
    availabilityPct7d: 100,
    dailyCounts7d: [],
    lastRainMmHour: 0,
    rain24hMm: 2,
    rain7dMm: 10,
    lastSoilMoisturePct: 60,
    gps: {
      lat: -1.1,
      lng: 109.5,
      satellites: 8,
      isLocked: true,
      coordSource: "gps",
      activeLat: -1.1,
      activeLng: 109.5,
      googleMapsUrl: "https://maps.google.com/?q=-1.1,109.5",
    },
    anomaliesCount7d: 0,
    anomalies7d: [],
    hasFlatline7d: false,
    ...overrides,
  };
}

describe("URL state, unified filtering, and smart peer helpers", () => {
  it("parses defaults cleanly and serializes compactly", () => {
    const empty = parseOverviewSearchParams(new URLSearchParams());
    expect(empty).toEqual({
      tab: "daftar",
      filters: DEFAULT_DIRECTORY_FILTERS,
      compareImeis: [],
      anomalyKind: "all",
    });
    expect(serializeOverviewSearchParams(empty)).toBe("");
  });

  it("round-trips tab=anomali and anomali filter query param, ignoring invalid values", () => {
    const parsed = parseOverviewSearchParams(
      new URLSearchParams("tab=anomali&anomali=rise_no_rain&pt=THIP")
    );
    expect(parsed.tab).toBe("anomali");
    expect(parsed.anomalyKind).toBe("rise_no_rain");
    expect(parsed.filters.pt).toBe("THIP");

    const qs = serializeOverviewSearchParams(parsed);
    expect(qs).toContain("tab=anomali");
    expect(qs).toContain("anomali=rise_no_rain");
    expect(parseOverviewSearchParams(new URLSearchParams(qs))).toEqual(parsed);

    const fallback = parseOverviewSearchParams(
      new URLSearchParams("tab=anomali&anomali=bukan_kategori")
    );
    expect(fallback.tab).toBe("anomali");
    expect(fallback.anomalyKind).toBe("all");
    expect(serializeOverviewSearchParams(fallback)).toBe("tab=anomali");
  });

  it("round-trips non-default state and caps compare IMEIs at 4 unique entries", () => {
    const raw = new URLSearchParams(
      "tab=peta&q=EBO&pt=THIP&status=Tidak+kirim&sort=tmat_terkering&compare=1,2,2,3,4,5"
    );
    const parsed = parseOverviewSearchParams(raw);
    expect(parsed.tab).toBe("peta");
    expect(parsed.filters.search).toBe("EBO");
    expect(parsed.filters.pt).toBe("THIP");
    expect(parsed.filters.status).toBe("Tidak kirim");
    expect(parsed.filters.sort).toBe("tmat_terkering");
    expect(parsed.compareImeis).toEqual(["1", "2", "3", "4"]);
    expect(countActiveFilters(parsed.filters)).toBe(4);

    const serialized = serializeOverviewSearchParams(parsed);
    const reparsed = parseOverviewSearchParams(new URLSearchParams(serialized));
    expect(reparsed).toEqual(parsed);
  });

  it("sanitizes ?from= return URLs to prevent open redirects", () => {
    expect(parseReturnHref(null)).toBe("/");
    expect(parseReturnHref("https://evil.example/phish")).toBe("/");
    expect(parseReturnHref("//evil.example/phish")).toBe("/");
    expect(parseReturnHref("javascript:alert(1)")).toBe("/");
    expect(parseReturnHref("/?tab=peta&pt=THIP")).toBe("/?tab=peta&pt=THIP");

    const href = buildDetailHref("86580001", "tab=peta&pt=THIP", "analisis", "30d");
    expect(href).toBe(
      "/perangkat/86580001?from=%2F%3Ftab%3Dpeta%26pt%3DTHIP&tab=analisis&range=30d"
    );
  });

  it("filters and sorts stations consistently across problem priority, TMAT, and GPS", () => {
    const s1 = makeStation("111", "THIP", "75-11", {
      status: "Tidak kirim",
      ageHours: 96,
      lastValueCm: -48,
      tmatZone: "Kering",
      gps: {
        lat: null,
        lng: null,
        satellites: 0,
        isLocked: false,
        coordSource: "reference",
        activeLat: -0.2,
        activeLng: 102.9,
        googleMapsUrl: null,
      },
    });
    const s2 = makeStation("222", "PLD", "D28", {
      status: "Terlambat",
      ageHours: 6,
      lastValueCm: -20,
      tmatZone: "Ideal",
    });
    const s3 = makeStation("333", "THIP", "49-33", {
      status: "Aktif",
      lastValueCm: -52,
      tmatZone: "Kering",
    });

    const ordered = filterAndSortStations([s3, s2, s1], DEFAULT_DIRECTORY_FILTERS);
    expect(ordered.map((s) => s.meta.imei)).toEqual(["111", "222", "333"]);

    const dryOnly = filterAndSortStations([s1, s2, s3], {
      ...DEFAULT_DIRECTORY_FILTERS,
      zone: "Kering",
      sort: "tmat_terkering",
    });
    expect(dryOnly.map((s) => s.meta.imei)).toEqual(["333", "111"]);

    const gpsUnlocked = filterAndSortStations([s1, s2, s3], {
      ...DEFAULT_DIRECTORY_FILTERS,
      gps: "Belum lock",
    });
    expect(gpsUnlocked.map((s) => s.meta.imei)).toEqual(["111"]);

    const stepper = getOrderedStationsForStepper([s3, s2, s1]);
    expect(stepper.map((s) => s.meta.imei)).toEqual(["111", "222", "333"]);
  });

  it("picks smart compare peer preferring same PT with valid TMAT data", () => {
    const current = makeStation("111", "THIP", "75-11", { lastValueCm: -36 });
    const samePtNoData = makeStation("112", "THIP", "75-12", { lastValueCm: null });
    const samePtActive = makeStation("113", "THIP", "49-33", { lastValueCm: -44 });
    const otherPt = makeStation("222", "PLD", "D28", { lastValueCm: -22 });

    const peer = pickSmartComparePeer(current, [current, samePtNoData, otherPt, samePtActive]);
    expect(peer?.meta.imei).toBe("113");
  });
});
