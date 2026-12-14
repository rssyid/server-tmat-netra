import { NextRequest, NextResponse } from "next/server";
import {
  buildDeterministicStationAnalysis,
  computeHydrologyMetrics,
} from "@/lib/analysis";
import {
  fetchStationSeries,
  StationNotFoundError,
} from "@/lib/netra-client";
import type { StationDetailPayload, TimeRange } from "@/lib/types";

export const dynamic = "force-dynamic";

const VALID_RANGES = new Set<TimeRange>(["24h", "7d", "30d"]);

function parseRange(raw: string | null): TimeRange | null {
  if (!raw) return "7d";
  if (VALID_RANGES.has(raw as TimeRange)) {
    return raw as TimeRange;
  }
  return null;
}

export async function GET(
  request: NextRequest,
  context: { params: Promise<{ imei: string }> }
) {
  try {
    const { imei: rawImei } = await context.params;
    const imei = (rawImei ?? "").trim();

    if (!imei || !/^[A-Za-z0-9_-]{4,32}$/.test(imei)) {
      return NextResponse.json(
        { error: "Format IMEI stasiun tidak valid." },
        { status: 400 }
      );
    }

    const range = parseRange(request.nextUrl.searchParams.get("range"));
    if (!range) {
      return NextResponse.json(
        { error: "Parameter range harus bernilai 24h, 7d, atau 30d." },
        { status: 400 }
      );
    }

    const { station, series, generatedAtIso, generatedAtWibLabel } =
      await fetchStationSeries(imei, range);

    const metrics = computeHydrologyMetrics(series, range, station.gps);
    const analysis = buildDeterministicStationAnalysis(station, metrics);

    const payload: StationDetailPayload = {
      generatedAtIso,
      generatedAtWibLabel,
      range,
      station,
      series,
      metrics,
      analysis,
    };

    return NextResponse.json(payload);
  } catch (error) {
    if (error instanceof StationNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    const message =
      error instanceof Error
        ? error.message
        : "Gagal mengambil data stasiun Netra360.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
