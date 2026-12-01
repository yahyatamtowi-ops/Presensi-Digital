import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import type {
  Student,
  SubjectAttendanceRecord,
  TeacherSchedule,
} from '../types';
import { canAccessTab } from './auth';
import { createDefaultTimetableConfig } from './timetableLogic';
import {
  buildTeacherPresenceMonitorReport,
  getDayOfWeekFromDateISO,
} from './teacherPresenceMonitor';

const SAMPLE_STUDENTS: Student[] = [
  {
    nis: '001',
    nama: 'Ahmad',
    kelas: 'X A',
    gender: 'L',
    no_wa_ortu: '62811',
    tahun_ajaran: '2026/2027',
  },
  {
    nis: '002',
    nama: 'Budi',
    kelas: 'X A',
    gender: 'L',
    no_wa_ortu: '62812',
    tahun_ajaran: '2026/2027',
  },
  {
    nis: '003',
    nama: 'Citra',
    kelas: 'X B',
    gender: 'P',
    no_wa_ortu: '62813',
    tahun_ajaran: '2026/2027',
  },
];

// 2026-12-01 is Tuesday (Selasa)
const SAMPLE_SCHEDULES: TeacherSchedule[] = [
  {
    id: 'sch_1',
    hari: 'Selasa',
    teacher_user_id: 'usr_g1',
    teacher_name: 'Ibu Siti, S.Pd',
    kelas: 'X A',
    mata_pelajaran: 'Matematika',
    jam_mulai: '07:15',
    jam_selesai: '08:45', // Jam ke-1 & Jam ke-2
    tahun_ajaran: '2026/2027',
    semester: 'ganjil',
  },
  {
    id: 'sch_2',
    hari: 'Selasa',
    teacher_user_id: 'usr_g2',
    teacher_name: 'Pak Budi, M.Pd',
    kelas: 'X B',
    mata_pelajaran: 'Fisika',
    jam_mulai: '07:15',
    jam_selesai: '08:00', // Jam ke-1 (no records -> Kelas Kosong!)
    tahun_ajaran: '2026/2027',
    semester: 'ganjil',
  },
  {
    id: 'sch_3',
    hari: 'Selasa',
    teacher_user_id: 'usr_g3',
    teacher_name: 'Ibu Rina, S.Pd',
    kelas: 'X B',
    mata_pelajaran: 'Bahasa Indonesia',
    jam_mulai: '10:30',
    jam_selesai: '11:15', // Upcoming at 09:00
    tahun_ajaran: '2026/2027',
    semester: 'ganjil',
  },
];

const SAMPLE_SUBJECT_RECORDS: SubjectAttendanceRecord[] = [
  {
    id: 'rec_1',
    assignment_id: 'sch_1',
    tanggal: '2026-12-01',
    kelas: 'X A',
    mata_pelajaran: 'Matematika',
    teacher_user_id: 'usr_g1',
    teacher_name: 'Ibu Siti, S.Pd',
    nis: '001',
    nama: 'Ahmad',
    jam_masuk: '07:20:15',
    status: 'Hadir',
    tahun_ajaran: '2026/2027',
  },
  {
    id: 'rec_2',
    assignment_id: 'sch_1',
    tanggal: '2026-12-01',
    kelas: 'X A',
    mata_pelajaran: 'Matematika',
    teacher_user_id: 'usr_g1',
    teacher_name: 'Ibu Siti, S.Pd',
    nis: '002',
    nama: 'Budi',
    jam_masuk: '07:22:00',
    status: 'Terlambat',
    tahun_ajaran: '2026/2027',
  },
];

