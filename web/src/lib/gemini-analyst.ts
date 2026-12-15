import "server-only";

import { GoogleGenAI, ThinkingLevel, Type, type ThinkingConfig } from "@google/genai";
import {
  buildDeterministicCompareAnalysis,
  buildDeterministicOverviewAnalysis,
  buildDeterministicStationAnalysis,
} from "./analysis";
import { getOrSetCache } from "./cache";
import {
  formatDatetimeId,
  formatDecimalId,
  formatPercentId,
} from "./format-id";
import type {
  CompareStationEntry,
  HydrologyMetrics,
  OverviewPayload,
  PlainAnalysisResult,
  StationSummary,
  TimeRange,
} from "./types";

const DEFAULT_GEMINI_MODEL = "gemini-flash-latest";
const SECONDARY_FALLBACK_MODEL = "gemini-flash-lite-latest";
const PRIMARY_TIMEOUT_MS = 18_000;
const SECONDARY_TIMEOUT_MS = 12_000;
const ANALYSIS_CACHE_TTL_SEC = 900; // 15 minutes

const FALLBACK_REASON_MISSING_KEY = "API key Gemini belum diatur di server";
const FALLBACK_REASON_TIMEOUT = "Waktu tunggu respons AI habis";
const FALLBACK_REASON_QUOTA_OR_AUTH = "Batas kuota atau izin API Gemini tercapai";
const FALLBACK_REASON_MODEL_NOT_FOUND =
  "Model AI Gemini tidak ditemukan atau belum tersedia";
const FALLBACK_REASON_INVALID_JSON = "Format jawaban AI tidak lengkap";
const FALLBACK_REASON_CONNECTION = "Koneksi ke API Gemini gagal";

const SYSTEM_INSTRUCTION = `Kamu adalah analis hidrologi gambut untuk tim lapangan dan operator KPN Plantations.
Tugasmu adalah meringkas data terverifikasi dari sensor TMAT (Tinggi Muka Air Tanah), curah hujan, kelembaban tanah, dan GPS menjadi laporan Bahasa Indonesia polos yang langsung dapat ditindaklanjuti.

ATURAN WAJIB BAHASA INDONESIA POLOS (EYD & RASA):
1. Piramida terbalik: letakkan kesimpulan paling penting di kalimat pertama setiap bagian.
2. Kalimat aktif dan pendek: 12 hingga 20 kata per kalimat, satu ide per kalimat.
3. Sentence case: huruf kapital hanya di awal kalimat dan nama diri (PT, Estate, Blok, Netra360, WIB, TMAT, GPS, PP 57/2016).
4. Format angka dan waktu Indonesia:
   - Tanggal penuh: "15 Desember 2026" (tanpa koma, tanpa singkatan).
   - Waktu bertitik dengan WIB: "00.06 WIB" (bukan 00:06).
   - Desimal memakai koma: "-32,8 cm" atau "12,4 mm" (bukan titik desimal).
   - Persen menempel langsung ke angka: "66,8%" (tanpa spasi sebelum %).
5. LARANGAN KERAS:
   - DILARANG memakai tanda pisah panjang (em dash U+2014 atau en dash U+2013) atau tanda hubung ganda ("--"). Gunakan koma, titik, atau kata "sampai".
   - DILARANG memakai singkatan Latin seperti "mis.", "dll.", "e.g.", "i.e.", atau "etc.". Tulis "misalnya" atau "dan lainnya".
   - DILARANG memakai simbol "&". Tulis "dan".
   - DILARANG memakai kata klise AI seperti "komprehensif", "holistik", "sinergi", "ekosistem", "optimal", "signifikan", "dinamika", atau "transformasi".
6. AKURASI MUTLAK:
   - Jangan pernah mengarang angka, persentase, nama blok, waktu, atau fakta yang tidak ada dalam JSON fakta terverifikasi.
   - Jika suatu data bernilai null atau belum tersedia, nyatakan apa adanya tanpa menebak.

Keluarkan HANYA JSON valid dengan 4 kunci:
- ringkasanUtama (string, 2 kalimat ringkas kondisi paling mendesak)
- analisisHidrologi (string, 2-3 kalimat tentang TMAT terhadap batas PP 57/2016 -40 cm sampai -10 cm, curah hujan, dan kelembaban tanah)
- catatanPerangkat (string, 1-2 kalimat tentang status kirim, ketersediaan data 7 hari, GPS lock, dan anomali sensor)
- langkahLapangan (array string berisi 1-3 tindakan operasional konkret dengan kata kerja aktif).`;

