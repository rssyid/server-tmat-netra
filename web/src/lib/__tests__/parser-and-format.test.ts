import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  buildGoogleMapsUrl,
  buildSingleViewUrl,
  formatCompactDatetimeId,
  formatDateId,
  formatDatetimeId,
  formatDecimalId,
  formatDurationId,
  formatPercentId,
  formatShortDayLabel,
  formatTimeId,
  parseStationName,
} from "../format-id";
import {
  buildFourSensorSelect,
  parseDashboardMetadata,
  parseGrafanaSeries,
  type GrafanaDashboardJson,
} from "../netra-client";

describe("parseStationName (KPN naming parity)", () => {
  it("parses standard company-block pattern BAS - A07", () => {
    expect(parseStationName("BAS - A07", "BAS")).toEqual({
      pt: "BAS",
      estate: "BAS",
      block: "A07",
    });
  });

  it("maps estate prefixes PLDK and SUMK to company codes PLD and SUM", () => {
    expect(parseStationName("PLDK - D28", "PLD")).toEqual({
      pt: "PLD",
      estate: "PLDK",
      block: "D28",
    });
    expect(parseStationName("SUMK - F37", "SUM")).toEqual({
      pt: "SUM",
      estate: "SUMK",
      block: "F37",
    });
    expect(
      parseStationName("PLDK - D28", "", ["PLD", "SUM", "BAS"])
    ).toEqual({
      pt: "PLD",
      estate: "PLDK",
      block: "D28",
    });
  });

  it("parses space-separated PT and Estate like THIP EBO - 75-11", () => {
    expect(parseStationName("THIP EBO - 75-11", "THIP")).toEqual({
      pt: "THIP",
      estate: "EBO",
      block: "75-11",
    });
    expect(parseStationName("THIP EBO - 75-11")).toEqual({
      pt: "THIP",
      estate: "EBO",
      block: "75-11",
    });
  });

  it("strips trailing digits when companyCode is omitted like GAN1 - M096", () => {
    expect(parseStationName("GAN1 - M096")).toEqual({
      pt: "GAN",
      estate: "GAN1",
      block: "M096",
    });
  });
});

describe("parseDashboardMetadata (Panel 40 & Panel 60)", () => {
  it("extracts stations, Panel 60 datasource/measurement, and Panel 40 reference coordinates", () => {
    const dashboard: GrafanaDashboardJson = {
      templating: {
        list: [
          {
            name: "region",
            query: "Kalbar : 865800051111111|865800052222222, Riau : 865800053333333",
          },
          {
            name: "company",
            query:
              "PLD - PT Putra Lirik Domas : 865800051111111, THIP - PT TH Indo Plantations : 865800053333333",
          },
          {
            name: "station",
            query:
              "PLDK - D28 : 865800051111111, GAN1 - M096 : 865800052222222, THIP EBO - 75-11 : 865800053333333",
          },
        ],
      },
      panels: [
        {
          id: 40,
          title: "Lokasi Stasiun",
          targets: [
            {
              query:
                'SELECT mean("x") * 0 + -1.23456 AS "Latitude", mean("y") * 0 + 109.65432 AS "Longitude" FROM "new_nsense_2_db" WHERE ("imei"::tag =~ /^865800051111111$/)',
            },
            {
              query:
                'SELECT mean("x") * 0 + 0.45678 AS "Latitude", mean("y") * 0 + 102.98765 AS "Longitude" FROM "new_nsense_2_db" WHERE ("imei"::tag =~ /^865800053333333$/)',
            },
          ],
        },
        {
          id: 60,
          type: "table",
          title: "Historical TMAT",
          datasource: { type: "influxdb", uid: "influx-uid-1" },
          targets: [
            {
              query:
                'SELECT last("calc_water_table_B") * -1 AS "p01" FROM "custom_tmat_db" WHERE $timeFilter',
            },
          ],
        },
      ],
    };

    const meta = parseDashboardMetadata(
      dashboard,
      "https://datalab.netra360.id",
      "19"
    );

    expect(meta.datasource).toEqual({ type: "influxdb", uid: "influx-uid-1" });
    expect(meta.measurement).toBe("custom_tmat_db");
    expect(meta.stations).toHaveLength(3);

    const pldk = meta.stations[0];
    expect(pldk.pt).toBe("PLD");
    expect(pldk.estate).toBe("PLDK");
    expect(pldk.block).toBe("D28");
    expect(pldk.region).toBe("Kalbar");
    expect(pldk.coords).toEqual({
      lat: -1.23456,
      lng: 109.65432,
      precision: "station",
      source: "Netra360 Panel 40",
      label: "PLDK - D28",
    });
    expect(pldk.singleViewUrl).toBe(
      "https://datalab.netra360.id/d/tmat-kpn-single/tmat-single-view?orgId=19&var-station=865800051111111"
    );

    const gan = meta.stations[1];
    expect(gan.pt).toBe("GAN");
    expect(gan.coords).toBeNull();

    const thip = meta.stations[2];
    expect(thip.pt).toBe("THIP");
    expect(thip.estate).toBe("EBO");
    expect(thip.block).toBe("75-11");
    expect(thip.region).toBe("Riau");
    expect(thip.coords?.lat).toBe(0.45678);
    expect(thip.coords?.lng).toBe(102.98765);
  });
});

