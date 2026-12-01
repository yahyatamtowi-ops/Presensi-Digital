import JSZip from 'jszip';
import type { SchoolSettings, Student } from '../types';

export const MAX_STUDENT_PHOTO_KB = 300;
export const MAX_STUDENT_PHOTO_BYTES = MAX_STUDENT_PHOTO_KB * 1024; // 307,200 bytes
export const MAX_STUDENT_PHOTO_DATA_URL_CHARS = 420_000;
export const STUDENT_PHOTO_ASPECT = 2 / 3; // 2 x 3 cm portrait ratio
export const STUDENT_PHOTO_OUTPUT_W = 240; // 2:3 crisp portrait
export const STUDENT_PHOTO_OUTPUT_H = 360;

export const ALLOWED_STUDENT_PHOTO_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
]);

export const DEFAULT_KOP_BARIS_1 = 'PEMERINTAH PROVINSI RIAU';
export const DEFAULT_KOP_BARIS_2 = 'DINAS PENDIDIKAN';
export const DEFAULT_KOP_BARIS_3 = 'SMA NEGERI 1 KABUN';

export interface KopSuratLines {
  line1: string;
  line2: string;
  line3: string;
}

/**
 * Resolves the 3-line official letterhead text used across E-Cards, PDF reports, and Excel sheets.
 * - Baris 1: PEMERINTAH PROVINSI "..."
 * - Baris 2: DINAS PENDIDIKAN
 * - Baris 3: Nama Sekolah (e.g. SMA NEGERI 1 KABUN)
 */
export function resolveKopSuratLines(
  settings: Partial<
    Pick<SchoolSettings, 'kop_baris_1' | 'kop_baris_2' | 'kop_baris_3' | 'nama_sekolah'>
  >
): KopSuratLines {
  const schoolUpper = (settings.nama_sekolah || DEFAULT_KOP_BARIS_3).trim().toUpperCase();
  const line1 =
    settings.kop_baris_1 !== undefined && settings.kop_baris_1.trim().length > 0
      ? settings.kop_baris_1.trim().toUpperCase()
      : DEFAULT_KOP_BARIS_1;
  const line2 =
    settings.kop_baris_2 !== undefined && settings.kop_baris_2.trim().length > 0
      ? settings.kop_baris_2.trim().toUpperCase()
      : DEFAULT_KOP_BARIS_2;
  const line3 =
    settings.kop_baris_3 !== undefined && settings.kop_baris_3.trim().length > 0
      ? settings.kop_baris_3.trim().toUpperCase()
      : schoolUpper || DEFAULT_KOP_BARIS_3;

  return { line1, line2, line3 };
}

export interface PhotoFileMeta {
  name: string;
  type: string;
  size: number;
}

