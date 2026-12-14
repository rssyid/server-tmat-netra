"use client";

import React, { useMemo } from "react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { HourlyPoint, TimeRange } from "@/lib/types";
import {
  formatCompactDatetimeId,
  formatDecimalId,
  formatPercentId,
} from "@/lib/format-id";

interface SensorChartsProps {
  series: HourlyPoint[];
  range: TimeRange;
}

interface ChartPoint extends HourlyPoint {
  shortTick: string;
}

function formatAxisTick(point: HourlyPoint, range: TimeRange): string {
  const date = new Date(point.timestampIso);
  if (Number.isNaN(date.getTime())) {
    return point.labelWib;
  }
  const compact = formatCompactDatetimeId(date);
  if (range === "24h") {
    const parts = compact.split(" ");
    return parts[parts.length - 1] ?? compact;
  }
  return compact;
}

interface CustomTooltipPayloadItem {
  payload?: ChartPoint;
}

interface SensorTooltipProps {
  active?: boolean;
  payload?: CustomTooltipPayloadItem[];
}

function SensorTooltip({ active, payload }: SensorTooltipProps) {
  if (!active || !payload || payload.length === 0 || !payload[0]?.payload) {
    return null;
  }
  const point = payload[0].payload;

  return (
    <div className="border-2 border-[#111111] bg-[#FFFFFF] p-3 shadow-[4px_4px_0px_#111111] text-xs text-[#111111] min-w-[210px]">
      <p className="font-telemetry font-bold border-b-2 border-[#111111] pb-1.5 mb-2">
        {point.labelWib}
      </p>
      <dl className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <dt className="font-semibold text-[#14332B]">TMAT</dt>
          <dd className="font-telemetry font-bold">
            {point.valueCm !== null
              ? `${formatDecimalId(point.valueCm, 1)} cm`
              : "Tidak ada data"}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt className="font-semibold text-[#1D4ED8]">Curah hujan</dt>
          <dd className="font-telemetry font-bold">
            {point.rainMmHour !== null
              ? `${formatDecimalId(point.rainMmHour, 1)} mm/jam`
              : "Tidak ada data"}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt className="font-semibold text-[#14532D]">Kelembaban tanah</dt>
          <dd className="font-telemetry font-bold">
            {point.soilMoisturePct !== null
              ? formatPercentId(point.soilMoisturePct)
              : "Tidak ada data"}
          </dd>
        </div>
      </dl>
    </div>
  );
}