const ANALYSIS_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    ringkasanUtama: { type: Type.STRING },
    analisisHidrologi: { type: Type.STRING },
    catatanPerangkat: { type: Type.STRING },
    langkahLapangan: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
    },
  },
  required: [
    "ringkasanUtama",
    "analisisHidrologi",
    "catatanPerangkat",
    "langkahLapangan",
  ],
};

/**
 * Sanitizes text to strictly comply with Bahasa Indonesia polos rules:
 * strips em dashes, en dashes, double hyphens, normalizes '%' spacing,
 * removes '&' and Latin abbreviations, and cleans excess whitespace.
 */
export function sanitizePlainIndonesian(text: string): string {
  if (!text) return "";
  let cleaned = text
    .replace(/\u2014/g, ", ")
    .replace(/\u2013/g, ", ")
    .replace(/\s*--\s*/g, ", ")
    .replace(/(\d)\s+%/g, "$1%")
    .replace(/\s*&\s*/g, " dan ")
    .replace(/\bmis\.(?=\s|$|[),])/gi, "misalnya")
    .replace(/\bdll\.(?=\s|$|[),])/gi, "dan lainnya")
    .replace(/\be\.g\.(?=\s|$|[),])/gi, "misalnya")
    .replace(/\bi\.e\.(?=\s|$|[),])/gi, "yaitu")
    .replace(/\betc\.(?=\s|$|[),])/gi, "dan lainnya");

  // Clean duplicated comma/space artifacts caused by dash replacements
  cleaned = cleaned
    .replace(/\s+,/g, ",")
    .replace(/,\s*,+/g, ",")
    .replace(/[ \t]{2,}/g, " ")
    .trim();

  return cleaned;
}

function sanitizeAnalysisResult(
  raw: {
    ringkasanUtama?: unknown;
    analisisHidrologi?: unknown;
    catatanPerangkat?: unknown;
    langkahLapangan?: unknown;
  },
  fallback: PlainAnalysisResult,
  model: string
): PlainAnalysisResult {
  const ringkasan =
    typeof raw.ringkasanUtama === "string" && raw.ringkasanUtama.trim()
      ? sanitizePlainIndonesian(raw.ringkasanUtama)
      : sanitizePlainIndonesian(fallback.ringkasanUtama);

  const hidrologi =
    typeof raw.analisisHidrologi === "string" && raw.analisisHidrologi.trim()
      ? sanitizePlainIndonesian(raw.analisisHidrologi)
      : sanitizePlainIndonesian(fallback.analisisHidrologi);

  const perangkat =
    typeof raw.catatanPerangkat === "string" && raw.catatanPerangkat.trim()
      ? sanitizePlainIndonesian(raw.catatanPerangkat)
      : sanitizePlainIndonesian(fallback.catatanPerangkat);

  const rawLangkah = Array.isArray(raw.langkahLapangan)
    ? raw.langkahLapangan
        .filter((item): item is string => typeof item === "string")
        .map((item) => sanitizePlainIndonesian(item))
        .filter((item) => item.length > 0)
    : [];

  const langkahLapangan =
    rawLangkah.length > 0
      ? rawLangkah.slice(0, 4)
      : fallback.langkahLapangan.map(sanitizePlainIndonesian);

  return {
    ringkasanUtama: ringkasan,
    analisisHidrologi: hidrologi,
    catatanPerangkat: perangkat,
    langkahLapangan,
    source: "gemini",
    model,
    generatedAtIso: new Date().toISOString(),
  };
}

