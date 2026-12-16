import "server-only";

import { GoogleGenAI, ThinkingLevel, Type, type ThinkingConfig } from "@google/genai";
import {
  buildDeterministicAnomaliesAnalysis,
  buildDeterministicCompareAnalysis,
  buildDeterministicOverviewAnalysis,
  buildDeterministicStationAnalysis,
  flattenFleetAnomalies,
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

const DEFAULT_GEMINI_MODEL = "gemini-flash-lite-latest";
const FALLBACK_MODELS = [
  "gemini-flash-lite-latest",
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3.8-flash",
  "gemini-3.6-flash",
  "gemini-3-flash-preview",
] as const;
const PER_MODEL_TIMEOUT_MS = 10_000;
const TOTAL_GEMINI_BUDGET_MS = 34_000;
const OVERLOAD_RETRY_DELAY_MS = 600;
const MAX_OUTPUT_TOKENS = 4096;
const ANALYSIS_CACHE_TTL_SEC = 900; // 15 minutes
const ANOMALIES_ANALYSIS_CACHE_TTL_SEC = 6 * 3600; // 6 hours

const FALLBACK_REASON_MISSING_KEY = "API key Gemini belum diatur di server";
const FALLBACK_REASON_TIMEOUT = "Waktu tunggu respons AI habis";
const FALLBACK_REASON_QUOTA_OR_AUTH = "Batas kuota atau izin API Gemini tercapai";
const FALLBACK_REASON_MODEL_NOT_FOUND =
  "Model AI Gemini tidak ditemukan atau belum tersedia";
const FALLBACK_REASON_OVERLOADED = "Server AI Gemini sedang sibuk";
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
   - Angka negatif dan positif WAJIB memakai tanda "-" atau "+" menempel langsung di depan digit tanpa spasi: "-45,1 cm", "-28,3 cm", "+12,4 cm". DILARANG mengeja tanda angka menjadi kata seperti "minus 45,1 cm", "negatif 28,3 cm", "plus 12,4 cm", atau "positif 12,4 cm".
   - Persen menempel langsung ke angka: "66,8%" (tanpa spasi sebelum %).
   - WAJIB memakai digit numerik (0, 1, 2, 3, 7, 24, 57) untuk semua angka, jumlah, durasi, pengukuran, indeks, persentase, dan ambang batas. Jangan pernah mengeja angka menjadi kata. Contoh benar: "2 alat", "1 stasiun", "7 hari", "24 jam", "57 stasiun", "-38,0 cm", "PP 57/2016". Contoh salah yang DILARANG: "dua alat", "satu stasiun", "tujuh hari", "dua puluh empat jam", "lima puluh tujuh stasiun".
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

const UNIT_CARDINAL_MAP: Record<string, number> = {
  nol: 0,
  satu: 1,
  dua: 2,
  tiga: 3,
  empat: 4,
  lima: 5,
  enam: 6,
  tujuh: 7,
  delapan: 8,
  sembilan: 9,
};

function parseIndonesianCardinalWords(rawPhrase: string): number | null {
  const tokens = rawPhrase.toLowerCase().trim().split(/\s+/);
  if (tokens.length === 0) return null;

  let total = 0;
  let i = 0;

  if (tokens[i] === "seratus") {
    total += 100;
    i += 1;
  } else if (
    i + 1 < tokens.length &&
    tokens[i] in UNIT_CARDINAL_MAP &&
    tokens[i + 1] === "ratus"
  ) {
    const hundreds = UNIT_CARDINAL_MAP[tokens[i]];
    if (hundreds === 0) return null;
    total += hundreds * 100;
    i += 2;
  }

  if (i >= tokens.length) {
    return total;
  }

  if (tokens[i] === "sepuluh" && i === tokens.length - 1) {
    return total + 10;
  }
  if (tokens[i] === "sebelas" && i === tokens.length - 1) {
    return total + 11;
  }
  if (
    i + 1 < tokens.length &&
    tokens[i] in UNIT_CARDINAL_MAP &&
    tokens[i + 1] === "belas" &&
    i + 2 === tokens.length
  ) {
    const ones = UNIT_CARDINAL_MAP[tokens[i]];
    if (ones < 2) return null;
    return total + 10 + ones;
  }

  if (
    i + 1 < tokens.length &&
    tokens[i] in UNIT_CARDINAL_MAP &&
    tokens[i + 1] === "puluh"
  ) {
    const tens = UNIT_CARDINAL_MAP[tokens[i]];
    if (tens < 2) return null;
    total += tens * 10;
    i += 2;
  }

  if (i >= tokens.length) {
    return total;
  }

  if (i === tokens.length - 1 && tokens[i] in UNIT_CARDINAL_MAP) {
    const ones = UNIT_CARDINAL_MAP[tokens[i]];
    if (total > 0 && ones === 0) return null;
    return total + ones;
  }

  return null;
}

const INDONESIAN_NUMBER_UNIT_PATTERN = new RegExp(
  "\\b(salah\\s+)?" +
    "(" +
    "(?:seratus|(?:satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan)\\s+ratus)" +
    "(?:\\s+(?:sepuluh|sebelas|(?:dua|tiga|empat|lima|enam|tujuh|delapan|sembilan)\\s+belas|(?:dua|tiga|empat|lima|enam|tujuh|delapan|sembilan)\\s+puluh(?:\\s+(?:satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan))?|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan))?" +
    "|sepuluh|sebelas" +
    "|(?:dua|tiga|empat|lima|enam|tujuh|delapan|sembilan)\\s+belas" +
    "|(?:dua|tiga|empat|lima|enam|tujuh|delapan|sembilan)\\s+puluh(?:\\s+(?:satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan))?" +
    "|nol|satu|dua|tiga|empat|lima|enam|tujuh|delapan|sembilan" +
    ")" +
    "(?![-\\w])\\s+" +
    "(alat|stasiun|blok|perangkat|pt|estate|satelit|jam|hari|menit|detik|cm|mm|persen|anomali|kali|titik|wilayah|lokasi|sensor)\\b",
  "gi"
);

/**
 * Converts spelled-out Indonesian cardinal numbers before operational units
 * into Arabic digits while keeping idioms like "salah satu" untouched.
 */
export function normalizeIndonesianCountWords(text: string): string {
  return text.replace(
    INDONESIAN_NUMBER_UNIT_PATTERN,
    (fullMatch, salahPrefix: string | undefined, numPhrase: string, unit: string) => {
      if (salahPrefix) {
        return fullMatch;
      }
      const value = parseIndonesianCardinalWords(numPhrase);
      if (value === null) {
        return fullMatch;
      }
      return `${value} ${unit}`;
    }
  );
}

/**
 * Normalizes spelled-out or Unicode signed numbers into ASCII '-' / '+'
 * attached directly to the numeric digits (e.g. "minus 45,1 cm" -> "-45,1 cm").
 */
export function normalizeSignedNumbers(text: string): string {
  return text
    .replace(/\u2212\s*(\d)/g, "-$1")
    .replace(/\b(?:minus|negatif)\s+(?:[-\u2212]\s*)?(\d+(?:[.,]\d+)?)/gi, "-$1")
    .replace(/\bplus\s+(?:\+\s*)?(\d+(?:[.,]\d+)?)/gi, "+$1")
    .replace(
      /\bpositif\s+(?:\+\s*)?(\d+(?:[.,]\d+)?)(?=\s*(?:(?:cm|mm|persen)\b|%))/gi,
      "+$1"
    );
}

/**
 * Sanitizes text to strictly comply with Bahasa Indonesia polos rules:
 * strips em dashes, en dashes, double hyphens, normalizes '%' spacing,
 * enforces numeric digits and ASCII sign prefixes, removes '&' and
 * Latin abbreviations, and cleans excess whitespace.
 */
export function sanitizePlainIndonesian(text: string): string {
  if (!text) return "";
  let cleaned = normalizeSignedNumbers(normalizeIndonesianCountWords(text))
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

function sanitizePlainAnalysis(res: PlainAnalysisResult): PlainAnalysisResult {
  const cleanReason = res.fallbackReason
    ? sanitizePlainIndonesian(res.fallbackReason)
    : undefined;

  return {
    ...res,
    ringkasanUtama: sanitizePlainIndonesian(res.ringkasanUtama),
    analisisHidrologi: sanitizePlainIndonesian(res.analisisHidrologi),
    catatanPerangkat: sanitizePlainIndonesian(res.catatanPerangkat),
    langkahLapangan: res.langkahLapangan.map(sanitizePlainIndonesian),
    ...(cleanReason ? { fallbackReason: cleanReason } : {}),
  };
}

interface InvalidOutputMetadata {
  finishReason: string | null;
  rawLength: number;
  thoughtsTokenCount: number | null;
  candidatesTokenCount: number | null;
  detail: string;
}

class GeminiInvalidOutputError extends Error {
  readonly finishReason: string | null;
  readonly rawLength: number;
  readonly thoughtsTokenCount: number | null;
  readonly candidatesTokenCount: number | null;
  readonly detail: string;

  constructor(detail: string, meta: Omit<InvalidOutputMetadata, "detail">) {
    super(detail);
    this.name = "GeminiInvalidOutputError";
    this.finishReason = meta.finishReason;
    this.rawLength = meta.rawLength;
    this.thoughtsTokenCount = meta.thoughtsTokenCount;
    this.candidatesTokenCount = meta.candidatesTokenCount;
    this.detail = detail;
  }
}

interface CandidatePartLike {
  text?: unknown;
  thought?: unknown;
}

interface GeminiResponseLike {
  text?: unknown;
  candidates?: Array<{
    finishReason?: unknown;
    content?: {
      parts?: CandidatePartLike[];
    };
  }>;
  usageMetadata?: {
    thoughtsTokenCount?: unknown;
    candidatesTokenCount?: unknown;
  };
}

function extractRawTextFromResponse(response: GeminiResponseLike): string {
  if (typeof response.text === "string" && response.text.trim().length > 0) {
    return response.text.trim();
  }

  const parts = response.candidates?.[0]?.content?.parts;
  if (!Array.isArray(parts) || parts.length === 0) {
    return "";
  }

  const collected = parts
    .filter(
      (part): part is CandidatePartLike & { text: string } =>
        Boolean(part) &&
        part.thought !== true &&
        typeof part.text === "string" &&
        part.text.trim().length > 0
    )
    .map((part) => part.text);

  return collected.join("").trim();
}

/**
 * Parses a JSON object from raw Gemini output, tolerating optional markdown code
 * fences or surrounding prose around the outermost JSON object.
 */
export function extractJsonPayload(
  rawText: string
): Record<string, unknown> | null {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return null;
  }

  const candidates: string[] = [trimmed];

  const fenceMatch = trimmed.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch && fenceMatch[1]) {
    candidates.push(fenceMatch[1].trim());
  }

  const firstBrace = trimmed.indexOf("{");
  const lastBrace = trimmed.lastIndexOf("}");
  if (firstBrace >= 0 && lastBrace > firstBrace) {
    candidates.push(trimmed.slice(firstBrace, lastBrace + 1).trim());
  }

  for (const candidate of candidates) {
    if (!candidate) continue;
    try {
      const parsed: unknown = JSON.parse(candidate);
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        return parsed as Record<string, unknown>;
      }
    } catch {
      // Try next candidate
    }
  }

  return null;
}

