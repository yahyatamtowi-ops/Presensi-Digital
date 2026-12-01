import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  FolderArchive,
  ImagePlus,
  Loader2,
  Trash2,
  Upload,
  UserRound,
  X,
} from 'lucide-react';
import type { Student } from '../types';
import { resolveItemAcademicYear } from '../utils/attendanceLogic';
import {
  extractPhotoFilesFromZipFile,
  formatKbLabel,
  isZipFileMeta,
  matchBulkPhotoFilesToStudents,
  MAX_STUDENT_PHOTO_KB,
  processStudentPhotoFile,
  type BulkPhotoMatchStatus,
} from '../utils/studentPhoto';

interface BulkPhotoUploadModalProps {
  open: boolean;
  students: Student[];
  activeAcademicYear: string;
  onClose: () => void;
  onSaveBatch: (
    updates: Array<{ nis: string; tahun_ajaran?: string; foto_siswa: string }>
  ) => void;
}

interface StagedPhotoRow {
  id: string;
  file: File;
  previewUrl: string | null;
  status: BulkPhotoMatchStatus;
  assignedStudentKey: string; // `${tahun_ajaran}|${nis}` or ''
  error?: string;
}

function makeStudentOptionKey(student: Student, fallbackYear: string): string {
  const yr = resolveItemAcademicYear(student.tahun_ajaran, fallbackYear);
  return `${yr}|${student.nis.trim().toLowerCase()}`;
}

