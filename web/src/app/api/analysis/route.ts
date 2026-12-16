import { NextRequest, NextResponse } from "next/server";
import { computeHydrologyMetrics } from "@/lib/analysis";
import {
  generateAnomaliesAnalysis,
  generateCompareAnalysis,
  generateOverviewAnalysis,
  generateStationAnalysis,
} from "@/lib/gemini-analyst";
import {
  fetchCompareSeries,
  fetchOverviewData,
  fetchStationSeries,
  StationNotFoundError,
} from "@/lib/netra-client";
import type { AnalysisRequest, AnalysisResponse, TimeRange } from "@/lib/types";

export const dynamic = "force-dynamic";
export const maxDuration = 45;

const VALID_RANGES = new Set<TimeRange>(["24h", "7d", "30d"]);

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json().catch(() => ({}))) as Partial<AnalysisRequest>;
    const rawRange = body.range ?? "7d";
    if (!VALID_RANGES.has(rawRange)) {
      return NextResponse.json(
        { ok: false, error: "Parameter range harus bernilai 24h, 7d, atau 30d." },
        { status: 400 }
      );
    }

    const range: TimeRange = rawRange;
    const forceRefresh = body.forceRefresh === true;
    const mode =
      body.mode ??
      (body.imei ? "station" : Array.isArray(body.imeis) ? "compare" : "overview");

    if (mode === "overview") {
      const overview = await fetchOverviewData();
      const { analysis, cached } = await generateOverviewAnalysis(overview, {
        forceRefresh,
      });
      const response: AnalysisResponse = {
        ok: true,
        analysis,
        cached,
      };
      return NextResponse.json(response);
    }

    if (mode === "anomalies") {
      const overview = await fetchOverviewData();
      const { analysis, cached } = await generateAnomaliesAnalysis(overview, {
        forceRefresh,
      });
      const response: AnalysisResponse = {
        ok: true,
        analysis,
        cached,
      };
      return NextResponse.json(response);
    }

    if (mode === "station") {
      const imei = (body.imei ?? "").trim();
      if (!imei || !/^[A-Za-z0-9_-]{4,32}$/.test(imei)) {
        return NextResponse.json(
          { ok: false, error: "IMEI stasiun wajib diisi untuk mode station." },
          { status: 400 }
        );
      }
      const { station, series } = await fetchStationSeries(imei, range);
      const metrics = computeHydrologyMetrics(series, range, station.gps);
      const anchor =
        series.length > 0
          ? series[series.length - 1].timestampIso
          : station.lastTimestampIso ?? "none";

      const { analysis, cached } = await generateStationAnalysis(
        station,
        metrics,
        anchor,
        { forceRefresh }
      );

      const response: AnalysisResponse = {
        ok: true,
        analysis,
        cached,
      };
      return NextResponse.json(response);
    }

    if (mode === "compare") {
      const imeis = Array.from(
        new Set((body.imeis ?? []).map((item) => item.trim()).filter(Boolean))
      );
      if (imeis.length < 2 || imeis.length > 4) {
        return NextResponse.json(
          {
            ok: false,
            error: "Mode compare membutuhkan 2 sampai 4 IMEI stasiun.",
          },
          { status: 400 }
        );
      }

      const comparePayload = await fetchCompareSeries(imeis, range);
      const anchor = comparePayload.stations
        .map((s) =>
          s.series.length > 0
            ? s.series[s.series.length - 1].timestampIso
            : "none"
        )
        .join("|");

      const { analysis, cached } = await generateCompareAnalysis(
        comparePayload.stations,
        range,
        anchor,
        { forceRefresh }
      );

      const response: AnalysisResponse = {
        ok: true,
        analysis,
        cached,
      };
      return NextResponse.json(response);
    }

    return NextResponse.json(
      { ok: false, error: "Mode analisis tidak dikenali." },
      { status: 400 }
    );
  } catch (error) {
    if (error instanceof StationNotFoundError) {
      return NextResponse.json(
        { ok: false, error: error.message },
        { status: 404 }
      );
    }
    const message =
      error instanceof Error
        ? error.message
        : "Gagal menghasilkan analisis hidrologi.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
