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
    <div className="min-w-[210px] rounded-[6px] border border-[#6B7E7A] bg-[#FFFFFF] p-3 text-xs text-[#132422] shadow-[var(--shadow-overlay)]">
      <p className="font-telemetry mb-2 border-b border-[#C9D3CE] pb-1.5 font-bold">
        {point.labelWib}
      </p>
      <dl className="space-y-1.5">
        <div className="flex items-center justify-between gap-4">
          <dt className="font-semibold text-[#0D4A45]">TMAT</dt>
          <dd className="font-telemetry font-bold">
            {point.valueCm !== null
              ? `${formatDecimalId(point.valueCm, 1)} cm`
              : "Tidak ada data"}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt className="font-semibold text-[#165B8C]">Curah hujan</dt>
          <dd className="font-telemetry font-bold">
            {point.rainMmHour !== null
              ? `${formatDecimalId(point.rainMmHour, 1)} mm/jam`
              : "Tidak ada data"}
          </dd>
        </div>
        <div className="flex items-center justify-between gap-4">
          <dt className="font-semibold text-[#166534]">Kelembaban tanah</dt>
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
        className="survey-panel p-4 sm:p-5"
      >
        <h2 className="mb-2 text-lg font-bold text-[#132422]">
          Grafik pembacaan sensor per jam
        </h2>
        <div className="rounded-[4px] border border-[#C9D3CE] bg-[#F6F7F4] p-5 text-sm text-[#132422]">
          <p className="mb-1 font-bold">
            Belum ada data sensor yang dapat ditampilkan pada rentang ini.
          </p>
          <p className="text-[#435350]">
            Coba pilih rentang waktu yang lebih panjang (7 hari atau 30 hari) atau periksa koneksi perangkat di Netra360.
          </p>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-label="Grafik pembacaan sensor"
      className="survey-panel space-y-5 p-4 sm:p-5"
    >
      <div className="flex flex-col justify-between gap-2 border-b border-[#C9D3CE] pb-3 sm:flex-row sm:items-center">
        <div>
          <h2 className="text-lg font-bold text-[#132422]">
            Grafik pembacaan sensor per jam
          </h2>
          <p className="text-xs text-[#435350] sm:text-sm">
            Arahkan kursor atau ketuk titik grafik untuk melihat ketiga pembacaan pada jam yang sama.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3 text-xs font-semibold text-[#132422]">
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#B42318]"
              aria-hidden="true"
            />
            Batas kering (-40 cm)
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span
              className="inline-block h-0.5 w-4 border-t-2 border-dashed border-[#165B8C]"
              aria-hidden="true"
            />
            Batas dangkal (-10 cm)
          </span>
        </div>
      </div>

      {/* Chart 1: Kedalaman air tanah (cm) */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#132422] sm:text-base">
            Kedalaman air tanah (cm)
          </h3>
          {!hasTmat && (
            <span className="rounded-[4px] border border-[#E7C27B] bg-[#FEF3C7] px-2 py-0.5 text-xs font-semibold text-[#92400E]">
              Sensor TMAT kosong
            </span>
          )}
        </div>
        <div className="h-[230px] w-full min-w-0 sm:h-[250px]">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart
              data={chartData}
              syncId="tmat-sync"
              margin={{ top: 12, right: 12, left: -6, bottom: 4 }}
            >
              <CartesianGrid stroke="#DDE3E0" strokeDasharray="3 3" />
              <XAxis
                dataKey="timestampIso"
                tickFormatter={(_val, idx) => chartData[idx]?.shortTick ?? ""}
                minTickGap={36}
                tick={{
                  fontSize: 11,
                  fill: "#435350",
                  fontFamily: "var(--font-azeret-mono)",
                }}
                stroke="#6B7E7A"
              />
              <YAxis
                domain={tmatDomain}
                tick={{
                  fontSize: 11,
                  fill: "#435350",
                  fontFamily: "var(--font-azeret-mono)",
                }}
                tickFormatter={(v) => formatDecimalId(Number(v), 0)}
                stroke="#6B7E7A"
                width={48}
              />
              <Tooltip content={<SensorTooltip />} />
              <ReferenceLine
                y={-10}
                stroke="#165B8C"
                strokeWidth={1.75}
                strokeDasharray="6 3"
                label={{
                  value: "Batas dangkal -10 cm",
                  position: "insideTopRight",
                  fill: "#165B8C",
                  fontSize: 11,
                  fontWeight: 700,
                }}
              />
              <ReferenceLine
                y={-40}
                stroke="#B42318"
                strokeWidth={1.75}
                strokeDasharray="6 3"
                label={{
                  value: "Batas kering -40 cm",
                  position: "insideBottomRight",
                  fill: "#B42318",
                  fontSize: 11,
                  fontWeight: 700,
                }}
              />
              <Area
                type="monotone"
                dataKey="valueCm"
                name="TMAT (cm)"
                stroke="#0D4A45"
                strokeWidth={2.25}
                fill="#0D4A45"
                fillOpacity={0.12}
                connectNulls={false}
                isAnimationActive={false}
                activeDot={{
                  r: 5,
                  fill: "#0D4A45",
                  stroke: "#FFFFFF",
                  strokeWidth: 2,
                }}
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Chart 2: Curah hujan per jam (mm) */}
      <div className="space-y-2 border-t border-[#C9D3CE] pt-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#132422] sm:text-base">
            Curah hujan per jam (mm)
          </h3>
          {!hasRain && (
            <span className="rounded-[4px] border border-[#E7C27B] bg-[#FEF3C7] px-2 py-0.5 text-xs font-semibold text-[#92400E]">
              Sensor hujan kosong
            </span>
          )}
        </div>
        <div className="h-[170px] w-full min-w-0 sm:h-[185px]">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart
              data={chartData}
              syncId="tmat-sync"
              margin={{ top: 8, right: 12, left: -6, bottom: 4 }}
            >
              <CartesianGrid stroke="#DDE3E0" strokeDasharray="3 3" />
              <XAxis
                dataKey="timestampIso"
                tickFormatter={(_val, idx) => chartData[idx]?.shortTick ?? ""}
                minTickGap={36}
                tick={{
                  fontSize: 11,
                  fill: "#435350",
                  fontFamily: "var(--font-azeret-mono)",
                }}
                stroke="#6B7E7A"
              />
              <YAxis
                domain={[0, rainMax]}
                tick={{
                  fontSize: 11,
                  fill: "#435350",
                  fontFamily: "var(--font-azeret-mono)",
                }}
                tickFormatter={(v) => formatDecimalId(Number(v), 0)}
                stroke="#6B7E7A"
                width={48}
              />
              <Tooltip content={<SensorTooltip />} />
              <Bar
                dataKey="rainMmHour"
                name="Hujan (mm/jam)"
                fill="#165B8C"
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>

      {/* Chart 3: Kelembaban tanah (%) */}
      <div className="space-y-2 border-t border-[#C9D3CE] pt-4">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-[#132422] sm:text-base">
            Kelembaban tanah (%)
          </h3>
          {!hasSoil && (
            <span className="rounded-[4px] border border-[#E7C27B] bg-[#FEF3C7] px-2 py-0.5 text-xs font-semibold text-[#92400E]">
              Sensor kelembaban kosong
            </span>
          )}
        </div>
        <div className="h-[175px] w-full min-w-0 sm:h-[190px]">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart
              data={chartData}
              syncId="tmat-sync"
              margin={{ top: 8, right: 12, left: -6, bottom: 4 }}
            >
              <CartesianGrid stroke="#DDE3E0" strokeDasharray="3 3" />
              <XAxis
                dataKey="timestampIso"
                tickFormatter={(_val, idx) => chartData[idx]?.shortTick ?? ""}
                minTickGap={36}
                tick={{
                  fontSize: 11,
                  fill: "#435350",
                  fontFamily: "var(--font-azeret-mono)",
                }}
                stroke="#6B7E7A"
              />
              <YAxis
                domain={[0, 100]}
                tick={{
                  fontSize: 11,
                  fill: "#435350",
                  fontFamily: "var(--font-azeret-mono)",
                }}
                tickFormatter={(v) => `${v}%`}
                stroke="#6B7E7A"
                width={48}
              />
              <Tooltip content={<SensorTooltip />} />
              <Line
                type="monotone"
                dataKey="soilMoisturePct"
                name="Kelembaban (%)"
                stroke="#166534"
                strokeWidth={2.25}
                dot={false}
                connectNulls={false}
                isAnimationActive={false}
                activeDot={{
                  r: 5,
                  fill: "#166534",
                  stroke: "#FFFFFF",
                  strokeWidth: 2,
                }}
              />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </section>
  );
}