function buildModelFallbackChain(primaryModel: string): string[] {
  const seen = new Set<string>();
  const chain: string[] = [];
  for (const raw of [primaryModel, ...FALLBACK_MODELS]) {
    const clean = raw.trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      chain.push(clean);
    }
  }
  return chain;
}

function getThinkingConfigCandidates(
  model: string
): Array<ThinkingConfig | undefined> {
  const primary = buildThinkingConfig(model);
  if (!primary) {
    return [undefined];
  }
  if (primary.thinkingLevel !== undefined) {
    const budgetFallback: ThinkingConfig =
      primary.thinkingLevel === ThinkingLevel.MINIMAL
        ? { thinkingBudget: 0 }
        : { thinkingBudget: 128 };
    return [primary, budgetFallback, undefined];
  }
  return [primary, undefined];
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
  if (
    error instanceof GeminiInvalidOutputError ||
    error instanceof SyntaxError
  ) {
    return true;
  }

  const { status, message, name } = extractErrorDetails(error);
  if (status === 401) {
    return false;
  }

  if (
    status === 429 ||
    status === 403 ||
    status === 404 ||
    status === 408 ||
    status === 500 ||
    status === 502 ||
    status === 503 ||
    status === 504
  ) {
    return true;
  }

  if (
    name === "AbortError" ||
    /\b(timeout|timed out|abort|aborted)\b/i.test(message)
  ) {
    return true;
  }

  return /\b(429|403|404|408|500|502|503|504)\b|quota|rate[\s_-]?limit|resource[\s_-]?exhausted|permission(?:[\s_-]?denied)?|forbidden|not[\s_-]?found|unavailable|overloaded|high[\s_-]?demand|internal|bad[\s_-]?gateway|gateway[\s_-]?timeout|econnreset|fetch failed/i.test(
    message
  );
}