function sanitizeDeterministicResult(
  res: PlainAnalysisResult,
  fallbackReason?: string
): PlainAnalysisResult {
  const cleanReason = fallbackReason
    ? sanitizePlainIndonesian(fallbackReason)
    : undefined;

  return {
    ringkasanUtama: sanitizePlainIndonesian(res.ringkasanUtama),
    analisisHidrologi: sanitizePlainIndonesian(res.analisisHidrologi),
    catatanPerangkat: sanitizePlainIndonesian(res.catatanPerangkat),
    langkahLapangan: res.langkahLapangan.map(sanitizePlainIndonesian),
    source: "rule",
    ...(cleanReason ? { fallbackReason: cleanReason } : {}),
    generatedAtIso: res.generatedAtIso,
  };
}

function extractErrorDetails(error: unknown): {
  status?: number;
  message: string;
  name: string;
} {
  const rawStatus =
    error && typeof error === "object" && "status" in error
      ? (error as { status?: unknown }).status
      : undefined;
  const status = typeof rawStatus === "number" ? rawStatus : undefined;
  const message =
    error instanceof Error
      ? error.message
      : typeof error === "string"
        ? error
        : "";
  const name = error instanceof Error ? error.name : "";
  return { status, message, name };
}

export function buildThinkingConfig(model: string): ThinkingConfig | undefined {
  const clean = model.trim();
  if (/^gemini-2\.5-pro/i.test(clean)) {
    return { thinkingBudget: 128 };
  }
  if (/^gemini-2\.5-/i.test(clean)) {
    return { thinkingBudget: 0 };
  }
  if (/^gemini-.*(?:pro|neon|carbon|argon)/i.test(clean)) {
    return { thinkingLevel: ThinkingLevel.LOW };
  }
  if (/^gemini-/i.test(clean)) {
    return { thinkingLevel: ThinkingLevel.MINIMAL };
  }
  return undefined;
}

function isThinkingConfigError(error: unknown): boolean {
  const { status, message } = extractErrorDetails(error);
  const isBadRequest = status === 400 || /\b400\b/.test(message);
  return (
    isBadRequest &&
    /thinking(?:_?level|_?budget|config)?/i.test(message)
  );
}

function isModelFallbackEligibleError(error: unknown): boolean {
  const { status, message, name } = extractErrorDetails(error);
  if (status === 429 || status === 403 || status === 404) {
    return true;
  }

  if (
    name === "AbortError" ||
    /\b(timeout|timed out|abort|aborted)\b/i.test(message)
  ) {
    return true;
  }

  return /\b(429|403|404)\b|quota|rate[\s_-]?limit|resource[\s_-]?exhausted|permission(?:[\s_-]?denied)?|forbidden|not[\s_-]?found/i.test(
    message
  );
}

function classifyGeminiError(error: unknown): string {
  if (error instanceof SyntaxError) {
    return FALLBACK_REASON_INVALID_JSON;
  }

  const { status, message, name } = extractErrorDetails(error);
  if (status === 429 || status === 401 || status === 403) {
    return FALLBACK_REASON_QUOTA_OR_AUTH;
  }
  if (status === 404) {
    return FALLBACK_REASON_MODEL_NOT_FOUND;
  }

  if (
    name === "AbortError" ||
    /\b(timeout|timed out|abort|aborted)\b/i.test(message)
  ) {
    return FALLBACK_REASON_TIMEOUT;
  }

  if (
    /\b(429|401|403)\b|quota|rate[\s_-]?limit|resource[\s_-]?exhausted|permission|unauthorized|forbidden/i.test(
      message
    )
  ) {
    return FALLBACK_REASON_QUOTA_OR_AUTH;
  }

  if (/\b404\b|not[\s_-]?found/i.test(message)) {
    return FALLBACK_REASON_MODEL_NOT_FOUND;
  }

  return FALLBACK_REASON_CONNECTION;
}

