import { jsPDF } from 'jspdf';
import * as XLSX from 'xlsx';
import type {
  SchoolSettings,
  Student,
  SubjectAssignment,
  SubjectAttendanceRecord,
  UserAccount,
} from '../types';
import {
  evaluateAttendanceCategory,
  type ClassAnalyticsRow,
  type PeriodAnalyticsOverview,
  type PeriodSummaryRow,
} from './attendanceLogic';
import { getThemeAccentRgb, loadImageAsDataUrlAndDims } from './ecardPdf';
import { drawOfficialPdfHeader } from './pdfLetterhead';
import { RECAP_PDF_F4_CONFIG, type RecapPdfColumnSpec } from './recapPdf';
import { DEFAULT_APP_NAME, DEFAULT_SCHOOL_LOGO } from './seedData';
import {
  computeSubjectSessionSummary,
  formatIndonesianDateWithDay,
  formatSemesterLabel,
} from './subjectAttendance';
import { buildLetterheadExcelSheet } from './excelLetterhead';

export function resolveTeacherNip(
  accounts: UserAccount[],
  teacherUserId?: string,
  teacherName?: string,
  fallbackNip?: string
): string {
  const byId = teacherUserId
    ? accounts.find((acc) => acc.id === teacherUserId)
    : undefined;
  if (byId?.nip?.trim()) return byId.nip.trim();

  const normalizedName = (teacherName || '').trim().toLowerCase();
  if (normalizedName) {
    const byName = accounts.find(
      (acc) => acc.nama.trim().toLowerCase() === normalizedName
    );
    if (byName?.nip?.trim()) return byName.nip.trim();
  }

  return (fallbackNip || '').trim();
}

export function getSubjectAttendancePdfColumns(): RecapPdfColumnSpec[] {
  // Total = 11 + 30 + 86 + 30 + 30 = 187mm (exact F4 contentWidth, without Keterangan)
  return [
    { header: 'No', width: 11, align: 'center' },
    { header: 'NISN', width: 30 },
    { header: 'Nama Siswa', width: 86 },
    { header: 'Jam Masuk', width: 30, align: 'center' },
    { header: 'Status', width: 30, align: 'center' },
  ];
}

export function getMonthlyAnalyticsPdfColumns(): RecapPdfColumnSpec[] {
  // Total = 8 + 21 + 41 + 15 + 9 + 9 + 9 + 9 + 9 + 12 + 12 + 13 + 20 = 187mm (exact F4 contentWidth)
  return [
    { header: 'No', width: 8, align: 'center' },
    { header: 'NISN', width: 21 },
    { header: 'Nama Siswa', width: 41 },
    { header: 'Kelas', width: 15 },
    { header: 'H', width: 9, align: 'center' },
    { header: 'T', width: 9, align: 'center' },
    { header: 'S', width: 9, align: 'center' },
    { header: 'I', width: 9, align: 'center' },
    { header: 'A', width: 9, align: 'center' },
    { header: 'Blm', width: 12, align: 'center' },
    { header: 'Total', width: 12, align: 'center' },
    { header: '% Hadir', width: 13, align: 'center' },
    { header: 'Kategori', width: 20, align: 'center' },
  ];
}

function getStatusTextColor(status: string): [number, number, number] {
  if (status === 'Hadir') return [4, 120, 87];
  if (status === 'Terlambat') return [180, 83, 9];
  if (status === 'Sakit') return [3, 105, 161];
  if (status === 'Izin') return [67, 56, 202];
  if (status === 'Alpa') return [190, 18, 60];
  return [100, 116, 139];
}

function getAnalyticsCategory(row: PeriodSummaryRow): string {
  return evaluateAttendanceCategory(row).label;
}

