import { NextRequest, NextResponse } from "next/server";
import { fetchCompareSeries, StationNotFoundError } from "@/lib/netra-client";
import type { TimeRange } from "@/lib/types";

export const dynamic = "force-dynamic";

const VALID_RANGES = new Set<TimeRange>(["24h", "7d", "30d"]);

export async function GET(request: NextRequest) {
  try {
    const rawImeis = request.nextUrl.searchParams.get("imeis") ?? "";
    const imeis = Array.from(
      new Set(
        rawImeis
          .split(",")
          .map((item) => item.trim())
          .filter(Boolean)
      )
    );

    if (imeis.length < 2 || imeis.length > 4) {
      return NextResponse.json(
        { error: "Pilih 2 sampai 4 stasiun untuk dibandingkan." },
        { status: 400 }
      );
    }

    if (imeis.some((imei) => !/^[A-Za-z0-9_-]{4,32}$/.test(imei))) {
      return NextResponse.json(
        { error: "Salah satu IMEI stasiun tidak valid." },
        { status: 400 }
      );
    }

    const rawRange = request.nextUrl.searchParams.get("range");
    const range: TimeRange = rawRange ? (rawRange as TimeRange) : "7d";
    if (!VALID_RANGES.has(range)) {
      return NextResponse.json(
        { error: "Parameter range harus bernilai 24h, 7d, atau 30d." },
        { status: 400 }
      );
    }

    const payload = await fetchCompareSeries(imeis, range);
    return NextResponse.json(payload);
  } catch (error) {
    if (error instanceof StationNotFoundError) {
      return NextResponse.json({ error: error.message }, { status: 404 });
    }
    const message =
      error instanceof Error
        ? error.message
        : "Gagal mengambil data perbandingan stasiun.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
