import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import JSZip from 'jszip';
import {
  MAX_STUDENT_PHOTO_BYTES,
  MAX_STUDENT_PHOTO_KB,
  STUDENT_PHOTO_ASPECT,
  computeCenterCrop2x3,
  extractPhotoEntriesFromZip,
  isSafeStudentPhotoDataUrl,
  isZipFileMeta,
  matchBulkPhotoFilesToStudents,
  resolveKopSuratLines,
  validateStudentPhotoFileMeta,
} from './studentPhoto';
import { ECARD_LAYOUT_MM } from './ecardPdf';
import type { Student } from '../types';

const SAMPLE_STUDENTS: Student[] = [
  {
    nis: '0081234501',
    nama: 'Ahmad Fauzi Pratama',
    kelas: 'X IPA 1',
    gender: 'L',
    no_wa_ortu: '628123456701',
    tahun_ajaran: '2026/2027',
  },
  {
    nis: '0081234502',
    nama: 'Siti Rahma Aulia',
    kelas: 'X IPA 1',
    gender: 'P',
    no_wa_ortu: '628123456702',
    tahun_ajaran: '2026/2027',
  },
  {
    nis: '0081234503',
    nama: 'Budi Santoso',
    kelas: 'XI IPS 2',
    gender: 'L',
    no_wa_ortu: '628123456703',
    tahun_ajaran: '2026/2027',
  },
];

describe('Student photo validation (strict 300 KB cap & MIME check)', () => {
  it('enforces exact 300 KB maximum file size', () => {
    assert.equal(MAX_STUDENT_PHOTO_KB, 300);
    assert.equal(MAX_STUDENT_PHOTO_BYTES, 307_200);

    const okExact = validateStudentPhotoFileMeta({
      name: '0081234501.jpg',
      type: 'image/jpeg',
      size: MAX_STUDENT_PHOTO_BYTES,
    });
    assert.equal(okExact.ok, true);

    const tooBig = validateStudentPhotoFileMeta({
      name: '0081234501.jpg',
      type: 'image/jpeg',
      size: MAX_STUDENT_PHOTO_BYTES + 1,
    });
    assert.equal(tooBig.ok, false);
    if (!tooBig.ok) {
      assert.equal(tooBig.code, 'oversized');
      assert.match(tooBig.error, /300 KB/);
    }
  });

  it('rejects unsupported file types and empty files', () => {
    const svgFile = validateStudentPhotoFileMeta({
      name: 'avatar.svg',
      type: 'image/svg+xml',
      size: 12_000,
    });
    assert.equal(svgFile.ok, false);
    if (!svgFile.ok) assert.equal(svgFile.code, 'invalid_type');

    const pdfFile = validateStudentPhotoFileMeta({
      name: 'doc.pdf',
      type: 'application/pdf',
      size: 20_000,
    });
    assert.equal(pdfFile.ok, false);

    const emptyFile = validateStudentPhotoFileMeta({
      name: 'empty.png',
      type: 'image/png',
      size: 0,
    });
    assert.equal(emptyFile.ok, false);
    if (!emptyFile.ok) assert.equal(emptyFile.code, 'empty');
  });

  it('validates safe base64 image data URLs only', () => {
    assert.equal(isSafeStudentPhotoDataUrl('data:image/jpeg;base64,/9j/4AAQSkZJRg=='), true);
    assert.equal(isSafeStudentPhotoDataUrl('data:image/png;base64,iVBORw0KGgo='), true);
    assert.equal(isSafeStudentPhotoDataUrl('data:image/svg+xml;base64,PHN2Zz4='), false);
    assert.equal(isSafeStudentPhotoDataUrl('javascript:alert(1)'), false);
    assert.equal(isSafeStudentPhotoDataUrl(''), false);
  });
});

describe('2x3 cm portrait crop geometry', () => {
  it('produces exact 2:3 aspect ratio for wide, square, tall, and native 2:3 inputs', () => {
    const cases: Array<[number, number]> = [
      [1200, 800], // landscape
      [900, 900], // square
      [600, 1400], // very tall
      [400, 600], // already 2:3
    ];

    for (const [w, h] of cases) {
      const crop = computeCenterCrop2x3(w, h);
      const ratio = crop.sw / crop.sh;
      assert.ok(
        Math.abs(ratio - STUDENT_PHOTO_ASPECT) < 0.001,
        `Expected 2:3 ratio for ${w}x${h}, got ${ratio}`
      );
      assert.ok(crop.sx >= 0 && crop.sy >= 0);
      assert.ok(crop.sx + crop.sw <= w + 0.01);
      assert.ok(crop.sy + crop.sh <= h + 0.01);
    }
  });
});

