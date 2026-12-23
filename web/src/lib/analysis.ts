import {
  buildGoogleMapsUrl,
  formatCompactDatetimeId,
  formatDateId,
  formatDatetimeId,
  formatDecimalId,
  formatDurationId,
  formatPercentId,
  formatTimeId,
  get7dCalendarDateStrings,
  getWibParts,
} from "./format-id";
import type {
  AnomalyItem,
  ChangeLabel,
  CompareStationEntry,
  DailyCount,
  DailyRain,
  DeliveryStatus,
  FleetAnomalyRow,
  GpsStatus,
  HourlyPoint,
  HydrologyMetrics,
  OverviewHighlights,
  OverviewPayload,
  OverviewTotals,
  PlainAnalysisResult,
  PtSummary,
  ReferenceCoords,
  StationMeta,
  StationSummary,
  TimeRange,
  TmatZone,
} from "./types";

export function getDeliveryThresholds(): {
  activeMaxHours: number;
  lateMaxHours: number;
} {
  const activeRaw = Number(process.env.ACTIVE_MAX_HOURS ?? "3");
  const lateRaw = Number(process.env.LATE_MAX_HOURS ?? "24");
  const activeMaxHours =
    Number.isFinite(activeRaw) && activeRaw > 0 ? activeRaw : 3;
  const lateMaxHours =
    Number.isFinite(lateRaw) && lateRaw >= activeMaxHours ? lateRaw : 24;
  return { activeMaxHours, lateMaxHours };
}

