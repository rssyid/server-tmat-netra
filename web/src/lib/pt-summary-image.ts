import {
  formatDecimalId,
  formatPercentId,
  getWibParts,
} from "./format-id";
import type { PtSummary } from "./types";

export interface PtSummaryFooter {
  ptCount: number;
  totalAlat: number;
  totalTidakKirim: number;
  totalTerlambat: number;
  totalBermasalah: number;
  avgTmatCm: number | null;
  totalDryCount: number;
  avgRain7dMm: number;
  avgSoilMoisturePct: number | null;
  avgAvailabilityPct7d: number;
}

function round1(val: number): number {
  const rounded = Math.round(val * 10) / 10;
  return Object.is(rounded, -0) ? 0 : rounded;
}

export function computePtSummaryFooter(
  ptSummaries: PtSummary[]
): PtSummaryFooter {
  const ptCount = ptSummaries.length;
  if (ptCount === 0) {
    return {
      ptCount: 0,
      totalAlat: 0,
      totalTidakKirim: 0,
      totalTerlambat: 0,
      totalBermasalah: 0,
      avgTmatCm: null,
      totalDryCount: 0,
      avgRain7dMm: 0,
      avgSoilMoisturePct: null,
      avgAvailabilityPct7d: 0,
    };
  }

  let totalAlat = 0;
  let totalTidakKirim = 0;
  let totalTerlambat = 0;
  let totalDryCount = 0;
  let totalRain7dMm = 0;
  let totalAvailabilityPct7d = 0;
  const tmatVals: number[] = [];
  const soilVals: number[] = [];

  for (const row of ptSummaries) {
    totalAlat += row.total;
    totalTidakKirim += row.tidakKirim;
    totalTerlambat += row.terlambat;
    totalDryCount += row.dryCount;
    totalRain7dMm += row.totalRain7dMm;
    totalAvailabilityPct7d += row.avgAvailabilityPct7d;

    if (row.avgTmatCm !== null && Number.isFinite(row.avgTmatCm)) {
      tmatVals.push(row.avgTmatCm);
    }
    if (
      row.avgSoilMoisturePct !== null &&
      Number.isFinite(row.avgSoilMoisturePct)
    ) {
      soilVals.push(row.avgSoilMoisturePct);
    }
  }

  return {
    ptCount,
    totalAlat,
    totalTidakKirim,
    totalTerlambat,
    totalBermasalah: totalTidakKirim + totalTerlambat,
    avgTmatCm:
      tmatVals.length > 0
        ? round1(tmatVals.reduce((sum, v) => sum + v, 0) / tmatVals.length)
        : null,
    totalDryCount,
    avgRain7dMm: round1(totalRain7dMm / ptCount),
    avgSoilMoisturePct:
      soilVals.length > 0
        ? round1(soilVals.reduce((sum, v) => sum + v, 0) / soilVals.length)
        : null,
    avgAvailabilityPct7d: round1(totalAvailabilityPct7d / ptCount),
  };
}

function getSafeWibParts(generatedAtIso?: string) {
  try {
    return getWibParts(generatedAtIso ?? new Date());
  } catch {
    return getWibParts(new Date());
  }
}

export function formatLastUpdateDdMmYyyy(generatedAtIso?: string): string {
  const parts = getSafeWibParts(generatedAtIso);
  const dd = String(parts.day).padStart(2, "0");
  const mm = String(parts.month).padStart(2, "0");
  return `${dd}/${mm}/${parts.year}`;
}

interface TableColumn {
  lines: string[];
  width: number;
  align: "left" | "right";
}

const COLUMNS: TableColumn[] = [
  { lines: ["PT"], width: 130, align: "left" },
  { lines: ["Wilayah"], width: 145, align: "left" },
  { lines: ["Alat"], width: 65, align: "right" },
  { lines: ["Bermasalah"], width: 265, align: "left" },
  { lines: ["Rata-rata", "TMAT"], width: 120, align: "right" },
  { lines: ["Block Kering", "(<40cm)"], width: 125, align: "right" },
  { lines: ["Rata-rata", "Hujan 7 hari"], width: 125, align: "right" },
  { lines: ["Kelembaban"], width: 105, align: "right" },
  { lines: ["Ketersediaan", "7 hari"], width: 115, align: "right" },
];

function formatProblemText(
  problemCount: number,
  tidakKirim: number,
  terlambat: number
): string {
  return problemCount === 0
    ? "0 alat"
    : `${problemCount} alat (${tidakKirim} tidak kirim, ${terlambat} terlambat)`;
}

function getProblemColor(
  problemCount: number,
  tidakKirim: number
): string {
  if (tidakKirim > 0) return "#912018";
  if (problemCount > 0) return "#92400E";
  return "#166534";
}