export function formatKbLabel(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 KB';
  return `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function validateStudentPhotoFileMeta(
  file: PhotoFileMeta
): { ok: true } | { ok: false; code: 'invalid_type' | 'oversized' | 'empty'; error: string } {
  const mime = (file.type || '').toLowerCase().trim();
  const extMatch = (file.name || '').toLowerCase().match(/\.(jpe?g|png|webp)$/);

  if (!ALLOWED_STUDENT_PHOTO_MIMES.has(mime) && !extMatch) {
    return {
      ok: false,
      code: 'invalid_type',
      error: `Format file "${file.name}" tidak didukung. Gunakan foto JPG, PNG, atau WEBP.`,
    };
  }

  if (!Number.isFinite(file.size) || file.size <= 0) {
    return {
      ok: false,
      code: 'empty',
      error: `File "${file.name}" kosong atau tidak dapat dibaca.`,
    };
  }

  if (file.size > MAX_STUDENT_PHOTO_BYTES) {
    return {
      ok: false,
      code: 'oversized',
      error: `Ukuran file "${file.name}" (${formatKbLabel(file.size)}) melebihi batas maksimal ${MAX_STUDENT_PHOTO_KB} KB.`,
    };
  }

  return { ok: true };
}

export function isSafeStudentPhotoDataUrl(val: unknown): val is string {
  if (typeof val !== 'string') return false;
  const trimmed = val.trim();
  if (!trimmed) return false;
  if (trimmed.length > MAX_STUDENT_PHOTO_DATA_URL_CHARS) return false;
  return /^data:image\/(jpeg|jpg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(trimmed);
}

/**
 * Computes a clean 2:3 (2 x 3 cm) crop rectangle for any source image dimensions.
 * Uses a gentle upper-center bias on tall images so portrait faces/heads remain framed cleanly.
 */
export function computeCenterCrop2x3(
  srcW: number,
  srcH: number
): { sx: number; sy: number; sw: number; sh: number } {
  const safeW = Math.max(1, srcW);
  const safeH = Math.max(1, srcH);
  const srcAspect = safeW / safeH;

  if (Math.abs(srcAspect - STUDENT_PHOTO_ASPECT) < 0.005) {
    return { sx: 0, sy: 0, sw: safeW, sh: safeH };
  }

  if (srcAspect > STUDENT_PHOTO_ASPECT) {
    // Source is wider than 2:3 -> crop width symmetrically
    const sw = safeH * STUDENT_PHOTO_ASPECT;
    const sx = (safeW - sw) / 2;
    return { sx, sy: 0, sw, sh: safeH };
  }

  // Source is taller than 2:3 -> crop height with upper bias (22% from top) to preserve head/face
  const sh = safeW / STUDENT_PHOTO_ASPECT;
  const sy = (safeH - sh) * 0.22;
  return { sx: 0, sy, sw: safeW, sh };
}

function normalizeMatchToken(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/i, '') // strip file extension
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeCompactToken(raw: string): string {
  return normalizeMatchToken(raw).replace(/\s+/g, '');
}

export type BulkPhotoMatchStatus =
  | 'matched_nisn'
  | 'matched_name'
  | 'unmatched'
  | 'oversized'
  | 'invalid_type';

export interface BulkPhotoMatchItem<TFile extends PhotoFileMeta = PhotoFileMeta> {
  file: TFile;
  status: BulkPhotoMatchStatus;
  matchedStudent: Student | null;
  error?: string;
}

/**
 * Matches uploaded photo files to existing students automatically by:
 * 1. Exact NISN match on filename stem (e.g., `2026001.jpg`)
 * 2. Embedded NISN token in filename (e.g., `2026001_Ahmad_Fauzi.png` or `X_IPA_1-2026001.jpg`)
 * 3. Normalized student full name match (e.g., `ahmad_fauzi_pratama.jpg`)
 * Enforces the strict 300 KB size limit and allowed image MIME types for every file.
 */
export function matchBulkPhotoFilesToStudents<TFile extends PhotoFileMeta>(
  files: TFile[],
  students: Student[]
): BulkPhotoMatchItem<TFile>[] {
  const byExactNis = new Map<string, Student>();
  const byNormalizedName = new Map<string, Student>();
  const studentsByNisDesc = [...students].sort((a, b) => b.nis.length - a.nis.length);

  for (const s of students) {
    const nisKey = normalizeCompactToken(s.nis);
    if (nisKey && !byExactNis.has(nisKey)) {
      byExactNis.set(nisKey, s);
    }
    const nameKey = normalizeMatchToken(s.nama);
    if (nameKey && !byNormalizedName.has(nameKey)) {
      byNormalizedName.set(nameKey, s);
    }
  }

  return files.map((file) => {
    const check = validateStudentPhotoFileMeta(file);
    if (!check.ok) {
      return {
        file,
        status: check.code === 'oversized' ? 'oversized' : 'invalid_type',
        matchedStudent: null,
        error: check.error,
      };
    }

    const stemSpaced = normalizeMatchToken(file.name);
    const stemCompact = normalizeCompactToken(file.name);

    // 1. Exact NISN match
    const exactNisHit = byExactNis.get(stemCompact);
    if (exactNisHit) {
      return {
        file,
        status: 'matched_nisn',
        matchedStudent: exactNisHit,
      };
    }

    // 2. Tokenized NISN match inside filename (e.g. "2026001_Ahmad.jpg" or "Foto-2026001.jpg")
    const parts = stemSpaced.split(/\s+/).filter(Boolean);
    for (const part of parts) {
      const tokenHit = byExactNis.get(part);
      if (tokenHit) {
        return {
          file,
          status: 'matched_nisn',
          matchedStudent: tokenHit,
        };
      }
    }

    // 2b. Longest-NISN substring match (for NISNs >= 4 chars embedded without delimiters)
    for (const s of studentsByNisDesc) {
      const nisCompact = normalizeCompactToken(s.nis);
      if (nisCompact.length >= 4 && stemCompact.includes(nisCompact)) {
        return {
          file,
          status: 'matched_nisn',
          matchedStudent: s,
        };
      }
    }

    // 3. Exact normalized student name match
    const exactNameHit = byNormalizedName.get(stemSpaced);
    if (exactNameHit) {
      return {
        file,
        status: 'matched_name',
        matchedStudent: exactNameHit,
      };
    }

    // 3b. Compact name match (e.g. "AhmadFauzi.jpg")
    for (const s of students) {
      const compactName = normalizeCompactToken(s.nama);
      if (compactName.length >= 4 && compactName === stemCompact) {
        return {
          file,
          status: 'matched_name',
          matchedStudent: s,
        };
      }
    }

    return {
      file,
      status: 'unmatched',
      matchedStudent: null,
      error: 'Nama file belum cocok dengan NISN atau Nama Siswa. Pilih siswa secara manual.',
    };
  });
}

export function isZipFileMeta(file: Pick<PhotoFileMeta, 'name' | 'type'>): boolean {
  const nameLower = (file.name || '').toLowerCase().trim();
  const mimeLower = (file.type || '').toLowerCase().trim();
  return (
    nameLower.endsWith('.zip') ||
    mimeLower === 'application/zip' ||
    mimeLower === 'application/x-zip-compressed' ||
    mimeLower === 'multipart/x-zip'
  );
}

export function guessImageMimeFromFilename(filename: string): string {
  const lower = filename.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  return '';
}

export interface ExtractedZipPhotoEntry {
  name: string;
  originalPath: string;
  type: string;
  size: number;
  bytes: Uint8Array;
}

export interface ZipExtractionSummary {
  entries: ExtractedZipPhotoEntry[];
  skippedNonImageCount: number;
}

/**
 * Extracts image entries from a ZIP archive (e.g., `foto_siswa.zip` containing `0114459934.jpg`).
 * Ignores folders, `__MACOSX/` entries, hidden `._*` metadata files, and non-image files.
 * Works identically in both browser and Node.js unit tests.
 */
export async function extractPhotoEntriesFromZip(
  zipInput: ArrayBuffer | Uint8Array | Blob
): Promise<ZipExtractionSummary> {
  const zip = await JSZip.loadAsync(zipInput);
  const entries: ExtractedZipPhotoEntry[] = [];
  let skippedNonImageCount = 0;

  const entryPaths = Object.keys(zip.files).sort((a, b) => a.localeCompare(b));
  for (const path of entryPaths) {
    const zipObj = zip.files[path];
    if (!zipObj || zipObj.dir) continue;

    // Skip macOS resource forks / hidden system metadata inside ZIPs
    const normalizedPath = path.replace(/\\/g, '/');
    const segments = normalizedPath.split('/').filter(Boolean);
    const baseName = segments[segments.length - 1] || '';
    if (
      !baseName ||
      baseName.startsWith('.') ||
      baseName.startsWith('._') ||
      segments.some((seg) => seg === '__MACOSX' || seg.startsWith('.'))
    ) {
      continue;
    }

    const mime = guessImageMimeFromFilename(baseName);
    if (!mime) {
      skippedNonImageCount += 1;
      continue;
    }

    const bytes = await zipObj.async('uint8array');
    entries.push({
      name: baseName,
      originalPath: normalizedPath,
      type: mime,
      size: bytes.byteLength,
      bytes,
    });
  }

  return { entries, skippedNonImageCount };
}

/**
 * Browser convenience wrapper that converts extracted ZIP image entries into real `File` objects
 * ready for `matchBulkPhotoFilesToStudents` and `processStudentPhotoFile`.
 */
export async function extractPhotoFilesFromZipFile(
  zipFile: File
): Promise<{ files: File[]; skippedNonImageCount: number }> {
  const { entries, skippedNonImageCount } = await extractPhotoEntriesFromZip(zipFile);
  const files = entries.map(
    (entry) => {
      const arrayBuf = entry.bytes.buffer.slice(
        entry.bytes.byteOffset,
        entry.bytes.byteOffset + entry.bytes.byteLength
      ) as ArrayBuffer;
      return new File([arrayBuf], entry.name, {
        type: entry.type,
        lastModified: zipFile.lastModified || Date.now(),
      });
    }
  );
  return { files, skippedNonImageCount };
}

/**
 * Validates (<= 300 KB, JPG/PNG/WEBP), center-crops to exact 2:3 (2 x 3 cm) ratio,
 * and returns a clean, compact JPEG data URL suitable for E-Cards & Firestore sync.
 */
export function processStudentPhotoFile(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const check = validateStudentPhotoFileMeta({
      name: file.name,
      type: file.type,
      size: file.size,
    });
    if (!check.ok) {
      reject(new Error(check.error));
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const rawUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawUrl) {
        reject(new Error('Gagal membaca file foto siswa.'));
        return;
      }

      const img = new Image();
      img.onload = () => {
        const naturalW = img.naturalWidth || img.width || STUDENT_PHOTO_OUTPUT_W;
        const naturalH = img.naturalHeight || img.height || STUDENT_PHOTO_OUTPUT_H;
        const crop = computeCenterCrop2x3(naturalW, naturalH);

        const canvas = document.createElement('canvas');
        canvas.width = STUDENT_PHOTO_OUTPUT_W;
        canvas.height = STUDENT_PHOTO_OUTPUT_H;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(rawUrl);
          return;
        }

        // Fill subtle studio backdrop so transparent PNG photos render cleanly on E-Cards
        ctx.fillStyle = '#F8FAFC';
        ctx.fillRect(0, 0, STUDENT_PHOTO_OUTPUT_W, STUDENT_PHOTO_OUTPUT_H);
        ctx.drawImage(
          img,
          crop.sx,
          crop.sy,
          crop.sw,
          crop.sh,
          0,
          0,
          STUDENT_PHOTO_OUTPUT_W,
          STUDENT_PHOTO_OUTPUT_H
        );

        const qualities = [0.86, 0.78, 0.68];
        for (const q of qualities) {
          const out = canvas.toDataURL('image/jpeg', q);
          if (out.length <= MAX_STUDENT_PHOTO_DATA_URL_CHARS) {
            resolve(out);
            return;
          }
        }
        resolve(canvas.toDataURL('image/jpeg', 0.6));
      };
      img.onerror = () => reject(new Error('File foto rusak atau format tidak valid.'));
      img.src = rawUrl;
    };
    reader.onerror = () => reject(new Error('Gagal membaca file foto siswa.'));
    reader.readAsDataURL(file);
  });
}

/**
 * Renders a subtle, refined Indonesian Kawung Batik pattern watermark onto an offscreen canvas
 * and returns a PNG data URL for embedding cleanly as the E-Card background in jsPDF.
 */
export function renderBatikBackgroundDataUrl(
  accentRgb: [number, number, number],
  widthPx = 680,
  heightPx = 300
): string | null {
  if (typeof document === 'undefined') return null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = widthPx;
    canvas.height = heightPx;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    const [r, g, b] = accentRgb;

    // Soft ivory-white base
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, widthPx, heightPx);

    // Subtle warm-tinted batik corner gradient wash
    const wash = ctx.createLinearGradient(0, 0, widthPx, heightPx);
    wash.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.045)`);
    wash.addColorStop(0.55, `rgba(${r}, ${g}, ${b}, 0.015)`);
    wash.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0.06)`);
    ctx.fillStyle = wash;
    ctx.fillRect(0, 0, widthPx, heightPx);

    // Draw traditional Indonesian Kawung geometric motif lattice
    const tile = 44;
    ctx.lineWidth = 1.1;

    for (let cy = 0; cy <= heightPx + tile; cy += tile) {
      for (let cx = 0; cx <= widthPx + tile; cx += tile) {
        // 4 Kawung petals radiating diagonally from center
        const angles = [Math.PI / 4, (3 * Math.PI) / 4, (5 * Math.PI) / 4, (7 * Math.PI) / 4];
        ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.11)`;
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.032)`;

        for (const angle of angles) {
          const px = cx + Math.cos(angle) * (tile * 0.27);
          const py = cy + Math.sin(angle) * (tile * 0.27);
          ctx.save();
          ctx.translate(px, py);
          ctx.rotate(angle);
          ctx.beginPath();
          ctx.ellipse(0, 0, tile * 0.22, tile * 0.115, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();

          // Inner seed dot ("isen-isen" Kawung)
          ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.12)`;
          ctx.beginPath();
          ctx.arc(tile * 0.06, 0, 1.4, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }

        // Center diamond jewel between 4 Kawung petals
        ctx.fillStyle = `rgba(${r}, ${g}, ${b}, 0.10)`;
        ctx.beginPath();
        ctx.moveTo(cx, cy - 3.2);
        ctx.lineTo(cx + 3.2, cy);
        ctx.lineTo(cx, cy + 3.2);
        ctx.lineTo(cx - 3.2, cy);
        ctx.closePath();
        ctx.fill();
      }
    }

    // Refined diagonal parang accent ribbon along bottom edge
    ctx.strokeStyle = `rgba(${r}, ${g}, ${b}, 0.085)`;
    ctx.lineWidth = 1.4;
    for (let x = -heightPx; x < widthPx + heightPx; x += 28) {
      ctx.beginPath();
      ctx.moveTo(x, heightPx);
      ctx.lineTo(x + 36, heightPx - 28);
      ctx.stroke();
    }

    return canvas.toDataURL('image/png');
  } catch {
    return null;
  }
}
