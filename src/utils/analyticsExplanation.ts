import type { AnalyticsPeriodType } from '../types';
import {
  evaluateAttendanceCategory,
  type ClassAnalyticsRow,
  type PeriodAnalyticsOverview,
} from './attendanceLogic';

export interface AttendanceComparisonExplanation {
  headline: string;
  formulaNote: string;
  colorLegend: string;
  dynamicSummary: string;
  interactionHint: string;
}

export interface ClassAttendanceExplanation {
  headline: string;
  legendNote: string;
  dynamicSummary: string;
  actionNote: string;
}

const PERIOD_SEQUENCE: AnalyticsPeriodType[] = [
  'harian',
  'mingguan',
  'bulanan',
  'semester',
  'tahunan',
];

function getPeriodScore(ov: PeriodAnalyticsOverview): number {
  return ov.skorKehadiranPct ?? ov.kehadiranPct;
}

function getClassScore(cls: ClassAnalyticsRow): number {
  return cls.skorKehadiranPct ?? cls.kehadiranPct;
}

export function buildAttendanceComparisonExplanation(
  overviews: Record<AnalyticsPeriodType, PeriodAnalyticsOverview>,
  selectedPeriod: AnalyticsPeriodType
): AttendanceComparisonExplanation {
  const selected = overviews[selectedPeriod];
  const populated = PERIOD_SEQUENCE.map((key) => overviews[key]).filter(
    (row) => row.totalTercatat > 0
  );

  let dynamicSummary =
    'Belum ada catatan presensi pada rentang periode yang dipilih. Setelah siswa melakukan presensi, grafik akan membandingkan skor kehadiran secara adil berdasarkan ketepatan waktu.';

  if (populated.length > 0) {
    const highest = populated.reduce((best, cur) =>
      getPeriodScore(cur) > getPeriodScore(best) ? cur : best
    );
    const lowest = populated.reduce((worst, cur) =>
      getPeriodScore(cur) < getPeriodScore(worst) ? cur : worst
    );

    const selectedScore = getPeriodScore(selected);
    const selectedCategory = evaluateAttendanceCategory({
      hadir: selected.hadir,
      terlambat: selected.terlambat,
      sakit: selected.sakit,
      izin: selected.izin,
      alpa: selected.alpa,
      belumPresensi: selected.belumPresensi,
      hariAktif: selected.period === 'harian' ? 1 : selected.activeDays,
      totalTercatat: selected.totalTercatat,
      denom: selected.targetPresensi || selected.totalTercatat,
      skorKehadiranPct: selectedScore,
      tepatWaktuPct: selected.tepatWaktuPct,
      penalizedIzinDays: selected.penalizedIzinDays,
      penalizedSakitDays: selected.penalizedSakitDays,
    });

    const activePart =
      selected.totalTercatat > 0
        ? `Periode ${selected.shortLabel} mencatat skor kehadiran ${selectedScore}% (${selectedCategory.label}) dari target ${selected.targetPresensi} presensi (${selected.totalSiswa} siswa × ${selected.period === 'harian' ? 1 : selected.activeDays} hari aktif): ${selected.hadir} hadir tepat waktu, ${selected.terlambat} terlambat, ${selected.sakit} sakit, ${selected.izin} izin, ${selected.alpa} alpa, dan ${selected.belumPresensi} belum presensi / tanpa catatan.`
        : `Periode ${selected.shortLabel} belum memiliki catatan presensi.`;

    if (populated.length === 1) {
      dynamicSummary = activePart;
    } else if (getPeriodScore(highest) === getPeriodScore(lowest)) {
      dynamicSummary = `${activePart} Seluruh periode yang memiliki data saat ini stabil di skor ${getPeriodScore(
        highest
      )}%.`;
    } else {
      const gap = getPeriodScore(highest) - getPeriodScore(lowest);
      dynamicSummary = `${activePart} Skor tertinggi tercatat pada periode ${highest.shortLabel} (${getPeriodScore(
        highest
      )}%) dan terendah pada periode ${lowest.shortLabel} (${getPeriodScore(
        lowest
      )}%, selisih ${gap} poin).`;
    }
  }

  return {
    headline: 'Cara Membaca Perbandingan Skor Kehadiran',
    formulaNote:
      'Pembagi = Total Hari Sekolah Aktif pada periode (untuk kelas/sekolah: Jumlah Siswa × Hari Sekolah Aktif). Bobot: Hadir Tepat Waktu (100%), Izin ≤ 7×/bulan & Sakit ≤ 7 hari berturut-turut (100%), Terlambat, Izin lebih dari 7 kali dalam sebulan, dan Sakit lebih dari 7 hari berturut-turut (50%), Alpa (0%), serta Belum Presensi / Tanpa Catatan pada hari sekolah aktif (0%).',
    colorLegend:
      'Hijau: Sangat Baik (tepat waktu ≥ 90%, tanpa Alpa & tanpa hari kosong) · Biru: Baik (skor & tepat waktu ≥ 75%, tanpa Alpa) · Kuning: Cukup (skor ≥ 60%, tepat waktu > terlambat) · Oranye: Kurang Baik (Terlambat dominan, Alpa > 10%, Izin > 7×/bulan, Sakit > 7 hr, atau banyak tanpa catatan) · Merah: Perlu Perhatian (skor < 40% atau Alpa ≥ 30%).',
    dynamicSummary,
    interactionHint:
      'Klik salah satu batang periode (Harian, Mingguan, Bulanan, Semester, atau Tahunan) untuk melihat rincian distribusi status, jumlah tanpa catatan, dan daftar kategori siswa.',
  };
}

