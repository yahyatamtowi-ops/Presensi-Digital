import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import type { AppThemeId, SchoolSettings, Student } from '../types';
import { DEFAULT_SCHOOL_LOGO } from './seedData';
import {
  renderBatikBackgroundDataUrl,
  resolveKopSuratLines,
} from './studentPhoto';

/**
 * Physical ISO/ID-1 KTP E-Card layout geometry in millimeters (85.6 mm x 54.0 mm).
 * - Dual-logo 3-line official Kop Surat header (Logo Provinsi left, 3 lines center, Logo Sekolah right)
 * - Subtle Kawung/Parang batik accent watermark across the card body
 * - Left zone: Student identity + Principal authorization (TTD/Cap/Nama/NIP)
 * - Center zone: Slightly smaller, crisp scannable QR code shifted toward the center
 * - Right zone: Exact 2 x 3 cm (20 mm x 30 mm) Student Photo to the right of the QR code
 */
export const ECARD_LAYOUT_MM = {
  cardW: 85.6,
  cardH: 54.0,
  headerH: 12.6,
  subStripH: 3.9,
  bodyTop: 16.5,
  logoSize: 8.6,
  logoMarginX: 4.2,
  leftColX: 3.0,
  leftColW: 37.0,
  qrBoxX: 41.6,
  qrBoxW: 19.4,
  qrSize: 17.4,
  photoX: 63.0,
  photoY: 19.4,
  photoW: 20.0, // Exact 2 cm
  photoH: 30.0, // Exact 3 cm
  rightMargin: 2.6,
} as const;

export function getThemeAccentRgb(tema?: AppThemeId): [number, number, number] {
  switch (tema) {
    case 'emerald':
    case 'dark-emerald':
      return [5, 150, 105];
    case 'sky':
      return [2, 132, 199];
    case 'teal':
      return [13, 148, 136];
    case 'violet':
    case 'dark-violet':
      return [124, 58, 237];
    case 'rose':
    case 'dark-rose':
      return [225, 29, 72];
    case 'amber':
    case 'dark-amber':
      return [217, 119, 6];
    case 'slate':
    case 'dark':
      return [51, 65, 85];
    case 'dark-indigo':
    case 'indigo':
    default:
      return [79, 70, 229];
  }
}