export function BulkPhotoUploadModal({
  open,
  students,
  activeAcademicYear,
  onClose,
  onSaveBatch,
}: BulkPhotoUploadModalProps) {
  const [rows, setRows] = useState<StagedPhotoRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [extractingZip, setExtractingZip] = useState(false);
  const [zipSummaryNotice, setZipSummaryNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const sortedStudents = useMemo(
    () =>
      [...students].sort(
        (a, b) => a.kelas.localeCompare(b.kelas) || a.nama.localeCompare(b.nama)
      ),
    [students]
  );

  const studentByKey = useMemo(() => {
    const map = new Map<string, Student>();
    for (const s of students) {
      map.set(makeStudentOptionKey(s, activeAcademicYear), s);
    }
    return map;
  }, [students, activeAcademicYear]);

  // Revoke object URLs on unmount or close
  useEffect(() => {
    return () => {
      for (const r of rows) {
        if (r.previewUrl) URL.revokeObjectURL(r.previewUrl);
      }
    };
  }, [rows]);

  function clearAllRows() {
    for (const r of rows) {
      if (r.previewUrl) URL.revokeObjectURL(r.previewUrl);
    }
    setRows([]);
    setZipSummaryNotice(null);
    setSaveError(null);
  }

  function handleClose() {
    if (saving || extractingZip) return;
    clearAllRows();
    onClose();
  }

  async function handleSelectFiles(e: React.ChangeEvent<HTMLInputElement>) {
    const selectedFiles = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (selectedFiles.length === 0) return;
    setSaveError(null);

    const expandedFiles: File[] = [];
    const zipNames: string[] = [];
    let zipExtractedTotal = 0;
    let zipSkippedNonImage = 0;

    const hasZip = selectedFiles.some((f) => isZipFileMeta(f));
    if (hasZip) {
      setExtractingZip(true);
    }

    try {
      for (const file of selectedFiles) {
        if (isZipFileMeta(file)) {
          zipNames.push(file.name);
          const { files: extracted, skippedNonImageCount } =
            await extractPhotoFilesFromZipFile(file);
          expandedFiles.push(...extracted);
          zipExtractedTotal += extracted.length;
          zipSkippedNonImage += skippedNonImageCount;
        } else {
          expandedFiles.push(file);
        }
      }

      if (hasZip && zipExtractedTotal === 0 && expandedFiles.length === 0) {
        setSaveError(
          `File ZIP "${zipNames.join(', ')}" tidak berisi file foto JPG/PNG/WEBP.`
        );
        return;
      }

      const matched = matchBulkPhotoFilesToStudents(expandedFiles, students);

      if (hasZip) {
        const nisnMatches = matched.filter((m) => m.status === 'matched_nisn').length;
        const skippedText =
          zipSkippedNonImage > 0
            ? ` · ${zipSkippedNonImage} file non-gambar dilewati`
            : '';
        setZipSummaryNotice(
          `Arsip ZIP (${zipNames.join(', ')}): ${zipExtractedTotal} foto diekstrak · ${nisnMatches} cocok otomatis dengan NISN${skippedText}.`
        );
      }

      const nextRows: StagedPhotoRow[] = matched.map((item, idx) => {
        const isValidFile =
          item.status !== 'oversized' && item.status !== 'invalid_type';
        return {
          id: `${Date.now()}_${idx}_${item.file.name}`,
          file: item.file,
          previewUrl: isValidFile ? URL.createObjectURL(item.file) : null,
          status: item.status,
          assignedStudentKey: item.matchedStudent
            ? makeStudentOptionKey(item.matchedStudent, activeAcademicYear)
            : '',
          error: item.error,
        };
      });

      setRows((prev) => [...prev, ...nextRows]);
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? `Gagal membaca arsip ZIP: ${err.message}`
          : 'File ZIP rusak atau tidak dapat diekstrak.'
      );
    } finally {
      setExtractingZip(false);
    }
  }

  function handleReassignStudent(rowId: string, nextKey: string) {
    setRows((prev) =>
      prev.map((row) =>
        row.id === rowId
          ? {
              ...row,
              assignedStudentKey: nextKey,
              status: nextKey ? 'matched_nisn' : 'unmatched',
              error: nextKey ? undefined : 'Pilih siswa untuk menyimpan foto ini.',
            }
          : row
      )
    );
  }

  function handleRemoveRow(rowId: string) {
    setRows((prev) => {
      const target = prev.find((r) => r.id === rowId);
      if (target?.previewUrl) URL.revokeObjectURL(target.previewUrl);
      return prev.filter((r) => r.id !== rowId);
    });
  }

  const readyRows = useMemo(
    () =>
      rows.filter(
        (r) =>
          r.status !== 'oversized' &&
          r.status !== 'invalid_type' &&
          Boolean(r.assignedStudentKey) &&
          studentByKey.has(r.assignedStudentKey)
      ),
    [rows, studentByKey]
  );

  const rejectedCount = useMemo(
    () =>
      rows.filter((r) => r.status === 'oversized' || r.status === 'invalid_type')
        .length,
    [rows]
  );

  const unmatchedCount = useMemo(
    () =>
      rows.filter(
        (r) =>
          r.status !== 'oversized' &&
          r.status !== 'invalid_type' &&
          !r.assignedStudentKey
      ).length,
    [rows]
  );

  async function handleSaveAll() {
    if (readyRows.length === 0) return;
    setSaving(true);
    setSaveError(null);
    try {
      const updates: Array<{
        nis: string;
        tahun_ajaran?: string;
        foto_siswa: string;
      }> = [];

      for (const row of readyRows) {
        const student = studentByKey.get(row.assignedStudentKey);
        if (!student) continue;
        const dataUrl = await processStudentPhotoFile(row.file);
        updates.push({
          nis: student.nis,
          tahun_ajaran: resolveItemAcademicYear(
            student.tahun_ajaran,
            activeAcademicYear
          ),
          foto_siswa: dataUrl,
        });
      }

      if (updates.length > 0) {
        onSaveBatch(updates);
        clearAllRows();
        onClose();
      }
    } catch (err) {
      setSaveError(
        err instanceof Error
          ? err.message
          : 'Terjadi kesalahan saat memproses foto siswa.'
      );
    } finally {
      setSaving(false);
    }
  }

  if (!open) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="bulk-photo-modal-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-900/55 backdrop-blur-[1px]"
    >
      <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-2xl shadow-xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="px-5 sm:px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h2
              id="bulk-photo-modal-title"
              className="text-base font-semibold text-slate-900"
            >
              Upload Foto Siswa Kolektif (2×3 cm)
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Unggah file <span className="font-mono font-semibold">.ZIP</span> berisi foto siswa
              bernama <span className="font-mono font-semibold">NISN</span> (atau pilih beberapa foto
              sekaligus). Sistem otomatis mencocokkan ke NISN masing-masing · Maks.{' '}
              <span className="font-semibold text-slate-700">{MAX_STUDENT_PHOTO_KB} KB</span> per
              foto.
            </p>
          </div>
          <button
            type="button"
            onClick={handleClose}
            aria-label="Tutup modal upload foto kolektif"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 shrink-0"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
          <label className="flex flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-slate-300 bg-slate-50/60 hover:border-indigo-400 hover:bg-indigo-50/30 transition-colors p-5 cursor-pointer text-center">
            {extractingZip ? (
              <Loader2 className="h-7 w-7 text-indigo-600 animate-spin" aria-hidden="true" />
            ) : (
              <div className="flex items-center gap-2 text-indigo-600">
                <FolderArchive className="h-6 w-6" aria-hidden="true" />
                <ImagePlus className="h-6 w-6" aria-hidden="true" />
              </div>
            )}
            <div>
              <p className="text-sm font-semibold text-slate-800">
                {extractingZip
                  ? 'Mengekstrak arsip ZIP & mencocokkan NISN...'
                  : 'Upload File ZIP (Nama Foto = NISN) atau Pilih Beberapa Foto'}
              </p>
              <p className="text-xs text-slate-500 mt-0.5">
                Contoh isi ZIP: <span className="font-mono">0114459934.jpg</span>,{' '}
                <span className="font-mono">0116520662.png</span> · Format ZIP / JPG / PNG / WEBP ·
                Maks. {MAX_STUDENT_PHOTO_KB} KB per foto
              </p>
            </div>
            <input
              data-testid="bulk-photo-file-input"
              type="file"
              multiple
              disabled={extractingZip}
              accept=".zip,application/zip,application/x-zip-compressed,image/jpeg,image/png,image/webp"
              onChange={(e) => void handleSelectFiles(e)}
              className="sr-only"
            />
          </label>

          {zipSummaryNotice && (
            <div
              data-testid="bulk-zip-summary"
              className="p-3 rounded-xl border border-indigo-200 bg-indigo-50/70 text-xs font-medium text-indigo-800 flex items-start gap-2"
            >
              <FolderArchive className="h-4 w-4 shrink-0 mt-0.5 text-indigo-600" aria-hidden="true" />
              <span>{zipSummaryNotice}</span>
            </div>
          )}

          {saveError && (
            <div
              role="alert"
              className="p-3 rounded-xl border border-rose-200 bg-rose-50 text-xs font-medium text-rose-700 flex items-start gap-2"
            >
              <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" aria-hidden="true" />
              <span>{saveError}</span>
            </div>
          )}

          {rows.length > 0 && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200 bg-slate-50 px-3.5 py-2.5 text-xs">
                <div className="flex flex-wrap items-center gap-3">
                  <span className="font-semibold text-emerald-700 font-mono tabular-nums">
                    Siap simpan: {readyRows.length}
                  </span>
                  {unmatchedCount > 0 && (
                    <span className="font-semibold text-amber-700 font-mono tabular-nums">
                      Perlu pilih manual: {unmatchedCount}
                    </span>
                  )}
                  {rejectedCount > 0 && (
                    <span className="font-semibold text-rose-700 font-mono tabular-nums">
                      Ditolak (&gt;{MAX_STUDENT_PHOTO_KB} KB / format): {rejectedCount}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={clearAllRows}
                  className="text-[11px] font-semibold text-slate-500 hover:text-rose-600"
                >
                  Bersihkan Daftar
                </button>
              </div>

              <div className="divide-y divide-slate-100 rounded-xl border border-slate-200 overflow-hidden">
                {rows.map((row) => {
                  const isRejected =
                    row.status === 'oversized' || row.status === 'invalid_type';
                  const assignedStudent = row.assignedStudentKey
                    ? studentByKey.get(row.assignedStudentKey)
                    : undefined;

                  return (
                    <div
                      key={row.id}
                      data-testid="bulk-photo-row"
                      className={`p-3 flex items-center gap-3 ${
                        isRejected ? 'bg-rose-50/40' : 'bg-white'
                      }`}
                    >
                      {/* 2x3 Preview Thumbnail */}
                      <div className="w-10 h-[60px] rounded-md border border-slate-200 bg-slate-100 overflow-hidden shrink-0 flex items-center justify-center">
                        {row.previewUrl ? (
                          <img
                            src={row.previewUrl}
                            alt={row.file.name}
                            className="w-full h-full object-cover"
                          />
                        ) : (
                          <UserRound className="h-5 w-5 text-rose-400" aria-hidden="true" />
                        )}
                      </div>

                      {/* File & Assignment Info */}
                      <div className="flex-1 min-w-0 space-y-1">
                        <div className="flex items-center gap-2 min-w-0">
                          <p className="text-xs font-semibold text-slate-900 truncate">
                            {row.file.name}
                          </p>
                          <span
                            className={`text-[10px] font-mono tabular-nums px-1.5 py-0.5 rounded shrink-0 ${
                              row.status === 'oversized'
                                ? 'bg-rose-100 text-rose-700 font-bold'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {formatKbLabel(row.file.size)}
                          </span>
                        </div>

                        {isRejected ? (
                          <p className="text-[11px] font-medium text-rose-700 flex items-center gap-1">
                            <AlertCircle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                            <span>{row.error}</span>
                          </p>
                        ) : (
                          <div className="flex flex-col sm:flex-row sm:items-center gap-1.5">
                            <select
                              aria-label={`Pilih siswa untuk file ${row.file.name}`}
                              value={row.assignedStudentKey}
                              onChange={(e) =>
                                handleReassignStudent(row.id, e.target.value)
                              }
                              className={`flex-1 rounded-lg border px-2.5 py-1.5 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500/20 ${
                                assignedStudent
                                  ? 'border-emerald-200 bg-emerald-50/40 text-slate-900'
                                  : 'border-amber-300 bg-amber-50/60 text-slate-800'
                              }`}
                            >
                              <option value="">-- Pilih Siswa Tujuan --</option>
                              {sortedStudents.map((s) => {
                                const key = makeStudentOptionKey(s, activeAcademicYear);
                                return (
                                  <option key={key} value={key}>
                                    {s.nis} — {s.nama} ({s.kelas})
                                  </option>
                                );
                              })}
                            </select>
                            {assignedStudent && (
                              <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-700 shrink-0">
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>
                                  {row.status === 'matched_nisn' ? 'Cocok NISN' : 'Cocok'}
                                </span>
                              </span>
                            )}
                          </div>
                        )}
                      </div>

                      <button
                        type="button"
                        onClick={() => handleRemoveRow(row.id)}
                        aria-label={`Hapus ${row.file.name} dari antrean`}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 shrink-0"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 sm:px-6 py-4 border-t border-slate-100 bg-white flex flex-wrap items-center justify-between gap-3 shrink-0">
          <p className="text-[11px] text-slate-500">
            Foto otomatis disesuaikan proporsional ke rasio 2×3 cm agar pas di Kartu Tanda Siswa.
          </p>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={handleClose}
              disabled={saving}
              className="px-4 py-2 rounded-xl border border-slate-200 text-xs sm:text-sm font-medium text-slate-700 hover:bg-slate-50"
            >
              Batal
            </button>
            <button
              type="button"
              data-testid="btn-save-bulk-photos"
              disabled={readyRows.length === 0 || saving}
              onClick={() => void handleSaveAll()}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs sm:text-sm font-semibold hover:bg-indigo-700 disabled:opacity-50"
            >
              <Upload className="h-4 w-4" aria-hidden="true" />
              <span>
                {saving
                  ? 'Menyimpan...'
                  : `Simpan ${readyRows.length} Foto Siswa`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