export function buildClassAttendanceExplanation(
  classAnalytics: ClassAnalyticsRow[],
  selectedOverview: PeriodAnalyticsOverview
): ClassAttendanceExplanation {
  const periodName = selectedOverview.shortLabel;
  const activeClasses = classAnalytics.filter((c) => c.totalTercatat > 0 || c.targetPresensi > 0);

  let dynamicSummary = `Belum ada catatan presensi kelas pada periode ${periodName} (${selectedOverview.subtitle}).`;
  let actionNote =
    'Data perbandingan antarkelas akan muncul otomatis setelah presensi masuk tercatat.';

  if (activeClasses.length > 0 && selectedOverview.totalTercatat > 0) {
    const sorted = [...activeClasses].sort(
      (a, b) =>
        getClassScore(b) - getClassScore(a) ||
        b.tepatWaktuPct - a.tepatWaktuPct ||
        b.totalTercatat - a.totalTercatat
    );
    const topClass = sorted[0];
    const bottomClass = sorted[sorted.length - 1];
    const avgPct = Math.round(
      activeClasses.reduce((sum, item) => sum + getClassScore(item), 0) / activeClasses.length
    );
    const lowTierClasses = activeClasses.filter((c) => {
      const cat = evaluateAttendanceCategory({
        hadir: c.hadir,
        terlambat: c.terlambat,
        sakit: c.sakit,
        izin: c.izin,
        alpa: c.alpa,
        belumPresensi: c.belumPresensi,
        hariAktif: c.activeDays,
        totalTercatat: c.totalTercatat,
        denom: c.targetPresensi || c.totalTercatat,
        skorKehadiranPct: getClassScore(c),
        tepatWaktuPct: c.tepatWaktuPct,
        penalizedIzinDays: c.penalizedIzinDays,
        penalizedSakitDays: c.penalizedSakitDays,
      });
      return cat.tier === 'kurang_baik' || cat.tier === 'perlu_perhatian';
    });

    if (activeClasses.length === 1) {
      const cat = evaluateAttendanceCategory({
        hadir: topClass.hadir,
        terlambat: topClass.terlambat,
        sakit: topClass.sakit,
        izin: topClass.izin,
        alpa: topClass.alpa,
        belumPresensi: topClass.belumPresensi,
        hariAktif: topClass.activeDays,
        totalTercatat: topClass.totalTercatat,
        denom: topClass.targetPresensi || topClass.totalTercatat,
        skorKehadiranPct: getClassScore(topClass),
        tepatWaktuPct: topClass.tepatWaktuPct,
        penalizedIzinDays: topClass.penalizedIzinDays,
        penalizedSakitDays: topClass.penalizedSakitDays,
      });
      dynamicSummary = `Pada periode ${periodName}, kelas ${topClass.kelas} mencatat skor kehadiran ${getClassScore(
        topClass
      )}% (${cat.label}, target ${topClass.targetPresensi} presensi) dengan rincian H:${topClass.hadir}, T:${topClass.terlambat}, S:${topClass.sakit}, I:${topClass.izin}, A:${topClass.alpa}, Tanpa Catatan:${topClass.belumPresensi}.`;
    } else {
      dynamicSummary = `Rata-rata skor kehadiran dari ${activeClasses.length} kelas pada periode ${periodName} adalah ${avgPct}%. Kelas tertinggi adalah ${topClass.kelas} (${getClassScore(
        topClass
      )}%, tepat waktu ${topClass.tepatWaktuPct}%), sedangkan kelas terendah adalah ${bottomClass.kelas} (${getClassScore(
        bottomClass
      )}%)${bottomClass.belumPresensi ? ` dengan ${bottomClass.belumPresensi} tanpa catatan` : ''}.`;
    }

    if (lowTierClasses.length > 0) {
      const names = lowTierClasses
        .slice(0, 3)
        .map((c) => `${c.kelas} (${getClassScore(c)}%)`)
        .join(', ');
      actionNote = `Terdapat ${lowTierClasses.length} kelas pada kategori Kurang Baik / Perlu Perhatian: ${names}. Pastikan wali kelas melengkapi status Sakit/Izin/Alpa bagi siswa yang belum presensi agar data kehadiran akurat.`;
    } else {
      actionNote = `Seluruh ${activeClasses.length} kelas berada pada kategori Cukup hingga Sangat Baik. Terus dorong siswa hadir tepat waktu agar mencapai kategori Sangat Baik (≥ 90% tanpa hari kosong).`;
    }
  }

  return {
    headline: `Cara Membaca Skor Kehadiran per Kelas (${periodName})`,
    legendNote:
      'Skor kelas dihitung terhadap total target presensi (Jumlah Siswa × Hari Sekolah Aktif). Siswa yang belum presensi pada hari sekolah aktif otomatis masuk hitungan Tanpa Catatan (0%) dan menurunkan persentase kelas. H = Hadir tepat waktu (100%), T = Terlambat (50%), S = Sakit (100%, Sakit > 7 hari berturut-turut dinilai 50%), I = Izin (100%, Izin > 7×/bulan dinilai 50%), A = Alpa (0%).',
    dynamicSummary,
    actionNote,
  };
}