export function getThemeAccentHex(tema?: AppThemeId): string {
  const [r, g, b] = getThemeAccentRgb(tema);
  return `#${[r, g, b].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

export interface LoadedImageAsset {
  dataUrl: string;
  format: 'PNG' | 'JPEG';
  width: number;
  height: number;
}

export async function loadImageAsDataUrlAndDims(
  src?: string
): Promise<LoadedImageAsset | null> {
  if (!src || !src.trim()) return null;
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null;

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      try {
        const w = img.naturalWidth || img.width || 240;
        const h = img.naturalHeight || img.height || 240;
        const maxDim = 480;
        const scale = Math.min(1, maxDim / Math.max(w, h));
        const outW = Math.max(1, Math.round(w * scale));
        const outH = Math.max(1, Math.round(h * scale));

        const canvas = document.createElement('canvas');
        canvas.width = outW;
        canvas.height = outH;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }
        ctx.clearRect(0, 0, outW, outH);
        ctx.drawImage(img, 0, 0, outW, outH);
        const pngDataUrl = canvas.toDataURL('image/png');
        resolve({ dataUrl: pngDataUrl, format: 'PNG', width: outW, height: outH });
      } catch {
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function fitTextSingleLine(
  doc: jsPDF,
  text: string,
  maxWidth: number,
  initialFontSize: number,
  minFontSize: number
): { fontSize: number; text: string } {
  const clean = text.trim();
  let size = initialFontSize;
  doc.setFontSize(size);
  while (size > minFontSize && doc.getTextWidth(clean) > maxWidth) {
    size = Number((size - 0.3).toFixed(1));
    doc.setFontSize(size);
  }
  if (doc.getTextWidth(clean) <= maxWidth) {
    return { fontSize: size, text: clean };
  }
  let truncated = clean;
  while (truncated.length > 3 && doc.getTextWidth(`${truncated}…`) > maxWidth) {
    truncated = truncated.slice(0, -1).trimEnd();
  }
  return { fontSize: size, text: `${truncated}…` };
}

function drawFittedImageInBox(
  doc: jsPDF,
  asset: LoadedImageAsset,
  boxX: number,
  boxY: number,
  boxW: number,
  boxH: number,
  pad = 0.7
) {
  const innerW = Math.max(1, boxW - pad * 2);
  const innerH = Math.max(1, boxH - pad * 2);
  const ratio = asset.width / Math.max(1, asset.height);
  let drawW = innerW;
  let drawH = innerH;
  if (ratio > innerW / innerH) {
    drawH = innerW / ratio;
  } else {
    drawW = innerH * ratio;
  }
  const x = boxX + (boxW - drawW) / 2;
  const y = boxY + (boxH - drawH) / 2;
  try {
    doc.addImage(asset.dataUrl, asset.format, x, y, drawW, drawH);
  } catch {
    // Skip invalid image
  }
}

/**
 * Draws a crisp 2 x 3 cm (20 mm x 30 mm) student photo box with subtle mat border,
 * or a neutral portrait placeholder silhouette if the student has no photo uploaded yet.
 */
function drawStudentPhotoBox(
  doc: jsPDF,
  photoAsset: LoadedImageAsset | null,
  x: number,
  y: number,
  w: number,
  h: number,
  accent: [number, number, number]
) {
  // Subtle white mat frame
  doc.setFillColor(255, 255, 255);
  doc.setDrawColor(203, 213, 225);
  doc.setLineWidth(0.32);
  doc.roundedRect(x, y, w, h, 1.3, 1.3, 'FD');

  const pad = 0.65;
  const innerX = x + pad;
  const innerY = y + pad;
  const innerW = w - pad * 2;
  const innerH = h - pad * 2;

  if (photoAsset) {
    try {
      doc.addImage(photoAsset.dataUrl, photoAsset.format, innerX, innerY, innerW, innerH);
      return;
    } catch {
      // Fall through to placeholder
    }
  }

  // Soft placeholder background + portrait silhouette
  doc.setFillColor(241, 245, 249);
  doc.rect(innerX, innerY, innerW, innerH, 'F');

  const cx = x + w / 2;
  doc.setFillColor(203, 213, 225);
  doc.circle(cx, y + h * 0.35, 3.6, 'F');
  doc.roundedRect(cx - 5.8, y + h * 0.51, 11.6, 8.2, 3.5, 3.5, 'F');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(4.6);
  doc.setTextColor(accent[0], accent[1], accent[2]);
  doc.text('FOTO 2×3 CM', cx, y + h - 2.2, { align: 'center' });
}

/**
 * Generates an A4 PDF containing ISO/ID-1 KTP-sized (85.6 mm x 54 mm) Student E-Cards
 * arranged cleanly in a 2 x 4 grid (8 cards per page) with:
 * - Subtle Kawung/Parang batik background accent
 * - Dual-logo 3-line official Kop (Logo Provinsi left, 3 lines center, Logo Sekolah right)
 * - Student info + Principal authorization on the left
 * - Compact scannable QR code centered
 * - Exact 2 x 3 cm (20 x 30 mm) student photo to the right of the QR code
 */
export async function generateECardsPdf(
  students: Student[],
  settings: SchoolSettings
): Promise<{ blob: Blob; blobUrl: string; qrMap: Record<string, string> }> {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = 210;
  const pageHeight = 297;
  const cols = 2;
  const rows = 4;
  const cardsPerPage = cols * rows;

  const {
    cardW,
    cardH,
    headerH,
    subStripH,
    bodyTop,
    logoSize,
    logoMarginX,
    leftColX,
    leftColW,
    qrBoxX,
    qrBoxW,
    qrSize,
    photoX,
    photoY,
    photoW,
    photoH,
  } = ECARD_LAYOUT_MM;

  const gapX = 11.4;
  const gapY = 12.0;
  const marginX = (pageWidth - (cols * cardW + (cols - 1) * gapX)) / 2;
  const marginTop = 24.5;

  const accent = getThemeAccentRgb(settings.tema);
  const [accentR, accentG, accentB] = accent;
  const kop = resolveKopSuratLines(settings);

  const [schoolLogo, provinceLogo, ttdAsset, capAsset] = await Promise.all([
    loadImageAsDataUrlAndDims(settings.logo_sekolah || DEFAULT_SCHOOL_LOGO),
    loadImageAsDataUrlAndDims(settings.logo_provinsi),
    loadImageAsDataUrlAndDims(settings.ttd_kepala_sekolah),
    loadImageAsDataUrlAndDims(settings.cap_sekolah),
  ]);

  const batikBgDataUrl = renderBatikBackgroundDataUrl(accent, 680, 310);

  // Pre-generate crisp QR codes and load uploaded student photos in parallel
  const qrMap: Record<string, string> = {};
  const photoMap: Record<string, LoadedImageAsset | null> = {};

  await Promise.all(
    students.map(async (s) => {
      try {
        qrMap[s.nis] = await QRCode.toDataURL(s.nis, {
          width: 340,
          margin: 1,
          color: { dark: '#0F172A', light: '#FFFFFF' },
        });
      } catch {
        qrMap[s.nis] = '';
      }

      if (s.foto_siswa && s.foto_siswa.trim()) {
        photoMap[s.nis] = await loadImageAsDataUrlAndDims(s.foto_siswa);
      } else {
        photoMap[s.nis] = null;
      }
    })
  );

  const principalName = (settings.nama_kepala_sekolah || '').trim();
  const principalNip = (settings.nip_kepala_sekolah || '').trim();
  const hasPrincipalBlock = Boolean(
    principalName || principalNip || ttdAsset || capAsset
  );

  const totalPages = Math.max(1, Math.ceil(students.length / cardsPerPage));

  for (let i = 0; i < students.length; i++) {
    const pageIndex = Math.floor(i / cardsPerPage);
    const indexOnPage = i % cardsPerPage;

    if (i > 0 && indexOnPage === 0) {
      doc.addPage('a4', 'portrait');
    }

    if (indexOnPage === 0) {
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(30, 41, 59);
      doc.text(
        `${kop.line3} — KARTU TANDA SISWA ELEKTRONIK`,
        marginX,
        13.5
      );

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(100, 116, 139);
      doc.text(
        `Standar KTP (8,56 × 5,4 cm · Foto 2×3 cm) · TA ${settings.tahun_ajaran} · Total ${students.length} kartu`,
        marginX,
        18.2
      );
      doc.text(
        `Halaman ${pageIndex + 1} / ${totalPages}`,
        pageWidth - marginX,
        18.2,
        { align: 'right' }
      );

      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.3);
      doc.line(marginX, 20.5, pageWidth - marginX, 20.5);

      doc.setFontSize(7);
      doc.setTextColor(148, 163, 184);
      doc.text(
        'Gunting mengikuti garis tepi kartu (ukuran KTP standar ISO/ID-1: 8,56 × 5,4 cm)',
        pageWidth / 2,
        pageHeight - 8,
        { align: 'center' }
      );
    }

    const student = students[i];
    const col = indexOnPage % cols;
    const row = Math.floor(indexOnPage / cols);
    const x = marginX + col * (cardW + gapX);
    const y = marginTop + row * (cardH + gapY);

    // 1. Card Base Fill
    doc.setFillColor(255, 255, 255);
    doc.roundedRect(x, y, cardW, cardH, 2.5, 2.5, 'F');

    // 2. Subtle Kawung/Parang Batik Watermark across Card Body
    if (batikBgDataUrl) {
      try {
        doc.addImage(
          batikBgDataUrl,
          'PNG',
          x + 0.35,
          y + bodyTop,
          cardW - 0.7,
          cardH - bodyTop - 0.4
        );
      } catch {
        // Fallback to clean white body
      }
    }

    // 3. Official Dual-Logo 3-Line Kop Header
    doc.setFillColor(accentR, accentG, accentB);
    doc.roundedRect(x, y, cardW, headerH, 2.5, 2.5, 'F');
    doc.rect(x, y + headerH - 2.5, cardW, 2.5, 'F');

    const logoTopY = y + (headerH - logoSize) / 2;
    const leftLogoX = x + logoMarginX;
    const rightLogoX = x + cardW - logoMarginX - logoSize;

    // Left Corner: Province / Regency Logo
    if (provinceLogo) {
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(leftLogoX, logoTopY, logoSize, logoSize, 1.4, 1.4, 'F');
      drawFittedImageInBox(doc, provinceLogo, leftLogoX, logoTopY, logoSize, logoSize, 0.7);
    }

    // Right Corner: School Logo
    if (schoolLogo) {
      doc.setFillColor(255, 255, 255);
      doc.roundedRect(rightLogoX, logoTopY, logoSize, logoSize, 1.4, 1.4, 'F');
      drawFittedImageInBox(doc, schoolLogo, rightLogoX, logoTopY, logoSize, logoSize, 0.7);
    }

    // Center 3-Line Official Kop Text
    const kopCenterX = x + cardW / 2;
    const kopMaxW = cardW - (logoMarginX + logoSize + 1.8) * 2;

    doc.setTextColor(226, 232, 240);
    doc.setFont('helvetica', 'bold');
    const fittedLine1 = fitTextSingleLine(doc, kop.line1, kopMaxW, 5.1, 3.8);
    doc.setFontSize(fittedLine1.fontSize);
    doc.text(fittedLine1.text, kopCenterX, y + 4.1, { align: 'center' });

    doc.setTextColor(241, 245, 249);
    doc.setFont('helvetica', 'bold');
    const fittedLine2 = fitTextSingleLine(doc, kop.line2, kopMaxW, 5.5, 4.0);
    doc.setFontSize(fittedLine2.fontSize);
    doc.text(fittedLine2.text, kopCenterX, y + 7.0, { align: 'center' });

    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    const fittedLine3 = fitTextSingleLine(doc, kop.line3, kopMaxW, 6.7, 4.6);
    doc.setFontSize(fittedLine3.fontSize);
    doc.text(fittedLine3.text, kopCenterX, y + 10.3, { align: 'center' });

    // 4. Sub-strip: KARTU TANDA SISWA ELEKTRONIK (Enlarged & crisp)
    const tintR = Math.round(accentR * 0.1 + 255 * 0.9);
    const tintG = Math.round(accentG * 0.1 + 255 * 0.9);
    const tintB = Math.round(accentB * 0.1 + 255 * 0.9);
    doc.setFillColor(tintR, tintG, tintB);
    doc.rect(x + 0.25, y + headerH, cardW - 0.5, subStripH, 'F');

    doc.setDrawColor(accentR, accentG, accentB);
    doc.setLineWidth(0.22);
    doc.line(x + 0.25, y + bodyTop, x + cardW - 0.25, y + bodyTop);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(5.8);
    doc.setTextColor(accentR, accentG, accentB);
    doc.text('KARTU TANDA SISWA ELEKTRONIK', kopCenterX, y + headerH + 2.75, {
      align: 'center',
    });

    // 5. Left Column: Student Identity (Shifted down from top & enlarged for readability)
    const infoX = x + leftColX;
    const infoStartY = y + bodyTop + 5.2;

    doc.setFont('helvetica', 'bold');
    doc.setTextColor(15, 23, 42);
    const fittedName = fitTextSingleLine(doc, student.nama, leftColW, 9.4, 5.8);
    doc.setFontSize(fittedName.fontSize);
    doc.text(fittedName.text, infoX, infoStartY);

    const detailLabelX = infoX;
    const detailValueX = infoX + 9.6;
    const detailMaxW = leftColW - 9.8;

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.0);
    doc.setTextColor(100, 116, 139);
    doc.text('NISN', detailLabelX, infoStartY + 3.9);
    doc.setFont('courier', 'bold');
    doc.setFontSize(7.6);
    doc.setTextColor(15, 23, 42);
    const fittedNis = fitTextSingleLine(doc, student.nis, detailMaxW, 7.6, 5.6);
    doc.setFontSize(fittedNis.fontSize);
    doc.text(fittedNis.text, detailValueX, infoStartY + 3.9);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.0);
    doc.setTextColor(100, 116, 139);
    doc.text('Kelas', detailLabelX, infoStartY + 7.4);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.4);
    doc.setTextColor(30, 41, 59);
    const fittedKelas = fitTextSingleLine(doc, student.kelas, detailMaxW, 7.4, 5.6);
    doc.setFontSize(fittedKelas.fontSize);
    doc.text(fittedKelas.text, detailValueX, infoStartY + 7.4);

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.4);
    doc.setTextColor(100, 116, 139);
    doc.text(
      student.gender === 'L' ? 'Siswa Putra' : 'Siswa Putri',
      detailLabelX,
      infoStartY + 10.5
    );

    // 6. Principal Authorization Block (Raised slightly up away from bottom card edge)
    if (hasPrincipalBlock) {
      const authTopY = y + bodyTop + 17.6;

      doc.setDrawColor(203, 213, 225);
      doc.setLineWidth(0.18);
      doc.line(infoX, authTopY, infoX + leftColW - 1.2, authTopY);

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(5.0);
      doc.setTextColor(100, 116, 139);
      doc.text('Kepala Sekolah', infoX, authTopY + 2.3);

      const sigZoneY = authTopY + 2.7;
      const sigZoneH = 6.6;

      if (capAsset) {
        const capSize = 7.2;
        const capX = infoX + 0.3;
        const capY = sigZoneY + (sigZoneH - capSize) / 2;
        try {
          doc.addImage(capAsset.dataUrl, capAsset.format, capX, capY, capSize, capSize);
        } catch {
          // Skip
        }
      }

      if (ttdAsset) {
        const maxTtdW = 19.0;
        const maxTtdH = 6.2;
        const ttdRatio = ttdAsset.width / Math.max(1, ttdAsset.height);
        let drawW = maxTtdW;
        let drawH = drawW / ttdRatio;
        if (drawH > maxTtdH) {
          drawH = maxTtdH;
          drawW = drawH * ttdRatio;
        }
        const ttdX = capAsset ? infoX + 3.2 : infoX;
        const ttdY = sigZoneY + (sigZoneH - drawH) / 2;
        try {
          doc.addImage(ttdAsset.dataUrl, ttdAsset.format, ttdX, ttdY, drawW, drawH);
        } catch {
          // Skip
        }
      }

      let nameBaselineY = authTopY + 11.9;
      if (principalName) {
        doc.setFont('helvetica', 'bold');
        doc.setTextColor(15, 23, 42);
        const fittedPrincipal = fitTextSingleLine(doc, principalName, leftColW, 5.5, 4.3);
        doc.setFontSize(fittedPrincipal.fontSize);
        doc.text(fittedPrincipal.text, infoX, nameBaselineY);
        const nameW = Math.min(leftColW, doc.getTextWidth(fittedPrincipal.text));
        doc.setDrawColor(100, 116, 139);
        doc.setLineWidth(0.16);
        doc.line(infoX, nameBaselineY + 0.5, infoX + nameW, nameBaselineY + 0.5);
        nameBaselineY += 2.5;
      }

      if (principalNip) {
        doc.setFont('courier', 'normal');
        doc.setTextColor(71, 85, 105);
        const fittedNip = fitTextSingleLine(doc, `NIP. ${principalNip}`, leftColW, 4.8, 3.8);
        doc.setFontSize(fittedNip.fontSize);
        doc.text(fittedNip.text, infoX, nameBaselineY);
      }
    }

    // 7. Center Zone: Compact Scannable QR Code (Shifted Toward Center)
    const qrBoxAbsX = x + qrBoxX;
    const qrBoxAbsY = y + photoY + 3.2; // Vertically aligned nicely alongside the 2x3 cm photo

    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.3);
    doc.roundedRect(qrBoxAbsX, qrBoxAbsY, qrBoxW, qrBoxW, 1.5, 1.5, 'FD');

    const qrImg = qrMap[student.nis];
    if (qrImg) {
      const qrPad = (qrBoxW - qrSize) / 2;
      doc.addImage(qrImg, 'PNG', qrBoxAbsX + qrPad, qrBoxAbsY + qrPad, qrSize, qrSize);
    }

    doc.setFont('courier', 'bold');
    doc.setFontSize(5.0);
    doc.setTextColor(51, 65, 85);
    const qrCaption = fitTextSingleLine(doc, student.nis, qrBoxW + 1, 5.0, 4.0);
    doc.setFontSize(qrCaption.fontSize);
    doc.text(qrCaption.text, qrBoxAbsX + qrBoxW / 2, qrBoxAbsY + qrBoxW + 3.2, {
      align: 'center',
    });

    // 8. Right Zone: Exact 2 x 3 cm (20 mm x 30 mm) Student Photo to the Right of QR Code
    drawStudentPhotoBox(
      doc,
      photoMap[student.nis] ?? null,
      x + photoX,
      y + photoY,
      photoW,
      photoH,
      accent
    );

    // 9. Outer Card Border (Drawn last so crisp edge frames header & batik body cleanly)
    doc.setDrawColor(203, 213, 225);
    doc.setLineWidth(0.35);
    doc.roundedRect(x, y, cardW, cardH, 2.5, 2.5, 'S');
  }

  const blob = doc.output('blob');
  const blobUrl = URL.createObjectURL(blob);
  return { blob, blobUrl, qrMap };
}

export function getECardLayoutMetrics() {
  return {
    cardW: ECARD_LAYOUT_MM.cardW,
    cardH: ECARD_LAYOUT_MM.cardH,
    qrSize: ECARD_LAYOUT_MM.qrSize,
    qrBoxW: ECARD_LAYOUT_MM.qrBoxW,
    photoW: ECARD_LAYOUT_MM.photoW,
    photoH: ECARD_LAYOUT_MM.photoH,
    principalBlockPosition: 'bottom-left' as const,
  };
}

/**
 * Pure single-line text fitter that shrinks fontSize down to minFontSize and,
 * if still wider than maxWidth, truncates cleanly with an ellipsis ("…").
 */
export function fitSingleLineText(
  rawText: string,
  maxWidth: number,
  initialFontSize: number,
  minFontSize: number,
  measureWidth: (text: string, fontSize: number) => number
): { text: string; fontSize: number } {
  const cleaned = rawText.replace(/\s+/g, ' ').trim();
  let fontSize = initialFontSize;
  while (fontSize > minFontSize && measureWidth(cleaned, fontSize) > maxWidth) {
    fontSize = Math.max(minFontSize, Number((fontSize - 0.25).toFixed(2)));
  }
  if (measureWidth(cleaned, fontSize) <= maxWidth) {
    return { text: cleaned, fontSize };
  }
  let truncated = cleaned;
  while (truncated.length > 1 && measureWidth(`${truncated}…`, fontSize) > maxWidth) {
    truncated = truncated.slice(0, -1).trimEnd();
  }
  return { text: `${truncated}…`, fontSize };
}

/**
 * Helper for adaptive 1-line student name class in the HTML E-Card preview
 * matching the single-line fit rule in the generated PDF.
 */
export function getECardNameFontSizeClass(
  name: string,
  variant: 'single' | 'batch'
): string {
  const len = name.trim().length;
  if (variant === 'single') {
    if (len > 30) return 'text-[11.5px]';
    if (len > 24) return 'text-[13px]';
    if (len > 19) return 'text-[14px]';
    return 'text-[15.5px]';
  }
  if (len > 30) return 'text-[9.5px]';
  if (len > 24) return 'text-[10.5px]';
  if (len > 19) return 'text-[11.5px]';
  return 'text-[12.5px]';
}