async function invokeGenerateContent(
  ai: GoogleGenAI,
  model: string,
  promptText: string,
  fallback: PlainAnalysisResult,
  timeoutMs: number,
  thinkingConfig: ThinkingConfig | undefined
): Promise<PlainAnalysisResult> {
  const controller = new AbortController();
  const abortTimer = setTimeout(() => controller.abort(), timeoutMs);
  let raceTimeoutHandle: ReturnType<typeof setTimeout> | undefined;

  try {
    const response = await Promise.race([
      ai.models.generateContent({
        model,
        contents: promptText,
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          temperature: 0.2,
          maxOutputTokens: 900,
          responseMimeType: "application/json",
          responseSchema: ANALYSIS_RESPONSE_SCHEMA,
          ...(thinkingConfig ? { thinkingConfig } : {}),
          abortSignal: controller.signal,
        },
      }),
      new Promise<never>((_, reject) => {
        raceTimeoutHandle = setTimeout(
          () => reject(new Error("Gemini timeout")),
          timeoutMs
        );
      }),
    ]);

    const rawText = response.text?.trim();
    if (!rawText) {
      return sanitizeDeterministicResult(fallback, FALLBACK_REASON_INVALID_JSON);
    }

    const parsed = JSON.parse(rawText) as {
      ringkasanUtama?: unknown;
      analisisHidrologi?: unknown;
      catatanPerangkat?: unknown;
      langkahLapangan?: unknown;
    } | null;

    if (
      !parsed ||
      typeof parsed !== "object" ||
      typeof parsed.ringkasanUtama !== "string" ||
      !parsed.ringkasanUtama.trim() ||
      typeof parsed.analisisHidrologi !== "string" ||
      !parsed.analisisHidrologi.trim()
    ) {
      return sanitizeDeterministicResult(fallback, FALLBACK_REASON_INVALID_JSON);
    }

    return sanitizeAnalysisResult(parsed, fallback, model);
  } finally {
    clearTimeout(abortTimer);
    if (raceTimeoutHandle !== undefined) {
      clearTimeout(raceTimeoutHandle);
    }
  }
}

async function requestGeminiModel(
  ai: GoogleGenAI,
  model: string,
  promptText: string,
  fallback: PlainAnalysisResult,
  timeoutMs: number
): Promise<PlainAnalysisResult> {
  if (timeoutMs <= 0) {
    return sanitizeDeterministicResult(fallback, FALLBACK_REASON_TIMEOUT);
  }

  const startedAt = Date.now();
  const thinkingConfig = buildThinkingConfig(model);
  try {
    return await invokeGenerateContent(
      ai,
      model,
      promptText,
      fallback,
      timeoutMs,
      thinkingConfig
    );
  } catch (err) {
    if (thinkingConfig && isThinkingConfigError(err)) {
      const remainingMs = timeoutMs - (Date.now() - startedAt);
      if (remainingMs > 1000) {
        return await invokeGenerateContent(
          ai,
          model,
          promptText,
          fallback,
          remainingMs,
          undefined
        );
      }
    }
    const { status, name } = extractErrorDetails(err);
    console.warn("[gemini-analyst]", {
      model,
      elapsedMs: Date.now() - startedAt,
      status: status ?? null,
      errorName: name || "Error",
    });
    throw err;
  }
}