describe("Indonesian EYD formatters (WIB, comma decimals, attached %)", () => {
  it("formats dates and times in WIB regardless of host timezone", () => {
    const iso = "2026-12-14T17:06:00.000Z"; // 2026-12-15 00:06 WIB
    expect(formatDateId(iso)).toBe("15 Desember 2026");
    expect(formatTimeId(iso)).toBe("00.06 WIB");
    expect(formatDatetimeId(iso)).toBe("15 Desember 2026 pukul 00.06 WIB");
    expect(formatCompactDatetimeId(iso)).toBe("15 Des, 00.06");
    expect(formatShortDayLabel("2026-12-15")).toBe("15 Des");
  });

  it("formats numbers with comma decimals and attached percentage", () => {
    expect(formatDecimalId(-32.8)).toBe("-32,8");
    expect(formatDecimalId(1234.5)).toBe("1.234,5");
    expect(formatDecimalId(-0.02, 1)).toBe("0,0");
    expect(formatDecimalId(null)).toBe("Tidak ada");
    expect(formatPercentId(66.8)).toBe("66,8%");
    expect(formatPercentId(100)).toBe("100%");
    expect(formatPercentId(undefined)).toBe("Tidak ada");
  });

  it("formats durations cleanly without em dashes", () => {
    expect(formatDurationId(null)).toBe("Belum ada data");
    expect(formatDurationId(0)).toBe("Baru saja");
    expect(formatDurationId(0.25)).toBe("15 menit");
    expect(formatDurationId(4.5)).toBe("4 jam 30 menit");
    expect(formatDurationId(50)).toBe("2 hari 2 jam");
  });

  it("builds Netra360 single view and Google Maps URLs", () => {
    expect(
      buildSingleViewUrl("https://datalab.netra360.id/", "19", "123456")
    ).toBe(
      "https://datalab.netra360.id/d/tmat-kpn-single/tmat-single-view?orgId=19&var-station=123456"
    );
    expect(buildGoogleMapsUrl(-1.23, 109.45)).toBe(
      "https://www.google.com/maps?q=-1.23,109.45"
    );
  });

  it("uses ORDER BY time DESC without multi-selector last() for 5y fallback and drops epoch 0 timestamps", () => {
    const fallbackSql = buildFourSensorSelect("new_nsense_2_db", "867573074262724", false);
    expect(fallbackSql).toContain("ORDER BY time DESC LIMIT 10");
    expect(fallbackSql).not.toContain("last(");

    const parsed = parseGrafanaSeries({
      frames: [
        {
          schema: {
            fields: [
              { name: "Time", type: "time" },
              { name: "tmat", type: "number" },
            ],
          },
          data: {
            values: [
              [0, 1765700000000],
              [-30.5, -28.4],
            ],
          },
        },
      ],
    });
    expect(parsed).toHaveLength(1);
    expect(parsed[0].timestampMs).toBe(1765700000000);
    expect(parsed[0].valueCm).toBe(-28.4);
  });
});