describe('Teacher Presence Monitor (Kepala Sekolah)', () => {
  it('resolves Indonesian weekday name accurately from YYYY-MM-DD', () => {
    assert.equal(getDayOfWeekFromDateISO('2026-12-01'), 'Selasa');
    assert.equal(getDayOfWeekFromDateISO('2026-11-30'), 'Senin');
    assert.equal(getDayOfWeekFromDateISO('2026-12-06'), 'Minggu');
  });

  it('classifies attended, empty (Kelas Kosong), and upcoming periods accurately on today date', () => {
    const tt = createDefaultTimetableConfig('2026/2027', 'ganjil', '07:15');
    const report = buildTeacherPresenceMonitorReport({
      selectedDate: '2026-12-01',
      todayDate: '2026-12-01',
      nowTimeHHMM: '09:00',
      activeAcademicYear: '2026/2027',
      activeSemester: 'ganjil',
      schedules: SAMPLE_SCHEDULES,
      subjectRecords: SAMPLE_SUBJECT_RECORDS,
      students: SAMPLE_STUDENTS,
      timetableConfig: tt,
    });

    assert.equal(report.dayName, 'Selasa');
    assert.equal(report.kpis.totalSessions, 3);
    assert.equal(report.kpis.attendedSessions, 1);
    assert.equal(report.kpis.emptyClassSessions, 1);
    assert.equal(report.kpis.upcomingSessions, 1);
    assert.equal(report.kpis.uniqueEmptyClassesCount, 1);

    const byId = new Map(report.sessions.map((s) => [s.scheduleId, s]));
    const s1 = byId.get('sch_1')!;
    assert.equal(s1.status, 'hadir');
    assert.equal(s1.markedStudentsCount, 2);
    assert.equal(s1.totalStudentsInClass, 2);
    assert.equal(s1.hadirCount, 1);
    assert.equal(s1.terlambatCount, 1);
    assert.equal(s1.firstRecordedTime, '07:20:15');
    assert.equal(s1.jamKeStart, 1);
    assert.equal(s1.jamKeEnd, 2);

    const s2 = byId.get('sch_2')!;
    assert.equal(s2.status, 'kosong');
    assert.equal(s2.markedStudentsCount, 0);

    const s3 = byId.get('sch_3')!;
    assert.equal(s3.status, 'belum_mulai');

    // Period 1 should list Kelas Kosong (X B) FIRST so Kepala Sekolah sees empty classes immediately
    const jp1 = report.periodGroups.find((g) => g.jamKe === 1)!;
    assert.equal(jp1.emptySessions.length, 1);
    assert.equal(jp1.emptySessions[0].kelas, 'X B');
    assert.equal(jp1.sessions[0].status, 'kosong');
    assert.equal(jp1.attendedSessions.length, 1);

    // Multi-JP block (sch_1: 07:15-08:45) also appears in Jam ke-2
    const jp2 = report.periodGroups.find((g) => g.jamKe === 2)!;
    assert.equal(jp2.attendedSessions.length, 1);
    assert.equal(jp2.attendedSessions[0].kelas, 'X A');
  });

  it('marks unrecorded sessions on past dates as kosong and grants RBAC strictly to kepala_sekolah and master_admin', () => {
    const pastReport = buildTeacherPresenceMonitorReport({
      selectedDate: '2026-11-24', // past Tuesday
      todayDate: '2026-12-01',
      nowTimeHHMM: '06:00',
      activeAcademicYear: '2026/2027',
      activeSemester: 'ganjil',
      schedules: SAMPLE_SCHEDULES,
      subjectRecords: [],
      students: SAMPLE_STUDENTS,
    });
    assert.equal(pastReport.kpis.emptyClassSessions, 3);
    assert.equal(pastReport.kpis.upcomingSessions, 0);

    // RBAC checks
    assert.equal(canAccessTab('kepala_sekolah', 'kehadiran_guru'), true);
    assert.equal(canAccessTab('master_admin', 'kehadiran_guru'), true);
    assert.equal(canAccessTab('wali_kelas', 'kehadiran_guru'), false);
    assert.equal(canAccessTab('guru', 'kehadiran_guru'), false);
    assert.equal(canAccessTab(null, 'kehadiran_guru'), false);
  });
});
