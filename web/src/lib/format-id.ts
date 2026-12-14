export const WIB_OFFSET_MS = 7 * 60 * 60 * 1000;

export const BULAN_ID = [
  "",
  "Januari",
  "Februari",
  "Maret",
  "April",
  "Mei",
  "Juni",
  "Juli",
  "Agustus",
  "September",
  "Oktober",
  "November",
  "Desember",
] as const;

export const BULAN_ID_SINGKAT = [
  "",
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "Mei",
  "Jun",
  "Jul",
  "Agu",
  "Sep",
  "Okt",
  "Nov",
  "Des",
] as const;

export interface WibParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
  dateIso: string;
}

function pad2(n: number): string {
  return String(n).padStart(2, "0");
}

/**
 * Normalizes a Date, ISO string, or epoch millisecond value to a valid Date instant.
 * Date-only strings ("YYYY-MM-DD") are interpreted at 00.00 WIB (+07:00).
 */
export function toWibDate(input: Date | string | number): Date {
  if (input instanceof Date) {
    if (Number.isNaN(input.getTime())) {
      throw new Error("Tanggal tidak valid.");
    }
    return new Date(input.getTime());
  }

  if (typeof input === "number") {
    const parsed = new Date(input);
    if (Number.isNaN(parsed.getTime())) {
      throw new Error("Timestamp angka tidak valid.");
    }
    return parsed;
  }

  const trimmed = input.trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return new Date(`${trimmed}T00:00:00+07:00`);
  }

  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) {
    throw new Error(`Format tanggal tidak valid: ${input}`);
  }
  return parsed;
}

/**
 * Extracts wall-clock date/time components in WIB (Asia/Jakarta, UTC+7)
 * independent of the host operating system timezone.
 */
export function getWibParts(input: Date | string | number): WibParts {
  const instant = toWibDate(input);
  const shifted = new Date(instant.getTime() + WIB_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const second = shifted.getUTCSeconds();

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    dateIso: `${year}-${pad2(month)}-${pad2(day)}`,
  };
}

/**
 * Returns the 7 full calendar date strings [D-7 .. D-1] in WIB before the check date.
 */
export function get7dCalendarDateStrings(checkTime: Date | string | number): string[] {
  const parts = getWibParts(checkTime);
  const midnightWibUtcMs = Date.UTC(parts.year, parts.month - 1, parts.day) - WIB_OFFSET_MS;
  const dates: string[] = [];
  for (let i = 7; i >= 1; i -= 1) {
    const dayInstant = new Date(midnightWibUtcMs - i * 86_400_000);
    dates.push(getWibParts(dayInstant).dateIso);
  }
  return dates;
}

export function formatDateId(date: Date | string): string {
  const p = getWibParts(date);
  return `${p.day} ${BULAN_ID[p.month]} ${p.year}`;
}

export function formatTimeId(date: Date | string): string {
  const p = getWibParts(date);
  return `${pad2(p.hour)}.${pad2(p.minute)} WIB`;
}

export function formatDatetimeId(date: Date | string): string {
  return `${formatDateId(date)} pukul ${formatTimeId(date)}`;
}

export function formatCompactDatetimeId(date: Date | string): string {
  const p = getWibParts(date);
  return `${p.day} ${BULAN_ID_SINGKAT[p.month]}, ${pad2(p.hour)}.${pad2(p.minute)}`;
}

export function formatDecimalId(
  val: number | null | undefined,
  decimals = 1
): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return "Tidak ada";
  }
  const safeDecimals = Math.max(0, Math.min(6, Math.trunc(decimals)));
  const threshold = 0.5 * Math.pow(10, -safeDecimals);
  const normalized = Math.abs(val) < threshold ? 0 : val;
  const sign = normalized < 0 ? "-" : "";
  const fixed = Math.abs(normalized).toFixed(safeDecimals);
  const [intPart, fracPart] = fixed.split(".");
  const groupedInt = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  if (safeDecimals === 0 || fracPart === undefined) {
    return `${sign}${groupedInt}`;
  }
  return `${sign}${groupedInt},${fracPart}`;
}

export function formatPercentId(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return "Tidak ada";
  }
  if (Math.abs(val - Math.round(val)) < 1e-9) {
    return `${Math.round(val)}%`;
  }
  return `${formatDecimalId(val, 1)}%`;
}

export function formatDurationId(ageHours: number | null | undefined): string {
  if (ageHours === null || ageHours === undefined || !Number.isFinite(ageHours)) {
    return "Belum ada data";
  }
  const totalMinutes = Math.max(0, Math.round(ageHours * 60));
  if (totalMinutes < 60) {
    return totalMinutes > 0 ? `${totalMinutes} menit` : "Baru saja";
  }
  const totalHours = Math.floor(totalMinutes / 60);
  const remMinutes = totalMinutes % 60;
  if (totalHours < 24) {
    return remMinutes > 0
      ? `${totalHours} jam ${remMinutes} menit`
      : `${totalHours} jam`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `${days} hari ${remHours} jam` : `${days} hari`;
}

export function formatShortDayLabel(dateIso: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateIso.trim());
  if (match) {
    const monthIdx = Number(match[2]);
    const day = Number(match[3]);
    const monthName = BULAN_ID_SINGKAT[monthIdx] ?? match[2];
    return `${day} ${monthName}`;
  }
  const p = getWibParts(dateIso);
  return `${p.day} ${BULAN_ID_SINGKAT[p.month]}`;
}

/**
 * Splits a Grafana station name into (PT, Estate, Block) with exact parity
 * to Python src/parser.py parse_station_name().
 */
export function parseStationName(
  stationName: string,
  companyCode = "",
  knownCompanyCodes: Iterable<string> = []
): { pt: string; estate: string; block: string } {
  const cleaned = stationName.trim();
  const sepIndex = cleaned.indexOf(" - ");

  let prefix: string;
  let block: string;
  if (sepIndex !== -1) {
    prefix = cleaned.slice(0, sepIndex).trim();
    block = cleaned.slice(sepIndex + 3).trim();
  } else {
    prefix = cleaned;
    block = "-";
  }

  const comp = companyCode.trim();

  if (prefix.includes(" ")) {
    const spaceMatch = /^(\S+)\s+(.+)$/.exec(prefix);
    if (spaceMatch) {
      const firstToken = spaceMatch[1].trim();
      const rest = spaceMatch[2].trim();
      return {
        pt: comp || firstToken,
        estate: rest,
        block,
      };
    }
  }

  if (comp) {
    return { pt: comp, estate: prefix, block };
  }

  const sortedCodes = Array.from(knownCompanyCodes)
    .map((c) => c.trim())
    .filter((c) => c.length > 0)
    .sort((a, b) => b.length - a.length);

  for (const code of sortedCodes) {
    if (prefix === code || prefix.startsWith(code)) {
      return { pt: code, estate: prefix, block };
    }
  }

  const strippedDigits = prefix.replace(/\d+$/, "");
  if (strippedDigits && strippedDigits !== prefix) {
    return { pt: strippedDigits, estate: prefix, block };
  }

  return { pt: prefix, estate: prefix, block };
}

export function buildSingleViewUrl(
  baseUrl: string,
  orgId: string,
  imei: string
): string {
  const cleanBase = baseUrl.replace(/\/+$/, "");
  return `${cleanBase}/d/tmat-kpn-single/tmat-single-view?orgId=${encodeURIComponent(
    orgId
  )}&var-station=${encodeURIComponent(imei)}`;
}

export function buildGoogleMapsUrl(lat: number, lng: number): string {
  return `https://www.google.com/maps?q=${lat},${lng}`;
}
