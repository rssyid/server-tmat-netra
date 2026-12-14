import { NextResponse } from "next/server";
import { invalidateAllTmatCache } from "@/lib/cache";

export const dynamic = "force-dynamic";

export async function POST() {
  try {
    const result = await invalidateAllTmatCache();
    if (!result.ok) {
      return NextResponse.json(
        {
          ok: false,
          cooldownRemainingSec: result.cooldownRemainingSec,
          message: `Tunggu ${result.cooldownRemainingSec} detik sebelum menyegarkan data kembali.`,
        },
        { status: 429 }
      );
    }

    return NextResponse.json({
      ok: true,
      cooldownRemainingSec: 0,
      message: "Cache data berhasil dibersihkan. Data terbaru siap dimuat.",
    });
  } catch (error) {
    const message =
      error instanceof Error
        ? error.message
        : "Gagal menyegarkan cache data.";
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