async function callGeminiWithTimeout(
  factsPayload: unknown,
  fallback: PlainAnalysisResult
): Promise<PlainAnalysisResult> {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  if (!apiKey) {
    return sanitizeDeterministicResult(fallback, FALLBACK_REASON_MISSING_KEY);
  }

  const primaryModel =
    (process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim() ||
    DEFAULT_GEMINI_MODEL;
  const ai = new GoogleGenAI({ apiKey });
  const promptText = `Buat ringkasan operasional Bahasa Indonesia polos berdasarkan fakta terverifikasi berikut (jangan mengarang angka di luar data ini):\n${JSON.stringify(
    factsPayload
  )}`;

  try {
    return await requestGeminiModel(
      ai,
      primaryModel,
      promptText,
      fallback,
      PRIMARY_TIMEOUT_MS
    );
  } catch (primaryError) {
    if (
      primaryModel !== SECONDARY_FALLBACK_MODEL &&
      isModelFallbackEligibleError(primaryError)
    ) {
      try {
        return await requestGeminiModel(
          ai,
          SECONDARY_FALLBACK_MODEL,
          promptText,
          fallback,
          SECONDARY_TIMEOUT_MS
        );
      } catch (secondaryError) {
        return sanitizeDeterministicResult(
          fallback,
          classifyGeminiError(secondaryError)
        );
      }
    }

    return sanitizeDeterministicResult(
      fallback,
      classifyGeminiError(primaryError)
    );
  }
}

export async function generateOverviewAnalysis(
  payload: OverviewPayload,
  options?: { forceRefresh?: boolean }
): Promise<{ analysis: PlainAnalysisResult; cached: boolean }> {
  const cacheKey = `analysis:overview:${payload.range}:${payload.generatedAtIso}`;
  const fallback = buildDeterministicOverviewAnalysis(payload);

  if (!(process.env.GEMINI_API_KEY || "").trim()) {
    return {
      analysis: sanitizeDeterministicResult(fallback, FALLBACK_REASON_MISSING_KEY),
      cached: false,
    };
  }

  const { value, cached } = await getOrSetCache<PlainAnalysisResult>(
    cacheKey,
    ANALYSIS_CACHE_TTL_SEC,
    ["tmat-all"],
    async () => {
      const problemStations = payload.stations
        .filter((s) => s.status !== "Aktif")
        .slice(0, 12)
        .map((s) => ({
          pt: s.meta.pt,
          estate: s.meta.estate,
          blok: s.meta.block,
          status: s.status,
          perubahan24Jam: s.changeLabel,
          durasiBerhenti: s.durationText,
          waktuTerakhir: s.lastTimestampWibLabel,
          tmatCm: s.lastValueCm !== null ? formatDecimalId(s.lastValueCm) : null,
          zona: s.tmatZone,
        }));

      const driestStations = payload.stations
        .filter((s) => s.lastValueCm !== null)
        .sort((a, b) => (a.lastValueCm ?? 0) - (b.lastValueCm ?? 0))
        .slice(0, 5)
        .map((s) => ({
          pt: s.meta.pt,
          blok: s.meta.block,
          tmatCm: formatDecimalId(s.lastValueCm),
          hujan24JamMm: formatDecimalId(s.rain24hMm),
        }));

      const facts = {
        mode: "overview",
        waktuLaporanWib: payload.generatedAtWibLabel,
        totalAlat: payload.totals.total,
        aktif: payload.totals.aktif,
        terlambat: payload.totals.terlambat,
        tidakKirim: payload.totals.tidakKirim,
        ketersediaan7Hari: formatPercentId(payload.totals.avgAvailabilityPct7d),
        rataRataTmatCm:
          payload.totals.avgTmatCm !== null
            ? formatDecimalId(payload.totals.avgTmatCm)
            : null,
        blokKering: payload.totals.dryCount,
        blokIdeal: payload.totals.idealCount,
        blokSangatDangkal: payload.totals.wetCount,
        stasiunHujan24Jam: payload.totals.rainActive24hCount,
        gpsTerkunci: payload.totals.gpsLockedCount,
        gpsReferensi: payload.totals.gpsUnlockedCount,
        stasiunFlatline: payload.stations.filter((s) => s.hasFlatline7d).length,
        alatBermasalah: problemStations,
        alatTerkering: driestStations,
      };

      return callGeminiWithTimeout(facts, fallback);
    },
    options
  );

  return { analysis: value, cached };
}

export async function generateStationAnalysis(
  station: StationSummary,
  metrics: HydrologyMetrics,
  anchorTimestamp: string,
  options?: { forceRefresh?: boolean }
): Promise<{ analysis: PlainAnalysisResult; cached: boolean }> {
  const cacheKey = `analysis:station:${station.meta.imei}:${metrics.range}:${anchorTimestamp}`;
  const fallback = buildDeterministicStationAnalysis(station, metrics);

  if (!(process.env.GEMINI_API_KEY || "").trim()) {
    return {
      analysis: sanitizeDeterministicResult(fallback, FALLBACK_REASON_MISSING_KEY),
      cached: false,
    };
  }

  const { value, cached } = await getOrSetCache<PlainAnalysisResult>(
    cacheKey,
    ANALYSIS_CACHE_TTL_SEC,
    ["tmat-all", `tmat-station:${station.meta.imei}`],
    async () => {
      const facts = {
        mode: "station",
        stasiun: {
          pt: station.meta.pt,
          estate: station.meta.estate,
          blok: station.meta.block,
          wilayah: station.meta.region,
          imei: station.meta.imei,
          statusKirim: station.status,
          perubahan24Jam: station.changeLabel,
          waktuTerakhirWib: station.lastTimestampWibLabel,
          durasiTerakhir: station.durationText,
          ketersediaan7Hari: formatPercentId(station.availabilityPct7d),
          jamTerisi7Hari: `${station.receivedHours7d}/${station.expectedHours7d}`,
          gpsTerkunci: station.gps.isLocked,
          satelit: station.gps.satellites,
        },
        hidrologi: {
          rentang: metrics.range,
          tmatTerakhirCm:
            metrics.latestCm !== null ? formatDecimalId(metrics.latestCm) : null,
          tmatMinCm:
            metrics.minCm !== null ? formatDecimalId(metrics.minCm) : null,
          tmatMaxCm:
            metrics.maxCm !== null ? formatDecimalId(metrics.maxCm) : null,
          trenCmPerHari:
            metrics.trendPerDayCm !== null
              ? formatDecimalId(metrics.trendPerDayCm)
              : null,
          arahTren: metrics.trendDirection,
          zonaPp57: metrics.zone,
          totalHujanMm: formatDecimalId(metrics.totalRainMm),
          jamHujan: metrics.rainHours,
          puncakHujanMmJam: formatDecimalId(metrics.peakRainMmHour),
          responsHujan: metrics.rainResponseNote,
          kelembabanTerakhir:
            metrics.latestSoilMoisturePct !== null
              ? formatPercentId(metrics.latestSoilMoisturePct)
              : null,
          anomali: metrics.anomalies.map((a) => ({
            jenis: a.kind,
            judul: a.title,
            waktuWib: formatDatetimeId(a.timestampIso),
          })),
        },
      };

      return callGeminiWithTimeout(facts, fallback);
    },
    options
  );

  return { analysis: value, cached };
}

export async function generateCompareAnalysis(
  entries: CompareStationEntry[],
  range: TimeRange,
  anchorTimestamp: string,
  options?: { forceRefresh?: boolean }
): Promise<{ analysis: PlainAnalysisResult; cached: boolean }> {
  const keyIds = entries
    .map((e) => e.station.meta.imei)
    .sort()
    .join(",");
  const cacheKey = `analysis:compare:${keyIds}:${range}:${anchorTimestamp}`;
  const fallback = buildDeterministicCompareAnalysis(entries, range);

  if (!(process.env.GEMINI_API_KEY || "").trim()) {
    return {
      analysis: sanitizeDeterministicResult(fallback, FALLBACK_REASON_MISSING_KEY),
      cached: false,
    };
  }

  const { value, cached } = await getOrSetCache<PlainAnalysisResult>(
    cacheKey,
    ANALYSIS_CACHE_TTL_SEC,
    ["tmat-all"],
    async () => {
      const facts = {
        mode: "compare",
        rentang: range,
        stasiun: entries.map((e) => ({
          pt: e.station.meta.pt,
          estate: e.station.meta.estate,
          blok: e.station.meta.block,
          imei: e.station.meta.imei,
          statusKirim: e.station.status,
          ketersediaan7Hari: formatPercentId(e.station.availabilityPct7d),
          tmatTerakhirCm:
            e.metrics.latestCm !== null
              ? formatDecimalId(e.metrics.latestCm)
              : null,
          zonaPp57: e.metrics.zone,
          trenCmPerHari:
            e.metrics.trendPerDayCm !== null
              ? formatDecimalId(e.metrics.trendPerDayCm)
              : null,
          arahTren: e.metrics.trendDirection,
          totalHujanMm: formatDecimalId(e.metrics.totalRainMm),
          kelembabanTerakhir:
            e.metrics.latestSoilMoisturePct !== null
              ? formatPercentId(e.metrics.latestSoilMoisturePct)
              : null,
          jumlahAnomali: e.metrics.anomalyCount,
        })),
      };

      return callGeminiWithTimeout(facts, fallback);
    },
    options
  );

  return { analysis: value, cached };
}