function classifyGeminiError(error: unknown): string {
  if (
    error instanceof GeminiInvalidOutputError ||
    error instanceof SyntaxError
  ) {
    return FALLBACK_REASON_INVALID_JSON;
  }

  const { status, message, name } = extractErrorDetails(error);
  if (status === 429 || status === 401 || status === 403) {
    return FALLBACK_REASON_QUOTA_OR_AUTH;
  }
  if (status === 404) {
    return FALLBACK_REASON_MODEL_NOT_FOUND;
  }
  if (status === 500 || status === 502 || status === 503 || status === 504) {
    return FALLBACK_REASON_OVERLOADED;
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

  if (
    /\b(500|502|503|504)\b|unavailable|overloaded|high[\s_-]?demand|service[\s_-]?unavailable/i.test(
      message
    )
  ) {
    return FALLBACK_REASON_OVERLOADED;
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
          maxOutputTokens: MAX_OUTPUT_TOKENS,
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

    const responseLike = response as unknown as GeminiResponseLike;
    const rawFinishReason = responseLike.candidates?.[0]?.finishReason;
    const finishReason =
      typeof rawFinishReason === "string" ? rawFinishReason : null;
    const rawThoughts = responseLike.usageMetadata?.thoughtsTokenCount;
    const thoughtsTokenCount =
      typeof rawThoughts === "number" ? rawThoughts : null;
    const rawCandidatesTokens = responseLike.usageMetadata?.candidatesTokenCount;
    const candidatesTokenCount =
      typeof rawCandidatesTokens === "number" ? rawCandidatesTokens : null;

    const rawText = extractRawTextFromResponse(responseLike);
    const meta = {
      finishReason,
      rawLength: rawText.length,
      thoughtsTokenCount,
      candidatesTokenCount,
    };

    if (!rawText) {
      throw new GeminiInvalidOutputError("Empty text in Gemini response", meta);
    }

    const parsed = extractJsonPayload(rawText) as {
      ringkasanUtama?: unknown;
      analisisHidrologi?: unknown;
      catatanPerangkat?: unknown;
      langkahLapangan?: unknown;
    } | null;

    if (!parsed) {
      throw new GeminiInvalidOutputError(
        "Failed to parse JSON in Gemini response",
        meta
      );
    }

    if (
      typeof parsed.ringkasanUtama !== "string" ||
      !parsed.ringkasanUtama.trim() ||
      typeof parsed.analisisHidrologi !== "string" ||
      !parsed.analisisHidrologi.trim()
    ) {
      throw new GeminiInvalidOutputError(
        "Missing required fields in Gemini JSON",
        meta
      );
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
  const candidates = getThinkingConfigCandidates(model);
  let lastError: unknown;

  for (let i = 0; i < candidates.length; i += 1) {
    const remainingMs = timeoutMs - (Date.now() - startedAt);
    if (i > 0 && remainingMs <= 1000) {
      break;
    }

    try {
      return await invokeGenerateContent(
        ai,
        model,
        promptText,
        fallback,
        i === 0 ? timeoutMs : remainingMs,
        candidates[i]
      );
    } catch (err) {
      lastError = err;
      const hasNextCandidate = i + 1 < candidates.length;
      if (hasNextCandidate && isThinkingConfigError(err)) {
        continue;
      }
      break;
    }
  }

  const { status, name } = extractErrorDetails(lastError);
  const invalidMeta =
    lastError instanceof GeminiInvalidOutputError
      ? {
          finishReason: lastError.finishReason,
          rawLength: lastError.rawLength,
          thoughtsTokenCount: lastError.thoughtsTokenCount,
          candidatesTokenCount: lastError.candidatesTokenCount,
          detail: lastError.detail,
        }
      : {};

  console.warn("[gemini-analyst]", {
    model,
    elapsedMs: Date.now() - startedAt,
    status: status ?? null,
    errorName: name || "Error",
    ...invalidMeta,
  });

  throw lastError;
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
  const promptText = `Buat ringkasan operasional Bahasa Indonesia polos berdasarkan fakta terverifikasi berikut (jangan mengarang angka di luar data ini; tulis semua angka, jumlah alat, durasi, dan nilai sensor tetap memakai digit numerik, bukan kata seperti satu, dua, atau tiga; untuk angka negatif atau positif wajib pakai tanda - atau + menempel di depan digit seperti -45,1 cm, bukan kata minus atau negatif):\n${JSON.stringify(
    factsPayload
  )}`;

  const models = buildModelFallbackChain(primaryModel);
  const startedAt = Date.now();
  let lastError: unknown;
  let sawOverloaded = false;

  for (let i = 0; i < models.length; i += 1) {
    const remainingBudget = TOTAL_GEMINI_BUDGET_MS - (Date.now() - startedAt);
    if (i > 0 && remainingBudget < 2_000) {
      break;
    }

    const attemptTimeoutMs = Math.min(PER_MODEL_TIMEOUT_MS, remainingBudget);
    try {
      return await requestGeminiModel(
        ai,
        models[i],
        promptText,
        fallback,
        attemptTimeoutMs
      );
    } catch (err) {
      lastError = err;
      if (classifyGeminiError(err) === FALLBACK_REASON_OVERLOADED) {
        sawOverloaded = true;
      }
      if (i + 1 < models.length && isModelFallbackEligibleError(err)) {
        continue;
      }
      break;
    }
  }

  const remainingBeforeRetry =
    TOTAL_GEMINI_BUDGET_MS - (Date.now() - startedAt);
  if (sawOverloaded && remainingBeforeRetry >= 4_000 && models.length > 0) {
    await new Promise((resolve) =>
      setTimeout(resolve, OVERLOAD_RETRY_DELAY_MS)
    );
    const retryBudget = TOTAL_GEMINI_BUDGET_MS - (Date.now() - startedAt);
    if (retryBudget >= 2_000) {
      try {
        return await requestGeminiModel(
          ai,
          models[0],
          promptText,
          fallback,
          Math.min(PER_MODEL_TIMEOUT_MS, retryBudget)
        );
      } catch (retryErr) {
        lastError = retryErr;
      }
    }
  }

  return sanitizeDeterministicResult(
    fallback,
    classifyGeminiError(lastError)
  );
}

export async function generateOverviewAnalysis(
  payload: OverviewPayload,
  options?: { forceRefresh?: boolean }
): Promise<{ analysis: PlainAnalysisResult; cached: boolean }> {
  const cacheKey = `analysis:overview:v2:${payload.range}:${payload.generatedAtIso}`;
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
        totalAnomali7Hari: payload.totals.totalAnomalies7d,
        stasiunTerdampakAnomali: payload.totals.affectedStations7d,
        tmatNaikTanpaHujan: payload.totals.riseNoRainCount7d,
        tmatTurunSaatHujan: payload.totals.dropDuringRainCount7d,
        alatBermasalah: problemStations,
        alatTerkering: driestStations,
      };

      return callGeminiWithTimeout(facts, fallback);
    },
    {
      ...options,
      shouldCache: (result) => result.source === "gemini",
    }
  );

  return { analysis: sanitizePlainAnalysis(value), cached };
}