describe('Bulk photo filename & ZIP archive NISN matching', () => {
  it('matches exact NISN, embedded NISN, and full student names while rejecting oversized files', () => {
    const results = matchBulkPhotoFilesToStudents(
      [
        { name: '0081234501.jpg', type: 'image/jpeg', size: 120_000 },
        { name: 'X_IPA_1-0081234502_Siti.png', type: 'image/png', size: 95_000 },
        { name: 'budi_santoso.webp', type: 'image/webp', size: 80_000 },
        { name: 'oversized_0081234501.jpg', type: 'image/jpeg', size: 350_000 },
        { name: 'unknown_student.jpg', type: 'image/jpeg', size: 50_000 },
      ],
      SAMPLE_STUDENTS
    );

    assert.equal(results[0].status, 'matched_nisn');
    assert.equal(results[0].matchedStudent?.nis, '0081234501');

    assert.equal(results[1].status, 'matched_nisn');
    assert.equal(results[1].matchedStudent?.nis, '0081234502');

    assert.equal(results[2].status, 'matched_name');
    assert.equal(results[2].matchedStudent?.nis, '0081234503');

    assert.equal(results[3].status, 'oversized');
    assert.equal(results[3].matchedStudent, null);

    assert.equal(results[4].status, 'unmatched');
    assert.equal(results[4].matchedStudent, null);
  });

  it('extracts photos from a ZIP archive, ignores __MACOSX/non-images, and matches by NISN with 300 KB cap', async () => {
    assert.equal(isZipFileMeta({ name: 'foto_siswa.zip', type: '' }), true);
    assert.equal(isZipFileMeta({ name: 'photo.jpg', type: 'image/jpeg' }), false);

    const zip = new JSZip();
    zip.file('kelas_x/0081234501.jpg', new Uint8Array(12_000));
    zip.file('0081234502.png', new Uint8Array(18_000));
    zip.file('0081234503.jpg', new Uint8Array(350_000)); // > 300 KB
    zip.file('__MACOSX/kelas_x/._0081234501.jpg', new Uint8Array(500)); // macOS resource fork
    zip.file('catatan.txt', 'ignore me');

    const zipBytes = await zip.generateAsync({ type: 'uint8array' });
    const extracted = await extractPhotoEntriesFromZip(zipBytes);

    assert.equal(extracted.entries.length, 3);
    assert.equal(extracted.skippedNonImageCount, 1);

    const matched = matchBulkPhotoFilesToStudents(extracted.entries, SAMPLE_STUDENTS);
    const byName = new Map(matched.map((m) => [m.file.name, m]));

    assert.equal(byName.get('0081234501.jpg')?.status, 'matched_nisn');
    assert.equal(byName.get('0081234501.jpg')?.matchedStudent?.nis, '0081234501');

    assert.equal(byName.get('0081234502.png')?.status, 'matched_nisn');
    assert.equal(byName.get('0081234502.png')?.matchedStudent?.nis, '0081234502');

    assert.equal(byName.get('0081234503.jpg')?.status, 'oversized');
  });
});

describe('3-line official Kop Surat & E-Card 2x3 cm geometry', () => {
  it('resolves default and custom 3-line Kop Surat lines cleanly', () => {
    const defaults = resolveKopSuratLines({ nama_sekolah: 'SMA Negeri 1 Kabun' });
    assert.equal(defaults.line1, 'PEMERINTAH PROVINSI RIAU');
    assert.equal(defaults.line2, 'DINAS PENDIDIKAN');
    assert.equal(defaults.line3, 'SMA NEGERI 1 KABUN');

    const custom = resolveKopSuratLines({
      nama_sekolah: 'SMA Negeri 1 Kabun',
      kop_baris_1: 'Pemerintah Provinsi Sumatera Barat',
      kop_baris_2: 'Dinas Pendidikan',
      kop_baris_3: 'SMA Negeri 2 Padang',
    });
    assert.equal(custom.line1, 'PEMERINTAH PROVINSI SUMATERA BARAT');
    assert.equal(custom.line2, 'DINAS PENDIDIKAN');
    assert.equal(custom.line3, 'SMA NEGERI 2 PADANG');
  });

  it('positions inset logos, enlarged sub-strip, exact 2x3 cm photo right of centered QR without overlap inside ISO/ID-1 KTP bounds', () => {
    // Exact ISO/ID-1 card dimensions
    assert.equal(ECARD_LAYOUT_MM.cardW, 85.6);
    assert.equal(ECARD_LAYOUT_MM.cardH, 54.0);

    // Logos inset slightly from corners & enlarged sub-strip
    assert.ok(ECARD_LAYOUT_MM.logoMarginX >= 4.0, 'Logos should be inset slightly away from corners');
    assert.ok(ECARD_LAYOUT_MM.subStripH >= 3.8, 'Sub-strip should have space for enlarged title');

    // Exact 2 x 3 cm photo (20 mm x 30 mm)
    assert.equal(ECARD_LAYOUT_MM.photoW, 20.0);
    assert.equal(ECARD_LAYOUT_MM.photoH, 30.0);

    // Non-overlapping horizontal layout: Left Info -> Centered QR -> 2x3 Photo
    const leftEnd = ECARD_LAYOUT_MM.leftColX + ECARD_LAYOUT_MM.leftColW;
    const qrEnd = ECARD_LAYOUT_MM.qrBoxX + ECARD_LAYOUT_MM.qrBoxW;
    const photoEnd = ECARD_LAYOUT_MM.photoX + ECARD_LAYOUT_MM.photoW;
    const photoBottom = ECARD_LAYOUT_MM.photoY + ECARD_LAYOUT_MM.photoH;

    assert.ok(leftEnd < ECARD_LAYOUT_MM.qrBoxX, 'Left column must not overlap QR box');
    assert.ok(qrEnd < ECARD_LAYOUT_MM.photoX, 'QR box must sit to the left of 2x3 photo with positive gap');
    assert.ok(photoEnd <= ECARD_LAYOUT_MM.cardW - 2.0, '2x3 photo must stay cleanly inside right card margin');
    assert.ok(ECARD_LAYOUT_MM.photoY >= ECARD_LAYOUT_MM.bodyTop + 2.0, '2x3 photo must stay below Kop header');
    assert.ok(photoBottom <= ECARD_LAYOUT_MM.cardH - 2.0, '2x3 photo must stay above bottom card edge');

    // QR box shifted toward horizontal center of the card (card center = 42.8 mm)
    const qrCenterX = ECARD_LAYOUT_MM.qrBoxX + ECARD_LAYOUT_MM.qrBoxW / 2;
    assert.ok(qrCenterX >= 45 && qrCenterX <= 55, `QR center (${qrCenterX}mm) should be near card center`);
  });
});
