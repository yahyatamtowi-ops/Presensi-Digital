import {
  BarChart3,
  BookOpen,
  BookOpenCheck,
  CalendarDays,
  CalendarRange,
  ClipboardList,
  LayoutDashboard,
  QrCode,
  Settings,
  UserCheck,
  Users,
} from 'lucide-react';
import type { TabId } from '../types';

const TAB_LOADING_META: Record<
  TabId,
  { label: string; subtitle: string; Icon: typeof LayoutDashboard }
> = {
  scan: {
    label: 'Scan QR Presensi',
    subtitle: 'Menyiapkan pemindai QR & data kehadiran hari ini...',
    Icon: QrCode,
  },
  dashboard: {
    label: 'Dashboard',
    subtitle: 'Menyiapkan ringkasan kehadiran & statistik harian...',
    Icon: LayoutDashboard,
  },
  kehadiran_guru: {
    label: 'Kehadiran Guru',
    subtitle: 'Memuat pantauan jam pelajaran & kehadiran guru...',
    Icon: UserCheck,
  },
  siswa: {
    label: 'Data Siswa',
    subtitle: 'Memuat daftar siswa & kartu pelajar elektronik...',
    Icon: Users,
  },
  rekap: {
    label: 'Rekap & Export',
    subtitle: 'Menyiapkan tabel rekapitulasi & ekspor laporan...',
    Icon: ClipboardList,
  },
  daftar_pelajaran: {
    label: 'Daftar Pelajaran',
    subtitle: 'Memuat jadwal mengajar & daftar mata pelajaran...',
    Icon: BookOpenCheck,
  },
  mapel: {
    label: 'Presensi Mapel',
    subtitle: 'Menyiapkan lembar presensi per mata pelajaran...',
    Icon: BookOpen,
  },
  jadwal: {
    label: 'Mapel & Jadwal',
    subtitle: 'Memuat master mata pelajaran & jadwal guru...',
    Icon: CalendarDays,
  },
  pengaturan_jadwal: {
    label: 'Pengaturan Jadwal',
    subtitle: 'Menyiapkan matriks jadwal, bel, & jam istirahat...',
    Icon: CalendarRange,
  },
  analisis: {
    label: 'Analisis Kehadiran',
    subtitle: 'Menghitung tren & persentase kehadiran siswa...',
    Icon: BarChart3,
  },
  pengaturan: {
    label: 'Pengaturan',
    subtitle: 'Memuat konfigurasi sekolah, akun, & sinkronisasi...',
    Icon: Settings,
  },
};

interface MenuTransitionLoaderProps {
  targetTab: TabId | null;
}

/**
 * Crisp, non-blocking menu transition loading animation:
 * - Slim top accent progress bar
 * - Clean skeleton shimmer + centered menu loading card so heavy tabs mount smoothly
 */
export function MenuTransitionLoader({ targetTab }: MenuTransitionLoaderProps) {
  if (!targetTab) return null;

  const meta = TAB_LOADING_META[targetTab] ?? TAB_LOADING_META.dashboard;
  const Icon = meta.Icon;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label={`Memuat menu ${meta.label}`}
      data-testid="menu-transition-loader"
      className="relative"
    >
      {/* Top sweeping progress bar */}
      <div className="fixed inset-x-0 top-0 z-[70] h-[3px] overflow-hidden bg-indigo-100 pointer-events-none">
        <div className="h-full w-full bg-indigo-600 animate-menu-progress" />
      </div>

      {/* Smooth skeleton layout preview */}
      <div className="space-y-5 animate-menu-fade-in py-2">
        {/* Centered loading header */}
        <div className="flex flex-col items-center justify-center rounded-2xl border border-slate-200 bg-white px-6 py-8 shadow-sm">
          <div className="relative flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 shadow-inner">
            <span
              className="absolute inset-0 rounded-2xl border-2 border-indigo-200 border-t-[color:var(--theme-600)] animate-spin"
              aria-hidden="true"
            />
            <Icon className="h-5 w-5" aria-hidden="true" />
          </div>
          <p className="mt-3.5 text-sm font-bold tracking-tight text-slate-800">
            Memuat {meta.label}...
          </p>
          <p className="mt-1 text-xs text-slate-500 text-center max-w-sm">
            {meta.subtitle}
          </p>
          <div className="mt-4 h-1.5 w-44 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full w-full rounded-full bg-indigo-600 animate-menu-progress" />
          </div>
        </div>

        {/* Lightweight skeleton cards matching app grid rhythm */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3" aria-hidden="true">
          {[0, 1, 2].map((idx) => (
            <div
              key={idx}
              className="rounded-2xl border border-slate-200 bg-white p-4 shadow-xs"
            >
              <div className="flex items-center justify-between">
                <div className="h-3 w-24 rounded-md bg-slate-200 animate-pulse" />
                <div className="h-7 w-7 rounded-xl bg-slate-100 animate-pulse" />
              </div>
              <div className="mt-3 h-6 w-20 rounded-md bg-slate-200 animate-pulse" />
              <div className="mt-2 h-2.5 w-32 rounded-md bg-slate-100 animate-pulse" />
            </div>
          ))}
        </div>

        <div
          className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs space-y-3"
          aria-hidden="true"
        >
          <div className="h-4 w-44 rounded-md bg-slate-200 animate-pulse" />
          <div className="h-3 w-full rounded-md bg-slate-100 animate-pulse" />
          <div className="h-3 w-5/6 rounded-md bg-slate-100 animate-pulse" />
          <div className="h-3 w-2/3 rounded-md bg-slate-100 animate-pulse" />
        </div>
      </div>
    </div>
  );
}
