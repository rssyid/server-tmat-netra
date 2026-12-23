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
  align: "left" | "right";
}

interface CellSpec {
  text: string;
  color: string;
  bold?: boolean;
}

const COLUMNS: TableColumn[] = [
  { lines: ["PT"], align: "left" },
  { lines: ["Wilayah"], align: "left" },
  { lines: ["Alat"], align: "right" },
  { lines: ["Bermasalah"], align: "left" },
  { lines: ["Rata-rata", "TMAT"], align: "right" },
  { lines: ["Block Kering", "(<40cm)"], align: "right" },
  { lines: ["Rata-rata", "Hujan 7 hari"], align: "right" },
  { lines: ["Kelembaban"], align: "right" },
  { lines: ["Ketersediaan", "7 hari"], align: "right" },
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
  const padX = 16;
  const padY = 14;
  const captionHeight = 24;
  const headerHeight = 52;
  const rowHeight = 36;
  const footerHeight = 40;
  const cellPadX = 10;
  const headerPadX = 10;
  const lineHeight = 18;

  const fontFamily = "Arial, Helvetica, sans-serif";
  const captionFont = `italic 15px ${fontFamily}`;
  const headerFont = `bold 14px ${fontFamily}`;
  const bodyFont = `15px ${fontFamily}`;
  const boldBodyFont = `bold 15px ${fontFamily}`;

  const dataRows: CellSpec[][] = ptSummaries.map((row) => {
    const problemCount = row.tidakKirim + row.terlambat;
    return [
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
    ];
  });

  const footer = computePtSummaryFooter(ptSummaries);
  const footerLabel = "Total / Rata-rata";
  const footerCells: CellSpec[] = [
    { text: footerLabel, color: "#111827", bold: true },
    { text: "", color: "#111827", bold: true },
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
  ];

  const canvas = document.createElement("canvas");
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("Canvas 2D context tidak tersedia di browser.");
  }

  // Auto-fit each column width tightly to its widest header/cell text
  const colWidths = COLUMNS.map((col, colIdx) => {
    let maxTextWidth = 0;

    ctx.font = headerFont;
    for (const line of col.lines) {
      maxTextWidth = Math.max(
        maxTextWidth,
        ctx.measureText(line).width + headerPadX * 2
      );
    }

    for (const row of dataRows) {
      const cell = row[colIdx];
      ctx.font = cell.bold ? boldBodyFont : bodyFont;
      maxTextWidth = Math.max(
        maxTextWidth,
        ctx.measureText(cell.text).width + cellPadX * 2
      );
    }

    if (colIdx >= 2) {
      ctx.font = boldBodyFont;
      maxTextWidth = Math.max(
        maxTextWidth,
        ctx.measureText(footerCells[colIdx].text).width + cellPadX * 2
      );
    }

    return Math.ceil(maxTextWidth);
  });

  // Ensure merged footer label (col 0 + col 1) never clips
  ctx.font = boldBodyFont;
  const footerLabelWidth = Math.ceil(
    ctx.measureText(footerLabel).width + cellPadX * 2
  );
  const firstTwoWidth = colWidths[0] + colWidths[1];
  if (firstTwoWidth < footerLabelWidth) {
    colWidths[1] += footerLabelWidth - firstTwoWidth;
  }

  const tableWidth = colWidths.reduce((sum, w) => sum + w, 0);
  const logicalWidth = tableWidth + padX * 2;
  const tableHeight =
    headerHeight + dataRows.length * rowHeight + footerHeight;
  const logicalHeight = padY * 2 + captionHeight + tableHeight;

  canvas.width = logicalWidth * scale;
  canvas.height = logicalHeight * scale;
  ctx.scale(scale, scale);

  // Clean white sheet background
  ctx.fillStyle = "#FFFFFF";
  ctx.fillRect(0, 0, logicalWidth, logicalHeight);

  const lastUpdateText = `last update : ${formatLastUpdateDdMmYyyy(generatedAtIso)}`;
  ctx.fillStyle = "#6B7280";
  ctx.font = captionFont;
  ctx.textAlign = "left";
  ctx.textBaseline = "top";
  ctx.fillText(lastUpdateText, padX, padY);

  const tableTop = padY + captionHeight;
  const tableLeft = padX;

  // Header row (red #C00000 matching reference table)
  ctx.fillStyle = "#C00000";
  ctx.fillRect(tableLeft, tableTop, tableWidth, headerHeight);

  ctx.fillStyle = "#FFFFFF";
  ctx.font = headerFont;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";

  let x = tableLeft;
  for (let i = 0; i < COLUMNS.length; i += 1) {
    const col = COLUMNS[i];
    const width = colWidths[i];
    const centerX = x + width / 2;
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
    x += width;
  }

  // Row renderer (supports merging col 0 + col 1 for footer)
  const drawCellRow = (
    y: number,
    height: number,
    bgColor: string,
    defaultFont: string,
    values: CellSpec[],
    mergeFirstTwo = false
  ) => {
    ctx.fillStyle = bgColor;
    ctx.fillRect(tableLeft, y, tableWidth, height);

    let colX = tableLeft;
    for (let i = 0; i < COLUMNS.length; i += 1) {
      const col = COLUMNS[i];
      const width = colWidths[i];
      const skipText = mergeFirstTwo && i === 1;
      const skipDivider = i === 0 || (mergeFirstTwo && i === 1);

      if (!skipText) {
        const cell = values[i];
        ctx.fillStyle = cell.color;
        ctx.font = cell.bold ? boldBodyFont : defaultFont;
        ctx.textAlign = col.align;
        ctx.textBaseline = "middle";

        const textX =
          col.align === "right" ? colX + width - cellPadX : colX + cellPadX;
        ctx.fillText(cell.text, textX, y + height / 2);
      }

      if (!skipDivider) {
        ctx.strokeStyle = "#BFBFBF";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.moveTo(colX + 0.5, y);
        ctx.lineTo(colX + 0.5, y + height);
        ctx.stroke();
      }
      colX += width;
    }

    ctx.strokeStyle = "#BFBFBF";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(tableLeft, y + height + 0.5);
    ctx.lineTo(tableLeft + tableWidth, y + height + 0.5);
    ctx.stroke();
  };

  let y = tableTop + headerHeight;
  for (const row of dataRows) {
    drawCellRow(y, rowHeight, "#FFFFFF", bodyFont, row);
    y += rowHeight;
  }

  // Footer row (Total / Rata-rata spanning PT + Wilayah columns)
  drawCellRow(y, footerHeight, "#F3F4F6", boldBodyFont, footerCells, true);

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
