import type { jsPDF } from 'jspdf';
import type { SchoolSettings } from '../types';
import { resolveKopSuratLines } from './studentPhoto';
import type { LoadedImageAsset } from './ecardPdf';

export interface OfficialPdfHeaderOptions {
  doc: jsPDF;
  settings: SchoolSettings;
  accent: [number, number, number];
  pageWidth: number;
  marginX: number;
  documentTitle: string;
  subtitleLines?: string[];
  provinceLogo?: LoadedImageAsset | null;
  schoolLogo?: LoadedImageAsset | null;
  /** Compact mode for landscape sheets (e.g. F4 landscape timetable) */
  compact?: boolean;
}

function drawFittedLogoInBox(
  doc: jsPDF,
  asset: LoadedImageAsset | null | undefined,
  boxX: number,
  boxY: number,
  boxSize: number
) {
  if (!asset) return;
  const pad = 1.2;
  const inner = boxSize - pad * 2;
  const ratio = asset.width / Math.max(1, asset.height);
  let drawW = inner;
  let drawH = inner;
  if (ratio > 1) {
    drawH = inner / ratio;
  } else {
    drawW = inner * ratio;
  }
  const x = boxX + (boxSize - drawW) / 2;
  const y = boxY + (boxSize - drawH) / 2;
  try {
    doc.addImage(asset.dataUrl, asset.format, x, y, drawW, drawH);
  } catch {
    // Ignore malformed image
  }
}

/**
 * Draws the standardized official Indonesian school Kop Surat header for all downloaded PDFs:
 * - Left corner: Logo Provinsi / Kabupaten (`settings.logo_provinsi`)
 * - Center: 3-line official kop (`kop_baris_1`, `kop_baris_2`, `kop_baris_3`) + Document Title + Metadata
 * - Right corner: Logo Sekolah (`settings.logo_sekolah`)
 * Returns the next Y coordinate below the Kop Surat divider rule.
 */
export function drawOfficialPdfHeader({
  doc,
  settings,
  accent,
  pageWidth,
  marginX,
  documentTitle,
  subtitleLines = [],
  provinceLogo,
  schoolLogo,
  compact = false,
}: OfficialPdfHeaderOptions): number {
  const kop = resolveKopSuratLines(settings);
  const contentWidth = pageWidth - marginX * 2;
  const centerX = pageWidth / 2;

  const topY = compact ? 7.5 : 9;
  const logoSize = compact ? 15.5 : 18.5;
  const leftLogoX = marginX;
  const rightLogoX = pageWidth - marginX - logoSize;

  // Top accent strip across page width
  doc.setFillColor(accent[0], accent[1], accent[2]);
  doc.rect(0, 0, pageWidth, compact ? 2.4 : 2.8, 'F');

  // Subtle soft backdrop band behind the official letterhead
  const kopBandHeight = compact ? 20.5 : 23.5;
  doc.setFillColor(248, 250, 252);
  doc.rect(marginX, topY - 1.5, contentWidth, kopBandHeight, 'F');

  // Left corner: Province / Regency logo
  if (provinceLogo) {
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.roundedRect(leftLogoX + 0.8, topY + 0.5, logoSize, logoSize, 2, 2, 'FD');
    drawFittedLogoInBox(doc, provinceLogo, leftLogoX + 0.8, topY + 0.5, logoSize);
  }

  // Right corner: School logo
  if (schoolLogo) {
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.setLineWidth(0.2);
    doc.roundedRect(rightLogoX - 0.8, topY + 0.5, logoSize, logoSize, 2, 2, 'FD');
    drawFittedLogoInBox(doc, schoolLogo, rightLogoX - 0.8, topY + 0.5, logoSize);
  }

  // Center 3-line official Kop Surat
  const maxTextW = Math.max(80, contentWidth - (logoSize + 6) * 2);

  // Baris 1: PEMERINTAH PROVINSI ...
  doc.setTextColor(51, 65, 85);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(compact ? 8.5 : 9.5);
  const line1Text = doc.splitTextToSize(kop.line1, maxTextW)[0] || kop.line1;
  doc.text(line1Text, centerX, topY + (compact ? 4.8 : 5.4), { align: 'center' });

  // Baris 2: DINAS PENDIDIKAN
  doc.setTextColor(51, 65, 85);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(compact ? 9.5 : 10.5);
  const line2Text = doc.splitTextToSize(kop.line2, maxTextW)[0] || kop.line2;
  doc.text(line2Text, centerX, topY + (compact ? 9.4 : 10.6), { align: 'center' });

  // Baris 3: SMA NEGERI 1 KABUN (Prominent bold)
  doc.setTextColor(accent[0], accent[1], accent[2]);
  doc.setFont('helvetica', 'bold');
  let line3Size = compact ? 12.5 : 13.5;
  doc.setFontSize(line3Size);
  while (line3Size > 8.5 && doc.getTextWidth(kop.line3) > maxTextW) {
    line3Size -= 0.5;
    doc.setFontSize(line3Size);
  }
  doc.text(kop.line3, centerX, topY + (compact ? 14.8 : 16.6), { align: 'center' });

  // Double official Indonesian letterhead underline (thick + thin)
  const ruleY = topY + kopBandHeight - 0.6;
  doc.setDrawColor(accent[0], accent[1], accent[2]);
  doc.setLineWidth(0.75);
  doc.line(marginX, ruleY, pageWidth - marginX, ruleY);
  doc.setLineWidth(0.25);
  doc.line(marginX, ruleY + 1.0, pageWidth - marginX, ruleY + 1.0);

  // Document title & metadata block below Kop Surat
  let cursorY = ruleY + (compact ? 5.2 : 6.2);
  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(compact ? 10.5 : 11);
  doc.text(documentTitle.toUpperCase(), centerX, cursorY, { align: 'center' });

  const cleanSubtitles = subtitleLines.map((s) => s.trim()).filter(Boolean);
  if (cleanSubtitles.length > 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(compact ? 7.8 : 8.2);
    doc.setTextColor(71, 85, 105);
    for (const sub of cleanSubtitles) {
      cursorY += compact ? 3.8 : 4.2;
      doc.text(sub, centerX, cursorY, { align: 'center' });
    }
  }

  return cursorY + (compact ? 3.2 : 4.2);
}
