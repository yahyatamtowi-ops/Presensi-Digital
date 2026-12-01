import type {
  DayOfWeek,
  SemesterKind,
  Student,
  SubjectAttendanceRecord,
  TeacherSchedule,
  TimetableConfig,
  UserAccount,
} from '../types';
import {
  isSameClassName,
  normalizeClassNameKey,
  normalizeTimeHHMM,
  parseTimeToMinutes,
  resolveItemAcademicYear,
} from './attendanceLogic';
import { generateDailyTimeSlots } from './timetableLogic';
import { normalizeSemester } from './subjectAttendance';

export type TeacherSessionPresenceStatus = 'hadir' | 'kosong' | 'belum_mulai';

export interface MonitoredLessonSession {
  key: string;
  scheduleId: string;
  hari: DayOfWeek;
  jamKeStart: number;
  jamKeEnd: number;
  jamKeLabel: string;
  jam_mulai: string;
  jam_selesai: string;
  kelas: string;
  mata_pelajaran: string;
  teacher_user_id: string;
  teacher_name: string;
  status: TeacherSessionPresenceStatus;
  firstRecordedTime: string | null;
  totalStudentsInClass: number;
  markedStudentsCount: number;
  hadirCount: number;
  terlambatCount: number;
  sakitCount: number;
  izinCount: number;
  alpaCount: number;
}

export interface PeriodMonitorGroup {
  jamKe: number;
  jam_mulai: string;
  jam_selesai: string;
  label: string;
  sessions: MonitoredLessonSession[];
  emptySessions: MonitoredLessonSession[];
  attendedSessions: MonitoredLessonSession[];
  upcomingSessions: MonitoredLessonSession[];
}

export interface TeacherDailyMonitorSummary {
  teacherKey: string;
  teacher_user_id: string;
  teacher_name: string;
  scheduledSessions: number;
  attendedSessions: number;
  emptySessions: number;
  upcomingSessions: number;
  totalMarkedStudents: number;
}

export interface TeacherPresenceMonitorReport {
  date: string;
  dayName: DayOfWeek;
  isToday: boolean;
  isPastDate: boolean;
  isFutureDate: boolean;
  sessions: MonitoredLessonSession[];
  periodGroups: PeriodMonitorGroup[];
  teacherSummaries: TeacherDailyMonitorSummary[];
  allScheduledClasses: string[];
  kpis: {
    totalSessions: number;
    attendedSessions: number;
    emptyClassSessions: number;
    upcomingSessions: number;
    uniqueEmptyClassesCount: number;
    uniqueTeachersScheduled: number;
    uniqueTeachersAttended: number;
  };
}

const INDONESIAN_DAYS: DayOfWeek[] = [
  'Minggu',
  'Senin',
  'Selasa',
  'Rabu',
  'Kamis',
  'Jumat',
  'Sabtu',
];

/**
 * Resolves Indonesian DayOfWeek from a YYYY-MM-DD date string safely (timezone-independent).
 */
export function getDayOfWeekFromDateISO(dateIso: string): DayOfWeek {
  const match = dateIso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return 'Senin';
  const year = Number(match[1]);
  const month = Number(match[2]) - 1;
  const day = Number(match[3]);
  const d = new Date(year, month, day);
  return INDONESIAN_DAYS[d.getDay()] ?? 'Senin';
}

