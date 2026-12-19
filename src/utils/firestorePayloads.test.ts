import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  attendanceDocId,
  buildAttendancePayload,
  buildSchoolConfigCreatePayload,
  buildSchoolConfigUpdatePayload,
  buildStudentPayload,
  buildTimetableConfigPayload,
  extractSchoolSettingsFromDoc,
  extractTimetableConfigFromDoc,
  mergeCloudTimetableConfigs,
  sanitizeOptionalHttpsUrl,
  studentDocId,
  timetableConfigDocId,
  toSafeFirestoreDocId,
} from './firestorePayloads';
import type {
  AttendanceRecord,
  SchoolSettings,
  Student,
  TeacherSchedule,
  TimetableConfig,
} from '../types';

const SAFE_ID_PATTERN = /^[a-zA-Z0-9_-]{1,128}$/;

describe('Firestore Payload Sanitization & Blueprint Compliance', () => {
  it('converts arbitrary strings with slashes or spaces into valid Firestore IDs', () => {
    const id1 = toSafeFirestoreDocId('2026/2027_2026001');
    const id2 = toSafeFirestoreDocId('2026-2027_2026001');
    assert.match(id1, SAFE_ID_PATTERN);
    assert.match(id2, SAFE_ID_PATTERN);
    assert.notEqual(id1, id2);
  });

  it('produces deterministic student and attendance doc IDs', () => {
    const s: Student = {
      nis: '2026/001',
      nama: 'Naufal',
      kelas: 'X IPA 1',
      gender: 'L',
      no_wa_ortu: '628123456789',
      tahun_ajaran: '2026/2027',
    };
    const a = studentDocId(s);
    const b = studentDocId({ ...s, nis: '2026/001' });
    assert.equal(a, b);
    assert.match(a, SAFE_ID_PATTERN);

    const recId = attendanceDocId({
      id: '2026-05-01_2026/001',
      tanggal: '2026-05-01',
      nis: '2026/001',
    });
    assert.match(recId, SAFE_ID_PATTERN);
  });

  it('builds SchoolConfig create and update payloads matching blueprint allowlists', () => {
    const settings: SchoolSettings = {
      nama_sekolah: 'SMA Negeri 1 Nusantara',
      nama_kepala_sekolah: 'Drs. Ahmad',
      nip_kepala_sekolah: '196804121995121001',
      ttd_kepala_sekolah: 'data:image/png;base64,abc',
      cap_sekolah: 'data:image/png;base64,def',
      logo_sekolah: 'data:image/png;base64,ghi',
      logo_provinsi: 'data:image/png;base64,prov',
      kop_baris_1: 'PEMERINTAH PROVINSI RIAU',
      kop_baris_2: 'DINAS PENDIDIKAN',
      kop_baris_3: 'SMA NEGERI 1 NUSANTARA',
      batas_jam_masuk: '7:15',
      mode_presensi: 'masuk_pulang',
      jam_pulang_standar: '15:00',
      tahun_ajaran: '2026/2027',
      semester: 'ganjil',
      tema: 'dark-indigo',
      script_url: 'javascript:alert(1)',
    };

    const created = buildSchoolConfigCreatePayload('uid_123', settings, 'TS');
    assert.equal(created.ownerId, 'uid_123');
    assert.equal(created.batas_jam_masuk, '07:15');
    assert.equal(created.logo_provinsi, 'data:image/png;base64,prov');
    assert.equal(created.kop_baris_1, 'PEMERINTAH PROVINSI RIAU');
    assert.equal(created.kop_baris_2, 'DINAS PENDIDIKAN');
    assert.equal(created.kop_baris_3, 'SMA NEGERI 1 NUSANTARA');
    assert.equal(created.script_url, ''); // Rejects non-https URL
    assert.equal(created.createdAt, 'TS');
    assert.equal(created.updatedAt, 'TS');

    const updated = buildSchoolConfigUpdatePayload(
      { ...settings, script_url: 'https://script.google.com/macros/s/abc/exec' },
      'TS2'
    );
    assert.equal('ownerId' in updated, false);
    assert.equal('createdAt' in updated, false);
    assert.equal(updated.logo_provinsi, 'data:image/png;base64,prov');
    assert.equal(updated.kop_baris_1, 'PEMERINTAH PROVINSI RIAU');
    assert.equal(updated.script_url, 'https://script.google.com/macros/s/abc/exec');
  });

  it('clamps AttendanceRecord early-checkout reason and preserves valid fields', () => {
    const longReason = 'A'.repeat(450);
    const rec: AttendanceRecord = {
      id: '2026-05-01_2026001',
      tanggal: '2026-05-01',
      nis: '2026001',
      nama: 'Naufal',
      kelas: 'X IPA 1',
      jam_masuk: '07:05:00',
      jam_pulang: '11:30:00',
      alasan_pulang_cepat: longReason,
      status: 'Hadir',
      keterangan: 'Pulang cepat',
      tahun_ajaran: '2026/2027',
    };

    const payload = buildAttendancePayload('uid_123', rec, 'TS');
    assert.equal(payload.alasan_pulang_cepat.length, 300);
    assert.equal(payload.tanggal, '2026-05-01');
    assert.equal(payload.status, 'Hadir');
  });

  it('sanitizes student payload including foto_siswa and extracts settings cleanly', () => {
    const payload = buildStudentPayload(
      'uid_123',
      {
        nis: '2026001',
        nama: 'Naufal',
        kelas: 'X IPA 1',
        gender: 'L',
        no_wa_ortu: '628123456789',
        tahun_ajaran: '2026/2027',
        foto_siswa: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==',
      },
      'TS'
    );
    assert.equal(payload.ownerId, 'uid_123');
    assert.equal(payload.gender, 'L');
    assert.equal(payload.foto_siswa, 'data:image/jpeg;base64,/9j/4AAQSkZJRg==');
    assert.equal(sanitizeOptionalHttpsUrl('http://insecure.example'), '');
    assert.equal(
      sanitizeOptionalHttpsUrl('https://script.google.com/exec'),
      'https://script.google.com/exec'
    );

    const extracted = extractSchoolSettingsFromDoc(
      {
        nama_sekolah: 'SMA Cloud Sync',
        logo_provinsi: 'data:image/png;base64,provlogo',
        kop_baris_1: 'PEMERINTAH PROVINSI JAWA BARAT',
        kop_baris_2: 'DINAS PENDIDIKAN',
        kop_baris_3: 'SMA CLOUD SYNC',
        mode_presensi: 'masuk_pulang',
        jam_pulang_standar: '14:30',
        semester: 'genap',
        script_url: '',
      },
      {
        nama_sekolah: 'Fallback',
        batas_jam_masuk: '07:15',
        mode_presensi: 'masuk_saja',
        jam_pulang_standar: '15:00',
        tahun_ajaran: '2026/2027',
        semester: 'ganjil',
        tema: 'indigo',
        script_url: 'https://script.google.com/macros/s/default/exec',
      }
    );
    assert.equal(extracted.nama_sekolah, 'SMA Cloud Sync');
    assert.equal(extracted.logo_provinsi, 'data:image/png;base64,provlogo');
    assert.equal(extracted.kop_baris_1, 'PEMERINTAH PROVINSI JAWA BARAT');
    assert.equal(extracted.kop_baris_2, 'DINAS PENDIDIKAN');
    assert.equal(extracted.kop_baris_3, 'SMA CLOUD SYNC');
    assert.equal(extracted.mode_presensi, 'masuk_pulang');
    assert.equal(extracted.jam_pulang_standar, '14:30');
    assert.equal(extracted.semester, 'genap');
    assert.equal(
      extracted.script_url,
      'https://script.google.com/macros/s/default/exec'
    );
  });

  it('builds and extracts TimetableConfig payloads with bell settings, breaks, and per-day overrides', () => {
    const configKey = '2026/2027__ganjil';
    const docId = timetableConfigDocId(configKey);
    assert.match(docId, SAFE_ID_PATTERN);

    const cfg: TimetableConfig = {
      tahun_ajaran: '2026/2027',
      semester: 'ganjil',
      jumlah_hari: 7,
      jam_mulai_sekolah: '07:30',
      durasi_jp_menit: 40,
      jumlah_jp: 9,
      istirahat: [
        { id: 'brk_1', label: 'Istirahat 1', jam_mulai: '09:30', jam_selesai: '09:50' },
        { id: 'brk_2', label: 'ISHOMA', jam_mulai: '11:50', jam_selesai: '12:30' },
      ],
      day_overrides: {
        Jumat: {
          enabled: true,
          jam_mulai_sekolah: '07:30',
          durasi_jp_menit: 35,
          jumlah_jp: 5,
          istirahat: [
            { id: 'brk_jum_1', label: 'Istirahat Jumat', jam_mulai: '09:15', jam_selesai: '09:35' },
          ],
        },
        Minggu: {
          enabled: true,
          jumlah_jp: 4,
          istirahat: [
            { id: 'brk_mgg_1', label: 'Istirahat Minggu', jam_mulai: '09:00', jam_selesai: '09:20' },
          ],
        },
      },
      custom_classes: ['XII IPA 1', 'XII IPS 2'],
      bell_locked_by_admin: true,
      cells: {
        'Senin|1|XII IPA 1': {
          mata_pelajaran: 'Matematika',
          teacher_user_id: 'usr_guru_1',
          teacher_name: 'Ibu Sari',
        },
      },
      updated_at: '2026-08-10T08:00:00.000Z',
    };

    const payload = buildTimetableConfigPayload('sman1_kabun_shared_workspace', configKey, cfg, 'SERVER_TS');
    // Strict allowlist check matching firestore.rules isValidTimetableConfig
    const expectedKeys = [
      'ownerId',
      'id',
      'tahun_ajaran',
      'semester',
      'jumlah_hari',
      'jam_mulai_sekolah',
      'durasi_jp_menit',
      'jumlah_jp',
      'istirahat',
      'day_overrides',
      'custom_classes',
      'cells',
      'bell_locked_by_admin',
      'client_updated_at',
      'updatedAt',
    ].sort();
    assert.deepEqual(Object.keys(payload).sort(), expectedKeys);
    assert.equal(payload.jumlah_hari, 7);
    assert.equal(payload.jam_mulai_sekolah, '07:30');
    assert.equal(payload.durasi_jp_menit, 40);
    assert.equal(payload.jumlah_jp, 9);
    assert.equal(payload.bell_locked_by_admin, true);
    assert.equal(payload.istirahat.length, 2);
    assert.equal(payload.day_overrides.Jumat?.jumlah_jp, 5);
    assert.equal(payload.day_overrides.Jumat?.durasi_jp_menit, 35);
    assert.equal(payload.day_overrides.Minggu?.jumlah_jp, 4);
    assert.equal('jam_mulai_sekolah' in (payload.day_overrides.Minggu || {}), false);

    // Round-trip extraction back to TimetableConfig
    const extracted = extractTimetableConfigFromDoc(payload as unknown as Record<string, unknown>, docId);
    assert.ok(extracted);
    assert.equal(extracted.configKey, configKey);
    assert.equal(extracted.config.jumlah_hari, 7);
    assert.equal(extracted.config.jam_mulai_sekolah, '07:30');
    assert.equal(extracted.config.durasi_jp_menit, 40);
    assert.equal(extracted.config.jumlah_jp, 9);
    assert.equal(extracted.config.istirahat.length, 2);
    assert.equal(extracted.config.istirahat[1].label, 'ISHOMA');
    assert.equal(extracted.config.day_overrides?.Jumat?.enabled, true);
    assert.equal(extracted.config.day_overrides?.Jumat?.jumlah_jp, 5);
    assert.equal(extracted.config.day_overrides?.Jumat?.istirahat[0].jam_mulai, '09:15');
    assert.equal(extracted.config.day_overrides?.Minggu?.enabled, true);
    assert.equal(extracted.config.day_overrides?.Minggu?.jumlah_jp, 4);
    assert.equal(extracted.config.bell_locked_by_admin, true);
    assert.equal(extracted.config.updated_at, '2026-08-10T08:00:00.000Z');
  });

  it('merges cloud TimetableConfigs over default local state without losing bell/break settings when schedules sync', () => {
    const configKey = '2026/2027__ganjil';
    const schedules: TeacherSchedule[] = [
      {
        id: 'sch_1',
        hari: 'Senin',
        teacher_user_id: 'usr_g1',
        teacher_name: 'Ibu Sari',
        kelas: 'X IPA 1',
        mata_pelajaran: 'Matematika',
        jam_mulai: '07:30',
        jam_selesai: '08:50',
        tahun_ajaran: '2026/2027',
        semester: 'ganjil',
      },
      {
        id: 'sch_2',
        hari: 'Jumat',
        teacher_user_id: 'usr_g1',
        teacher_name: 'Ibu Sari',
        kelas: 'X IPA 1',
        mata_pelajaran: 'Matematika',
        jam_mulai: '07:30',
        jam_selesai: '08:40',
        tahun_ajaran: '2026/2027',
        semester: 'ganjil',
      },
    ];

    // Device B initially has only a default synthesized config (before cloud timetableConfigs arrive)
    const staleLocal: Record<string, TimetableConfig> = {
      [configKey]: {
        tahun_ajaran: '2026/2027',
        semester: 'ganjil',
        jumlah_hari: 5,
        jam_mulai_sekolah: '07:15',
        durasi_jp_menit: 45,
        jumlah_jp: 8,
        istirahat: [
          { id: 'def_1', label: 'Istirahat 1', jam_mulai: '09:30', jam_selesai: '09:45' },
        ],
        cells: {},
      },
    };

    const cloudConfigs: Record<string, TimetableConfig> = {
      [configKey]: {
        tahun_ajaran: '2026/2027',
        semester: 'ganjil',
        jumlah_hari: 6,
        jam_mulai_sekolah: '07:30',
        durasi_jp_menit: 40,
        jumlah_jp: 10,
        istirahat: [
          { id: 'c_1', label: 'Istirahat Pagi', jam_mulai: '09:30', jam_selesai: '09:50' },
          { id: 'c_2', label: 'Istirahat Siang', jam_mulai: '11:50', jam_selesai: '12:30' },
        ],
        day_overrides: {
          Jumat: {
            enabled: true,
            jam_mulai_sekolah: '07:30',
            durasi_jp_menit: 35,
            jumlah_jp: 5,
            istirahat: [
              { id: 'c_j1', label: 'Istirahat Jumat', jam_mulai: '09:15', jam_selesai: '09:35' },
            ],
          },
        },
        bell_locked_by_admin: true,
        cells: {},
        updated_at: '2026-08-12T09:00:00.000Z',
      },
    };

    const merged = mergeCloudTimetableConfigs(staleLocal, cloudConfigs, schedules, '07:15', [
      'X IPA 1',
    ]);
    const active = merged[configKey];
    assert.ok(active);
    assert.equal(active.jumlah_hari, 6);
    assert.equal(active.jam_mulai_sekolah, '07:30');
    assert.equal(active.durasi_jp_menit, 40);
    assert.equal(active.jumlah_jp, 10);
    assert.equal(active.istirahat.length, 2);
    assert.equal(active.istirahat[0].label, 'Istirahat Pagi');
    assert.equal(active.day_overrides?.Jumat?.enabled, true);
    assert.equal(active.day_overrides?.Jumat?.jumlah_jp, 5);
    assert.equal(active.day_overrides?.Jumat?.durasi_jp_menit, 35);
    assert.equal(active.bell_locked_by_admin, true);
    // And schedule cells are hydrated onto the synced bell grid
    assert.equal(active.cells['Senin|1|X IPA 1']?.mata_pelajaran, 'Matematika');
    assert.equal(active.cells['Jumat|1|X IPA 1']?.mata_pelajaran, 'Matematika');
  });
});