function round1(val: number): number {
  const rounded = Math.round(val * 10) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function round2(val: number): number {
  const rounded = Math.round(val * 100) / 100;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function calculateAgeHours(
  checkTimeMs: number,
  lastTimestampMs: number | null
): number | null {
  if (lastTimestampMs === null || !Number.isFinite(lastTimestampMs)) {
    return null;
  }
  return Math.max(0, (checkTimeMs - lastTimestampMs) / 3_600_000);
}

export function classifyDeliveryStatus(
  ageHours: number | null,
  activeMaxHours = getDeliveryThresholds().activeMaxHours,
  lateMaxHours = getDeliveryThresholds().lateMaxHours
): DeliveryStatus {
  if (ageHours === null || !Number.isFinite(ageHours)) {
    return "Tidak kirim";
  }
  if (ageHours <= activeMaxHours) {
    return "Aktif";
  }
  if (ageHours <= lateMaxHours) {
    return "Terlambat";
  }
  return "Tidak kirim";
}

export function classifyTmatZone(
  valueCm: number | null | undefined
): TmatZone {
  if (valueCm === null || valueCm === undefined || !Number.isFinite(valueCm)) {
    return "Belum ada data";
  }
  if (valueCm > -10) {
    return "Sangat dangkal";
  }
  if (valueCm >= -40) {
    return "Ideal";
  }
  return "Kering";
}

export function computeChangeLabel(
  prevStatus: DeliveryStatus | null,
  currStatus: DeliveryStatus,
  hasPreviousRun: boolean
): ChangeLabel {
  if (!hasPreviousRun) {
    return "Data pertama";
  }
  if (prevStatus === null) {
    return "Alat baru";
  }
  if (
    (prevStatus === "Aktif" || prevStatus === "Terlambat") &&
    currStatus === "Tidak kirim"
  ) {
    return "Baru tidak kirim";
  }
  if (prevStatus === "Aktif" && currStatus === "Terlambat") {
    return "Baru terlambat";
  }
  if (
    (prevStatus === "Tidak kirim" || prevStatus === "Terlambat") &&
    currStatus === "Aktif"
  ) {
    return "Kembali aktif";
  }
  if (prevStatus === "Tidak kirim" && currStatus === "Terlambat") {
    return "Membaik";
  }
  if (currStatus === "Tidak kirim") {
    return "Masih tidak kirim";
  }
  if (currStatus === "Terlambat") {
    return "Masih terlambat";
  }
  return "Tetap aktif";
}

/**
 * Computes 24-hour change label directly from the station's 7-day hourly series
 * by comparing status at checkTimeMs vs checkTimeMs - 24h.
 */
export function infer24hChangeLabel(
  series: HourlyPoint[],
  checkTimeMs: number,
  currStatus: DeliveryStatus,
  activeMaxHours = getDeliveryThresholds().activeMaxHours,
  lateMaxHours = getDeliveryThresholds().lateMaxHours
): ChangeLabel {
  const cutoff24hMs = checkTimeMs - 24 * 3_600_000;
  let lastBeforeCutoffMs: number | null = null;

  for (const pt of series) {
    if (pt.valueCm !== null && pt.timestampMs <= cutoff24hMs) {
      if (lastBeforeCutoffMs === null || pt.timestampMs > lastBeforeCutoffMs) {
        lastBeforeCutoffMs = pt.timestampMs;
      }
    }
  }

  if (lastBeforeCutoffMs === null) {
    return "Data pertama";
  }

  const prevAgeHours = calculateAgeHours(cutoff24hMs, lastBeforeCutoffMs);
  const prevStatus = classifyDeliveryStatus(
    prevAgeHours,
    activeMaxHours,
    lateMaxHours
  );
  return computeChangeLabel(prevStatus, currStatus, true);
}

export function resolveGpsStatus(
  series: HourlyPoint[],
  metaCoords: ReferenceCoords | null
): GpsStatus {
  let latestLat: number | null = null;
  let latestLng: number | null = null;
  let latestSat: number | null = null;

  for (let i = series.length - 1; i >= 0; i -= 1) {
    const pt = series[i];
    if (
      pt.latitude !== null ||
      pt.longitude !== null ||
      pt.satellites !== null
    ) {
      latestLat = pt.latitude;
      latestLng = pt.longitude;
      latestSat = pt.satellites;
      break;
    }
  }

  const hasValidCoords =
    latestLat !== null &&
    latestLng !== null &&
    Number.isFinite(latestLat) &&
    Number.isFinite(latestLng) &&
    Math.abs(latestLat) > 0.001 &&
    Math.abs(latestLng) > 0.001;

  const hasSatLock = latestSat !== null && latestSat > 0;

  if (hasValidCoords && hasSatLock) {
    return {
      lat: latestLat,
      lng: latestLng,
      satellites: latestSat,
      isLocked: true,
      coordSource: "gps",
      activeLat: latestLat,
      activeLng: latestLng,
      googleMapsUrl: buildGoogleMapsUrl(latestLat!, latestLng!),
    };
  }

  if (metaCoords) {
    return {
      lat: latestLat,
      lng: latestLng,
      satellites: latestSat,
      isLocked: false,
      coordSource: "reference",
      activeLat: metaCoords.lat,
      activeLng: metaCoords.lng,
      googleMapsUrl: buildGoogleMapsUrl(metaCoords.lat, metaCoords.lng),
    };
  }

  return {
    lat: latestLat,
    lng: latestLng,
    satellites: latestSat,
    isLocked: false,
    coordSource: "none",
    activeLat: null,
    activeLng: null,
    googleMapsUrl: null,
  };
}

export function computeDailyCounts7d(
  series: HourlyPoint[],
  checkTimeMs: number
): {
  dailyCounts7d: DailyCount[];
  receivedHours7d: number;
  expectedHours7d: number;
  availabilityPct7d: number;
} {
  const dateStrs = get7dCalendarDateStrings(checkTimeMs);
  const dateSet = new Set(dateStrs);
  const seenSlots = new Set<string>();
  const countByDate = new Map<string, number>();

  for (const d of dateStrs) {
    countByDate.set(d, 0);
  }

  for (const pt of series) {
    if (pt.valueCm === null) {
      continue;
    }
    const wib = getWibParts(pt.timestampMs);
    if (!dateSet.has(wib.dateIso)) {
      continue;
    }
    const slotKey = `${wib.dateIso}:${wib.hour}`;
    if (!seenSlots.has(slotKey)) {
      seenSlots.add(slotKey);
      countByDate.set(wib.dateIso, (countByDate.get(wib.dateIso) ?? 0) + 1);
    }
  }

  const dailyCounts7d: DailyCount[] = dateStrs.map((dateIso) => ({
    dateIso,
    count: countByDate.get(dateIso) ?? 0,
  }));
  const receivedHours7d = dailyCounts7d.reduce((acc, d) => acc + d.count, 0);
  const expectedHours7d = dateStrs.length * 24;
  const availabilityPct7d = expectedHours7d
    ? round1((receivedHours7d / expectedHours7d) * 100)
    : 0;

  return {
    dailyCounts7d,
    receivedHours7d,
    expectedHours7d,
    availabilityPct7d,
  };
}

function getExpectedPointsForRange(range: TimeRange): number {
  if (range === "24h") return 24;
  if (range === "30d") return 720;
  return 168;
}

function computeMedian(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  if (sorted.length % 2 === 1) {
    return round1(sorted[mid]);
  }
  return round1((sorted[mid - 1] + sorted[mid]) / 2);
}

function evaluateRainResponse(
  sortedSeries: HourlyPoint[],
  anomalies: AnomalyItem[]
): string | null {
  let totalRain = 0;
  for (const pt of sortedSeries) {
    if (pt.rainMmHour !== null && pt.rainMmHour > 0) {
      totalRain += pt.rainMmHour;
    }
  }
  if (totalRain === 0) {
    return "Tidak ada hujan tercatat pada periode ini.";
  }

  // Find strongest contiguous/sliding <= 6h rain window with cumulative >= 10 mm
  let bestCluster: {
    startIdx: number;
    endIdx: number;
    rainSum: number;
  } | null = null;

  for (let i = 0; i < sortedSeries.length; i += 1) {
    const startPt = sortedSeries[i];
    if (startPt.rainMmHour === null || startPt.rainMmHour <= 0) {
      continue;
    }
    let rainSum = 0;
    let endIdx = i;
    for (let j = i; j < sortedSeries.length; j += 1) {
      const currPt = sortedSeries[j];
      if (currPt.timestampMs - startPt.timestampMs > 6 * 3_600_000) {
        break;
      }
      if (currPt.rainMmHour !== null && currPt.rainMmHour > 0) {
        rainSum += currPt.rainMmHour;
        endIdx = j;
      }
    }
    if (
      rainSum >= 10 &&
      (!bestCluster ||
        rainSum > bestCluster.rainSum ||
        (rainSum === bestCluster.rainSum && endIdx > bestCluster.endIdx))
    ) {
      bestCluster = { startIdx: i, endIdx, rainSum };
    }
  }

  if (!bestCluster) {
    return `Hujan ringan total ${formatDecimalId(
      round1(totalRain)
    )} mm belum mencapai ambang 10 mm untuk menguji respons muka air tanah.`;
  }

  const startPt = sortedSeries[bestCluster.startIdx];
  const endPt = sortedSeries[bestCluster.endIdx];
  const rainSumRounded = round1(bestCluster.rainSum);

  // Baseline TMAT just before or at start of rain cluster (-2h to +1h)
  let baselinePt: HourlyPoint | null = null;
  let bestDist = Number.POSITIVE_INFINITY;
  for (const pt of sortedSeries) {
    if (pt.valueCm === null) continue;
    const diff = pt.timestampMs - startPt.timestampMs;
    if (diff >= -2 * 3_600_000 && diff <= 1 * 3_600_000) {
      const dist = Math.abs(diff);
      if (dist < bestDist) {
        bestDist = dist;
        baselinePt = pt;
      }
    }
  }

  // Evaluate TMAT within 6 hours after rain cluster
  const afterWindowEndMs = endPt.timestampMs + 6 * 3_600_000;
  const afterTmatPoints = sortedSeries.filter(
    (pt) =>
      pt.valueCm !== null &&
      pt.timestampMs > startPt.timestampMs &&
      pt.timestampMs <= afterWindowEndMs
  );

  if (!baselinePt || baselinePt.valueCm === null || afterTmatPoints.length === 0) {
    return `Tercatat hujan ${formatDecimalId(rainSumRounded)} mm sekitar ${startPt.labelWib}, tetapi data TMAT 6 jam setelahnya belum lengkap.`;
  }

  const baseVal = baselinePt.valueCm;
  let maxDelta = 0;
  let signedPeakDelta = 0;
  for (const pt of afterTmatPoints) {
    const d = pt.valueCm! - baseVal;
    if (Math.abs(d) > maxDelta) {
      maxDelta = Math.abs(d);
      signedPeakDelta = d;
    }
  }

  if (maxDelta < 0.3) {
    anomalies.push({
      id: `rain-no-resp-${startPt.timestampMs}`,
      timestampIso: endPt.timestampIso,
      labelWib: endPt.labelWib,
      kind: "rain_no_response",
      severity: "warning",
      title: "Hujan deras tanpa respons TMAT",
      detail: `Hujan ${formatDecimalId(
        rainSumRounded
      )} mm pada ${startPt.labelWib} hanya menggeser TMAT ${formatDecimalId(
        round1(maxDelta)
      )} cm dalam 6 jam. Periksa sumbatan pipa atau kondisi sensor.`,
      valueCm: baseVal,
      deltaCm: round1(signedPeakDelta),
      durationHours: 6,
    });
    return `Hujan ${formatDecimalId(
      rainSumRounded
    )} mm pada ${startPt.labelWib} tidak diikuti perubahan TMAT berarti (pergeseran di bawah 0,3 cm dalam 6 jam).`;
  }

  const arah = signedPeakDelta >= 0 ? "naik" : "turun";
  return `Hujan ${formatDecimalId(
    rainSumRounded
  )} mm pada ${startPt.labelWib} diikuti TMAT ${arah} ${formatDecimalId(
    round1(Math.abs(signedPeakDelta))
  )} cm dalam 6 jam.`;
}

function detectRiseNoRainAnomalies(
  sorted: HourlyPoint[],
  validTmat: Array<HourlyPoint & { valueCm: number }>
): AnomalyItem[] {
  interface RiseCandidate {
    curr: HourlyPoint & { valueCm: number };
    basePt: HourlyPoint & { valueCm: number };
    delta: number;
    rainSum: number;
  }

  const candidates: RiseCandidate[] = [];

  for (let i = 1; i < validTmat.length; i += 1) {
    const curr = validTmat[i];
    let bestForCurr: RiseCandidate | null = null;

    for (let j = i - 1; j >= 0; j -= 1) {
      const basePt = validTmat[j];
      const dtMs = curr.timestampMs - basePt.timestampMs;
      if (dtMs <= 0) continue;
      if (dtMs > 6 * 3_600_000) break;

      const delta = curr.valueCm - basePt.valueCm;
      if (delta < 5.0) continue;

      const rainWindowStart = basePt.timestampMs - 12 * 3_600_000;
      let nonNullRainCount = 0;
      let rainSum = 0;
      for (const pt of sorted) {
        if (pt.timestampMs < rainWindowStart) continue;
        if (pt.timestampMs > curr.timestampMs) break;
        if (pt.rainMmHour !== null && Number.isFinite(pt.rainMmHour)) {
          nonNullRainCount += 1;
          rainSum += Math.max(0, pt.rainMmHour);
        }
      }

      if (nonNullRainCount >= 1 && rainSum <= 0.5 + 1e-9) {
        if (
          !bestForCurr ||
          delta > bestForCurr.delta ||
          (delta === bestForCurr.delta &&
            basePt.timestampMs < bestForCurr.basePt.timestampMs)
        ) {
          bestForCurr = { curr, basePt, delta, rainSum };
        }
      }
    }

    if (bestForCurr) {
      candidates.push(bestForCurr);
    }
  }

  if (candidates.length === 0) return [];

  // Deduplicate overlapping events within 12 hours keeping the peak +deltaCm
  const byPeak = [...candidates].sort((a, b) => {
    if (b.delta !== a.delta) return b.delta - a.delta;
    return a.curr.timestampMs - b.curr.timestampMs;
  });

  const kept: RiseCandidate[] = [];
  for (const cand of byPeak) {
    const overlaps = kept.some(
      (k) => Math.abs(cand.curr.timestampMs - k.curr.timestampMs) <= 12 * 3_600_000
    );
    if (!overlaps) {
      kept.push(cand);
    }
  }

  kept.sort((a, b) => a.curr.timestampMs - b.curr.timestampMs);

  return kept.map(({ curr, basePt, delta, rainSum }) => {
    const deltaRounded = round1(delta);
    const startRounded = round1(basePt.valueCm);
    const endRounded = round1(curr.valueCm);
    const rainRounded = round1(rainSum);
    const durationHours = Math.max(
      1,
      Math.round((curr.timestampMs - basePt.timestampMs) / 3_600_000)
    );
    return {
      id: `rise-no-rain-${curr.timestampMs}`,
      timestampIso: curr.timestampIso,
      labelWib: curr.labelWib,
      kind: "rise_no_rain",
      severity: delta >= 12 ? "critical" : "warning",
      title: "TMAT naik tanpa hujan",
      detail: `TMAT naik ${formatDecimalId(deltaRounded)} cm (dari ${formatDecimalId(
        startRounded
      )} cm menjadi ${formatDecimalId(
        endRounded
      )} cm) dalam ${durationHours} jam dengan hujan 12 jam terakhir ${formatDecimalId(
        rainRounded
      )} mm.`,
      valueCm: endRounded,
      startValueCm: startRounded,
      deltaCm: deltaRounded,
      rainMm: rainRounded,
      durationHours,
    };
  });
}

function detectDropDuringRainAnomalies(
  sorted: HourlyPoint[],
  validTmat: Array<HourlyPoint & { valueCm: number }>
): AnomalyItem[] {
  const rainPts = sorted.filter(
    (pt): pt is HourlyPoint & { rainMmHour: number } =>
      pt.rainMmHour !== null &&
      Number.isFinite(pt.rainMmHour) &&
      pt.rainMmHour > 0
  );
  if (rainPts.length === 0 || validTmat.length === 0) return [];

  interface RainCluster {
    startPt: HourlyPoint;
    endPt: HourlyPoint;
    rainSum: number;
  }

  const clusters: RainCluster[] = [];
  let current: RainCluster | null = null;
  for (const pt of rainPts) {
    if (
      !current ||
      pt.timestampMs - current.endPt.timestampMs > 6 * 3_600_000 ||
      pt.timestampMs - current.startPt.timestampMs > 6 * 3_600_000
    ) {
      if (current) clusters.push(current);
      current = { startPt: pt, endPt: pt, rainSum: pt.rainMmHour };
    } else {
      current.endPt = pt;
      current.rainSum += pt.rainMmHour;
    }
  }
  if (current) clusters.push(current);

  interface DropCandidate {
    startPt: HourlyPoint;
    endPt: HourlyPoint;
    peakDropPt: HourlyPoint & { valueCm: number };
    baseVal: number;
    minAfter: number;
    delta: number;
    rainSum: number;
    windowEndMs: number;
  }

  const candidates: DropCandidate[] = [];

  for (const cluster of clusters) {
    if (cluster.rainSum < 5.0) continue;

    const { startPt, endPt, rainSum } = cluster;
    const preStartPts = validTmat.filter(
      (p) =>
        p.timestampMs >= startPt.timestampMs - 2 * 3_600_000 &&
        p.timestampMs <= startPt.timestampMs
    );
    const basePool =
      preStartPts.length > 0
        ? preStartPts
        : validTmat.filter(
            (p) =>
              p.timestampMs >= startPt.timestampMs - 2 * 3_600_000 &&
              p.timestampMs <= startPt.timestampMs + 1 * 3_600_000
          );

    const baseVal = computeMedian(basePool.map((p) => p.valueCm));
    if (baseVal === null) continue;

    const windowEndMs = endPt.timestampMs + 6 * 3_600_000;
    const afterPts = validTmat.filter(
      (p) => p.timestampMs > startPt.timestampMs && p.timestampMs <= windowEndMs
    );
    if (afterPts.length === 0) continue;

    let peakDropPt = afterPts[0];
    let minAfter = afterPts[0].valueCm;
    let maxAfter = afterPts[0].valueCm;
    for (const pt of afterPts) {
      if (pt.valueCm < minAfter) {
        minAfter = pt.valueCm;
        peakDropPt = pt;
      }
      if (pt.valueCm > maxAfter) {
        maxAfter = pt.valueCm;
      }
    }

    const delta = minAfter - baseVal;
    if (delta <= -3.0 && maxAfter - baseVal < 1.0) {
      candidates.push({
        startPt,
        endPt,
        peakDropPt,
        baseVal,
        minAfter,
        delta,
        rainSum,
        windowEndMs,
      });
    }
  }

  if (candidates.length === 0) return [];

  // Deduplicate overlapping/redundant drop_during_rain on the same rain event keeping peak drop
  const byStrongest = [...candidates].sort((a, b) => {
    if (a.delta !== b.delta) return a.delta - b.delta;
    return b.rainSum - a.rainSum;
  });

  const kept: DropCandidate[] = [];
  for (const cand of byStrongest) {
    const overlaps = kept.some((k) => {
      const samePeak = cand.peakDropPt.timestampMs === k.peakDropPt.timestampMs;
      const windowsOverlap =
        cand.startPt.timestampMs <= k.windowEndMs &&
        k.startPt.timestampMs <= cand.windowEndMs;
      const nearPeak =
        Math.abs(cand.peakDropPt.timestampMs - k.peakDropPt.timestampMs) <=
        6 * 3_600_000;
      return samePeak || windowsOverlap || nearPeak;
    });
    if (!overlaps) {
      kept.push(cand);
    }
  }

  kept.sort((a, b) => a.peakDropPt.timestampMs - b.peakDropPt.timestampMs);

  return kept.map(
    ({ startPt, endPt, peakDropPt, baseVal, minAfter, delta, rainSum }) => {
      const baseRounded = round1(baseVal);
      const minRounded = round1(minAfter);
      const deltaRounded = round1(delta);
      const rainRounded = round1(rainSum);
      const durationHours = Math.max(
        1,
        Math.round((endPt.timestampMs - startPt.timestampMs) / 3_600_000) || 1
      );
      return {
        id: `drop-during-rain-${peakDropPt.timestampMs}`,
        timestampIso: peakDropPt.timestampIso,
        labelWib: peakDropPt.labelWib,
        kind: "drop_during_rain",
        severity: delta <= -8 || rainSum >= 15 ? "critical" : "warning",
        title: "TMAT turun saat hujan",
        detail: `TMAT turun ${formatDecimalId(
          Math.abs(deltaRounded)
        )} cm (dari ${formatDecimalId(baseRounded)} cm menjadi ${formatDecimalId(
          minRounded
        )} cm) saat hujan ${formatDecimalId(rainRounded)} mm.`,
        valueCm: minRounded,
        startValueCm: baseRounded,
        deltaCm: deltaRounded,
        rainMm: rainRounded,
        durationHours,
      };
    }
  );
}

export function computeHydrologyMetrics(
  series: HourlyPoint[],
  range: TimeRange,
  gps: GpsStatus
): HydrologyMetrics {
  const sorted = [...series].sort((a, b) => a.timestampMs - b.timestampMs);
  const validTmat = sorted.filter(
    (p): p is HourlyPoint & { valueCm: number } =>
      p.valueCm !== null && Number.isFinite(p.valueCm)
  );
  const expectedPoints = getExpectedPointsForRange(range);
  const totalPoints = validTmat.length;
  const completenessPct = expectedPoints
    ? Math.min(100, round1((totalPoints / expectedPoints) * 100))
    : 0;

  let minCm: number | null = null;
  let maxCm: number | null = null;
  let avgCm: number | null = null;
  let medianCm: number | null = null;
  let latestCm: number | null = null;
  let delta24hCm: number | null = null;
  let deltaRangeCm: number | null = null;
  let trendPerDayCm: number | null = null;
  let trendDirection: HydrologyMetrics["trendDirection"] = "belum_ada_data";

  if (validTmat.length > 0) {
    const vals = validTmat.map((p) => p.valueCm);
    minCm = round1(Math.min(...vals));
    maxCm = round1(Math.max(...vals));
    avgCm = round1(vals.reduce((a, b) => a + b, 0) / vals.length);
    medianCm = computeMedian(vals);
    latestCm = round1(validTmat[validTmat.length - 1].valueCm);

    if (validTmat.length >= 2) {
      deltaRangeCm = round1(latestCm - validTmat[0].valueCm);

      const latestPt = validTmat[validTmat.length - 1];
      const target24hMs = latestPt.timestampMs - 24 * 3_600_000;
      let closest24h: (HourlyPoint & { valueCm: number }) | null = null;
      let closestDiff = Number.POSITIVE_INFINITY;
      for (const pt of validTmat) {
        if (pt.timestampMs >= latestPt.timestampMs) continue;
        const diff = Math.abs(pt.timestampMs - target24hMs);
        if (diff <= 4 * 3_600_000 && diff < closestDiff) {
          closestDiff = diff;
          closest24h = pt;
        }
      }
      if (closest24h) {
        delta24hCm = round1(latestPt.valueCm - closest24h.valueCm);
      }

      // Linear regression slope (cm/day)
      const t0 = validTmat[0].timestampMs;
      const spanMs = latestPt.timestampMs - t0;
      if (spanMs > 0 && validTmat.length >= 3) {
        const xs = validTmat.map((p) => (p.timestampMs - t0) / 86_400_000);
        const ys = validTmat.map((p) => p.valueCm);
        const meanX = xs.reduce((a, b) => a + b, 0) / xs.length;
        const meanY = ys.reduce((a, b) => a + b, 0) / ys.length;
        let num = 0;
        let den = 0;
        for (let i = 0; i < xs.length; i += 1) {
          const dx = xs[i] - meanX;
          num += dx * (ys[i] - meanY);
          den += dx * dx;
        }
        if (den > 0) {
          trendPerDayCm = round2(num / den);
          if (trendPerDayCm >= 0.5) {
            trendDirection = "naik";
          } else if (trendPerDayCm <= -0.5) {
            trendDirection = "turun";
          } else {
            trendDirection = "stabil";
          }
        }
      } else if (spanMs > 0) {
        trendPerDayCm = round2(
          (latestPt.valueCm - validTmat[0].valueCm) / (spanMs / 86_400_000)
        );
        if (trendPerDayCm >= 0.5) trendDirection = "naik";
        else if (trendPerDayCm <= -0.5) trendDirection = "turun";
        else trendDirection = "stabil";
      }
    }
  }

  const anomalies: AnomalyItem[] = [];
  let gapCount = 0;
  let maxGapHours = 0;

  // 1. Gap & Spike/Drop detection on valid TMAT points
  for (let i = 1; i < validTmat.length; i += 1) {
    const prev = validTmat[i - 1];
    const curr = validTmat[i];
    const dtHours = (curr.timestampMs - prev.timestampMs) / 3_600_000;

    if (dtHours > 6) {
      const gapRounded = Math.round(dtHours);
      gapCount += 1;
      maxGapHours = Math.max(maxGapHours, gapRounded);
      anomalies.push({
        id: `gap-${curr.timestampMs}`,
        timestampIso: curr.timestampIso,
        labelWib: curr.labelWib,
        kind: "gap",
        severity: gapRounded >= 24 ? "critical" : "warning",
        title: `Data terputus ${gapRounded} jam`,
        detail: `Tidak ada bacaan TMAT antara ${prev.labelWib} sampai ${curr.labelWib}.`,
        durationHours: gapRounded,
      });
    } else if (dtHours <= 1.5) {
      const delta = curr.valueCm - prev.valueCm;
      if (delta > 15) {
        anomalies.push({
          id: `spike-${curr.timestampMs}`,
          timestampIso: curr.timestampIso,
          labelWib: curr.labelWib,
          kind: "spike",
          severity: delta > 30 ? "critical" : "warning",
          title: "Lonjakan TMAT mendadak",
          detail: `TMAT naik ${formatDecimalId(
            round1(delta)
          )} cm dalam 1 jam pada ${curr.labelWib}.`,
          valueCm: round1(curr.valueCm),
          deltaCm: round1(delta),
        });
      } else if (delta < -15) {
        anomalies.push({
          id: `drop-${curr.timestampMs}`,
          timestampIso: curr.timestampIso,
          labelWib: curr.labelWib,
          kind: "drop",
          severity: delta < -30 ? "critical" : "warning",
          title: "Penurunan TMAT mendadak",
          detail: `TMAT turun ${formatDecimalId(
            round1(Math.abs(delta))
          )} cm dalam 1 jam pada ${curr.labelWib}.`,
          valueCm: round1(curr.valueCm),
          deltaCm: round1(delta),
        });
      }
    }
  }

  // 2. Flatline detection: >= 12 consecutive identical TMAT readings
  if (validTmat.length >= 12) {
    let runStart = 0;
    for (let i = 1; i <= validTmat.length; i += 1) {
      const sameValue =
        i < validTmat.length &&
        Math.abs(validTmat[i].valueCm - validTmat[runStart].valueCm) < 1e-6;
      if (!sameValue) {
        const runLen = i - runStart;
        if (runLen >= 12) {
          const startPt = validTmat[runStart];
          const endPt = validTmat[i - 1];
          anomalies.push({
            id: `flatline-tmat-${endPt.timestampMs}`,
            timestampIso: endPt.timestampIso,
            labelWib: endPt.labelWib,
            kind: "flatline",
            severity: runLen >= 24 ? "critical" : "warning",
            title: `Nilai TMAT datar ${runLen} jam berturut-turut`,
            detail: `Sensor TMAT membaca tetap ${formatDecimalId(
              startPt.valueCm
            )} cm dari ${startPt.labelWib} sampai ${endPt.labelWib}.`,
            valueCm: round1(startPt.valueCm),
            durationHours: runLen,
          });
        }
        runStart = i;
      }
    }
  }

  // Also detect soil moisture flatline (< 99.5% identical >= 12h) when no TMAT flatline exists
  const validSoilPts = sorted.filter(
    (p): p is HourlyPoint & { soilMoisturePct: number } =>
      p.soilMoisturePct !== null && Number.isFinite(p.soilMoisturePct)
  );
  if (validSoilPts.length >= 12) {
    let runStart = 0;
    for (let i = 1; i <= validSoilPts.length; i += 1) {
      const sameValue =
        i < validSoilPts.length &&
        validSoilPts[runStart].soilMoisturePct < 99.5 &&
        Math.abs(
          validSoilPts[i].soilMoisturePct -
            validSoilPts[runStart].soilMoisturePct
        ) < 1e-6;
      if (!sameValue) {
        const runLen = i - runStart;
        if (runLen >= 12 && validSoilPts[runStart].soilMoisturePct < 99.5) {
          const startPt = validSoilPts[runStart];
          const endPt = validSoilPts[i - 1];
          anomalies.push({
            id: `flatline-soil-${endPt.timestampMs}`,
            timestampIso: endPt.timestampIso,
            labelWib: endPt.labelWib,
            kind: "flatline",
            severity: "warning",
            title: `Kelembaban tanah datar ${runLen} jam berturut-turut`,
            detail: `Sensor kelembaban tanah membaca tetap ${formatPercentId(
              startPt.soilMoisturePct
            )} dari ${startPt.labelWib} sampai ${endPt.labelWib}.`,
            durationHours: runLen,
          });
        }
        runStart = i;
      }
    }
  }

  // 3. Rain totals & rain_no_response evaluation
  let totalRainMm = 0;
  let rainHours = 0;
  let peakRainMmHour = 0;
  for (const pt of sorted) {
    if (pt.rainMmHour !== null && Number.isFinite(pt.rainMmHour)) {
      const r = Math.max(0, pt.rainMmHour);
      totalRainMm += r;
      if (r > 0) {
        rainHours += 1;
      }
      if (r > peakRainMmHour) {
        peakRainMmHour = r;
      }
    }
  }
  totalRainMm = round1(totalRainMm);
  peakRainMmHour = round1(peakRainMmHour);

  const rainResponseNote = evaluateRainResponse(sorted, anomalies);

  // 3b. Rise without rain & drop during rain anomalies
  anomalies.push(...detectRiseNoRainAnomalies(sorted, validTmat));
  anomalies.push(...detectDropDuringRainAnomalies(sorted, validTmat));

  // 4. Soil moisture summary
  let latestSoilMoisturePct: number | null = null;
  let minSoilMoisturePct: number | null = null;
  let maxSoilMoisturePct: number | null = null;
  let avgSoilMoisturePct: number | null = null;
  if (validSoilPts.length > 0) {
    const soilVals = validSoilPts.map((p) => p.soilMoisturePct);
    latestSoilMoisturePct = round1(soilVals[soilVals.length - 1]);
    minSoilMoisturePct = round1(Math.min(...soilVals));
    maxSoilMoisturePct = round1(Math.max(...soilVals));
    avgSoilMoisturePct = round1(
      soilVals.reduce((a, b) => a + b, 0) / soilVals.length
    );
  }

  // 5. GPS unlocked check
  if (!gps.isLocked) {
    const latestTs =
      sorted.length > 0
        ? sorted[sorted.length - 1]
        : {
            timestampIso: new Date().toISOString(),
            labelWib: formatCompactDatetimeId(new Date()),
          };
    anomalies.push({
      id: `gps-unlocked-${range}`,
      timestampIso: latestTs.timestampIso,
      labelWib: latestTs.labelWib,
      kind: "gps_unlocked",
      severity: "info",
      title: "GPS perangkat belum terkunci",
      detail:
        gps.coordSource === "reference"
          ? "Perangkat melaporkan 0 satelit atau koordinat nol, peta memakai titik referensi Netra360."
          : "Perangkat belum mengirim koordinat GPS dan belum memiliki titik referensi.",
    });
  }

  // 6. Threshold PP 57/2016 check
  const zone = classifyTmatZone(latestCm);
  if (latestCm !== null && latestCm < -40) {
    const latestPt = validTmat[validTmat.length - 1];
    anomalies.push({
      id: `threshold-${latestPt.timestampMs}`,
      timestampIso: latestPt.timestampIso,
      labelWib: latestPt.labelWib,
      kind: "threshold",
      severity: latestCm < -60 ? "critical" : "warning",
      title: "TMAT di bawah batas kering PP 57/2016",
      detail: `Muka air tanah tercatat ${formatDecimalId(
        latestCm
      )} cm, lebih dalam dari batas -40 cm.`,
      valueCm: latestCm,
    });
  }

  return {
    range,
    minCm,
    maxCm,
    avgCm,
    medianCm,
    latestCm,
    delta24hCm,
    deltaRangeCm,
    trendPerDayCm,
    trendDirection,
    zone,
    totalPoints,
    expectedPoints,
    completenessPct,
    gapCount,
    maxGapHours,
    anomalyCount: anomalies.length,
    anomalies,
    totalRainMm,
    rainHours,
    peakRainMmHour,
    latestSoilMoisturePct,
    minSoilMoisturePct,
    maxSoilMoisturePct,
    avgSoilMoisturePct,
    rainResponseNote,
    latestSatellites: gps.satellites,
  };
}

export function buildStationSummary(
  meta: StationMeta,
  series7d: HourlyPoint[],
  fallbackPoint: HourlyPoint | null,
  sourceWindow: "7d" | "all_time" | "never",
  checkTimeMs: number
): StationSummary {
  const sorted7d = [...series7d].sort((a, b) => a.timestampMs - b.timestampMs);
  const { activeMaxHours, lateMaxHours } = getDeliveryThresholds();

  let latestTmatPt: HourlyPoint | null = null;
  for (let i = sorted7d.length - 1; i >= 0; i -= 1) {
    if (sorted7d[i].valueCm !== null) {
      latestTmatPt = sorted7d[i];
      break;
    }
  }

  if (!latestTmatPt && fallbackPoint) {
    latestTmatPt = fallbackPoint;
  }

  // Also check if any sensor point (even without TMAT) arrived more recently
  const latestAny7d = sorted7d.length > 0 ? sorted7d[sorted7d.length - 1] : null;
  const effectiveLatestPt = latestTmatPt ?? latestAny7d ?? fallbackPoint;

  const lastTimestampMs = effectiveLatestPt ? effectiveLatestPt.timestampMs : null;
  const lastTimestampIso =
    lastTimestampMs !== null ? new Date(lastTimestampMs).toISOString() : null;
  const lastTimestampWibLabel =
    lastTimestampMs !== null
      ? formatDatetimeId(new Date(lastTimestampMs))
      : "Belum ada data";

  const ageHours = calculateAgeHours(checkTimeMs, lastTimestampMs);
  const status = classifyDeliveryStatus(ageHours, activeMaxHours, lateMaxHours);
  const durationText = formatDurationId(ageHours);
  const changeLabel = infer24hChangeLabel(
    sorted7d,
    checkTimeMs,
    status,
    activeMaxHours,
    lateMaxHours
  );

  const lastValueCm =
    latestTmatPt && latestTmatPt.valueCm !== null
      ? round1(latestTmatPt.valueCm)
      : null;
  const tmatZone = classifyTmatZone(lastValueCm);

  const {
    dailyCounts7d,
    receivedHours7d,
    expectedHours7d,
    availabilityPct7d,
  } = computeDailyCounts7d(sorted7d, checkTimeMs);

  const cutoff24hMs = checkTimeMs - 24 * 3_600_000;
  const sparkline24h = sorted7d.filter((p) => p.timestampMs >= cutoff24hMs);

  let lastRainMmHour: number | null = null;
  for (let i = sorted7d.length - 1; i >= 0; i -= 1) {
    if (sorted7d[i].rainMmHour !== null) {
      lastRainMmHour = round1(Math.max(0, sorted7d[i].rainMmHour!));
      break;
    }
  }
  if (lastRainMmHour === null && fallbackPoint?.rainMmHour !== null && fallbackPoint?.rainMmHour !== undefined) {
    lastRainMmHour = round1(Math.max(0, fallbackPoint.rainMmHour));
  }

  let rain24hMm = 0;
  let rain7dMm = 0;
  for (const pt of sorted7d) {
    if (pt.rainMmHour !== null && pt.rainMmHour > 0) {
      rain7dMm += pt.rainMmHour;
      if (pt.timestampMs >= cutoff24hMs) {
        rain24hMm += pt.rainMmHour;
      }
    }
  }
  rain24hMm = round1(rain24hMm);
  rain7dMm = round1(rain7dMm);

  const rainDateStrs = get7dCalendarDateStrings(checkTimeMs);
  const rainSumByDate = new Map<string, number>();
  const rainHasDataByDate = new Map<string, boolean>();
  for (const d of rainDateStrs) {
    rainSumByDate.set(d, 0);
    rainHasDataByDate.set(d, false);
  }
  for (const pt of sorted7d) {
    if (pt.rainMmHour !== null && Number.isFinite(pt.rainMmHour)) {
      const { dateIso } = getWibParts(pt.timestampMs);
      if (rainHasDataByDate.has(dateIso)) {
        rainHasDataByDate.set(dateIso, true);
        if (pt.rainMmHour > 0) {
          rainSumByDate.set(
            dateIso,
            (rainSumByDate.get(dateIso) ?? 0) + pt.rainMmHour
          );
        }
      }
    }
  }
  const dailyRain7dMm: DailyRain[] = rainDateStrs.map((dateIso) => ({
    dateIso,
    rainMm: rainHasDataByDate.get(dateIso)
      ? round1(rainSumByDate.get(dateIso) ?? 0)
      : null,
  }));

  let lastSoilMoisturePct: number | null = null;
  for (let i = sorted7d.length - 1; i >= 0; i -= 1) {
    if (sorted7d[i].soilMoisturePct !== null) {
      lastSoilMoisturePct = round1(sorted7d[i].soilMoisturePct!);
      break;
    }
  }
  if (
    lastSoilMoisturePct === null &&
    fallbackPoint?.soilMoisturePct !== null &&
    fallbackPoint?.soilMoisturePct !== undefined
  ) {
    lastSoilMoisturePct = round1(fallbackPoint.soilMoisturePct);
  }

  const gpsSourceSeries =
    sorted7d.length > 0 ? sorted7d : fallbackPoint ? [fallbackPoint] : [];
  const gps = resolveGpsStatus(gpsSourceSeries, meta.coords);

  const metrics7d = computeHydrologyMetrics(sorted7d, "7d", gps);
  const hasFlatline7d = metrics7d.anomalies.some((a) => a.kind === "flatline");

  return {
    meta,
    status,
    changeLabel,
    lastTimestampIso,
    lastTimestampWibLabel,
    ageHours: ageHours !== null ? round2(ageHours) : null,
    durationText,
    lastValueCm,
    tmatZone,
    sourceWindow,
    receivedHours7d,
    expectedHours7d,
    availabilityPct7d,
    dailyCounts7d,
    sparkline24h,
    lastRainMmHour,
    rain24hMm,
    rain7dMm,
    dailyRain7dMm,
    lastSoilMoisturePct,
    gps,
    anomaliesCount7d: metrics7d.anomalyCount,
    anomalies7d: metrics7d.anomalies,
    hasFlatline7d,
  };
}

export function buildPtSummaries(stations: StationSummary[]): PtSummary[] {
  const grouped = new Map<
    string,
    {
      pt: string;
      companyFull: string;
      region: string;
      stations: StationSummary[];
    }
  >();

  for (const st of stations) {
    const key = `${st.meta.region}::${st.meta.pt}`;
    let group = grouped.get(key);
    if (!group) {
      group = {
        pt: st.meta.pt,
        companyFull: st.meta.companyFull || st.meta.pt,
        region: st.meta.region,
        stations: [],
      };
      grouped.set(key, group);
    }
    group.stations.push(st);
  }

  const summaries: PtSummary[] = [];

  for (const group of grouped.values()) {
    const total = group.stations.length;
    let aktif = 0;
    let terlambat = 0;
    let tidakKirim = 0;
    let received7d = 0;
    let expected7d = 0;
    let dryCount = 0;
    let idealCount = 0;
    let wetCount = 0;
    let gpsLockedCount = 0;

    const tmatVals: number[] = [];
    const soilVals: number[] = [];
    const lats: number[] = [];
    const lngs: number[] = [];

    for (const st of group.stations) {
      if (st.status === "Aktif") aktif += 1;
      else if (st.status === "Terlambat") terlambat += 1;
      else tidakKirim += 1;

      received7d += st.receivedHours7d;
      expected7d += st.expectedHours7d;

      if (st.lastValueCm !== null) {
        tmatVals.push(st.lastValueCm);
      }
      if (st.tmatZone === "Kering") dryCount += 1;
      else if (st.tmatZone === "Ideal") idealCount += 1;
      else if (st.tmatZone === "Sangat dangkal") wetCount += 1;

      if (st.lastSoilMoisturePct !== null) {
        soilVals.push(st.lastSoilMoisturePct);
      }
      if (st.gps.isLocked) {
        gpsLockedCount += 1;
      }
      if (st.gps.activeLat !== null && st.gps.activeLng !== null) {
        lats.push(st.gps.activeLat);
        lngs.push(st.gps.activeLng);
      }
    }

    const hasDailyRain = group.stations.some(
      (st) => Array.isArray(st.dailyRain7dMm) && st.dailyRain7dMm.length > 0
    );
    let totalRain7dMm = 0;
    if (hasDailyRain) {
      const dayRainVals = new Map<string, number[]>();
      for (const st of group.stations) {
        for (const entry of st.dailyRain7dMm ?? []) {
          if (entry.rainMm !== null && Number.isFinite(entry.rainMm)) {
            let vals = dayRainVals.get(entry.dateIso);
            if (!vals) {
              vals = [];
              dayRainVals.set(entry.dateIso, vals);
            }
            vals.push(entry.rainMm);
          }
        }
      }
      let sumDailyAvg = 0;
      for (const vals of dayRainVals.values()) {
        if (vals.length > 0) {
          sumDailyAvg += vals.reduce((a, b) => a + b, 0) / vals.length;
        }
      }
      totalRain7dMm = round1(sumDailyAvg);
    } else if (total > 0) {
      totalRain7dMm = round1(
        group.stations.reduce((sum, st) => sum + st.rain7dMm, 0) / total
      );
    }

    const avgAvailabilityPct7d = expected7d
      ? round1((received7d / expected7d) * 100)
      : 0;
    const avgTmatCm = tmatVals.length
      ? round1(tmatVals.reduce((a, b) => a + b, 0) / tmatVals.length)
      : null;
    const minTmatCm = tmatVals.length ? round1(Math.min(...tmatVals)) : null;
    const maxTmatCm = tmatVals.length ? round1(Math.max(...tmatVals)) : null;
    const avgSoilMoisturePct = soilVals.length
      ? round1(soilVals.reduce((a, b) => a + b, 0) / soilVals.length)
      : null;

    const coords: ReferenceCoords =
      lats.length > 0
        ? {
            lat: Number((lats.reduce((a, b) => a + b, 0) / lats.length).toFixed(6)),
            lng: Number((lngs.reduce((a, b) => a + b, 0) / lngs.length).toFixed(6)),
            precision: "estate",
            source: "Rata-rata stasiun PT",
          }
        : {
            lat: 0,
            lng: 0,
            precision: "region",
            source: "Belum ada koordinat",
          };

    summaries.push({
      pt: group.pt,
      companyFull: group.companyFull,
      region: group.region,
      total,
      aktif,
      terlambat,
      tidakKirim,
      avgAvailabilityPct7d,
      avgTmatCm,
      minTmatCm,
      maxTmatCm,
      coords,
      dryCount,
      idealCount,
      wetCount,
      totalRain7dMm: round1(totalRain7dMm),
      avgSoilMoisturePct,
      gpsLockedCount,
    });
  }

  summaries.sort((a, b) => {
    if (b.tidakKirim !== a.tidakKirim) return b.tidakKirim - a.tidakKirim;
    if (b.terlambat !== a.terlambat) return b.terlambat - a.terlambat;
    if (a.region !== b.region) return a.region.localeCompare(b.region);
    return a.pt.localeCompare(b.pt);
  });

  return summaries;
}

export function buildOverviewPayload(
  stations: StationSummary[],
  checkTimeMs: number
): OverviewPayload {
  const sortedStations = [...stations].sort((a, b) => {
    const c1 = a.meta.pt.localeCompare(b.meta.pt);
    if (c1 !== 0) return c1;
    const c2 = a.meta.estate.localeCompare(b.meta.estate);
    if (c2 !== 0) return c2;
    const c3 = a.meta.block.localeCompare(b.meta.block);
    if (c3 !== 0) return c3;
    return a.meta.name.localeCompare(b.meta.name);
  });

  const ptSummaries = buildPtSummaries(sortedStations);

  let aktif = 0;
  let terlambat = 0;
  let tidakKirim = 0;
  let received7d = 0;
  let expected7d = 0;
  let dryCount = 0;
  let idealCount = 0;
  let wetCount = 0;
  let noDataCount = 0;
  let rainActive24hCount = 0;
  let gpsLockedCount = 0;
  let gpsUnlockedCount = 0;
  let totalAnomalies7d = 0;
  let affectedStations7d = 0;
  let riseNoRainCount7d = 0;
  let dropDuringRainCount7d = 0;
  const tmatVals: number[] = [];

  for (const st of sortedStations) {
    if (st.status === "Aktif") aktif += 1;
    else if (st.status === "Terlambat") terlambat += 1;
    else tidakKirim += 1;

    received7d += st.receivedHours7d;
    expected7d += st.expectedHours7d;

    if (st.lastValueCm !== null) {
      tmatVals.push(st.lastValueCm);
    }

    if (st.tmatZone === "Kering") dryCount += 1;
    else if (st.tmatZone === "Ideal") idealCount += 1;
    else if (st.tmatZone === "Sangat dangkal") wetCount += 1;
    else noDataCount += 1;

    if (st.rain24hMm > 0) rainActive24hCount += 1;
    if (st.gps.isLocked) gpsLockedCount += 1;
    else gpsUnlockedCount += 1;

    const stationAnomalies = st.anomalies7d ?? [];
    totalAnomalies7d += stationAnomalies.length;
    if (stationAnomalies.length >= 1) {
      affectedStations7d += 1;
    }
    for (const anomaly of stationAnomalies) {
      if (anomaly.kind === "rise_no_rain") riseNoRainCount7d += 1;
      else if (anomaly.kind === "drop_during_rain") dropDuringRainCount7d += 1;
    }
  }

  const totals: OverviewTotals = {
    total: sortedStations.length,
    aktif,
    terlambat,
    tidakKirim,
    avgAvailabilityPct7d: expected7d
      ? round1((received7d / expected7d) * 100)
      : 0,
    avgTmatCm: tmatVals.length
      ? round1(tmatVals.reduce((a, b) => a + b, 0) / tmatVals.length)
      : null,
    dryCount,
    idealCount,
    wetCount,
    noDataCount,
    rainActive24hCount,
    gpsLockedCount,
    gpsUnlockedCount,
    totalAnomalies7d,
    affectedStations7d,
    riseNoRainCount7d,
    dropDuringRainCount7d,
  };

  const highlights: OverviewHighlights = {
    newlyOffline: sortedStations.filter(
      (s) => s.changeLabel === "Baru tidak kirim"
    ),
    newlyLate: sortedStations.filter(
      (s) => s.changeLabel === "Baru terlambat"
    ),
    recovered: sortedStations.filter(
      (s) => s.changeLabel === "Kembali aktif"
    ),
  };

  return {
    generatedAtIso: new Date(checkTimeMs).toISOString(),
    generatedAtWibLabel: formatDatetimeId(new Date(checkTimeMs)),
    range: "7d",
    totals,
    stations: sortedStations,
    ptSummaries,
    highlights,
  };
}

export function buildDeterministicOverviewAnalysis(
  payload: OverviewPayload
): PlainAnalysisResult {
  const { totals, stations, highlights } = payload;
  const problemCount = totals.tidakKirim + totals.terlambat;
  const generatedDate = formatDateId(payload.generatedAtIso);
  const generatedTime = formatTimeId(payload.generatedAtIso);

  let ringkasanUtama: string;
  if (problemCount === 0) {
    ringkasanUtama = `Semua ${totals.total} alat TMAT aktif mengirim data hingga ${generatedDate} pukul ${generatedTime}. Ketersediaan data 7 hari rata-rata mencapai ${formatPercentId(
      totals.avgAvailabilityPct7d
    )}.`;
  } else {
    const parts: string[] = [];
    if (totals.tidakKirim > 0) parts.push(`${totals.tidakKirim} tidak kirim`);
    if (totals.terlambat > 0) parts.push(`${totals.terlambat} terlambat`);
    ringkasanUtama = `${problemCount} dari ${totals.total} alat TMAT perlu dicek (${parts.join(
      ", "
    )}) per ${generatedDate} pukul ${generatedTime}. Sebanyak ${
      totals.aktif
    } alat lainnya aktif dengan ketersediaan 7 hari ${formatPercentId(
      totals.avgAvailabilityPct7d
    )}.`;
  }

  const avgTmatText =
    totals.avgTmatCm !== null
      ? `${formatDecimalId(totals.avgTmatCm)} cm`
      : "belum tersedia";
  const analisisHidrologi = `Rata-rata TMAT seluruh blok tercatat ${avgTmatText}. Sebanyak ${totals.dryCount} blok berada di zona kering di bawah -40 cm, ${totals.idealCount} blok di zona ideal, dan ${totals.wetCount} blok sangat dangkal. Dalam 24 jam terakhir, ${totals.rainActive24hCount} stasiun mencatat curah hujan.`;

  const flatlineCount = stations.filter((s) => s.hasFlatline7d).length;
  const anomalyParts: string[] = [];
  if (totals.riseNoRainCount7d > 0) {
    anomalyParts.push(`${totals.riseNoRainCount7d} kejadian TMAT naik tanpa hujan`);
  }
  if (totals.dropDuringRainCount7d > 0) {
    anomalyParts.push(`${totals.dropDuringRainCount7d} kejadian TMAT turun saat hujan`);
  }
  const anomalyDetailText =
    anomalyParts.length > 0
      ? ` Tercatat pula ${anomalyParts.join(" dan ")} dari total ${totals.totalAnomalies7d} anomali 7 hari.`
      : "";
  const catatanPerangkat = `Sebanyak ${totals.gpsLockedCount} perangkat memiliki kunci GPS aktif dan ${totals.gpsUnlockedCount} perangkat memakai koordinat referensi Netra360. Dalam 7 hari terakhir, ${flatlineCount} stasiun sempat mengalami pembacaan datar 12 jam atau lebih.${anomalyDetailText}`;

  const langkahLapangan: string[] = [];
  if (highlights.newlyOffline.length > 0) {
    const sample = highlights.newlyOffline
      .slice(0, 3)
      .map((s) => `${s.meta.pt} ${s.meta.block}`)
      .join(", ");
    langkahLapangan.push(
      `Periksa alat yang baru berhenti mengirim data di ${sample}.`
    );
  } else if (totals.tidakKirim > 0) {
    const offlineList = stations
      .filter((s) => s.status === "Tidak kirim")
      .slice(0, 3)
      .map((s) => `${s.meta.pt} ${s.meta.block}`)
      .join(", ");
    langkahLapangan.push(
      `Prioritaskan pengecekan baterai dan sinyal GSM pada alat tidak kirim di ${offlineList}.`
    );
  }

  if (totals.dryCount > 0) {
    langkahLapangan.push(
      `Pantau blok zona kering (${totals.dryCount} titik) dan cek pintu air parit agar muka air tidak turun lebih dalam dari -40 cm.`
    );
  }

  if (flatlineCount > 0) {
    langkahLapangan.push(
      `Bersihkan sensor pada ${flatlineCount} stasiun yang menunjukkan nilai datar agar pembacaan kembali akurat.`
    );
  }

  if (langkahLapangan.length === 0) {
    langkahLapangan.push(
      "Pertahankan jadwal inspeksi rutin dan pantau blok dengan ketersediaan data di bawah 90%."
    );
  }

  return {
    ringkasanUtama,
    analisisHidrologi,
    catatanPerangkat,
    langkahLapangan,
    source: "rule",
    generatedAtIso: new Date().toISOString(),
  };
}

export function buildDeterministicStationAnalysis(
  station: StationSummary,
  metrics: HydrologyMetrics
): PlainAnalysisResult {
  const unitName = `${station.meta.pt} ${station.meta.estate} Blok ${station.meta.block}`;
  const rangeLabel =
    metrics.range === "24h"
      ? "24 jam terakhir"
      : metrics.range === "30d"
      ? "30 hari terakhir"
      : "7 hari terakhir";

  const latestTmatStr =
    metrics.latestCm !== null
      ? `${formatDecimalId(metrics.latestCm)} cm (${metrics.zone})`
      : "belum tersedia";

  const ringkasanUtama = `${unitName} berstatus ${station.status.toLowerCase()} dengan TMAT terakhir ${latestTmatStr}. Pengiriman terakhir tercatat ${station.lastTimestampWibLabel} (${station.durationText} lalu).`;

  const trendText =
    metrics.trendPerDayCm !== null
      ? `arah ${metrics.trendDirection} ${formatDecimalId(
          Math.abs(metrics.trendPerDayCm)
        )} cm per hari`
      : "belum cukup titik untuk menghitung tren";

  const soilText =
    metrics.latestSoilMoisturePct !== null
      ? `Kelembaban tanah terakhir ${formatPercentId(
          metrics.latestSoilMoisturePct
        )}.`
      : "Data kelembaban tanah belum tersedia.";

  const rainText = `Total hujan pada ${rangeLabel} mencapai ${formatDecimalId(
    metrics.totalRainMm
  )} mm dalam ${metrics.rainHours} jam hujan.`;

  const analisisHidrologi = `Selama ${rangeLabel}, TMAT berada pada rentang ${formatDecimalId(
    metrics.minCm
  )} cm sampai ${formatDecimalId(
    metrics.maxCm
  )} cm dengan ${trendText}. ${rainText} ${soilText} ${
    metrics.rainResponseNote ?? ""
  }`.trim();

  const gpsText = station.gps.isLocked
    ? `GPS terkunci dengan ${station.gps.satellites ?? 0} satelit.`
    : "GPS belum terkunci sehingga peta memakai koordinat referensi Netra360.";

  const anomalySummary =
    metrics.anomalyCount > 0
      ? `Terdeteksi ${metrics.anomalyCount} catatan anomali pada periode ini.`
      : "Tidak ditemukan anomali bacaan sensor pada periode ini.";

  const catatanPerangkat = `Ketersediaan data 7 hari penuh tercatat ${formatPercentId(
    station.availabilityPct7d
  )} (${station.receivedHours7d} dari ${
    station.expectedHours7d
  } jam). ${gpsText} ${anomalySummary}`;

  const langkahLapangan: string[] = [];
  if (station.status !== "Aktif") {
    langkahLapangan.push(
      `Kunjungi ${unitName} untuk memeriksa daya baterai, panel surya, dan koneksi modem.`
    );
  }
  if (metrics.zone === "Kering") {
    langkahLapangan.push(
      "Periksa penyekat parit di sekitar blok karena TMAT sudah lebih dalam dari batas -40 cm."
    );
  }
  if (metrics.anomalies.some((a) => a.kind === "flatline")) {
    langkahLapangan.push(
      "Cek pipa sumur pantau dan kepala sensor karena angka terbaca datar lebih dari 12 jam."
    );
  }
  if (metrics.anomalies.some((a) => a.kind === "rain_no_response")) {
    langkahLapangan.push(
      "Uji respons sensor saat kunjungan lapangan karena hujan deras tidak menggeser angka TMAT."
    );
  }
  if (langkahLapangan.length === 0) {
    langkahLapangan.push(
      `Lanjutkan pemantauan rutin pada ${unitName} dan pantau perubahan setelah hujan berikutnya.`
    );
  }

  return {
    ringkasanUtama,
    analisisHidrologi,
    catatanPerangkat,
    langkahLapangan,
    source: "rule",
    generatedAtIso: new Date().toISOString(),
  };
}

export function buildDeterministicCompareAnalysis(
  entries: CompareStationEntry[],
  range: TimeRange
): PlainAnalysisResult {
  const rangeLabel =
    range === "24h"
      ? "24 jam terakhir"
      : range === "30d"
      ? "30 hari terakhir"
      : "7 hari terakhir";

  const withTmat = entries.filter((e) => e.metrics.latestCm !== null);
  let ringkasanUtama: string;
  if (withTmat.length >= 2) {
    const sortedDry = [...withTmat].sort(
      (a, b) => (a.metrics.latestCm ?? 0) - (b.metrics.latestCm ?? 0)
    );
    const driest = sortedDry[0];
    const wettest = sortedDry[sortedDry.length - 1];
    const diffCm = round1(
      (wettest.metrics.latestCm ?? 0) - (driest.metrics.latestCm ?? 0)
    );
    ringkasanUtama = `Dari ${entries.length} stasiun yang dibandingkan pada ${rangeLabel}, ${driest.station.meta.pt} ${driest.station.meta.block} paling dalam (${formatDecimalId(
      driest.metrics.latestCm
    )} cm) dan ${wettest.station.meta.pt} ${wettest.station.meta.block} paling dangkal (${formatDecimalId(
      wettest.metrics.latestCm
    )} cm), selisih ${formatDecimalId(diffCm)} cm.`;
  } else {
    ringkasanUtama = `Perbandingan ${entries.length} stasiun pada ${rangeLabel} belum memiliki cukup data TMAT terbaru untuk mengukur selisih antar blok.`;
  }

  const rainSorted = [...entries].sort(
    (a, b) => b.metrics.totalRainMm - a.metrics.totalRainMm
  );
  const topRain = rainSorted[0];
  const dryCount = entries.filter((e) => e.metrics.zone === "Kering").length;
  const analisisHidrologi = `Curah hujan tertinggi tercatat di ${topRain.station.meta.pt} ${topRain.station.meta.block} sebesar ${formatDecimalId(
    topRain.metrics.totalRainMm
  )} mm. Sebanyak ${dryCount} dari ${entries.length} stasiun berada di zona kering PP 57/2016.`;

  const availSorted = [...entries].sort(
    (a, b) => a.station.availabilityPct7d - b.station.availabilityPct7d
  );
  const lowestAvail = availSorted[0];
  const problemStations = entries.filter((e) => e.station.status !== "Aktif");
  const catatanPerangkat =
    problemStations.length > 0
      ? `${problemStations.length} stasiun tidak aktif penuh. Ketersediaan data 7 hari terendah ada di ${lowestAvail.station.meta.pt} ${lowestAvail.station.meta.block} sebesar ${formatPercentId(
          lowestAvail.station.availabilityPct7d
        )}.`
      : `Semua stasiun pembanding aktif mengirim data dengan ketersediaan terendah ${formatPercentId(
          lowestAvail.station.availabilityPct7d
        )}.`;

  const langkahLapangan: string[] = [];
  if (dryCount > 0) {
    langkahLapangan.push(
      "Prioritaskan penahanan air parit pada blok dengan TMAT terdalam terlebih dahulu."
    );
  }
  if (problemStations.length > 0) {
    langkahLapangan.push(
      `Periksa stasiun ${problemStations
        .map((e) => `${e.station.meta.pt} ${e.station.meta.block}`)
        .join(", ")} yang status kirimnya terganggu.`
    );
  }
  if (langkahLapangan.length === 0) {
    langkahLapangan.push(
      "Gunakan perbedaan respons hujan antar stasiun ini sebagai acuan pengelolaan blok berdekatan."
    );
  }

  return {
    ringkasanUtama,
    analisisHidrologi,
    catatanPerangkat,
    langkahLapangan,
    source: "rule",
    generatedAtIso: new Date().toISOString(),
  };
}

const SEVERITY_RANK: Record<AnomalyItem["severity"], number> = {
  critical: 0,
  warning: 1,
  info: 2,
};

const ANOMALY_KIND_SUMMARY_LABELS: Record<AnomalyItem["kind"], string> = {
  rise_no_rain: "TMAT naik tanpa hujan",
  drop_during_rain: "TMAT turun saat hujan",
  rain_no_response: "hujan tanpa respons TMAT",
  flatline: "pembacaan datar (flatline)",
  spike: "lonjakan TMAT mendadak",
  drop: "penurunan TMAT mendadak",
  gap: "jeda kirim data",
  threshold: "TMAT di bawah batas kering",
  gps_unlocked: "GPS belum terkunci",
};

/**
 * Flattens all 7-day station anomalies into sorted fleet rows
 * (critical -> warning -> info, then newest timestamp descending).
 */
export function flattenFleetAnomalies(
  stations: StationSummary[]
): FleetAnomalyRow[] {
  const rows: FleetAnomalyRow[] = [];
  for (const station of stations) {
    for (const anomaly of station.anomalies7d ?? []) {
      rows.push({ station, anomaly });
    }
  }

  rows.sort((a, b) => {
    const sevDiff =
      SEVERITY_RANK[a.anomaly.severity] - SEVERITY_RANK[b.anomaly.severity];
    if (sevDiff !== 0) return sevDiff;

    const tsA = Date.parse(a.anomaly.timestampIso);
    const tsB = Date.parse(b.anomaly.timestampIso);
    if (Number.isFinite(tsA) && Number.isFinite(tsB) && tsB !== tsA) {
      return tsB - tsA;
    }
    const isoCmp = b.anomaly.timestampIso.localeCompare(a.anomaly.timestampIso);
    if (isoCmp !== 0) return isoCmp;

    const ptCmp = a.station.meta.pt.localeCompare(b.station.meta.pt, "id");
    if (ptCmp !== 0) return ptCmp;
    return a.station.meta.block.localeCompare(b.station.meta.block, "id");
  });

  return rows;
}

/**
 * Builds an instant plain-Indonesian summary for the fleet anomalies workspace.
 */
export function buildDeterministicAnomaliesAnalysis(
  overview: OverviewPayload
): PlainAnalysisResult {
  const { totals, stations } = overview;
  const rows = flattenFleetAnomalies(stations);
  const generatedDate = formatDateId(overview.generatedAtIso);
  const generatedTime = formatTimeId(overview.generatedAtIso);

  const criticalCount = rows.filter(
    (r) => r.anomaly.severity === "critical"
  ).length;

  const ringkasanUtama =
    rows.length === 0
      ? `Tidak ditemukan anomali 7 hari di seluruh ${totals.total} stasiun hingga ${generatedDate} pukul ${generatedTime}. Semua pola bacaan TMAT, hujan, dan pengiriman berada dalam batas normal.`
      : `Tercatat ${totals.totalAnomalies7d} anomali pada ${totals.affectedStations7d} dari ${totals.total} stasiun selama 7 hari terakhir hingga ${generatedDate} pukul ${generatedTime}. Sebanyak ${criticalCount} kejadian berstatus kritis sehingga perlu ditinjau lebih dulu.`;

  const riseRows = rows
    .filter((r) => r.anomaly.kind === "rise_no_rain")
    .sort((a, b) => (b.anomaly.deltaCm ?? 0) - (a.anomaly.deltaCm ?? 0));
  const dropRows = rows
    .filter((r) => r.anomaly.kind === "drop_during_rain")
    .sort((a, b) => (a.anomaly.deltaCm ?? 0) - (b.anomaly.deltaCm ?? 0));

  const riseHighlight =
    riseRows.length > 0
      ? `Terdeteksi ${riseRows.length} kejadian TMAT naik tanpa hujan di ${
          new Set(riseRows.map((r) => r.station.meta.imei)).size
        } stasiun (puncak di ${riseRows[0].station.meta.pt} ${
          riseRows[0].station.meta.block
        } sebesar +${formatDecimalId(riseRows[0].anomaly.deltaCm ?? 0)} cm).`
      : "Tidak ada kejadian TMAT naik tanpa hujan dalam 7 hari terakhir.";

  const dropHighlight =
    dropRows.length > 0
      ? `Terdapat ${dropRows.length} kejadian TMAT turun saat hujan di ${
          new Set(dropRows.map((r) => r.station.meta.imei)).size
        } stasiun (terdalam di ${dropRows[0].station.meta.pt} ${
          dropRows[0].station.meta.block
        } sebesar ${formatDecimalId(dropRows[0].anomaly.deltaCm ?? 0)} cm).`
      : "Tidak ada kejadian TMAT turun saat hujan dalam 7 hari terakhir.";

  const analisisHidrologi = `${riseHighlight} ${dropHighlight}`;

  const otherCounts = new Map<AnomalyItem["kind"], number>();
  for (const r of rows) {
    if (
      r.anomaly.kind !== "rise_no_rain" &&
      r.anomaly.kind !== "drop_during_rain"
    ) {
      otherCounts.set(r.anomaly.kind, (otherCounts.get(r.anomaly.kind) ?? 0) + 1);
    }
  }
  const topOthers = Array.from(otherCounts.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);

  const catatanPerangkat =
    topOthers.length > 0
      ? `Kategori anomali lain yang paling sering muncul adalah ${topOthers
          .map(
            ([kind, count]) =>
              `${ANOMALY_KIND_SUMMARY_LABELS[kind]} (${count} kejadian)`
          )
          .join(", ")}.`
      : "Tidak ada anomali perangkat tambahan seperti jeda kirim, pembacaan datar, atau GPS belum terkunci.";

  const langkahLapangan: string[] = [];
  if (riseRows.length > 0) {
    const sample = Array.from(
      new Set(
        riseRows
          .slice(0, 3)
          .map((r) => `${r.station.meta.pt} ${r.station.meta.block}`)
      )
    ).join(", ");
    langkahLapangan.push(
      `Periksa indikasi aliran masuk dari blok sekitar, penutupan sekat kanal, atau gangguan sensor hujan pada ${sample}.`
    );
  }
  if (dropRows.length > 0) {
    const sample = Array.from(
      new Set(
        dropRows
          .slice(0, 3)
          .map((r) => `${r.station.meta.pt} ${r.station.meta.block}`)
      )
    ).join(", ");
    langkahLapangan.push(
      `Cek kondisi pipa sumur pantau, pintu air terbuka, atau kalibrasi sensor TMAT pada ${sample} karena muka air turun saat hujan.`
    );
  }
  if (topOthers.length > 0) {
    const [dominantKind, dominantCount] = topOthers[0];
    langkahLapangan.push(
      `Tindak lanjuti ${dominantCount} kejadian ${ANOMALY_KIND_SUMMARY_LABELS[dominantKind]} dimulai dari status kritis.`
    );
  }
  if (langkahLapangan.length === 0) {
    langkahLapangan.push(
      "Pertahankan jadwal pemantauan harian dan pemeriksaan rutin alat di lapangan."
    );
  }

  return {
    ringkasanUtama,
    analisisHidrologi,
    catatanPerangkat,
    langkahLapangan,
    source: "rule",
    generatedAtIso: new Date().toISOString(),
  };
}
