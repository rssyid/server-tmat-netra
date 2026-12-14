import { NextResponse } from "next/server";
import { getRefreshCooldownRemainingSec } from "@/lib/cache";
import { fetchOverviewData } from "@/lib/netra-client";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const [payload, cooldownRemainingSec] = await Promise.all([
      fetchOverviewData(),
      getRefreshCooldownRemainingSec(),
    ]);

    return NextResponse.json({
      ...payload,
      cooldownRemainingSec,
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal mengambil data ringkasan Netra360.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
