import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Clock,
  LayoutGrid,
  Search,
  Table2,
  UserCheck,
  Users,
} from 'lucide-react';
import type {
  SchoolSettings,
  Student,
  SubjectAttendanceRecord,
  TeacherSchedule,
  TimetableConfig,
  UserAccount,
} from '../types';
import { getTodayDateString } from '../utils/attendanceLogic';
import { formatSemesterLabel, normalizeSemester } from '../utils/subjectAttendance';
import {
  buildTeacherPresenceMonitorReport,
  type MonitoredLessonSession,
  type TeacherSessionPresenceStatus,
} from '../utils/teacherPresenceMonitor';

interface TeacherPresenceMonitorViewProps {
  settings: SchoolSettings;
  accounts: UserAccount[];
  students: Student[];
  schedules: TeacherSchedule[];
  subjectRecords: SubjectAttendanceRecord[];
  activeTimetableConfig: TimetableConfig | null;
}

type StatusFilterValue = 'all' | TeacherSessionPresenceStatus;
type MonitorLayoutMode = 'period_matrix' | 'detail_table';

function getCurrentHHMM(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

function formatIndonesianDateHeader(dateIso: string): string {
  const m = dateIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return dateIso;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.toLocaleDateString('id-ID', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function getNearestWeekdayDateISO(fromDateIso: string, targetDayIndex: number): string {
  // targetDayIndex: 1 = Senin .. 7 = Minggu
  const m = fromDateIso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const base = m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date();
  const currentDay = base.getDay(); // 0=Sun..6=Sat
  const diff = targetDayIndex - (currentDay === 0 ? 7 : currentDay);
  base.setDate(base.getDate() + diff);
  const y = base.getFullYear();
  const mo = String(base.getMonth() + 1).padStart(2, '0');
  const da = String(base.getDate()).padStart(2, '0');
  return `${y}-${mo}-${da}`;
}

export function TeacherPresenceMonitorView({
  settings,
  accounts,
  students,
  schedules,
  subjectRecords,
  activeTimetableConfig,
}: TeacherPresenceMonitorViewProps) {
  const todayDate = getTodayDateString();
  const [selectedDate, setSelectedDate] = useState<string>(todayDate);
  const [nowTimeHHMM, setNowTimeHHMM] = useState<string>(() => getCurrentHHMM());
  const [statusFilter, setStatusFilter] = useState<StatusFilterValue>('all');
  const [selectedPeriod, setSelectedPeriod] = useState<string>('ALL');
  const [selectedClass, setSelectedClass] = useState<string>('ALL');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [layoutMode, setLayoutMode] = useState<MonitorLayoutMode>('period_matrix');

  // Keep live clock updated every 30s so active/empty periods stay accurate automatically
  useEffect(() => {
    const id = window.setInterval(() => {
      setNowTimeHHMM(getCurrentHHMM());
    }, 30_000);
    return () => window.clearInterval(id);
  }, []);

  const activeSemester = normalizeSemester(settings.semester, 'ganjil');

  const report = useMemo(
    () =>
      buildTeacherPresenceMonitorReport({
        selectedDate,
        todayDate,
        nowTimeHHMM,
        activeAcademicYear: settings.tahun_ajaran,
        activeSemester,
        schedules,
        subjectRecords,
        students,
        accounts,
        timetableConfig: activeTimetableConfig,
      }),
    [
      selectedDate,
      todayDate,
      nowTimeHHMM,
      settings.tahun_ajaran,
      activeSemester,
      schedules,
      subjectRecords,
      students,
      accounts,
      activeTimetableConfig,
    ]
  );

  // Reset period/class filter when date switches and previous selection is absent
  useEffect(() => {
    if (
      selectedPeriod !== 'ALL' &&
      !report.periodGroups.some((g) => String(g.jamKe) === selectedPeriod)
    ) {
      setSelectedPeriod('ALL');
    }
    if (
      selectedClass !== 'ALL' &&
      !report.allScheduledClasses.includes(selectedClass)
    ) {
      setSelectedClass('ALL');
    }
  }, [report.periodGroups, report.allScheduledClasses, selectedPeriod, selectedClass]);

  const matchesFilters = (session: MonitoredLessonSession): boolean => {
    if (statusFilter !== 'all' && session.status !== statusFilter) return false;
    if (selectedClass !== 'ALL' && session.kelas !== selectedClass) return false;
    if (searchQuery.trim()) {
      const q = searchQuery.trim().toLowerCase();
      const hay = `${session.kelas} ${session.mata_pelajaran} ${session.teacher_name}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  };

  const filteredPeriodGroups = useMemo(() => {
    return report.periodGroups
      .filter((g) => selectedPeriod === 'ALL' || String(g.jamKe) === selectedPeriod)
      .map((g) => {
        const filteredSessions = g.sessions.filter(matchesFilters);
        return {
          ...g,
          sessions: filteredSessions,
          emptySessions: filteredSessions.filter((s) => s.status === 'kosong'),
          attendedSessions: filteredSessions.filter((s) => s.status === 'hadir'),
          upcomingSessions: filteredSessions.filter((s) => s.status === 'belum_mulai'),
        };
      })
      .filter((g) => g.sessions.length > 0);
  }, [report.periodGroups, selectedPeriod, statusFilter, selectedClass, searchQuery]);

  const filteredSessions = useMemo(() => {
    return report.sessions.filter((s) => {
      if (selectedPeriod !== 'ALL') {
        const jp = Number(selectedPeriod);
        if (jp < s.jamKeStart || jp > s.jamKeEnd) return false;
      }
      return matchesFilters(s);
    });
  }, [report.sessions, selectedPeriod, statusFilter, selectedClass, searchQuery]);

  const dateHeaderLabel = formatIndonesianDateHeader(selectedDate);

  return (
    <div data-testid="teacher-presence-monitor-view" className="space-y-5">
      {/* KPI Summary Strip — 4 Equal Columns */}
      <section
        aria-label="Ringkasan pemantauan kehadiran guru"
        className="grid grid-cols-2 lg:grid-cols-4 gap-3.5"
      >
        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Total Sesi Jadwal</span>
            <Calendar className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
          </div>
          <p
            data-testid="monitor-kpi-total"
            className="mt-2 text-2xl font-bold text-slate-900 font-mono tabular-nums"
          >
            {report.kpis.totalSessions}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {report.kpis.uniqueTeachersScheduled} guru terjadwal · {report.dayName}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-emerald-200/80 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-emerald-700">Guru Sudah Presensi</span>
            <UserCheck className="h-4 w-4 text-emerald-600 shrink-0" aria-hidden="true" />
          </div>
          <p
            data-testid="monitor-kpi-attended"
            className="mt-2 text-2xl font-bold text-emerald-700 font-mono tabular-nums"
          >
            {report.kpis.attendedSessions}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {report.kpis.uniqueTeachersAttended} dari {report.kpis.uniqueTeachersScheduled} guru aktif
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-rose-200/90 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-rose-700">Kelas Kosong</span>
            <AlertTriangle className="h-4 w-4 text-rose-600 shrink-0" aria-hidden="true" />
          </div>
          <p
            data-testid="monitor-kpi-empty"
            className="mt-2 text-2xl font-bold text-rose-700 font-mono tabular-nums"
          >
            {report.kpis.emptyClassSessions}
          </p>
          <p className="mt-1 text-xs text-rose-600/90 tabular-nums">
            {report.kpis.uniqueEmptyClassesCount > 0
              ? `${report.kpis.uniqueEmptyClassesCount} kelas belum ada presensi guru`
              : 'Tidak ada kelas kosong terdeteksi'}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/80 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.03)]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-medium text-slate-500">Belum Dimulai</span>
            <Clock className="h-4 w-4 text-slate-400 shrink-0" aria-hidden="true" />
          </div>
          <p
            data-testid="monitor-kpi-upcoming"
            className="mt-2 text-2xl font-bold text-slate-700 font-mono tabular-nums"
          >
            {report.kpis.upcomingSessions}
          </p>
          <p className="mt-1 text-xs text-slate-500 tabular-nums">
            {report.isToday ? `Waktu pantau ${nowTimeHHMM} WIB` : dateHeaderLabel}
          </p>
        </div>
      </section>

      {/* Filter & Controls Toolbar */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-4 sm:p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-3.5">
        {/* Row 1: Date + Search + Period + Class */}
        <div className="flex flex-col lg:flex-row items-stretch lg:items-center gap-2.5">
          <div className="flex items-center gap-2 shrink-0">
            <input
              type="date"
              data-testid="monitor-date-input"
              aria-label="Pilih tanggal pantauan kehadiran guru"
              value={selectedDate}
              onChange={(e) => {
                if (e.target.value) setSelectedDate(e.target.value);
              }}
              className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-mono tabular-nums text-slate-800 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
            {selectedDate !== todayDate && (
              <button
                type="button"
                onClick={() => setSelectedDate(todayDate)}
                className="px-3 py-2 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-700 hover:bg-slate-100 whitespace-nowrap"
              >
                Hari Ini
              </button>
            )}
          </div>

          <div className="relative flex-1 min-w-0">
            <Search
              className="h-4 w-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none"
              aria-hidden="true"
            />
            <input
              type="search"
              data-testid="monitor-search-input"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Cari guru, mata pelajaran, atau kelas"
              placeholder="Cari nama guru, mata pelajaran, atau kelas..."
              className="w-full rounded-xl border border-slate-200 bg-slate-50/60 pl-10 pr-3.5 py-2 text-sm text-slate-900 placeholder:text-slate-400 focus:bg-white focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            />
          </div>

          <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 shrink-0">
            <select
              data-testid="monitor-period-select"
              aria-label="Filter berdasarkan jam pelajaran"
              value={selectedPeriod}
              onChange={(e) => setSelectedPeriod(e.target.value)}
              className="flex-1 sm:flex-none min-w-[162px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              <option value="ALL">Semua Jam Pelajaran</option>
              {report.periodGroups.map((g) => (
                <option key={g.jamKe} value={String(g.jamKe)}>
                  {g.label} ({g.jam_mulai}–{g.jam_selesai})
                </option>
              ))}
            </select>

            <select
              data-testid="monitor-class-select"
              aria-label="Filter berdasarkan kelas"
              value={selectedClass}
              onChange={(e) => setSelectedClass(e.target.value)}
              className="flex-1 sm:flex-none min-w-[140px] rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              <option value="ALL">Semua Kelas ({report.allScheduledClasses.length})</option>
              {report.allScheduledClasses.map((cls) => (
                <option key={cls} value={cls}>
                  {cls}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Row 2: Status Filter Segmented Controls + View Mode Switch */}
        <div className="pt-3 border-t border-slate-100 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Filter status kehadiran guru"
            className="inline-flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-xl w-fit"
          >
            {(
              [
                { id: 'all', label: `Semua (${report.kpis.totalSessions})` },
                { id: 'kosong', label: `Kelas Kosong (${report.kpis.emptyClassSessions})` },
                { id: 'hadir', label: `Sudah Presensi (${report.kpis.attendedSessions})` },
                { id: 'belum_mulai', label: `Belum Mulai (${report.kpis.upcomingSessions})` },
              ] as Array<{ id: StatusFilterValue; label: string }>
            ).map((opt) => {
              const active = statusFilter === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  data-testid={`monitor-filter-${opt.id}`}
                  onClick={() => setStatusFilter(opt.id)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap tabular-nums ${
                    active
                      ? opt.id === 'kosong'
                        ? 'bg-rose-600 text-white shadow-xs'
                        : 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-3">
            <p className="text-xs text-slate-500 hidden md:block">
              {dateHeaderLabel} · TA {settings.tahun_ajaran} · {formatSemesterLabel(activeSemester)}
            </p>
            <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-xl shrink-0">
              <button
                type="button"
                data-testid="monitor-view-matrix"
                onClick={() => setLayoutMode('period_matrix')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  layoutMode === 'period_matrix'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <LayoutGrid className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Per Jam Pelajaran</span>
              </button>
              <button
                type="button"
                data-testid="monitor-view-table"
                onClick={() => setLayoutMode('detail_table')}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                  layoutMode === 'detail_table'
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Table2 className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Tabel Detail</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      {/* Empty State when no schedule exists for selected day */}
      {report.sessions.length === 0 ? (
        <section
          data-testid="monitor-empty-day-state"
          className="bg-white rounded-2xl border border-slate-200/80 p-8 sm:p-10 text-center space-y-3"
        >
          <div className="h-12 w-12 rounded-2xl bg-slate-100 text-slate-400 flex items-center justify-center mx-auto">
            <Calendar className="h-6 w-6" aria-hidden="true" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="text-base font-semibold text-slate-900">
              Tidak Ada Jadwal Pelajaran pada Hari {report.dayName}
            </h3>
            <p className="text-sm text-slate-500">
              Belum ada jadwal mengajar yang terdaftar untuk {dateHeaderLabel} pada Tahun Ajaran{' '}
              {settings.tahun_ajaran} ({formatSemesterLabel(activeSemester)}). Pilih tanggal hari
              sekolah aktif untuk memantau kehadiran guru.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-2">
            {(() => {
              const days: Array<{ label: string; dayIdx: number }> = [
                { label: 'Senin', dayIdx: 1 },
                { label: 'Selasa', dayIdx: 2 },
                { label: 'Rabu', dayIdx: 3 },
                { label: 'Kamis', dayIdx: 4 },
                { label: 'Jumat', dayIdx: 5 },
              ];
              const hasSabtu =
                (activeTimetableConfig?.jumlah_hari ?? 5) >= 6 ||
                schedules.some(
                  (s) =>
                    s.hari === 'Sabtu' &&
                    (!s.tahun_ajaran || s.tahun_ajaran === settings.tahun_ajaran) &&
                    normalizeSemester(s.semester, 'ganjil') === activeSemester
                );
              const hasMinggu =
                (activeTimetableConfig?.jumlah_hari ?? 5) >= 7 ||
                schedules.some(
                  (s) =>
                    s.hari === 'Minggu' &&
                    (!s.tahun_ajaran || s.tahun_ajaran === settings.tahun_ajaran) &&
                    normalizeSemester(s.semester, 'ganjil') === activeSemester
                );
              if (hasSabtu) days.push({ label: 'Sabtu', dayIdx: 6 });
              if (hasMinggu) days.push({ label: 'Minggu', dayIdx: 7 });
              return days;
            })().map((item) => (
              <button
                key={item.label}
                type="button"
                onClick={() =>
                  setSelectedDate(getNearestWeekdayDateISO(todayDate, item.dayIdx))
                }
                className="px-3.5 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors"
              >
                Lihat Hari {item.label}
              </button>
            ))}
          </div>
        </section>
      ) : layoutMode === 'period_matrix' ? (
        /* View 1: Period-by-Period Monitoring Matrix (Instant Empty Class Spotlight) */
        <div data-testid="monitor-period-list" className="space-y-4">
          {filteredPeriodGroups.length === 0 ? (
            <div className="bg-white rounded-2xl border border-slate-200/80 p-8 text-center text-sm text-slate-500">
              Tidak ada sesi pelajaran yang sesuai dengan filter yang dipilih.
            </div>
          ) : (
            filteredPeriodGroups.map((group) => {
              const hasEmpty = group.emptySessions.length > 0;
              return (
                <section
                  key={group.jamKe}
                  data-testid={`monitor-period-group-${group.jamKe}`}
                  className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_3px_rgba(15,23,42,0.03)] overflow-hidden"
                >
                  {/* Period Header */}
                  <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/60">
                    <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                      <h3 className="text-sm font-bold text-slate-900">{group.label}</h3>
                      <span className="text-xs font-mono tabular-nums text-slate-500">
                        {group.jam_mulai} – {group.jam_selesai} WIB
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs tabular-nums">
                      {hasEmpty ? (
                        <span className="font-semibold text-rose-700">
                          {group.emptySessions.length} kelas kosong:{' '}
                          {group.emptySessions.map((s) => s.kelas).join(', ')}
                        </span>
                      ) : (
                        <span className="font-medium text-emerald-700">
                          Tidak ada kelas kosong
                        </span>
                      )}
                      <span className="text-slate-300" aria-hidden="true">·</span>
                      <span className="text-slate-500">
                        {group.attendedSessions.length}/{group.sessions.length} sudah presensi
                      </span>
                    </div>
                  </div>

                  {/* Period Class Grid */}
                  <div className="p-4 sm:p-5 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-3">
                    {group.sessions.map((session) => {
                      const isEmpty = session.status === 'kosong';
                      const isAttended = session.status === 'hadir';
                      return (
                        <article
                          key={`${group.jamKe}_${session.key}`}
                          data-testid={`monitor-slot-${session.status}`}
                          className={`rounded-xl border p-3.5 transition-colors flex flex-col justify-between gap-2.5 ${
                            isEmpty
                              ? 'border-rose-200 bg-rose-50/45'
                              : isAttended
                                ? 'border-emerald-200/90 bg-emerald-50/30'
                                : 'border-slate-200 bg-slate-50/50'
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex items-center gap-2 text-xs text-slate-500">
                                <span className="font-bold text-slate-900 text-sm">
                                  Kelas {session.kelas}
                                </span>
                                <span aria-hidden="true">·</span>
                                <span className="font-mono tabular-nums">
                                  {session.jam_mulai}–{session.jam_selesai}
                                </span>
                              </div>
                              <p className="mt-1 text-sm font-semibold text-slate-900 truncate">
                                {session.mata_pelajaran}
                              </p>
                              <p className="text-xs text-slate-600 truncate">
                                {session.teacher_name}
                              </p>
                            </div>

                            <span
                              className={`inline-flex items-center gap-1 text-xs font-semibold shrink-0 ${
                                isEmpty
                                  ? 'text-rose-700'
                                  : isAttended
                                    ? 'text-emerald-700'
                                    : 'text-slate-500'
                              }`}
                            >
                              {isEmpty ? (
                                <>
                                  <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Kelas Kosong</span>
                                </>
                              ) : isAttended ? (
                                <>
                                  <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Sudah Presensi</span>
                                </>
                              ) : (
                                <>
                                  <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                                  <span>Belum Mulai</span>
                                </>
                              )}
                            </span>
                          </div>

                          <div className="pt-2 border-t border-slate-200/60 flex items-center justify-between gap-2 text-xs tabular-nums">
                            {isAttended ? (
                              <>
                                <span className="text-slate-600 flex items-center gap-1.5">
                                  <Users className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                                  <span>
                                    <strong className="text-slate-900">
                                      {session.markedStudentsCount}
                                    </strong>
                                    {session.totalStudentsInClass > 0
                                      ? `/${session.totalStudentsInClass} siswa`
                                      : ' siswa tercatat'}
                                  </span>
                                </span>
                                <span className="text-slate-500 font-mono">
                                  {session.firstRecordedTime
                                    ? `Input ${session.firstRecordedTime.slice(0, 5)}`
                                    : 'Tercatat'}
                                </span>
                              </>
                            ) : isEmpty ? (
                              <span className="text-rose-700/90 font-medium">
                                Belum ada presensi siswa yang dilakukan guru pada jam ini
                              </span>
                            ) : (
                              <span className="text-slate-500">
                                Menunggu jam pelajaran dimulai pukul {session.jam_mulai} WIB
                              </span>
                            )}
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </section>
              );
            })
          )}
        </div>
      ) : (
        /* View 2: High-Density Scannable Session Table */
        <section
          data-testid="monitor-detail-table"
          className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden"
        >
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/80 text-xs font-semibold text-slate-600">
                  <th className="py-3 px-4">Jam Pelajaran</th>
                  <th className="py-3 px-4">Kelas</th>
                  <th className="py-3 px-4">Mata Pelajaran</th>
                  <th className="py-3 px-4">Guru Pengampu</th>
                  <th className="py-3 px-4">Status Kehadiran</th>
                  <th className="py-3 px-4 text-right">Waktu Input</th>
                  <th className="py-3 px-4 text-right">Presensi Siswa (H/T/S/I/A)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredSessions.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 px-4 text-center text-slate-500">
                      Tidak ada sesi pelajaran yang sesuai dengan filter.
                    </td>
                  </tr>
                ) : (
                  filteredSessions.map((session) => {
                    const isEmpty = session.status === 'kosong';
                    const isAttended = session.status === 'hadir';
                    return (
                      <tr
                        key={session.key}
                        className={`transition-colors ${
                          isEmpty ? 'bg-rose-50/35 hover:bg-rose-50/60' : 'hover:bg-slate-50/70'
                        }`}
                      >
                        <td className="py-3 px-4 whitespace-nowrap">
                          <div className="font-semibold text-slate-900">{session.jamKeLabel}</div>
                          <div className="text-xs font-mono tabular-nums text-slate-500">
                            {session.jam_mulai}–{session.jam_selesai}
                          </div>
                        </td>
                        <td className="py-3 px-4 font-semibold text-slate-900 whitespace-nowrap">
                          {session.kelas}
                        </td>
                        <td className="py-3 px-4 text-slate-800">{session.mata_pelajaran}</td>
                        <td className="py-3 px-4 text-slate-700">{session.teacher_name}</td>
                        <td className="py-3 px-4 whitespace-nowrap">
                          <span
                            className={`inline-flex items-center gap-1.5 text-xs font-semibold ${
                              isEmpty
                                ? 'text-rose-700'
                                : isAttended
                                  ? 'text-emerald-700'
                                  : 'text-slate-500'
                            }`}
                          >
                            {isEmpty ? (
                              <>
                                <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Kelas Kosong</span>
                              </>
                            ) : isAttended ? (
                              <>
                                <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Sudah Presensi</span>
                              </>
                            ) : (
                              <>
                                <Clock className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>Belum Mulai</span>
                              </>
                            )}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-600 whitespace-nowrap">
                          {session.firstRecordedTime ? session.firstRecordedTime.slice(0, 5) : '—'}
                        </td>
                        <td className="py-3 px-4 text-right font-mono tabular-nums text-xs text-slate-700 whitespace-nowrap">
                          {isAttended ? (
                            <span>
                              {session.hadirCount}/{session.terlambatCount}/{session.sakitCount}/
                              {session.izinCount}/{session.alpaCount}{' '}
                              <span className="text-slate-400">
                                ({session.markedStudentsCount}
                                {session.totalStudentsInClass > 0
                                  ? `/${session.totalStudentsInClass}`
                                  : ''}
                                )
                              </span>
                            </span>
                          ) : (
                            <span className="text-slate-400">0 tercatat</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