export async function generateStationAnalysis(
  station: StationSummary,
  metrics: HydrologyMetrics,
  anchorTimestamp: string,
  options?: { forceRefresh?: boolean }
): Promise<{ analysis: PlainAnalysisResult; cached: boolean }> {
  const cacheKey = `analysis:station:v2:${station.meta.imei}:${metrics.range}:${anchorTimestamp}`;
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
    {
      ...options,
      shouldCache: (result) => result.source === "gemini",
    }
  );

  return { analysis: sanitizePlainAnalysis(value), cached };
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
  const cacheKey = `analysis:compare:v2:${keyIds}:${range}:${anchorTimestamp}`;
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
    {
      ...options,
      shouldCache: (result) => result.source === "gemini",
    }
  );

  return { analysis: sanitizePlainAnalysis(value), cached };
}

export async function generateAnomaliesAnalysis(
  payload: OverviewPayload,
  options?: { forceRefresh?: boolean }
): Promise<{ analysis: PlainAnalysisResult; cached: boolean }> {
  const cacheKey = `anomalies:overview:v2:${payload.generatedAtIso}`;
  const fallback = buildDeterministicAnomaliesAnalysis(payload);

  if (!(process.env.GEMINI_API_KEY || "").trim()) {
    return {
      analysis: sanitizeDeterministicResult(fallback, FALLBACK_REASON_MISSING_KEY),
      cached: false,
    };
  }

  const { value, cached } = await getOrSetCache<PlainAnalysisResult>(
    cacheKey,
    ANOMALIES_ANALYSIS_CACHE_TTL_SEC,
    ["tmat-all"],
    async () => {
      const allRows = flattenFleetAnomalies(payload.stations);
      const countByKind: Record<string, number> = {};
      for (const row of allRows) {
        countByKind[row.anomaly.kind] =
          (countByKind[row.anomaly.kind] ?? 0) + 1;
      }

      const riseSamples = allRows
        .filter((r) => r.anomaly.kind === "rise_no_rain")
        .sort((a, b) => (b.anomaly.deltaCm ?? 0) - (a.anomaly.deltaCm ?? 0))
        .slice(0, 5)
        .map((r) => ({
          pt: r.station.meta.pt,
          estate: r.station.meta.estate,
          blok: r.station.meta.block,
          waktuWib: formatDatetimeId(r.anomaly.timestampIso),
          level: r.anomaly.severity,
          tmatAwalCm:
            r.anomaly.startValueCm !== null &&
            r.anomaly.startValueCm !== undefined
              ? formatDecimalId(r.anomaly.startValueCm)
              : null,
          tmatKejadianCm:
            r.anomaly.valueCm !== null && r.anomaly.valueCm !== undefined
              ? formatDecimalId(r.anomaly.valueCm)
              : null,
          perubahanCm:
            r.anomaly.deltaCm !== null && r.anomaly.deltaCm !== undefined
              ? formatDecimalId(r.anomaly.deltaCm)
              : null,
          hujanMm:
            r.anomaly.rainMm !== null && r.anomaly.rainMm !== undefined
              ? formatDecimalId(r.anomaly.rainMm)
              : null,
        }));

      const dropSamples = allRows
        .filter((r) => r.anomaly.kind === "drop_during_rain")
        .sort((a, b) => (a.anomaly.deltaCm ?? 0) - (b.anomaly.deltaCm ?? 0))
        .slice(0, 5)
        .map((r) => ({
          pt: r.station.meta.pt,
          estate: r.station.meta.estate,
          blok: r.station.meta.block,
          waktuWib: formatDatetimeId(r.anomaly.timestampIso),
          level: r.anomaly.severity,
          tmatAwalCm:
            r.anomaly.startValueCm !== null &&
            r.anomaly.startValueCm !== undefined
              ? formatDecimalId(r.anomaly.startValueCm)
              : null,
          tmatKejadianCm:
            r.anomaly.valueCm !== null && r.anomaly.valueCm !== undefined
              ? formatDecimalId(r.anomaly.valueCm)
              : null,
          perubahanCm:
            r.anomaly.deltaCm !== null && r.anomaly.deltaCm !== undefined
              ? formatDecimalId(r.anomaly.deltaCm)
              : null,
          hujanMm:
            r.anomaly.rainMm !== null && r.anomaly.rainMm !== undefined
              ? formatDecimalId(r.anomaly.rainMm)
              : null,
        }));

      const otherPrioritySamples = allRows
        .filter(
          (r) =>
            r.anomaly.kind !== "rise_no_rain" &&
            r.anomaly.kind !== "drop_during_rain" &&
            r.anomaly.severity !== "info"
        )
        .slice(0, 8)
        .map((r) => ({
          pt: r.station.meta.pt,
          blok: r.station.meta.block,
          kategori: r.anomaly.kind,
          level: r.anomaly.severity,
          waktuWib: formatDatetimeId(r.anomaly.timestampIso),
          judul: r.anomaly.title,
        }));

      const facts = {
        mode: "anomalies",
        fokusAnalisis:
          "Soroti pola anomali 7 hari di seluruh armada, terutama kejadian TMAT naik tanpa hujan (rise_no_rain) dan TMAT turun saat hujan (drop_during_rain), kategori dominan lain, serta langkah tindak lanjut operasional konkret.",
        waktuLaporanWib: payload.generatedAtWibLabel,
        totalStasiun: payload.totals.total,
        totalAnomali7Hari: payload.totals.totalAnomalies7d,
        stasiunTerdampak: payload.totals.affectedStations7d,
        tmatNaikTanpaHujan: payload.totals.riseNoRainCount7d,
        tmatTurunSaatHujan: payload.totals.dropDuringRainCount7d,
        jumlahPerKategori: countByKind,
        contohNaikTanpaHujan: riseSamples,
        contohTurunSaatHujan: dropSamples,
        anomaliLainPrioritas: otherPrioritySamples,
      };

      return callGeminiWithTimeout(facts, fallback);
    },
    {
      ...options,
      shouldCache: (result) => result.source === "gemini",
    }
  );

  return { analysis: sanitizePlainAnalysis(value), cached };
}
