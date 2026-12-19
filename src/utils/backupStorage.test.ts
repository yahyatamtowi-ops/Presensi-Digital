import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { TimetableConfig } from '../types';
import { createAppBackupPayload, parseAndValidateBackupJson } from './backupStorage';
import { SEED_SETTINGS } from './seedData';

describe('backupStorage timetableConfigs round-trip', () => {
  it('preserves timetableConfigs with per-day Jumat/Sabtu/Minggu overrides across backup and restore', () => {
    const configKey = '2025/2026__genap';
    const sampleConfig: TimetableConfig = {
      tahun_ajaran: '2025/2026',
      semester: 'genap',
      jumlah_hari: 7,
      jam_mulai_sekolah: '07:15',
      durasi_jp_menit: 45,
      jumlah_jp: 10,
      bell_locked_by_admin: true,
      istirahat: [
        { id: 'brk_1', label: 'Istirahat 1', jam_mulai: '10:15', jam_selesai: '10:30' },
        { id: 'brk_2', label: 'Istirahat 2', jam_mulai: '12:45', jam_selesai: '13:05' },
      ],
      day_overrides: {
        Jumat: {
          enabled: true,
          jam_mulai_sekolah: '07:15',
          durasi_jp_menit: 35,
          jumlah_jp: 6,
          istirahat: [
            { id: 'brk_fri', label: 'Istirahat Jumat', jam_mulai: '09:00', jam_selesai: '09:15' },
          ],
        },
        Sabtu: {
          enabled: true,
          jam_mulai_sekolah: '07:30',
          durasi_jp_menit: 40,
          jumlah_jp: 5,
          istirahat: [
            { id: 'brk_sat', label: 'Istirahat Sabtu', jam_mulai: '09:30', jam_selesai: '09:45' },
          ],
        },
        Minggu: {
          enabled: true,
          jam_mulai_sekolah: '08:00',
          durasi_jp_menit: 40,
          jumlah_jp: 4,
          istirahat: [],
        },
      },
      cells: {
        'Senin|1|X-1': {
          mata_pelajaran: 'Matematika',
          teacher_user_id: 'usr_guru_1',
          teacher_name: 'Budi Santoso',
        },
      },
      updated_at: '2026-04-01T08:00:00.000Z',
    };

    const payload = createAppBackupPayload({
      students: [],
      records: [],
      settings: SEED_SETTINGS,
      accounts: [],
      defaultIdentity: { nama_sekolah: SEED_SETTINGS.nama_sekolah, logo_sekolah: '' },
      timetableConfigs: {
        [configKey]: sampleConfig,
      },
      exportedBy: 'Master Admin',
    });

    assert.equal(payload.schemaVersion, 5);
    assert.ok(payload.data.timetableConfigs?.[configKey]);

    const parsed = parseAndValidateBackupJson(JSON.stringify(payload));
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;

    const restored = parsed.backup.data.timetableConfigs?.[configKey];
    assert.ok(restored);
    assert.equal(restored.jumlah_hari, 7);
    assert.equal(restored.jumlah_jp, 10);
    assert.equal(restored.bell_locked_by_admin, true);
    assert.equal(restored.istirahat.length, 2);
    assert.equal(restored.day_overrides?.Jumat?.enabled, true);
    assert.equal(restored.day_overrides?.Jumat?.jumlah_jp, 6);
    assert.equal(restored.day_overrides?.Jumat?.durasi_jp_menit, 35);
    assert.equal(restored.day_overrides?.Sabtu?.jam_mulai_sekolah, '07:30');
    assert.equal(restored.day_overrides?.Minggu?.jumlah_jp, 4);
    assert.equal(restored.cells['Senin|1|X-1']?.mata_pelajaran, 'Matematika');
  });

  it('gracefully handles legacy v4 backups without timetableConfigs', () => {
    const legacyBackup = {
      app: 'Presensi Digital',
      schemaVersion: 4,
      exportedAt: '2026-01-10T08:00:00.000Z',
      exportedBy: 'Master Admin',
      data: {
        students: [],
        records: [],
        settings: SEED_SETTINGS,
        accounts: [],
      },
    };

    const parsed = parseAndValidateBackupJson(JSON.stringify(legacyBackup));
    assert.equal(parsed.ok, true);
    if (!parsed.ok) return;
    assert.deepEqual(parsed.backup.data.timetableConfigs, {});
  });
});