export async function renderPtSummaryTableToPngBlob(
  ptSummaries: PtSummary[],
  generatedAtIso?: string
): Promise<Blob> {
  if (typeof document === "undefined") {
    throw new Error("Canvas hanya tersedia di browser.");
  }

  const scale = 3;
  const padX = 24;
  const padY = 20;
  const captionHeight = 22;
  const headerHeight = 48;
  const rowHeight = 34;
  const footerHeight = 38;
  const cellPadX = 10;

  const tableWidth = COLUMNS.reduce((sum, col) => sum + col.width, 0);
  const logicalWidth = tableWidth + padX * 2;
  const tableHeight =
    headerHeight + ptSummaries.length * rowHeight + footerHeight;
  const logicalHeight = padY * 2 + captionHeight + tableHeight;

  const canvas = document.createElement("canvas");
  canvas.width = logicalWidth * scale;
  canvas.height = logicalHeight * scale;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context tidak tersedia di browser.");
  }

  ctx.scale(scale, scale);

  // Clean white sheet background
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, logicalWidth, logicalHeight);

  const fontFamily = "Arial, Helvetica, sans-serif";
  const lastUpdateText = `last update : ${formatLastUpdateDdMmYyyy(generatedAtIso)}`;
  ctx.fillStyle = "#6B7280";
  ctx.font = `italic 13px ${fontFamily}`;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText(lastUpdateText, padX, padY);

  const tableTop = padY + captionHeight;
  const tableLeft = padX;

  // Header row (red #C00000 matching reference table)
  ctx.fillStyle = "#C00000";
  ctx.fillRect(tableLeft, tableTop, tableWidth, headerHeight);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = `bold 12px ${fontFamily}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  let x = tableLeft;
  const lineHeight = 15;
  for (let i = 0; i < COLUMNS.length; i += 1) {
    const col = COLUMNS[i];
    const centerX = x + col.width / 2;
    const totalTextHeight = (col.lines.length - 1) * lineHeight;
    const startY = tableTop + headerHeight / 2 - totalTextHeight / 2;

    for (let l = 0; l < col.lines.length; l += 1) {
      ctx.fillText(col.lines[l], centerX, startY + l * lineHeight);
    }

    if (i > 0) {
      ctx.strokeStyle = "#E5E7EB";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x + 0.5, tableTop);
      ctx.lineTo(x + 0.5, tableTop + headerHeight);
      ctx.stroke();
    }
    x += col.width;
  }

  // Data rows
  const drawCellRow = (
    y: number,
    height: number,
    bgColor: string,
    font: string,
    values: Array<{ text: string; color: string; bold?: boolean }>
  ) => {
    ctx.fillStyle = bgColor;
    ctx.fillRect(tableLeft, y, tableWidth, height);

    let colX = tableLeft;
    for (let i = 0; i < COLUMNS.length; i += 1) {
      const col = COLUMNS[i];
      const cell = values[i];

      ctx.fillStyle = cell.color;
      ctx.font = cell.bold ? `bold 12px ${fontFamily}` : font;
      ctx.textAlign = col.align;
      ctx.textBaseline = "middle";

      const textX =
        col.align === "right" ? colX + col.width - cellPadX : colX + cellPadX;
      ctx.fillText(cell.text, textX, y + height / 2);

      // Vertical inner gridline
      if (i > 0) {
        ctx.strokeStyle = "#BFBFBF";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(colX + 0.5, y);
        ctx.lineTo(colX + 0.5, y + height);
        ctx.stroke();
      }
      colX += col.width;
    }

    // Bottom horizontal gridline
    ctx.strokeStyle = "#BFBFBF";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(tableLeft, y + height + 0.5);
    ctx.lineTo(tableLeft + tableWidth, y + height + 0.5);
    ctx.stroke();
  };

  let y = tableTop + headerHeight;
  for (const row of ptSummaries) {
    const problemCount = row.tidakKirim + row.terlambat;
    drawCellRow(y, rowHeight, "#FFFFFF", `12px ${fontFamily}`, [
      { text: row.pt, color: "#111827", bold: true },
      { text: row.region, color: "#374151" },
      { text: String(row.total), color: "#111827" },
      {
        text: formatProblemText(problemCount, row.tidakKirim, row.terlambat),
        color: getProblemColor(problemCount, row.tidakKirim),
      },
      {
        text:
          row.avgTmatCm !== null
            ? `${formatDecimalId(row.avgTmatCm, 1)} cm`
            : "Kosong",
        color: "#111827",
      },
      {
        text: String(row.dryCount),
        color: row.dryCount > 0 ? "#912018" : "#111827",
        bold: row.dryCount > 0,
      },
      {
        text: `${formatDecimalId(row.totalRain7dMm, 1)} mm`,
        color: "#165B8C",
      },
      {
        text:
          row.avgSoilMoisturePct !== null
            ? formatPercentId(row.avgSoilMoisturePct)
            : "Kosong",
        color: "#166534",
      },
      {
        text: formatPercentId(row.avgAvailabilityPct7d),
        color: "#111827",
        bold: true,
      },
    ]);
    y += rowHeight;
  }

  // Footer row (Total / Rata-rata)
  const footer = computePtSummaryFooter(ptSummaries);
  drawCellRow(y, footerHeight, "#F3F4F6", `bold 12px ${fontFamily}`, [
    { text: "Total / Rata-rata", color: "#111827", bold: true },
    { text: `${footer.ptCount} PT`, color: "#111827", bold: true },
    { text: String(footer.totalAlat), color: "#111827", bold: true },
    {
      text: formatProblemText(
        footer.totalBermasalah,
        footer.totalTidakKirim,
        footer.totalTerlambat
      ),
      color: getProblemColor(footer.totalBermasalah, footer.totalTidakKirim),
      bold: true,
    },
    {
      text:
        footer.avgTmatCm !== null
          ? `${formatDecimalId(footer.avgTmatCm, 1)} cm`
          : "Kosong",
      color: "#111827",
      bold: true,
    },
    {
      text: String(footer.totalDryCount),
      color: footer.totalDryCount > 0 ? "#912018" : "#111827",
      bold: true,
    },
    {
      text: `${formatDecimalId(footer.avgRain7dMm, 1)} mm`,
      color: "#165B8C",
      bold: true,
    },
    {
      text:
        footer.avgSoilMoisturePct !== null
          ? formatPercentId(footer.avgSoilMoisturePct)
          : "Kosong",
      color: "#166534",
      bold: true,
    },
    {
      text: formatPercentId(footer.avgAvailabilityPct7d),
      color: "#111827",
      bold: true,
    },
  ]);

  // Strong top rule above footer & outer border
  ctx.strokeStyle = "#808080";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.moveTo(tableLeft, y);
  ctx.lineTo(tableLeft + tableWidth, y);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(tableLeft, tableTop + headerHeight);
  ctx.lineTo(tableLeft + tableWidth, tableTop + headerHeight);
  ctx.stroke();

  ctx.strokeStyle = "#808080";
  ctx.lineWidth = 1;
  ctx.strokeRect(
    tableLeft + 0.5,
    tableTop + 0.5,
    tableWidth - 1,
    tableHeight - 1
  );

  const blob = await new Promise<Blob | null>((resolve) =>
    canvas.toBlob((result) => resolve(result), "image/png")
  );
  if (!blob) {
    throw new Error("Gagal membuat gambar PNG dari tabel.");
  }
  return blob;
}

export async function downloadPtSummaryPng(
  ptSummaries: PtSummary[],
  generatedAtIso?: string
): Promise<void> {
  const blob = await renderPtSummaryTableToPngBlob(ptSummaries, generatedAtIso);
  const dateIso = getSafeWibParts(generatedAtIso).dateIso;
  const url = URL.createObjectURL(blob);
  try {
    const link = document.createElement("a");
    link.href = url;
    link.download = `rekap-pt-tmat-${dateIso}.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function copyPtSummaryImageToClipboard(
  ptSummaries: PtSummary[],
  generatedAtIso?: string
): Promise<{ ok: boolean; fallbackDownloaded?: boolean; error?: string }> {
  const canCopyImage =
    typeof navigator !== "undefined" &&
    Boolean(navigator.clipboard) &&
    typeof navigator.clipboard.write === "function" &&
    typeof ClipboardItem !== "undefined";

  if (!canCopyImage) {
    try {
      await downloadPtSummaryPng(ptSummaries, generatedAtIso);
      return {
        ok: false,
        fallbackDownloaded: true,
        error: "Clipboard gambar tidak tersedia, file PNG HD diunduh.",
      };
    } catch {
      return {
        ok: false,
        error: "Clipboard gambar tidak tersedia dan gagal mengunduh PNG.",
      };
    }
  }

  try {
    // Pass Promise<Blob> directly to preserve transient user activation
    const item = new ClipboardItem({
      "image/png": renderPtSummaryTableToPngBlob(ptSummaries, generatedAtIso),
    });
    await navigator.clipboard.write([item]);
    return { ok: true };
  } catch {
    try {
      await downloadPtSummaryPng(ptSummaries, generatedAtIso);
      return {
        ok: false,
        fallbackDownloaded: true,
        error: "Clipboard gambar tidak tersedia, file PNG HD diunduh.",
      };
    } catch {
      return {
        ok: false,
        error: "Gagal menyalin maupun mengunduh gambar HD.",
      };
    }
  }
}