function normalizeTextKey(val?: string): string {
  return (val || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

function findMatchingRecordsForSchedule(
  schedule: TeacherSchedule,
  dateRecords: SubjectAttendanceRecord[]
): SubjectAttendanceRecord[] {
  const schedSubj = normalizeTextKey(schedule.mata_pelajaran);
  const schedTeacherId = (schedule.teacher_user_id || '').trim();
  const schedTeacherName = normalizeTextKey(schedule.teacher_name);

  return dateRecords.filter((rec) => {
    // 1. Direct assignment/schedule link match
    if (rec.assignment_id === schedule.id) return true;

    // 2. Canonical class + subject match (handles records created via manual assignment or synced schedule)
    if (!isSameClassName(rec.kelas, schedule.kelas)) return false;
    if (normalizeTextKey(rec.mata_pelajaran) !== schedSubj) return false;

    // If teacher ID matches or teacher name matches, confirm match
    if (schedTeacherId && rec.teacher_user_id === schedTeacherId) return true;
    if (schedTeacherName && normalizeTextKey(rec.teacher_name) === schedTeacherName) {
      return true;
    }

    // If a class+subject only has this scheduled teacher, still credit the attendance session
    return !schedTeacherId && !schedTeacherName;
  });
}

function extractEarliestValidTime(records: SubjectAttendanceRecord[]): string | null {
  const valid = records
    .map((r) => (r.jam_masuk || '').trim())
    .filter((t) => /^\d{2}:\d{2}(:\d{2})?$/.test(t))
    .sort((a, b) => a.localeCompare(b));
  return valid[0] ?? null;
}

/**
 * Builds the complete Kepala Sekolah "Kehadiran Guru" monitoring report for a specific date.
 * Matches every scheduled lesson against real student subject attendance (`SubjectAttendanceRecord`)
 * so the principal can immediately identify which classes are empty ("Kelas Kosong") at each Jam Pelajaran.
 */
export function buildTeacherPresenceMonitorReport(params: {
  selectedDate: string;
  todayDate: string;
  nowTimeHHMM: string;
  activeAcademicYear: string;
  activeSemester: SemesterKind;
  schedules: TeacherSchedule[];
  subjectRecords: SubjectAttendanceRecord[];
  students: Student[];
  accounts?: UserAccount[];
  timetableConfig?: TimetableConfig | null;
}): TeacherPresenceMonitorReport {
  const {
    selectedDate,
    todayDate,
    nowTimeHHMM,
    activeAcademicYear,
    activeSemester,
    schedules,
    subjectRecords,
    students,
    accounts = [],
    timetableConfig,
  } = params;

  const dayName = getDayOfWeekFromDateISO(selectedDate);
  const isToday = selectedDate === todayDate;
  const isPastDate = selectedDate < todayDate;
  const isFutureDate = selectedDate > todayDate;
  const nowMinutes = parseTimeToMinutes(normalizeTimeHHMM(nowTimeHHMM, '07:00')) ?? 420;

  const normalizedSemester = normalizeSemester(activeSemester, 'ganjil');
  const activeYear = resolveItemAcademicYear(activeAcademicYear);

  // Resolve teacher display name lookup from accounts
  const accountNameById = new Map<string, string>();
  for (const acc of accounts) {
    if (acc.id && acc.nama) accountNameById.set(acc.id, acc.nama);
  }

  // Count active students per canonical class
  const studentCountByClassKey = new Map<string, number>();
  for (const stu of students) {
    const stuYear = resolveItemAcademicYear(stu.tahun_ajaran, activeYear);
    if (stuYear !== activeYear) continue;
    const key = normalizeClassNameKey(stu.kelas);
    if (!key) continue;
    studentCountByClassKey.set(key, (studentCountByClassKey.get(key) ?? 0) + 1);
  }

  // Filter schedules for active year, active semester, and selected day of week
  const daySchedules = schedules
    .filter((sc) => {
      if (sc.hari !== dayName) return false;
      const scYear = resolveItemAcademicYear(sc.tahun_ajaran, activeYear);
      if (scYear !== activeYear) return false;
      const scSem = sc.semester ? normalizeSemester(sc.semester, normalizedSemester) : normalizedSemester;
      return scSem === normalizedSemester;
    })
    .sort((a, b) => {
      const startDiff =
        (parseTimeToMinutes(a.jam_mulai) ?? 0) - (parseTimeToMinutes(b.jam_mulai) ?? 0);
      if (startDiff !== 0) return startDiff;
      return a.kelas.localeCompare(b.kelas, 'id', { numeric: true });
    });

  // All subject attendance records logged on selectedDate (for active year)
  const dateRecords = subjectRecords.filter((rec) => {
    if (rec.tanggal !== selectedDate) return false;
    const recYear = resolveItemAcademicYear(rec.tahun_ajaran, activeYear);
    return recYear === activeYear;
  });

  // Resolve daily lesson slots from active timetableConfig (if available)
  const lessonSlots = timetableConfig
    ? generateDailyTimeSlots({
        jam_mulai_sekolah: timetableConfig.jam_mulai_sekolah,
        durasi_jp_menit: timetableConfig.durasi_jp_menit,
        jumlah_jp: timetableConfig.jumlah_jp,
        istirahat: timetableConfig.istirahat,
      }).filter((s): s is Extract<typeof s, { kind: 'lesson' }> => s.kind === 'lesson')
    : [];

  const sessions: MonitoredLessonSession[] = daySchedules.map((sc, idx) => {
    const matchedRecords = findMatchingRecordsForSchedule(sc, dateRecords);

    // Deduplicate matched records by student NIS (latest/first entry per student)
    const uniqueByNis = new Map<string, SubjectAttendanceRecord>();
    for (const r of matchedRecords) {
      uniqueByNis.set(r.nis, r);
    }
    const deduped = Array.from(uniqueByNis.values());

    let hadirCount = 0;
    let terlambatCount = 0;
    let sakitCount = 0;
    let izinCount = 0;
    let alpaCount = 0;

    for (const r of deduped) {
      if (r.status === 'Hadir') hadirCount += 1;
      else if (r.status === 'Terlambat') terlambatCount += 1;
      else if (r.status === 'Sakit') sakitCount += 1;
      else if (r.status === 'Izin') izinCount += 1;
      else if (r.status === 'Alpa') alpaCount += 1;
    }

    const markedStudentsCount = deduped.length;
    const startMins = parseTimeToMinutes(sc.jam_mulai) ?? 0;

    let status: TeacherSessionPresenceStatus;
    if (markedStudentsCount > 0) {
      status = 'hadir';
    } else if (isPastDate) {
      status = 'kosong';
    } else if (isFutureDate) {
      status = 'belum_mulai';
    } else {
      // Today: if lesson has started (now >= jam_mulai) and no records -> Kelas Kosong!
      status = nowMinutes >= startMins ? 'kosong' : 'belum_mulai';
    }

    // Resolve Jam ke range from timetableConfig lessonSlots or fall back to chronological order
    let jamKeStart = idx + 1;
    let jamKeEnd = idx + 1;
    if (lessonSlots.length > 0) {
      const endMins = parseTimeToMinutes(sc.jam_selesai) ?? startMins + 45;
      const overlapped = lessonSlots.filter((slot) => {
        const sStart = parseTimeToMinutes(slot.jam_mulai) ?? 0;
        const sEnd = parseTimeToMinutes(slot.jam_selesai) ?? sStart + 45;
        return Math.min(endMins, sEnd) - Math.max(startMins, sStart) >= 5;
      });
      if (overlapped.length > 0) {
        jamKeStart = overlapped[0].jamKe;
        jamKeEnd = overlapped[overlapped.length - 1].jamKe;
      } else {
        let bestJp = 1;
        let bestDiff = Number.POSITIVE_INFINITY;
        for (const slot of lessonSlots) {
          const slotStart = parseTimeToMinutes(slot.jam_mulai) ?? 0;
          const diff = Math.abs(slotStart - startMins);
          if (diff < bestDiff) {
            bestDiff = diff;
            bestJp = slot.jamKe;
          }
        }
        jamKeStart = bestJp;
        jamKeEnd = bestJp;
      }
    }

    const jamKeLabel =
      jamKeStart === jamKeEnd ? `Jam ke-${jamKeStart}` : `Jam ke-${jamKeStart}–${jamKeEnd}`;
    const teacherName =
      accountNameById.get(sc.teacher_user_id) || sc.teacher_name || 'Guru Pengampu';
    const classKey = normalizeClassNameKey(sc.kelas);

    return {
      key: `${sc.id}_${selectedDate}`,
      scheduleId: sc.id,
      hari: sc.hari,
      jamKeStart,
      jamKeEnd,
      jamKeLabel,
      jam_mulai: normalizeTimeHHMM(sc.jam_mulai, '07:15'),
      jam_selesai: normalizeTimeHHMM(sc.jam_selesai, '08:00'),
      kelas: sc.kelas,
      mata_pelajaran: sc.mata_pelajaran,
      teacher_user_id: sc.teacher_user_id,
      teacher_name: teacherName,
      status,
      firstRecordedTime: extractEarliestValidTime(deduped),
      totalStudentsInClass: studentCountByClassKey.get(classKey) ?? 0,
      markedStudentsCount,
      hadirCount,
      terlambatCount,
      sakitCount,
      izinCount,
      alpaCount,
    };
  });

  // Group sessions by each Jam Pelajaran (a multi-JP block like Jam ke-1–2 appears in both Jam ke-1 and Jam ke-2!)
  const periodMap = new Map<number, PeriodMonitorGroup>();

  for (const slot of lessonSlots) {
    periodMap.set(slot.jamKe, {
      jamKe: slot.jamKe,
      jam_mulai: slot.jam_mulai,
      jam_selesai: slot.jam_selesai,
      label: `Jam ke-${slot.jamKe}`,
      sessions: [],
      emptySessions: [],
      attendedSessions: [],
      upcomingSessions: [],
    });
  }

  for (const session of sessions) {
    const startJp = Math.max(1, session.jamKeStart);
    const endJp = Math.max(startJp, session.jamKeEnd);
    for (let jp = startJp; jp <= endJp; jp += 1) {
      let group = periodMap.get(jp);
      if (!group) {
        group = {
          jamKe: jp,
          jam_mulai: session.jam_mulai,
          jam_selesai: session.jam_selesai,
          label: `Jam ke-${jp}`,
          sessions: [],
          emptySessions: [],
          attendedSessions: [],
          upcomingSessions: [],
        };
        periodMap.set(jp, group);
      }
      group.sessions.push(session);
      if (session.status === 'kosong') group.emptySessions.push(session);
      else if (session.status === 'hadir') group.attendedSessions.push(session);
      else group.upcomingSessions.push(session);
    }
  }

  // Only keep periods that actually have at least 1 scheduled class on this day
  const periodGroups = Array.from(periodMap.values())
    .filter((g) => g.sessions.length > 0)
    .sort((a, b) => a.jamKe - b.jamKe);

  // Sort each period's sessions: Kelas Kosong first (highest priority for Kepala Sekolah!), then Belum Mulai, then Hadir
  const statusPriority: Record<TeacherSessionPresenceStatus, number> = {
    kosong: 0,
    belum_mulai: 1,
    hadir: 2,
  };
  for (const group of periodGroups) {
    group.sessions.sort(
      (a, b) =>
        statusPriority[a.status] - statusPriority[b.status] ||
        a.kelas.localeCompare(b.kelas, 'id', { numeric: true })
    );
  }

  // Aggregate per-teacher daily summaries
  const teacherMap = new Map<string, TeacherDailyMonitorSummary>();
  for (const s of sessions) {
    const tKey = s.teacher_user_id || normalizeTextKey(s.teacher_name);
    let item = teacherMap.get(tKey);
    if (!item) {
      item = {
        teacherKey: tKey,
        teacher_user_id: s.teacher_user_id,
        teacher_name: s.teacher_name,
        scheduledSessions: 0,
        attendedSessions: 0,
        emptySessions: 0,
        upcomingSessions: 0,
        totalMarkedStudents: 0,
      };
      teacherMap.set(tKey, item);
    }
    item.scheduledSessions += 1;
    if (s.status === 'hadir') item.attendedSessions += 1;
    else if (s.status === 'kosong') item.emptySessions += 1;
    else item.upcomingSessions += 1;
    item.totalMarkedStudents += s.markedStudentsCount;
  }

  const teacherSummaries = Array.from(teacherMap.values()).sort(
    (a, b) =>
      b.emptySessions - a.emptySessions ||
      a.teacher_name.localeCompare(b.teacher_name, 'id')
  );

  const attendedSessions = sessions.filter((s) => s.status === 'hadir').length;
  const emptyClassSessions = sessions.filter((s) => s.status === 'kosong').length;
  const upcomingSessions = sessions.filter((s) => s.status === 'belum_mulai').length;
  const uniqueEmptyClasses = new Set(
    sessions.filter((s) => s.status === 'kosong').map((s) => normalizeClassNameKey(s.kelas))
  );
  const allScheduledClasses = Array.from(new Set(sessions.map((s) => s.kelas))).sort((a, b) =>
    a.localeCompare(b, 'id', { numeric: true })
  );

  return {
    date: selectedDate,
    dayName,
    isToday,
    isPastDate,
    isFutureDate,
    sessions,
    periodGroups,
    teacherSummaries,
    allScheduledClasses,
    kpis: {
      totalSessions: sessions.length,
      attendedSessions,
      emptyClassSessions,
      upcomingSessions,
      uniqueEmptyClassesCount: uniqueEmptyClasses.size,
      uniqueTeachersScheduled: teacherSummaries.length,
      uniqueTeachersAttended: teacherSummaries.filter((t) => t.attendedSessions > 0).length,
    },
  };
}