function slugifyFilePart(value: string): string {
  return (value || 'data')
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

/**
 * Generates a neat F4 portrait PDF table matching Daftar Kehadiran Siswa
 * for a single subject/class session (used by Guru, Wali Kelas, and Master Admin).
 */
export async function generateSubjectAttendancePdf(params: {
  assignment: SubjectAssignment;
  tanggal: string;
  classStudents: Student[];
  sessionRecords: SubjectAttendanceRecord[];
  settings: SchoolSettings;
  teacherNip?: string;
}): Promise<{ blob: Blob; filename: string }> {
  const { assignment, tanggal, classStudents, sessionRecords, settings, teacherNip } = params;
  const { widthMm: pageWidth, heightMm: pageHeight, marginX, contentWidth } =
    RECAP_PDF_F4_CONFIG;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [pageWidth, pageHeight],
  });

  const accent = getThemeAccentRgb(settings.tema);
  const [accentR, accentG, accentB] = accent;
  const [provinceLogo, schoolLogo] = await Promise.all([
    loadImageAsDataUrlAndDims(settings.logo_provinsi),
    loadImageAsDataUrlAndDims(settings.logo_sekolah || DEFAULT_SCHOOL_LOGO),
  ]);

  const sortedStudents = [...classStudents].sort((a, b) => a.nama.localeCompare(b.nama));
  const recByNis = new Map<string, SubjectAttendanceRecord>();
  for (const r of sessionRecords) {
    recByNis.set(r.nis.trim().toLowerCase(), r);
  }

  const summary = computeSubjectSessionSummary(sortedStudents, sessionRecords);
  const formattedDate = formatIndonesianDateWithDay(tanggal);
  const semesterLabel = formatSemesterLabel(settings.semester);
  const jamLabel = assignment.jam_mulai
    ? assignment.jam_selesai
      ? `${assignment.jam_mulai} – ${assignment.jam_selesai}`
      : `Mulai ${assignment.jam_mulai}`
    : '-';

  // Official Dual-Logo 3-Line Kop Surat Header
  let y = drawOfficialPdfHeader({
    doc,
    settings,
    accent,
    pageWidth,
    marginX,
    documentTitle: 'DAFTAR KEHADIRAN MATA PELAJARAN',
    subtitleLines: [
      `Tahun Ajaran ${assignment.tahun_ajaran || settings.tahun_ajaran} · Semester ${semesterLabel} · Hari / Tanggal: ${formattedDate}`,
    ],
    provinceLogo,
    schoolLogo,
  });

  // Subject Metadata Box
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.25);
  doc.roundedRect(marginX, y, contentWidth, 16, 2, 2, 'FD');

  const metaLeftX = marginX + 4;
  const metaRightX = marginX + contentWidth / 2 + 4;
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.setFont('helvetica', 'normal');
  doc.text('Mata Pelajaran', metaLeftX, y + 5.6);
  doc.text('Kelas', metaLeftX, y + 11.8);
  doc.text('Guru Pengampu', metaRightX, y + 5.6);
  doc.text('Jam Pelajaran', metaRightX, y + 11.8);

  doc.setTextColor(15, 23, 42);
  doc.setFont('helvetica', 'bold');
  doc.text(
    `: ${doc.splitTextToSize(assignment.mata_pelajaran, 62)[0] || assignment.mata_pelajaran}`,
    metaLeftX + 24,
    y + 5.6
  );
  doc.text(`: ${assignment.kelas}`, metaLeftX + 24, y + 11.8);
  doc.text(
    `: ${doc.splitTextToSize(assignment.teacher_name, 58)[0] || assignment.teacher_name}`,
    metaRightX + 24,
    y + 5.6
  );
  doc.text(`: ${jamLabel}`, metaRightX + 24, y + 11.8);

  // KPI Summary Strip
  y += 20;
  const kpiItems = [
    { label: 'Total Siswa', value: String(summary.totalStudents), color: [15, 23, 42] as [number, number, number] },
    { label: 'Hadir', value: String(summary.hadir), color: [4, 120, 87] as [number, number, number] },
    { label: 'Terlambat', value: String(summary.terlambat), color: [180, 83, 9] as [number, number, number] },
    { label: 'Sakit / Izin / Alpa', value: `${summary.sakit}/${summary.izin}/${summary.alpa}`, color: [190, 18, 60] as [number, number, number] },
    { label: 'Belum Presensi', value: String(summary.belumPresensi), color: [100, 116, 139] as [number, number, number] },
    { label: '% Kehadiran', value: `${summary.persentaseHadir}%`, color: [accentR, accentG, accentB] as [number, number, number] },
  ];
  const kpiGap = 2.4;
  const kpiW = (contentWidth - kpiGap * (kpiItems.length - 1)) / kpiItems.length;
  kpiItems.forEach((item, idx) => {
    const x = marginX + idx * (kpiW + kpiGap);
    doc.setFillColor(255, 255, 255);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, kpiW, 13, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.5);
    doc.setTextColor(100, 116, 139);
    doc.text(item.label, x + kpiW / 2, y + 4.4, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.5);
    doc.setTextColor(item.color[0], item.color[1], item.color[2]);
    doc.text(item.value, x + kpiW / 2, y + 10.4, { align: 'center' });
  });

  // Table matching Daftar Kehadiran Siswa
  y += 17.5;
  const cols = getSubjectAttendancePdfColumns();
  const headerH = 8;
  const rowH = 7.2;
  const footerGuardY = pageHeight - 16;

  function drawTableHeader(startY: number) {
    doc.setFillColor(accentR, accentG, accentB);
    doc.rect(marginX, startY, contentWidth, headerH, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(7.6);
    let colX = marginX;
    for (const col of cols) {
      const textPosX =
        col.align === 'center'
          ? colX + col.width / 2
          : col.align === 'right'
            ? colX + col.width - 2
            : colX + 2.2;
      doc.text(col.header, textPosX, startY + 5.2, {
        align: col.align || 'left',
      });
      colX += col.width;
    }
  }

  drawTableHeader(y);
  y += headerH;

  if (sortedStudents.length === 0) {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.rect(marginX, y, contentWidth, 12, 'FD');
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8.2);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Belum ada data siswa terdaftar di kelas ${assignment.kelas}.`,
      marginX + contentWidth / 2,
      y + 7.5,
      { align: 'center' }
    );
    y += 12;
  } else {
    sortedStudents.forEach((student, idx) => {
      if (y + rowH > footerGuardY) {
        doc.addPage([pageWidth, pageHeight], 'portrait');
        y = 14;
        drawTableHeader(y);
        y += headerH;
      }

      const rec = recByNis.get(student.nis.trim().toLowerCase());
      const statusText = rec ? rec.status : 'Belum Presensi';
      const jamMasukText = rec?.jam_masuk || '-';

      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(marginX, y, contentWidth, rowH, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.18);
      doc.rect(marginX, y, contentWidth, rowH, 'S');

      const cells = [
        String(idx + 1),
        student.nis,
        student.nama,
        jamMasukText,
        statusText,
      ];

      let colX = marginX;
      cols.forEach((col, cIdx) => {
        const val = cells[cIdx];
        doc.setFont('helvetica', cIdx === 4 ? 'bold' : 'normal');
        doc.setFontSize(7.6);
        if (cIdx === 4) {
          const [r, g, b] = getStatusTextColor(statusText);
          doc.setTextColor(r, g, b);
        } else if (cIdx === 0) {
          doc.setTextColor(71, 85, 105);
        } else {
          doc.setTextColor(15, 23, 42);
        }
        const clipped = doc.splitTextToSize(val, col.width - 3.2)[0] || val;
        const posX =
          col.align === 'center'
            ? colX + col.width / 2
            : col.align === 'right'
              ? colX + col.width - 1.8
              : colX + 2.2;
        doc.text(clipped, posX, y + 4.8, { align: col.align || 'left' });
        colX += col.width;
      });

      y += rowH;
    });
  }

  // Signature block (Kepala Sekolah + NIP on left, Guru Mata Pelajaran + NIP on right)
  const sigBlockH = 42;
  if (y + sigBlockH + 8 > pageHeight - 12) {
    doc.addPage([pageWidth, pageHeight], 'portrait');
    y = 18;
  } else {
    y += 10;
  }

  const leftSigX = marginX + 38;
  const rightSigX = marginX + contentWidth - 42;

  if (settings.nama_kepala_sekolah?.trim()) {
    const kepsekNama = settings.nama_kepala_sekolah.trim();
    const kepsekNip = (settings.nip_kepala_sekolah || '').trim();
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.2);
    doc.setTextColor(51, 65, 85);
    doc.text('Mengetahui,', leftSigX, y, { align: 'center' });
    doc.text('Kepala Sekolah', leftSigX, y + 4.5, { align: 'center' });

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.6);
    doc.setTextColor(15, 23, 42);
    doc.text(kepsekNama, leftSigX, y + 24, { align: 'center' });
    const kepsekW = Math.min(62, doc.getTextWidth(kepsekNama));
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.22);
    doc.line(leftSigX - kepsekW / 2, y + 25.1, leftSigX + kepsekW / 2, y + 25.1);

    if (kepsekNip) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(51, 65, 85);
      doc.text(`NIP. ${kepsekNip}`, leftSigX, y + 29.2, { align: 'center' });
    }
  }

  const guruNama = (assignment.teacher_name || 'Guru Pengampu').trim();
  const cleanTeacherNip = (teacherNip || '').trim();
  const displayGuruNip = cleanTeacherNip ? `NIP. ${cleanTeacherNip}` : 'NIP. -';

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.2);
  doc.setTextColor(51, 65, 85);
  doc.text(formattedDate, rightSigX, y, { align: 'center' });
  doc.text(`Guru Mata Pelajaran ${assignment.mata_pelajaran}`, rightSigX, y + 4.5, {
    align: 'center',
  });
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.6);
  doc.setTextColor(15, 23, 42);
  doc.text(guruNama, rightSigX, y + 24, {
    align: 'center',
  });
  const guruNameW = Math.min(64, doc.getTextWidth(guruNama));
  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.22);
  doc.line(rightSigX - guruNameW / 2, y + 25.1, rightSigX + guruNameW / 2, y + 25.1);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(51, 65, 85);
  doc.text(displayGuruNip, rightSigX, y + 29.2, { align: 'center' });

  // Page footers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `${DEFAULT_APP_NAME} · ${settings.nama_sekolah} · ${assignment.mata_pelajaran} (${assignment.kelas})`,
      marginX,
      pageHeight - 8
    );
    doc.text(
      `Halaman ${p} / ${totalPages}`,
      pageWidth - marginX,
      pageHeight - 8,
      { align: 'right' }
    );
  }

  const filename = `Presensi_Mapel_${slugifyFilePart(assignment.mata_pelajaran)}_${slugifyFilePart(
    assignment.kelas
  )}_${tanggal}.pdf`;

  return {
    blob: doc.output('blob'),
    filename,
  };
}

/**
 * Generates an official F4 portrait PDF for Analisis Kehadiran Siswa
 * supporting any period (Harian, Mingguan, Bulanan, Semester, Tahunan) and class filter.
 */
export async function generateAttendanceAnalyticsPdf(params: {
  settings: SchoolSettings;
  periodLabel: string;
  periodSubtitle: string;
  periodFileKey: string;
  academicYearLabel: string;
  classLabel: string;
  overview: PeriodAnalyticsOverview;
  classAnalytics?: ClassAnalyticsRow[];
  rows: PeriodSummaryRow[];
}): Promise<{ blob: Blob; filename: string }> {
  const {
    settings,
    periodLabel,
    periodSubtitle,
    periodFileKey,
    academicYearLabel,
    classLabel,
    overview,
    classAnalytics = [],
    rows,
  } = params;
  const { widthMm: pageWidth, heightMm: pageHeight, marginX, contentWidth } =
    RECAP_PDF_F4_CONFIG;

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [pageWidth, pageHeight],
  });

  const accent = getThemeAccentRgb(settings.tema);
  const [accentR, accentG, accentB] = accent;
  const [provinceLogo, schoolLogo] = await Promise.all([
    loadImageAsDataUrlAndDims(settings.logo_provinsi),
    loadImageAsDataUrlAndDims(settings.logo_sekolah || DEFAULT_SCHOOL_LOGO),
  ]);
  const semesterLabel = formatSemesterLabel(settings.semester);
  const effectiveDays = overview.period === 'harian' ? 1 : overview.activeDays;

  // Official Dual-Logo 3-Line Kop Surat Header
  let y = drawOfficialPdfHeader({
    doc,
    settings,
    accent,
    pageWidth,
    marginX,
    documentTitle: `ANALISIS KEHADIRAN SISWA · ${periodLabel.toUpperCase()}`,
    subtitleLines: [
      `Periode: ${periodSubtitle}   ·   Kelas: ${classLabel}   ·   TA ${academicYearLabel} · Semester ${semesterLabel}`,
      `Hari Sekolah Aktif: ${effectiveDays} hari   ·   Target Presensi: ${overview.targetPresensi} (${rows.length} siswa × ${effectiveDays} hari)`,
    ],
    provinceLogo,
    schoolLogo,
  });

  // KPI Strip (6 clean cards including Tanpa Catatan / Belum Presensi)
  const kpis = [
    { label: 'Total Siswa', value: String(rows.length), color: [15, 23, 42] as [number, number, number] },
    { label: 'Skor Kehadiran', value: `${overview.skorKehadiranPct ?? overview.kehadiranPct}%`, color: [accentR, accentG, accentB] as [number, number, number] },
    { label: 'Hadir Tepat', value: String(overview.hadir), color: [4, 120, 87] as [number, number, number] },
    { label: 'Terlambat', value: String(overview.terlambat), color: [180, 83, 9] as [number, number, number] },
    { label: 'S / I / A', value: `${overview.sakit}/${overview.izin}/${overview.alpa}`, color: [190, 18, 60] as [number, number, number] },
    { label: 'Tanpa Catatan', value: String(overview.belumPresensi ?? 0), color: [71, 85, 105] as [number, number, number] },
  ];
  const kpiGap = 2.4;
  const kpiW = (contentWidth - kpiGap * (kpis.length - 1)) / kpis.length;
  kpis.forEach((item, idx) => {
    const x = marginX + idx * (kpiW + kpiGap);
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.roundedRect(x, y, kpiW, 13.5, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(6.4);
    doc.setTextColor(100, 116, 139);
    doc.text(item.label, x + kpiW / 2, y + 4.4, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(9.2);
    doc.setTextColor(item.color[0], item.color[1], item.color[2]);
    doc.text(item.value, x + kpiW / 2, y + 10.5, { align: 'center' });
  });

  y += 17.5;
  const footerGuardY = pageHeight - 16;

  // Optional Per-Kelas Summary Table when exporting multiple classes (Semua Kelas)
  if (classAnalytics.length > 1) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.2);
    doc.setTextColor(15, 23, 42);
    doc.text('Ringkasan Persentase Kehadiran per Kelas', marginX, y);
    y += 3;

    // Total = 26 + 15 + 14 + 14 + 13 + 13 + 13 + 19 + 18 + 18 + 24 = 187mm
    const clsCols: RecapPdfColumnSpec[] = [
      { header: 'Kelas', width: 26 },
      { header: 'Siswa', width: 15, align: 'center' },
      { header: 'Hadir', width: 14, align: 'center' },
      { header: 'Telat', width: 14, align: 'center' },
      { header: 'Sakit', width: 13, align: 'center' },
      { header: 'Izin', width: 13, align: 'center' },
      { header: 'Alpa', width: 13, align: 'center' },
      { header: 'Tanpa Cat.', width: 19, align: 'center' },
      { header: 'Target', width: 18, align: 'center' },
      { header: 'Skor (%)', width: 18, align: 'center' },
      { header: 'Kategori', width: 24, align: 'center' },
    ];
    const clsHeaderH = 7;
    const clsRowH = 6.2;

    const drawClassHeader = (startY: number) => {
      doc.setFillColor(51, 65, 85);
      doc.rect(marginX, startY, contentWidth, clsHeaderH, 'F');
      doc.setTextColor(255, 255, 255);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.7);
      let cx = marginX;
      for (const c of clsCols) {
        const px = c.align === 'center' ? cx + c.width / 2 : cx + 2;
        doc.text(c.header, px, startY + 4.6, { align: c.align || 'left' });
        cx += c.width;
      }
    };

    drawClassHeader(y);
    y += clsHeaderH;

    classAnalytics.forEach((cls, idx) => {
      if (y + clsRowH > footerGuardY) {
        doc.addPage([pageWidth, pageHeight], 'portrait');
        y = 14;
        drawClassHeader(y);
        y += clsHeaderH;
      }
      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(marginX, y, contentWidth, clsRowH, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.16);
      doc.rect(marginX, y, contentWidth, clsRowH, 'S');

      const clsCat = evaluateAttendanceCategory({
        hadir: cls.hadir,
        terlambat: cls.terlambat,
        sakit: cls.sakit,
        izin: cls.izin,
        alpa: cls.alpa,
        belumPresensi: cls.belumPresensi,
        hariAktif: cls.activeDays,
        totalTercatat: cls.totalTercatat,
        denom: cls.targetPresensi || cls.totalTercatat,
        skorKehadiranPct: cls.skorKehadiranPct,
        tepatWaktuPct: cls.tepatWaktuPct,
        penalizedIzinDays: cls.penalizedIzinDays,
        penalizedSakitDays: cls.penalizedSakitDays,
      }).label;

      const vals = [
        cls.kelas,
        String(cls.totalSiswa),
        String(cls.hadir),
        String(cls.terlambat),
        String(cls.sakit),
        String(cls.izin),
        String(cls.alpa),
        String(cls.belumPresensi),
        String(cls.targetPresensi),
        `${cls.skorKehadiranPct}%`,
        clsCat,
      ];

      let cx = marginX;
      clsCols.forEach((col, cIdx) => {
        doc.setFont('helvetica', cIdx === 0 || cIdx >= 9 ? 'bold' : 'normal');
        doc.setFontSize(6.6);
        doc.setTextColor(15, 23, 42);
        const txt = doc.splitTextToSize(vals[cIdx], col.width - 2.2)[0] || vals[cIdx];
        const px = col.align === 'center' ? cx + col.width / 2 : cx + 2;
        doc.text(txt, px, y + 4.2, { align: col.align || 'left' });
        cx += col.width;
      });
      y += clsRowH;
    });

    y += 6;
    if (y + 20 > footerGuardY) {
      doc.addPage([pageWidth, pageHeight], 'portrait');
      y = 14;
    }
  }

  // Student Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8.2);
  doc.setTextColor(15, 23, 42);
  doc.text(`Rincian Analisis Kehadiran Siswa (${classLabel})`, marginX, y);
  y += 3;

  const cols = getMonthlyAnalyticsPdfColumns();
  const headerH = 8;
  const rowH = 6.8;

  function drawTableHeader(startY: number) {
    doc.setFillColor(accentR, accentG, accentB);
    doc.rect(marginX, startY, contentWidth, headerH, 'F');
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(6.8);
    let colX = marginX;
    for (const col of cols) {
      const posX =
        col.align === 'center'
          ? colX + col.width / 2
          : colX + 1.8;
      doc.text(col.header, posX, startY + 5.2, { align: col.align || 'left' });
      colX += col.width;
    }
  }

  drawTableHeader(y);
  y += headerH;

  if (rows.length === 0) {
    doc.setFillColor(248, 250, 252);
    doc.setDrawColor(226, 232, 240);
    doc.rect(marginX, y, contentWidth, 12, 'FD');
    doc.setFont('helvetica', 'italic');
    doc.setFontSize(8);
    doc.setTextColor(100, 116, 139);
    doc.text(
      `Tidak ada data siswa pada filter analisis ${periodLabel.toLowerCase()} ini.`,
      marginX + contentWidth / 2,
      y + 7.5,
      { align: 'center' }
    );
    y += 12;
  } else {
    rows.forEach((row, idx) => {
      if (y + rowH > footerGuardY) {
        doc.addPage([pageWidth, pageHeight], 'portrait');
        y = 14;
        drawTableHeader(y);
        y += headerH;
      }

      if (idx % 2 === 1) {
        doc.setFillColor(248, 250, 252);
        doc.rect(marginX, y, contentWidth, rowH, 'F');
      }
      doc.setDrawColor(226, 232, 240);
      doc.setLineWidth(0.18);
      doc.rect(marginX, y, contentWidth, rowH, 'S');

      const scorePct = row.skorKehadiranPct ?? row.kehadiranPct;
      const category = getAnalyticsCategory(row);
      const totalLabel =
        row.hariAktif > 0 ? `${row.totalTercatat}/${row.hariAktif}` : String(row.totalTercatat);
      const cells = [
        String(idx + 1),
        row.nis,
        row.nama,
        row.kelas,
        String(row.hadir),
        String(row.terlambat),
        String(row.sakit),
        String(row.izin),
        String(row.alpa),
        String(row.belumPresensi ?? 0),
        totalLabel,
        `${scorePct}%`,
        category,
      ];

      let colX = marginX;
      cols.forEach((col, cIdx) => {
        const val = cells[cIdx];
        doc.setFont('helvetica', cIdx === 11 || cIdx === 12 ? 'bold' : 'normal');
        doc.setFontSize(6.7);
        if (cIdx === 12) {
          if (category === 'Sangat Baik') doc.setTextColor(4, 120, 87);
          else if (category === 'Baik') doc.setTextColor(3, 105, 161);
          else if (category === 'Cukup') doc.setTextColor(180, 83, 9);
          else if (category === 'Kurang Baik') doc.setTextColor(194, 65, 12);
          else if (category === 'Perlu Perhatian') doc.setTextColor(190, 18, 60);
          else doc.setTextColor(100, 116, 139);
        } else if (cIdx === 8 && row.alpa > 0) {
          doc.setTextColor(190, 18, 60);
        } else if (cIdx === 9 && (row.belumPresensi ?? 0) > 0) {
          doc.setTextColor(100, 116, 139);
        } else {
          doc.setTextColor(15, 23, 42);
        }
        const clipped = doc.splitTextToSize(val, col.width - 2.2)[0] || val;
        const posX =
          col.align === 'center' ? colX + col.width / 2 : colX + 1.8;
        doc.text(clipped, posX, y + 4.6, { align: col.align || 'left' });
        colX += col.width;
      });
      y += rowH;
    });
  }

  // Transparent Methodology Legend Box
  const legendBoxH = 19;
  if (y + legendBoxH + 8 > footerGuardY) {
    doc.addPage([pageWidth, pageHeight], 'portrait');
    y = 16;
  } else {
    y += 5;
  }
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(226, 232, 240);
  doc.setLineWidth(0.22);
  doc.roundedRect(marginX, y, contentWidth, legendBoxH, 1.5, 1.5, 'FD');
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(7.2);
  doc.setTextColor(15, 23, 42);
  doc.text('Sistem Penentuan Persentase & Skor Kehadiran:', marginX + 3, y + 4.6);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(6.6);
  doc.setTextColor(71, 85, 105);
  const formulaLine1 =
    '1. Pembagi = Total Hari Sekolah Aktif pada periode (' +
    `${effectiveDays} hari aktif` +
    '). Kolom "Blm" = jumlah hari sekolah aktif saat siswa belum presensi / tanpa catatan (bobot 0%).';
  const formulaLine2 =
    '2. Bobot Skor: Hadir Tepat Waktu (100%), Izin <= 7x/bln & Sakit <= 7 hari beruntun (100%), Terlambat / Izin > 7x / Sakit > 7 hr (50%), Alpa & Blm (0%).';
  const formulaLine3 =
    '3. Kategori: Sangat Baik (>= 90% tepat waktu, 0 Alpa, 0 Blm) · Baik (>= 75%) · Cukup (>= 60%) · Kurang Baik (< 60% / Terlambat dominan) · Perlu Perhatian (< 40% / Alpa >= 30%).';
  doc.text(doc.splitTextToSize(formulaLine1, contentWidth - 6)[0] || formulaLine1, marginX + 3, y + 9.2);
  doc.text(doc.splitTextToSize(formulaLine2, contentWidth - 6)[0] || formulaLine2, marginX + 3, y + 13.0);
  doc.text(doc.splitTextToSize(formulaLine3, contentWidth - 6)[0] || formulaLine3, marginX + 3, y + 16.8);
  y += legendBoxH;

  // Principal Signature + NIP if configured
  if (settings.nama_kepala_sekolah?.trim()) {
    if (y + 36 > pageHeight - 12) {
      doc.addPage([pageWidth, pageHeight], 'portrait');
      y = 18;
    } else {
      y += 8;
    }
    const rightSigX = marginX + contentWidth - 40;
    const kepsekNama = settings.nama_kepala_sekolah.trim();
    const kepsekNip = (settings.nip_kepala_sekolah || '').trim();
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(51, 65, 85);
    doc.text('Mengetahui,', rightSigX, y, { align: 'center' });
    doc.text('Kepala Sekolah', rightSigX, y + 4.5, { align: 'center' });
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8.5);
    doc.setTextColor(15, 23, 42);
    doc.text(kepsekNama, rightSigX, y + 23, {
      align: 'center',
    });
    const kepsekW = Math.min(62, doc.getTextWidth(kepsekNama));
    doc.setDrawColor(15, 23, 42);
    doc.setLineWidth(0.22);
    doc.line(rightSigX - kepsekW / 2, y + 24.1, rightSigX + kepsekW / 2, y + 24.1);
    if (kepsekNip) {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.6);
      doc.setTextColor(51, 65, 85);
      doc.text(`NIP. ${kepsekNip}`, rightSigX, y + 28.2, { align: 'center' });
    }
  }

  // Footers
  const totalPages = doc.getNumberOfPages();
  for (let p = 1; p <= totalPages; p++) {
    doc.setPage(p);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(148, 163, 184);
    doc.text(
      `${DEFAULT_APP_NAME} · Analisis ${periodLabel} (${classLabel}) · ${settings.nama_sekolah}`,
      marginX,
      pageHeight - 8
    );
    doc.text(`Halaman ${p} / ${totalPages}`, pageWidth - marginX, pageHeight - 8, {
      align: 'right',
    });
  }

  const filename = `Analisis_Kehadiran_${slugifyFilePart(periodLabel)}_${slugifyFilePart(
    periodFileKey
  )}_${slugifyFilePart(classLabel)}.pdf`;

  return {
    blob: doc.output('blob'),
    filename,
  };
}

/**
 * Backwards-compatible wrapper for Monthly Analytics PDF
 */
export async function generateMonthlyAnalyticsPdf(params: {
  settings: SchoolSettings;
  monthLabel: string;
  monthKey: string;
  academicYearLabel: string;
  classLabel: string;
  overview: PeriodAnalyticsOverview;
  rows: PeriodSummaryRow[];
}): Promise<{ blob: Blob; filename: string }> {
  return generateAttendanceAnalyticsPdf({
    settings: params.settings,
    periodLabel: 'Bulanan',
    periodSubtitle: params.monthLabel,
    periodFileKey: params.monthKey,
    academicYearLabel: params.academicYearLabel,
    classLabel: params.classLabel,
    overview: params.overview,
    rows: params.rows,
  });
}

export function exportAttendanceAnalyticsExcel(params: {
  settings: SchoolSettings;
  periodLabel: string;
  periodSubtitle: string;
  periodFileKey: string;
  academicYearLabel: string;
  classLabel: string;
  activeDays: number;
  rows: PeriodSummaryRow[];
}): void {
  const headers = [
    'No',
    'NISN',
    'Nama Siswa',
    'Kelas',
    'Hadir',
    'Terlambat',
    'Sakit',
    'Izin',
    'Alpa',
    'Tanpa Catatan',
    'Tercatat',
    'Hari Aktif',
    '% Tepat Waktu',
    'Skor Kehadiran',
    'Kategori',
  ];

  const dataRows = params.rows.map((r, idx) => [
    idx + 1,
    r.nis,
    r.nama,
    r.kelas,
    r.hadir,
    r.terlambat,
    r.sakit,
    r.izin,
    r.alpa,
    r.belumPresensi ?? 0,
    r.totalTercatat,
    r.hariAktif ?? params.activeDays,
    `${r.tepatWaktuPct ?? 0}%`,
    `${r.skorKehadiranPct ?? r.kehadiranPct}%`,
    getAnalyticsCategory(r),
  ]);

  const { sheet } = buildLetterheadExcelSheet({
    settings: params.settings,
    documentTitle: `ANALISIS KEHADIRAN SISWA (${params.periodLabel.toUpperCase()})`,
    subtitleLines: [
      `Periode: ${params.periodSubtitle} · Kelas: ${params.classLabel} · Tahun Ajaran: ${params.academicYearLabel} · Semester: ${formatSemesterLabel(params.settings.semester)} · Hari Aktif: ${params.activeDays} hari`,
      'Rumus Skor: Pembagi = Hari Sekolah Aktif. Bobot Hadir/Izin(<=7x)/Sakit(<=7hr)=100%, Terlambat=50%, Alpa & Tanpa Catatan=0%.',
    ],
    headers,
    rows: dataRows,
    includeSignature: true,
  });

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, sheet, `Analisis_${slugifyFilePart(params.periodLabel).slice(0, 20)}`);
  XLSX.writeFile(
    wb,
    `Analisis_Kehadiran_${slugifyFilePart(params.periodLabel)}_${slugifyFilePart(
      params.periodFileKey
    )}_${slugifyFilePart(params.classLabel)}.xlsx`
  );
}

export function exportMonthlyAnalyticsExcel(params: {
  settings: SchoolSettings;
  monthLabel: string;
  monthKey: string;
  academicYearLabel: string;
  classLabel: string;
  rows: PeriodSummaryRow[];
}): void {
  const maxDays = params.rows.reduce((m, r) => Math.max(m, r.hariAktif ?? 0), 0);
  exportAttendanceAnalyticsExcel({
    settings: params.settings,
    periodLabel: 'Bulanan',
    periodSubtitle: params.monthLabel,
    periodFileKey: params.monthKey,
    academicYearLabel: params.academicYearLabel,
    classLabel: params.classLabel,
    activeDays: maxDays,
    rows: params.rows,
  });
}
