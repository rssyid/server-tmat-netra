"use client";

import { formatDecimalId } from "@/lib/format-id";
import type { TmatZone } from "@/lib/types";

interface TmatDepthScaleProps {
  valueCm: number | null;
  zone: TmatZone;
  size?: "compact" | "full";
}

const MIN_CM = -60;
const MAX_CM = 0;

function toPct(cm: number): number {
  const clamped = Math.min(MAX_CM, Math.max(MIN_CM, cm));
  return ((clamped - MIN_CM) / (MAX_CM - MIN_CM)) * 100;
}

/**
 * Calibrated horizontal depth gauge against PP 57/2016 thresholds (-40 cm and -10 cm).
 */
export function TmatDepthScale({
  valueCm,
  zone,
  size = "compact",
}: TmatDepthScaleProps) {
  const isCompact = size === "compact";

  if (valueCm === null || !Number.isFinite(valueCm)) {
    return (
      <div
        className="w-full min-w-[116px]"
        aria-label="Skala TMAT: belum ada data"
      >
        <div
          className={`flex w-full items-center justify-center rounded-[3px] border border-dashed border-[#C9D3CE] bg-[#EDF1EE] text-[10px] font-medium text-[#435350] ${
            isCompact ? "h-2.5" : "h-3.5"
          }`}
        />
        {!isCompact && (
          <div className="mt-1 flex justify-between text-[11px] font-telemetry text-[#435350]">
            <span>-60 cm</span>
            <span>-40 cm</span>
            <span>-10 cm</span>
            <span>0 cm</span>
          </div>
        )}
      </div>
    );
  }

  const pct = toPct(valueCm);
  const markerColor =
    zone === "Kering"
      ? "bg-[#B42318]"
      : zone === "Sangat dangkal"
        ? "bg-[#165B8C]"
        : "bg-[#166534]";

  const isUnder = valueCm < MIN_CM;
  const isOver = valueCm > MAX_CM;

  return (
    <div
      className="w-full min-w-[116px]"
      aria-label={`Skala kedalaman TMAT ${formatDecimalId(valueCm, 1)} cm, zona ${zone}, batas ideal -40 sampai -10 cm`}
      title={`TMAT ${formatDecimalId(valueCm, 1)} cm (batas PP 57/2016: -40 sampai -10 cm)`}
    >
      <div
        className={`relative w-full overflow-hidden rounded-[3px] border border-[#6B7E7A] bg-[#FFFFFF] ${
          isCompact ? "h-2.5" : "h-4"
        }`}
      >
        {/* Zone bands: Kering (-60..-40 = 33.33%), Ideal (-40..-10 = 50%), Sangat dangkal (-10..0 = 16.67%) */}
        <div
          className="absolute inset-y-0 left-0 bg-[#FDE8E8]"
          style={{ width: "33.3333%" }}
        />
        <div
          className="absolute inset-y-0 bg-[#E4F5EC]"
          style={{ left: "33.3333%", width: "50%" }}
        />
        <div
          className="absolute inset-y-0 right-0 bg-[#E3EFF8]"
          style={{ width: "16.6667%" }}
        />

        {/* Survey tick lines at -40 cm and -10 cm */}
        <div
          className="absolute inset-y-0 w-px bg-[#B42318]/65"
          style={{ left: "33.3333%" }}
          aria-hidden="true"
        />
        <div
          className="absolute inset-y-0 w-px bg-[#165B8C]/65"
          style={{ left: "83.3333%" }}
          aria-hidden="true"
        />

        {/* Actual reading needle */}
        <div
          className={`absolute top-0 bottom-0 -translate-x-1/2 rounded-[1px] ring-1 ring-[#FFFFFF] ${markerColor} ${
            isCompact ? "w-1.5" : "w-2"
          }`}
          style={{
            left: `clamp(3px, ${pct.toFixed(2)}%, calc(100% - 3px))`,
          }}
        />
      </div>

      {!isCompact && (
        <div className="font-telemetry relative mt-1.5 h-4 text-[11px] font-medium text-[#435350]">
          <span className="absolute left-0">{isUnder ? "< -60 cm" : "-60 cm"}</span>
          <span
            className="absolute -translate-x-1/2 text-[#912018]"
            style={{ left: "33.3333%" }}
          >
            -40 cm
          </span>
          <span
            className="absolute -translate-x-1/2 text-[#165B8C]"
            style={{ left: "83.3333%" }}
          >
            -10 cm
          </span>
          <span className="absolute right-0">{isOver ? "> 0 cm" : "0 cm"}</span>
        </div>
      )}
    </div>
  );
}