export function SensorCharts({ series, range }: SensorChartsProps) {
  const chartData = useMemo<ChartPoint[]>(
    () =>
      series.map((pt) => ({
        ...pt,
        shortTick: formatAxisTick(pt, range),
      })),
    [series, range]
  );

  const hasAnyValidReading = useMemo(
    () =>
      series.some(
        (pt) =>
          pt.valueCm !== null ||
          pt.rainMmHour !== null ||
          pt.soilMoisturePct !== null
      ),
    [series]
  );

  const hasTmat = useMemo(
    () => series.some((pt) => pt.valueCm !== null),
    [series]
  );
  const hasRain = useMemo(
    () => series.some((pt) => pt.rainMmHour !== null),
    [series]
  );
  const hasSoil = useMemo(
    () => series.some((pt) => pt.soilMoisturePct !== null),
    [series]
  );

  const tmatDomain = useMemo<[number, number]>(() => {
    const values = series
      .map((pt) => pt.valueCm)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    if (values.length === 0) {
      return [-60, 10];
    }
    const minVal = Math.min(...values, -45);
    const maxVal = Math.max(...values, 0);
    return [Math.floor(minVal - 5), Math.ceil(maxVal + 5)];
  }, [series]);

  const rainMax = useMemo<number>(() => {
    const values = series
      .map((pt) => pt.rainMmHour)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    if (values.length === 0) {
      return 10;
    }
    const maxVal = Math.max(...values, 5);
    return Math.ceil(maxVal * 1.15);
  }, [series]);

  if (series.length === 0 || !hasAnyValidReading) {
    return (
      <section
        aria-label="Grafik pembacaan sensor"
        className="brutal-box p-5 bg-[#FFFFFF]"
      >
        <h2 className="text-lg font-extrabold text-[#111111] mb-2">
          Grafik pembacaan sensor per jam
        </h2>
        <div className="border-2 border-[#111111] bg-[#F5F2EB] p-5 text-sm text-[#111111]">
          <p className="font-bold mb-1">
            Belum ada data sensor yang dapat ditampilkan pada rentang ini.
          </p>
          <p className="text-[#3F3F46]">
            Coba pilih rentang waktu yang lebih panjang (7 hari atau 30 hari) atau periksa koneksi perangkat di Netra360.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Grafik pembacaan sensor"
      className="brutal-box p-4 sm:p-5 bg-[#FFFFFF] space-y-6"
    >
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2 border-b-2 border-[#111111] pb-3">
        <div>
          <h2 className="text-lg sm:text-xl font-extrabold text-[#111111]">
            Grafik pembacaan sensor per jam
          </h2>
          <p className="text-xs sm:text-sm text-[#3F3F46]">
            Arahkan kursor atau ketuk titik grafik untuk melihat ketiga pembacaan pada jam yang sama.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs font-semibold">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block w-4 h-0.5 border-t-2 border-dashed border-[#B91C1C]"
              aria-hidden="true"
            />
            Batas kering (-40 cm)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block w-4 h-0.5 border-t-2 border-dashed border-[#1D4ED8]"
              aria-hidden="true"
            />
            Batas dangkal (-10 cm)
          </span>
        </div>
      </div>

      {/* Chart 1: Kedalaman air tanah (cm) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm sm:text-base font-bold text-[#111111]">
            Kedalaman air tanah (cm)
          </h3>
          {!hasTmat && (
            <span className="text-xs font-bold text-[#92400E] bg-[#FEF3C7] border-2 border-[#111111] px-2 py-0.5">
              Sensor TMAT kosong
            </span>
          )}
        </div>
        <div className="w-full h-[230px] sm:h-[250px] min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={chartData}
              syncId="tmat-sync"
              margin={{ top: 12, right: 12, left: -6, bottom: 4 }}
            >
              <CartesianGrid stroke="#D4D4D8" strokeDasharray="3 3" />
              <XAxis
                dataKey="timestampIso"
                tickFormatter={(_val, idx) => chartData[idx]?.shortTick ?? ""}
                minTickGap={36}
                tick={{ fontSize: 11, fill: "#111111", fontFamily: "var(--font-azeret-mono)" }}
                stroke="#111111"
              />
              <YAxis
                domain={tmatDomain}
                tick={{ fontSize: 11, fill: "#111111", fontFamily: "var(--font-azeret-mono)" }}
                tickFormatter={(v) => formatDecimalId(Number(v), 0)}
                stroke="#111111"
                width={48}
              />
              <Tooltip content={<SensorTooltip />} />
              <ReferenceLine
                y={-10}
                stroke="#1D4ED8"
                strokeWidth={2}
                strokeDasharray="6 3"
                label={{
                  value: "Batas dangkal -10 cm",
                  position: "insideTopRight",
                  fill: "#1D4ED8",
                  fontSize: 11,
                  fontWeight: 700,
                }}
              />
              <ReferenceLine
                y={-40}
                stroke="#B91C1C"
                strokeWidth={2}
                strokeDasharray="6 3"
                label={{
                  value: "Batas kering -40 cm",
                  position: "insideBottomRight",
                  fill: "#B91C1C",
                  fontSize: 11,
                  fontWeight: 700,
                }}
              />
              <Area
                type="monotone"
                dataKey="valueCm"
                name="TMAT (cm)"
                stroke="#14332B"
                strokeWidth={2.5}
                fill="#14332B"
                fillOpacity={0.14}
                connectNulls={false}
                isAnimationActive={false}
                activeDot={{ r: 5, fill: "#FACC15", stroke: "#111111", strokeWidth: 2 }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Chart 2: Curah hujan per jam (mm) */}
      <div className="space-y-2 border-t-2 border-[#111111] pt-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm sm:text-base font-bold text-[#111111]">
            Curah hujan per jam (mm)
          </h3>
          {!hasRain && (
            <span className="text-xs font-bold text-[#92400E] bg-[#FEF3C7] border-2 border-[#111111] px-2 py-0.5">
              Sensor hujan kosong
            </span>
          )}
        </div>
        <div className="w-full h-[170px] sm:h-[185px] min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={chartData}
              syncId="tmat-sync"
              margin={{ top: 8, right: 12, left: -6, bottom: 4 }}
            >
              <CartesianGrid stroke="#D4D4D8" strokeDasharray="3 3" />
              <XAxis
                dataKey="timestampIso"
                tickFormatter={(_val, idx) => chartData[idx]?.shortTick ?? ""}
                minTickGap={36}
                tick={{ fontSize: 11, fill: "#111111", fontFamily: "var(--font-azeret-mono)" }}
                stroke="#111111"
              />
              <YAxis
                domain={[0, rainMax]}
                tick={{ fontSize: 11, fill: "#111111", fontFamily: "var(--font-azeret-mono)" }}
                tickFormatter={(v) => formatDecimalId(Number(v), 0)}
                stroke="#111111"
                width={48}
              />
              <Tooltip content={<SensorTooltip />} />
              <Bar
                dataKey="rainMmHour"
                name="Hujan (mm/jam)"
                fill="#1D4ED8"
                stroke="#111111"
                strokeWidth={1}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Chart 3: Kelembaban tanah (%) */}
      <div className="space-y-2 border-t-2 border-[#111111] pt-5">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm sm:text-base font-bold text-[#111111]">
            Kelembaban tanah (%)
          </h3>
          {!hasSoil && (
            <span className="text-xs font-bold text-[#92400E] bg-[#FEF3C7] border-2 border-[#111111] px-2 py-0.5">
              Sensor kelembaban kosong
            </span>
          )}
        </div>
        <div className="w-full h-[175px] sm:h-[190px] min-w-0">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={chartData}
              syncId="tmat-sync"
              margin={{ top: 8, right: 12, left: -6, bottom: 4 }}
            >
              <CartesianGrid stroke="#D4D4D8" strokeDasharray="3 3" />
              <XAxis
                dataKey="timestampIso"
                tickFormatter={(_val, idx) => chartData[idx]?.shortTick ?? ""}
                minTickGap={36}
                tick={{ fontSize: 11, fill: "#111111", fontFamily: "var(--font-azeret-mono)" }}
                stroke="#111111"
              />
              <YAxis
                domain={[0, 100]}
                tick={{ fontSize: 11, fill: "#111111", fontFamily: "var(--font-azeret-mono)" }}
                tickFormatter={(v) => `${v}%`}
                stroke="#111111"
                width={48}
              />
              <Tooltip content={<SensorTooltip />} />
              <Line
                type="monotone"
                dataKey="soilMoisturePct"
                name="Kelembaban (%)"
                stroke="#14532D"
                strokeWidth={2.5}
                dot={false}
                connectNulls={false}
                isAnimationActive={false}
                activeDot={{ r: 5, fill: "#FACC15", stroke: "#111111", strokeWidth: 2 }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  );
}
