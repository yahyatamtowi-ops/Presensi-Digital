import { useEffect, useMemo, useRef, useState } from 'react';
import * as XLSX from 'xlsx';
import {
  AlertTriangle,
  CalendarDays,
  CalendarRange,
  Clock,
  Coffee,
  Download,
  FileSpreadsheet,
  FileText,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  CustomScheduleDay,
  DayOfWeek,
  MasterSubject,
  SchoolDayCount,
  SchoolSettings,
  SemesterKind,
  TeacherSchedule,
  TimetableBreak,
  TimetableConfig,
  TimetableDayOverride,
  TimetableTimeSlot,
  UserAccount,
} from '../types';
import {
  buildTeacherSchedulesFromTimetable,
  cloneDayOverrides,
  createDefaultDayOverride,
  createDefaultTimetableConfig,
  CUSTOM_SCHEDULE_DAYS,
  DEFAULT_TIMETABLE_CLASSES,
  detectTimetableTeacherConflicts,
  formatSchoolDayRangeLabel,
  generateTimeSlotsForDay,
  getEffectiveDayBellConfig,
  getEffectiveJumlahJpForDay,
  getSchoolDaysForCount,
  getTimetableConfigKey,
  hydrateTimetableCellsFromSchedules,
  makeTimetableCellKey,
  parseTimetableCellKey,
} from '../utils/timetableLogic';
import {
  isSameClassName,
  normalizeClassNameKey,
  resolveCanonicalClassName,
} from '../utils/attendanceLogic';
import {
  downloadTimetableMatrixTemplate,
  parseTimetableMatrixFile,
  type TimetableMatrixImportResult,
} from '../utils/scheduleImportExport';
import { formatSemesterLabel, normalizeSemester } from '../utils/subjectAttendance';
import { buildLetterheadExcelSheet } from '../utils/excelLetterhead';
import { generateTimetableMatrixPdf } from '../utils/timetablePdf';

interface TimetableMatrixViewProps {
  settings: SchoolSettings;
  accounts: UserAccount[];
  availableClasses: string[];
  availableYears: string[];
  masterSubjects: MasterSubject[];
  schedules: TeacherSchedule[];
  timetableConfigs: Record<string, TimetableConfig>;
  onSaveTimetable: (
    config: TimetableConfig,
    syncedSchedules: TeacherSchedule[],
    activeClasses: string[],
    options?: { silent?: boolean }
  ) => void;
  onNavigateToScheduleManagement?: () => void;
}

const ACADEMIC_YEAR_PRESETS = [
  '2024/2025',
  '2025/2026',
  '2026/2027',
  '2027/2028',
  '2028/2029',
];

export function TimetableMatrixView({
  settings,
  accounts,
  availableClasses,
  availableYears,
  masterSubjects,
  schedules,
  timetableConfigs,
  onSaveTimetable,
  onNavigateToScheduleManagement,
}: TimetableMatrixViewProps) {
  const [selectedYear, setSelectedYear] = useState<string>(settings.tahun_ajaran);
  const [selectedSemester, setSelectedSemester] = useState<SemesterKind>(() =>
    normalizeSemester(settings.semester, 'ganjil')
  );
  const [filterDay, setFilterDay] = useState<DayOfWeek | 'ALL'>('ALL');
  const [newClassName, setNewClassName] = useState('');
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [externalSyncPending, setExternalSyncPending] = useState(false);
  const [breakValidationError, setBreakValidationError] = useState<string | null>(null);
  const hasUnsavedChangesRef = useRef(false);
  hasUnsavedChangesRef.current = hasUnsavedChanges;
  const lastSelfSyncedStampRef = useRef<string | null>(null);
  const [importModalOpen, setImportModalOpen] = useState(false);
  const [importMode, setImportMode] = useState<'replace' | 'merge'>('replace');
  const [importFileName, setImportFileName] = useState('');
  const [importParsing, setImportParsing] = useState(false);
  const [importPreview, setImportPreview] = useState<TimetableMatrixImportResult | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  const [downloadingPdf, setDownloadingPdf] = useState(false);

  const configKey = useMemo(
    () => getTimetableConfigKey(selectedYear, selectedSemester),
    [selectedYear, selectedSemester]
  );

  // Build active editable draft for the selected (tahun_ajaran, semester)
  const buildDraftForKey = (
    year: string,
    semester: SemesterKind,
    storedConfigs: Record<string, TimetableConfig>,
    existingSchedules: TeacherSchedule[]
  ): TimetableConfig => {
    const key = getTimetableConfigKey(year, semester);
    const saved = storedConfigs[key];
    if (saved) {
      const normalizedCells: Record<string, TimetableConfig['cells'][string]> = {};
      for (const [rawKey, val] of Object.entries(saved.cells || {})) {
        const parsed = parseTimetableCellKey(rawKey);
        const canonicalKey =
          parsed && availableClasses.length > 0
            ? makeTimetableCellKey(
                parsed.hari,
                parsed.jamKe,
                resolveCanonicalClassName(parsed.kelas, availableClasses)
              )
            : rawKey;
        if (!normalizedCells[canonicalKey]) {
          normalizedCells[canonicalKey] = { ...val };
        }
      }
      return {
        ...saved,
        istirahat: saved.istirahat.map((b) => ({ ...b })),
        day_overrides: cloneDayOverrides(saved.day_overrides),
        custom_classes: [...(saved.custom_classes || [])],
        cells: normalizedCells,
      };
    }
    const base = createDefaultTimetableConfig(
      year,
      semester,
      settings.batas_jam_masuk || '07:15'
    );
    return hydrateTimetableCellsFromSchedules(
      base,
      existingSchedules,
      false,
      availableClasses
    );
  };

  const [draft, setDraft] = useState<TimetableConfig>(() =>
    buildDraftForKey(selectedYear, selectedSemester, timetableConfigs, schedules)
  );
  const [activeBellTab, setActiveBellTab] = useState<'default' | CustomScheduleDay>('default');
  const [jamMulaiInput, setJamMulaiInput] = useState<string>(
    () => draft.jam_mulai_sekolah
  );
  const [durasiInput, setDurasiInput] = useState<string>(() =>
    String(draft.durasi_jp_menit)
  );
  const [jumlahJpInput, setJumlahJpInput] = useState<string>(() =>
    String(draft.jumlah_jp)
  );
  const [customJamMulaiInput, setCustomJamMulaiInput] = useState<string>(
    () => draft.jam_mulai_sekolah
  );
  const [customDurasiInput, setCustomDurasiInput] = useState<string>(() =>
    String(draft.durasi_jp_menit)
  );
  const [customJumlahJpInput, setCustomJumlahJpInput] = useState<string>(() =>
    String(Math.min(draft.jumlah_jp, 6))
  );

  function syncCustomDayInputs(day: CustomScheduleDay, sourceDraft: TimetableConfig) {
    const eff = getEffectiveDayBellConfig(sourceDraft, day);
    setCustomJamMulaiInput(eff.jam_mulai_sekolah);
    setCustomDurasiInput(String(eff.durasi_jp_menit));
    setCustomJumlahJpInput(String(eff.jumlah_jp));
  }

  function handleSelectBellTab(tab: 'default' | CustomScheduleDay) {
    setActiveBellTab(tab);
    if (tab !== 'default') {
      syncCustomDayInputs(tab, draft);
    }
  }

  const storedConfigStamp = timetableConfigs[configKey]?.updated_at ?? '';
  const prevConfigKeyRef = useRef(configKey);

  // Reload draft whenever Tahun Ajaran / Semester changes OR when external sync updates schedules,
  // while strictly protecting unsaved time/bell edits from being overwritten mid-edit.
  useEffect(() => {
    const keyChanged = prevConfigKeyRef.current !== configKey;
    prevConfigKeyRef.current = configKey;

    if (!keyChanged) {
      if (
        storedConfigStamp &&
        lastSelfSyncedStampRef.current &&
        storedConfigStamp === lastSelfSyncedStampRef.current
      ) {
        return;
      }
      if (hasUnsavedChangesRef.current) {
        setExternalSyncPending(true);
        return;
      }
    }

    const nextDraft = buildDraftForKey(
      selectedYear,
      selectedSemester,
      timetableConfigs,
      schedules
    );
    setDraft(nextDraft);
    setJamMulaiInput(nextDraft.jam_mulai_sekolah);
    setDurasiInput(String(nextDraft.durasi_jp_menit));
    setJumlahJpInput(String(nextDraft.jumlah_jp));
    if (activeBellTab !== 'default') {
      syncCustomDayInputs(activeBellTab, nextDraft);
    }
    setHasUnsavedChanges(false);
    setExternalSyncPending(false);
    setBreakValidationError(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configKey, storedConfigStamp]);

  // All academic year choices
  const yearOptions = useMemo(() => {
    const set = new Set<string>([
      settings.tahun_ajaran,
      ...ACADEMIC_YEAR_PRESETS,
      ...availableYears,
    ]);
    for (const s of schedules) {
      if (s.tahun_ajaran?.trim()) set.add(s.tahun_ajaran.trim());
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [settings.tahun_ajaran, availableYears, schedules]);

  // Eligible teachers (Guru & Wali Kelas)
  const teachingAccounts = useMemo(
    () =>
      accounts
        .filter((a) => a.role === 'guru' || a.role === 'wali_kelas')
        .sort((a, b) => a.nama.localeCompare(b.nama)),
    [accounts]
  );

  // Sorted master subject options (plus any subject currently used in cells/schedules)
  const subjectOptions = useMemo(() => {
    const map = new Map<string, { nama: string; kode?: string }>();
    for (const m of masterSubjects) {
      map.set(m.nama.trim().toLowerCase(), { nama: m.nama.trim(), kode: m.kode });
    }
    for (const cell of Object.values(draft.cells)) {
      const name = cell?.mata_pelajaran?.trim();
      if (name && !map.has(name.toLowerCase())) {
        map.set(name.toLowerCase(), { nama: name });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.nama.localeCompare(b.nama));
  }, [masterSubjects, draft.cells]);

  // Class columns for the table (students + schedules + custom added classes, deduplicated by canonical key)
  const activeClasses = useMemo(() => {
    const byKey = new Map<string, string>();
    const addClass = (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed) return;
      const canonical =
        availableClasses.length > 0
          ? resolveCanonicalClassName(trimmed, availableClasses)
          : trimmed;
      const key = normalizeClassNameKey(canonical) || canonical.toLowerCase();
      if (!byKey.has(key)) {
        byKey.set(key, canonical);
      }
    };

    for (const c of availableClasses) {
      addClass(c);
    }
    for (const s of schedules) {
      if (
        s.tahun_ajaran === selectedYear &&
        (!s.semester || normalizeSemester(s.semester) === selectedSemester) &&
        s.kelas.trim()
      ) {
        addClass(s.kelas);
      }
    }
    for (const c of draft.custom_classes || []) {
      addClass(c);
    }
    if (byKey.size === 0) {
      for (const c of DEFAULT_TIMETABLE_CLASSES) addClass(c);
    }
    return Array.from(byKey.values()).sort((a, b) => a.localeCompare(b));
  }, [availableClasses, schedules, selectedYear, selectedSemester, draft.custom_classes]);

  const schoolDays = useMemo(
    () => getSchoolDaysForCount(draft.jumlah_hari),
    [draft.jumlah_hari]
  );

  const visibleDays = useMemo(() => {
    if (filterDay === 'ALL') return schoolDays;
    return schoolDays.includes(filterDay) ? [filterDay] : schoolDays;
  }, [schoolDays, filterDay]);

  const slotsByDay = useMemo(() => {
    const map = {} as Record<DayOfWeek, TimetableTimeSlot[]>;
    for (const day of schoolDays) {
      map[day] = generateTimeSlotsForDay(draft, day);
    }
    return map;
  }, [draft, schoolDays]);

  const activeCustomSummary = useMemo(() => {
    return CUSTOM_SCHEDULE_DAYS.filter((d) => draft.day_overrides?.[d]?.enabled);
  }, [draft.day_overrides]);

  const conflicts = useMemo(
    () => detectTimetableTeacherConflicts(draft, activeClasses),
    [draft, activeClasses]
  );

  const conflictCellSet = useMemo(() => {
    const set = new Set<string>();
    for (const c of conflicts) {
      for (const cls of c.classes) {
        set.add(makeTimetableCellKey(c.hari, c.jamKe, cls));
      }
    }
    return set;
  }, [conflicts]);

  const filledCellsCount = useMemo(() => {
    const validDays = new Set(schoolDays);
    const validClasses = new Set(activeClasses);
    let count = 0;
    for (const [k, val] of Object.entries(draft.cells)) {
      if (!val?.mata_pelajaran?.trim()) continue;
      const [h, jpStr, ...clsParts] = k.split('|');
      const day = h as DayOfWeek;
      const jp = Number(jpStr);
      const cls = clsParts.join('|');
      if (
        validDays.has(day) &&
        jp >= 1 &&
        jp <= getEffectiveJumlahJpForDay(draft, day) &&
        validClasses.has(cls)
      ) {
        count++;
      }
    }
    return count;
  }, [draft, schoolDays, activeClasses]);

  // === Draft Updaters (with instant automatic sync to Mapel & Jadwal + Menu Mapel Guru) ===
  function persistAndSyncDraft(
    nextDraft: TimetableConfig,
    classesOverride?: string[],
    silent = true
  ) {
    const targetClasses = Array.from(
      new Set([...(classesOverride ?? activeClasses), ...(nextDraft.custom_classes || [])])
    ).sort((a, b) => a.localeCompare(b));
    const stamp = new Date().toISOString();
    const normalizedConfig: TimetableConfig = {
      ...nextDraft,
      tahun_ajaran: selectedYear,
      semester: selectedSemester,
      custom_classes: targetClasses,
      updated_at: stamp,
    };
    lastSelfSyncedStampRef.current = stamp;
    const syncedSchedules = buildTeacherSchedulesFromTimetable(
      normalizedConfig,
      targetClasses
    );
    onSaveTimetable(normalizedConfig, syncedSchedules, targetClasses, { silent });
    setHasUnsavedChanges(false);
    setExternalSyncPending(false);
    setBreakValidationError(null);
  }

  function updateDraft(patch: Partial<TimetableConfig>) {
    const nextDraft: TimetableConfig = { ...draft, ...patch };
    setDraft(nextDraft);
    if (hasUnsavedChangesRef.current) {
      setHasUnsavedChanges(true);
      return;
    }
    persistAndSyncDraft(nextDraft, undefined, true);
  }

  /**
   * Updates bell-schedule settings (Jam Mulai Sekolah, Durasi 1 JP, Jumlah Jam, Istirahat).
   * Re-maps existing TeacherSchedules onto the new 1/2/3+ JP slot grid immediately without
   * overwriting TeacherSchedules mid-edit, so changing e.g. 45 -> 35 menit cleanly places
   * 07:30-08:40 on Jam ke-1 (07:30-08:05) and Jam ke-2 (08:05-08:40).
   */
  function updateBellDraft(
    patch: Partial<TimetableConfig>,
    remapExistingSchedules = true
  ) {
    const lockedBase: TimetableConfig = {
      ...draft,
      ...patch,
      bell_locked_by_admin: true,
    };

    const scopedSchedules = schedules.filter(
      (s) =>
        s.tahun_ajaran === selectedYear &&
        (!s.semester || normalizeSemester(s.semester) === selectedSemester)
    );

    const nextDraft =
      remapExistingSchedules && scopedSchedules.length > 0
        ? hydrateTimetableCellsFromSchedules(
            lockedBase,
            scopedSchedules,
            true,
            availableClasses,
            true
          )
        : lockedBase;

    setDraft(nextDraft);
    if (patch.jam_mulai_sekolah !== undefined) {
      setJamMulaiInput(nextDraft.jam_mulai_sekolah);
    }
    if (patch.durasi_jp_menit !== undefined) {
      setDurasiInput(String(nextDraft.durasi_jp_menit));
    }
    setJumlahJpInput(String(nextDraft.jumlah_jp));
    setHasUnsavedChanges(true);
  }

  function commitDurasiInput(raw: string) {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || raw.trim() === '') {
      setDurasiInput(String(draft.durasi_jp_menit));
      return;
    }
    const clamped = Math.max(15, Math.min(180, Math.round(parsed)));
    setDurasiInput(String(clamped));
    if (clamped !== draft.durasi_jp_menit) {
      updateBellDraft({ durasi_jp_menit: clamped }, true);
    }
  }

  function commitJumlahJpInput(raw: string) {
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || raw.trim() === '') {
      setJumlahJpInput(String(draft.jumlah_jp));
      return;
    }
    const clamped = Math.max(1, Math.min(16, Math.round(parsed)));
    setJumlahJpInput(String(clamped));
    if (clamped !== draft.jumlah_jp) {
      updateBellDraft({ jumlah_jp: clamped }, false);
    }
  }

  function isValidBreakRange(brk: TimetableBreak): boolean {
    if (!/^\d{2}:\d{2}$/.test(brk.jam_mulai) || !/^\d{2}:\d{2}$/.test(brk.jam_selesai)) {
      return false;
    }
    return brk.jam_selesai > brk.jam_mulai;
  }

  function handleBreakChange(
    breakId: string,
    patch: Partial<TimetableBreak>
  ) {
    const nextBreaks = draft.istirahat.map((b) =>
      b.id === breakId ? { ...b, ...patch } : b
    );
    const updatedBreak = nextBreaks.find((b) => b.id === breakId);
    const isTimePatch = patch.jam_mulai !== undefined || patch.jam_selesai !== undefined;
    const canRemap =
      isTimePatch && updatedBreak ? isValidBreakRange(updatedBreak) : false;
    if (nextBreaks.every((b) => isValidBreakRange(b))) {
      setBreakValidationError(null);
    }
    updateBellDraft({ istirahat: nextBreaks }, canRemap);
  }

  function handleAddBreak() {
    const nextNum = draft.istirahat.length + 1;
    const last = draft.istirahat[draft.istirahat.length - 1];
    const defaultStart = last?.jam_selesai === '09:45'
      ? '12:00'
      : last?.jam_selesai === '12:30'
        ? '14:00'
        : '10:00';
    const defaultEnd = defaultStart === '12:00'
      ? '12:30'
      : defaultStart === '14:00'
        ? '14:15'
        : '10:15';
    updateBellDraft(
      {
        istirahat: [
          ...draft.istirahat,
          {
            id: `brk_${Date.now()}_${nextNum}`,
            label: `Istirahat ${nextNum}`,
            jam_mulai: defaultStart,
            jam_selesai: defaultEnd,
          },
        ],
      },
      true
    );
  }

  function handleRemoveBreak(breakId: string) {
    updateBellDraft(
      {
        istirahat: draft.istirahat.filter((b) => b.id !== breakId),
      },
      true
    );
  }

  // === Per-Day Custom Bell & Break Handlers (Jumat / Sabtu / Minggu) ===
  function updateCustomDayOverride(
    day: CustomScheduleDay,
    updater: (prev: TimetableDayOverride) => TimetableDayOverride,
    remapExistingSchedules = false
  ) {
    const existingOverrides = cloneDayOverrides(draft.day_overrides) ?? {};
    const current = existingOverrides[day] ?? createDefaultDayOverride(draft, day);
    const nextOverride = updater({
      ...current,
      istirahat: current.istirahat.map((b) => ({ ...b })),
    });
    const nextOverrides: Partial<Record<CustomScheduleDay, TimetableDayOverride>> = {
      ...existingOverrides,
      [day]: nextOverride,
    };
    updateBellDraft({ day_overrides: nextOverrides }, remapExistingSchedules);
  }

  function handleToggleCustomDay(day: CustomScheduleDay, enabled: boolean) {
    const existingOverrides = cloneDayOverrides(draft.day_overrides) ?? {};
    const prev = existingOverrides[day];
    const nextOverride: TimetableDayOverride = enabled
      ? prev
        ? { ...prev, enabled: true }
        : createDefaultDayOverride(draft, day)
      : prev
        ? { ...prev, enabled: false }
        : { ...createDefaultDayOverride(draft, day), enabled: false };

    const nextOverrides: Partial<Record<CustomScheduleDay, TimetableDayOverride>> = {
      ...existingOverrides,
      [day]: nextOverride,
    };
    const nextConfigPreview: TimetableConfig = {
      ...draft,
      day_overrides: nextOverrides,
    };
    updateBellDraft({ day_overrides: nextOverrides }, false);
    syncCustomDayInputs(day, nextConfigPreview);
    setBreakValidationError(null);
  }

  function commitCustomDurasiInput(day: CustomScheduleDay, raw: string) {
    const eff = getEffectiveDayBellConfig(draft, day);
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || raw.trim() === '') {
      setCustomDurasiInput(String(eff.durasi_jp_menit));
      return;
    }
    const clamped = Math.max(15, Math.min(180, Math.round(parsed)));
    setCustomDurasiInput(String(clamped));
    if (clamped !== eff.durasi_jp_menit) {
      updateCustomDayOverride(day, (prev) => ({ ...prev, durasi_jp_menit: clamped }), false);
    }
  }

  function commitCustomJumlahJpInput(day: CustomScheduleDay, raw: string) {
    const eff = getEffectiveDayBellConfig(draft, day);
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || raw.trim() === '') {
      setCustomJumlahJpInput(String(eff.jumlah_jp));
      return;
    }
    const clamped = Math.max(1, Math.min(16, Math.round(parsed)));
    setCustomJumlahJpInput(String(clamped));
    if (clamped !== eff.jumlah_jp) {
      updateCustomDayOverride(day, (prev) => ({ ...prev, jumlah_jp: clamped }), false);
    }
  }

  function handleCustomBreakChange(
    day: CustomScheduleDay,
    breakId: string,
    patch: Partial<TimetableBreak>
  ) {
    updateCustomDayOverride(
      day,
      (prev) => {
        const nextBreaks = prev.istirahat.map((b) =>
          b.id === breakId ? { ...b, ...patch } : b
        );
        if (nextBreaks.every((b) => isValidBreakRange(b))) {
          setBreakValidationError(null);
        }
        return { ...prev, istirahat: nextBreaks };
      },
      false
    );
  }

  function handleAddCustomBreak(day: CustomScheduleDay) {
    updateCustomDayOverride(
      day,
      (prev) => {
        const nextNum = prev.istirahat.length + 1;
        const last = prev.istirahat[prev.istirahat.length - 1];
        const defaultStart =
          last?.jam_selesai === '09:45'
            ? '11:30'
            : last?.jam_selesai === '12:00'
              ? '13:30'
              : '09:30';
        const defaultEnd =
          defaultStart === '11:30'
            ? '12:00'
            : defaultStart === '13:30'
              ? '13:45'
              : '09:45';
        return {
          ...prev,
          istirahat: [
            ...prev.istirahat,
            {
              id: `brk_${day.toLowerCase()}_${Date.now()}_${nextNum}`,
              label: `Istirahat ${nextNum}`,
              jam_mulai: defaultStart,
              jam_selesai: defaultEnd,
            },
          ],
        };
      },
      false
    );
  }

  function handleRemoveCustomBreak(day: CustomScheduleDay, breakId: string) {
    updateCustomDayOverride(
      day,
      (prev) => ({
        ...prev,
        istirahat: prev.istirahat.filter((b) => b.id !== breakId),
      }),
      false
    );
  }

  function handleSetSchoolDays(nextDays: SchoolDayCount) {
    updateDraft({ jumlah_hari: nextDays });
    const allowedDays = getSchoolDaysForCount(nextDays);
    if (filterDay !== 'ALL' && !allowedDays.includes(filterDay)) {
      setFilterDay('ALL');
    }
  }

  function handleAddCustomClass(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = newClassName.trim();
    if (!cleaned) return;
    if (activeClasses.some((c) => isSameClassName(c, cleaned))) {
      setNewClassName('');
      return;
    }
    const nextClasses = [...activeClasses, cleaned];
    const nextDraft: TimetableConfig = {
      ...draft,
      custom_classes: [...(draft.custom_classes || []), cleaned],
    };
    setDraft(nextDraft);
    setNewClassName('');
    persistAndSyncDraft(nextDraft, nextClasses, true);
  }

  function handleCellSubjectChange(
    hari: DayOfWeek,
    jamKe: number,
    kelas: string,
    mataPelajaran: string
  ) {
    const key = makeTimetableCellKey(hari, jamKe, kelas);
    const nextCells = { ...draft.cells };
    if (!mataPelajaran.trim()) {
      delete nextCells[key];
    } else {
      const existing = draft.cells[key];
      let defaultTeacherId = existing?.teacher_user_id;
      let defaultTeacherName = existing?.teacher_name;

      if (!defaultTeacherId && teachingAccounts.length > 0) {
        // Avoid auto-assigning a teacher who is already teaching in another class at this exact (hari, jamKe)
        const busyTeacherIds = new Set<string>();
        for (const otherCls of activeClasses) {
          if (isSameClassName(otherCls, kelas)) continue;
          const otherCell = draft.cells[makeTimetableCellKey(hari, jamKe, otherCls)];
          if (otherCell?.mata_pelajaran?.trim() && otherCell.teacher_user_id?.trim()) {
            busyTeacherIds.add(otherCell.teacher_user_id.trim().toLowerCase());
          }
        }
        const freeTeacher = teachingAccounts.find(
          (t) => !busyTeacherIds.has(t.id.trim().toLowerCase())
        );
        defaultTeacherId = freeTeacher?.id;
        defaultTeacherName = freeTeacher?.nama;
      }

      nextCells[key] = {
        mata_pelajaran: mataPelajaran.trim(),
        teacher_user_id: defaultTeacherId,
        teacher_name: defaultTeacherName,
      };
    }
    const nextDraft: TimetableConfig = { ...draft, cells: nextCells };
    setDraft(nextDraft);
    persistAndSyncDraft(nextDraft, undefined, true);
  }

  function handleCellTeacherChange(
    hari: DayOfWeek,
    jamKe: number,
    kelas: string,
    teacherId: string
  ) {
    const key = makeTimetableCellKey(hari, jamKe, kelas);
    const existing = draft.cells[key];
    if (!existing) return;
    const teacher = teachingAccounts.find((t) => t.id === teacherId);
    const nextDraft: TimetableConfig = {
      ...draft,
      cells: {
        ...draft.cells,
        [key]: {
          ...existing,
          teacher_user_id: teacher?.id || undefined,
          teacher_name: teacher?.nama || undefined,
        },
      },
    };
    setDraft(nextDraft);
    persistAndSyncDraft(nextDraft, undefined, true);
  }

  function handleClearCell(hari: DayOfWeek, jamKe: number, kelas: string) {
    const key = makeTimetableCellKey(hari, jamKe, kelas);
    if (!draft.cells[key]) return;
    const nextCells = { ...draft.cells };
    delete nextCells[key];
    const nextDraft: TimetableConfig = { ...draft, cells: nextCells };
    setDraft(nextDraft);
    persistAndSyncDraft(nextDraft, undefined, true);
  }

  function handleLoadFromTeacherSchedules() {
    const nextDraft = hydrateTimetableCellsFromSchedules(
      draft,
      schedules,
      true,
      availableClasses,
      Boolean(draft.bell_locked_by_admin)
    );
    setDraft(nextDraft);
    setJamMulaiInput(nextDraft.jam_mulai_sekolah);
    setDurasiInput(String(nextDraft.durasi_jp_menit));
    setJumlahJpInput(String(nextDraft.jumlah_jp));
    if (activeBellTab !== 'default') {
      syncCustomDayInputs(activeBellTab, nextDraft);
    }
    persistAndSyncDraft(nextDraft, undefined, false);
  }

  function handleSaveAndSync() {
    const invalidBreak = draft.istirahat.find((b) => !isValidBreakRange(b));
    if (invalidBreak) {
      setActiveBellTab('default');
      setBreakValidationError(
        `Waktu "${invalidBreak.label || 'Istirahat'}" (Senin–Kamis) belum valid. Pastikan jam mulai & jam selesai terisi dan jam selesai lebih akhir dari jam mulai.`
      );
      return;
    }

    for (const day of CUSTOM_SCHEDULE_DAYS) {
      const ov = draft.day_overrides?.[day];
      if (!ov?.enabled) continue;
      const invalidCustomBreak = ov.istirahat.find((b) => !isValidBreakRange(b));
      if (invalidCustomBreak) {
        handleSelectBellTab(day);
        setBreakValidationError(
          `Waktu "${invalidCustomBreak.label || 'Istirahat'}" pada Hari ${day} belum valid. Pastikan jam mulai & jam selesai terisi dan jam selesai lebih akhir dari jam mulai.`
        );
        return;
      }
    }
    setBreakValidationError(null);

    const effectiveJamMulai = /^\d{2}:\d{2}$/.test(jamMulaiInput)
      ? jamMulaiInput
      : draft.jam_mulai_sekolah;
    const parsedDurasi = Number(durasiInput);
    const effectiveDurasi =
      durasiInput.trim() !== '' && Number.isFinite(parsedDurasi)
        ? Math.max(15, Math.min(180, Math.round(parsedDurasi)))
        : draft.durasi_jp_menit;
    const parsedJumlahJp = Number(jumlahJpInput);
    const effectiveJumlahJp =
      jumlahJpInput.trim() !== '' && Number.isFinite(parsedJumlahJp)
        ? Math.max(1, Math.min(16, Math.round(parsedJumlahJp)))
        : draft.jumlah_jp;

    const nextOverrides = cloneDayOverrides(draft.day_overrides);
    if (activeBellTab !== 'default' && nextOverrides?.[activeBellTab]?.enabled) {
      const targetOv = nextOverrides[activeBellTab]!;
      const cStart = /^\d{2}:\d{2}$/.test(customJamMulaiInput)
        ? customJamMulaiInput
        : targetOv.jam_mulai_sekolah || effectiveJamMulai;
      const cDurParsed = Number(customDurasiInput);
      const cDur =
        customDurasiInput.trim() !== '' && Number.isFinite(cDurParsed)
          ? Math.max(15, Math.min(180, Math.round(cDurParsed)))
          : targetOv.durasi_jp_menit ?? effectiveDurasi;
      const cJpParsed = Number(customJumlahJpInput);
      const cJp =
        customJumlahJpInput.trim() !== '' && Number.isFinite(cJpParsed)
          ? Math.max(1, Math.min(16, Math.round(cJpParsed)))
          : targetOv.jumlah_jp;
      nextOverrides[activeBellTab] = {
        ...targetOv,
        jam_mulai_sekolah: cStart,
        durasi_jp_menit: cDur,
        jumlah_jp: cJp,
      };
    }

    const finalDraft: TimetableConfig = {
      ...draft,
      jam_mulai_sekolah: effectiveJamMulai,
      durasi_jp_menit: effectiveDurasi,
      jumlah_jp: effectiveJumlahJp,
      day_overrides: nextOverrides,
      bell_locked_by_admin: true,
    };
    setDraft(finalDraft);
    setJamMulaiInput(effectiveJamMulai);
    setDurasiInput(String(effectiveDurasi));
    setJumlahJpInput(String(effectiveJumlahJp));
    if (activeBellTab !== 'default') {
      syncCustomDayInputs(activeBellTab, finalDraft);
    }
    persistAndSyncDraft(finalDraft, undefined, false);
  }

  function handleExportExcel() {
    const headers = ['Hari', 'Jam ke', 'Waktu', ...activeClasses];
    const rows: Array<Array<string | number>> = [];
    for (const hari of visibleDays) {
      const daySlots = slotsByDay[hari] || generateTimeSlotsForDay(draft, hari);
      for (const slot of daySlots) {
        if (slot.kind === 'break') {
          rows.push([
            hari,
            slot.label,
            `${slot.jam_mulai} - ${slot.jam_selesai}`,
            ...activeClasses.map(() => slot.label.toUpperCase()),
          ]);
        } else {
          rows.push([
            hari,
            slot.jamKe,
            `${slot.jam_mulai} - ${slot.jam_selesai}`,
            ...activeClasses.map((cls) => {
              const cell = draft.cells[makeTimetableCellKey(hari, slot.jamKe, cls)];
              return cell?.mata_pelajaran
                ? cell.teacher_name
                  ? `${cell.mata_pelajaran} (${cell.teacher_name})`
                  : cell.mata_pelajaran
                : '-';
            }),
          ]);
        }
      }
    }

    const filterDayLabel =
      filterDay === 'ALL'
        ? `Semua Hari (${formatSchoolDayRangeLabel(draft.jumlah_hari)})`
        : `Hari ${filterDay}`;

    const { sheet } = buildLetterheadExcelSheet({
      settings,
      documentTitle: 'JADWAL MATA PELAJARAN',
      subtitleLines: [
        `Tahun Ajaran: ${selectedYear} · Semester: ${formatSemesterLabel(selectedSemester)} · Durasi Standar: ${draft.durasi_jp_menit} Menit/JP`,
        `Cakupan Hari: ${filterDayLabel} · Jumlah Kelas: ${activeClasses.length} Kelas`,
      ],
      headers,
      rows,
      includeSignature: true,
    });

    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, sheet, 'Jadwal_Mapel');
    const safeYear = selectedYear.replace(/[^0-9]+/g, '_');
    XLSX.writeFile(
      wb,
      `Jadwal_Mata_Pelajaran_TA_${safeYear}_${formatSemesterLabel(selectedSemester)}.xlsx`
    );
  }

  async function handleDownloadPdf() {
    setDownloadingPdf(true);
    try {
      const filterDayLabel =
        filterDay === 'ALL'
          ? `Semua Hari (${formatSchoolDayRangeLabel(draft.jumlah_hari)})`
          : `Hari ${filterDay}`;
      const { blob, filename } = await generateTimetableMatrixPdf({
        settings,
        config: {
          ...draft,
          tahun_ajaran: selectedYear,
          semester: selectedSemester,
        },
        visibleDays,
        activeClasses,
        filterDayLabel,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } finally {
      setDownloadingPdf(false);
    }
  }

  return (
    <div className="space-y-5" data-testid="timetable-matrix-view">
      {/* Top Filter & Schedule Parameter Bar */}
      <section className="bg-white rounded-2xl border border-slate-200/80 p-5 shadow-[0_1px_3px_rgba(15,23,42,0.04)] space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="h-10 w-10 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
              <CalendarRange className="h-5 w-5" aria-hidden="true" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900">
                Pengaturan Jadwal Mata Pelajaran
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                TA <span className="font-mono font-semibold text-indigo-700">{selectedYear}</span>{' '}
                · Semester <strong className="text-slate-700">{formatSemesterLabel(selectedSemester)}</strong>{' '}
                · {draft.jumlah_hari} Hari ({formatSchoolDayRangeLabel(draft.jumlah_hari)}) ·{' '}
                <span className="font-mono tabular-nums">{draft.durasi_jp_menit}</span> menit/JP ·{' '}
                <span className="font-mono tabular-nums">{filledCellsCount}</span> slot terisi
                {activeCustomSummary.length > 0 && (
                  <>
                    {' '}· Khusus:{' '}
                    <span className="font-medium text-indigo-700">
                      {activeCustomSummary
                        .map((d) => `${d} (${getEffectiveJumlahJpForDay(draft, d)} JP)`)
                        .join(', ')}
                    </span>
                  </>
                )}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onNavigateToScheduleManagement && (
              <button
                type="button"
                data-testid="btn-open-mapel-jadwal"
                onClick={onNavigateToScheduleManagement}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 transition-colors whitespace-nowrap"
              >
                <CalendarDays className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Lihat di Mapel &amp; Jadwal</span>
              </button>
            )}

            <button
              type="button"
              onClick={handleLoadFromTeacherSchedules}
              title="Sinkron ulang tabel dari daftar Jadwal Pelajaran Guru di menu Mapel & Jadwal"
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <RefreshCw className="h-3.5 w-3.5 text-slate-500" aria-hidden="true" />
              <span>Muat dari Jadwal Guru</span>
            </button>

            <button
              type="button"
              data-testid="btn-import-timetable-excel"
              onClick={() => {
                setImportModalOpen(true);
                setImportFileName('');
                setImportPreview(null);
                setImportError(null);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-indigo-200 bg-indigo-50/70 text-xs font-semibold text-indigo-700 hover:bg-indigo-100/70 transition-colors whitespace-nowrap"
            >
              <Upload className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
              <span>Import Excel / CSV</span>
            </button>

            <button
              type="button"
              onClick={handleExportExcel}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap"
            >
              <Download className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
              <span>Export Excel</span>
            </button>

            <button
              type="button"
              data-testid="btn-download-timetable-pdf"
              disabled={downloadingPdf}
              onClick={handleDownloadPdf}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-rose-200 bg-rose-50/70 text-xs font-semibold text-rose-700 hover:bg-rose-100/80 disabled:opacity-60 transition-colors whitespace-nowrap"
            >
              <FileText className="h-3.5 w-3.5 text-rose-600" aria-hidden="true" />
              <span>{downloadingPdf ? 'Menyiapkan PDF...' : 'Unduh PDF'}</span>
            </button>

            <button
              type="button"
              data-testid="btn-save-timetable"
              onClick={handleSaveAndSync}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 transition-colors whitespace-nowrap"
            >
              <Save className="h-3.5 w-3.5" aria-hidden="true" />
              <span>
                {hasUnsavedChanges
                  ? 'Simpan & Sinkronkan Jadwal'
                  : 'Simpan & Sinkronkan'}
              </span>
            </button>
          </div>
        </div>

        {/* Global Schedule Scope Row: Tahun Ajaran, Semester, Jumlah Hari Sekolah */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-4 border-t border-slate-100">
          <div>
            <label
              htmlFor="tt-tahun-ajaran"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Tahun Ajaran
            </label>
            <select
              id="tt-tahun-ajaran"
              value={selectedYear}
              onChange={(e) => setSelectedYear(e.target.value)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              {yearOptions.map((yr) => (
                <option key={yr} value={yr}>
                  {yr}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="tt-semester"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Semester
            </label>
            <select
              id="tt-semester"
              value={selectedSemester}
              onChange={(e) => setSelectedSemester(e.target.value as SemesterKind)}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              <option value="ganjil">Ganjil</option>
              <option value="genap">Genap</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="tt-jumlah-hari"
              className="block text-xs font-medium text-slate-700 mb-1"
            >
              Jumlah Hari Sekolah
            </label>
            <select
              id="tt-jumlah-hari"
              value={draft.jumlah_hari}
              onChange={(e) => {
                const n = Number(e.target.value);
                const nextDays: SchoolDayCount = n === 7 ? 7 : n === 6 ? 6 : 5;
                handleSetSchoolDays(nextDays);
              }}
              className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
            >
              <option value={5}>Senin – Jumat (5 Hari)</option>
              <option value={6}>Senin – Sabtu (6 Hari)</option>
              <option value={7}>Senin – Minggu (7 Hari)</option>
            </select>
          </div>
        </div>

        {/* Per-Day Bell & Break Settings Section (Senin–Kamis Standar vs Jumat / Sabtu / Minggu) */}
        <div className="pt-4 border-t border-slate-100 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex items-center gap-2 min-w-0">
              <Clock className="h-4 w-4 text-indigo-600 shrink-0" aria-hidden="true" />
              <span className="text-xs font-semibold text-slate-800">
                Pengaturan Jumlah Jam/Hari &amp; Jam Istirahat
              </span>
              <span className="text-[11px] text-slate-500 hidden sm:inline">
                · Hari Jumat, Sabtu, dan Minggu dapat diatur berbeda dari Senin–Kamis
              </span>
            </div>

            <div
              role="tablist"
              aria-label="Pilih hari pengaturan jam pelajaran dan istirahat"
              className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto max-w-full"
            >
              <button
                type="button"
                role="tab"
                data-testid="bell-tab-default"
                aria-selected={activeBellTab === 'default'}
                onClick={() => handleSelectBellTab('default')}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                  activeBellTab === 'default'
                    ? 'bg-white text-indigo-700 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                Senin – Kamis (Standar)
              </button>
              {CUSTOM_SCHEDULE_DAYS.map((day) => {
                const isCustomEnabled = Boolean(draft.day_overrides?.[day]?.enabled);
                const effJp = getEffectiveJumlahJpForDay(draft, day);
                const isSelected = activeBellTab === day;
                return (
                  <button
                    key={day}
                    type="button"
                    role="tab"
                    data-testid={`bell-tab-${day}`}
                    aria-selected={isSelected}
                    onClick={() => handleSelectBellTab(day)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                      isSelected
                        ? 'bg-white text-indigo-700 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <span>{day}</span>
                    {isCustomEnabled && (
                      <span className="font-mono tabular-nums text-[10.5px] font-semibold text-indigo-600">
                        · {effJp} JP
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {activeBellTab === 'default' ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label
                    htmlFor="tt-jam-mulai"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Jam Mulai Sekolah (Senin–Kamis)
                  </label>
                  <input
                    id="tt-jam-mulai"
                    type="time"
                    value={jamMulaiInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setJamMulaiInput(val);
                      if (/^\d{2}:\d{2}$/.test(val)) {
                        updateBellDraft({ jam_mulai_sekolah: val }, true);
                      } else {
                        setHasUnsavedChanges(true);
                      }
                    }}
                    onBlur={() => {
                      if (!/^\d{2}:\d{2}$/.test(jamMulaiInput)) {
                        setJamMulaiInput(draft.jam_mulai_sekolah);
                      }
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="tt-durasi-jp"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Durasi 1 JP (Menit)
                  </label>
                  <input
                    id="tt-durasi-jp"
                    type="number"
                    min={15}
                    max={180}
                    step={5}
                    value={durasiInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDurasiInput(val);
                      const parsed = Number(val);
                      if (
                        val.trim() !== '' &&
                        Number.isFinite(parsed) &&
                        parsed >= 15 &&
                        parsed <= 180
                      ) {
                        updateBellDraft({ durasi_jp_menit: Math.round(parsed) }, true);
                      }
                    }}
                    onBlur={() => commitDurasiInput(durasiInput)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitDurasiInput(durasiInput);
                      }
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono tabular-nums text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>

                <div>
                  <label
                    htmlFor="tt-jumlah-jp"
                    className="block text-xs font-medium text-slate-700 mb-1"
                  >
                    Jumlah Jam / Hari (Senin–Kamis)
                  </label>
                  <input
                    id="tt-jumlah-jp"
                    type="number"
                    min={1}
                    max={16}
                    value={jumlahJpInput}
                    onChange={(e) => {
                      const val = e.target.value;
                      setJumlahJpInput(val);
                      const parsed = Number(val);
                      if (
                        val.trim() !== '' &&
                        Number.isFinite(parsed) &&
                        parsed >= 1 &&
                        parsed <= 16
                      ) {
                        updateBellDraft({ jumlah_jp: Math.round(parsed) }, false);
                      }
                    }}
                    onBlur={() => commitJumlahJpInput(jumlahJpInput)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        e.preventDefault();
                        commitJumlahJpInput(jumlahJpInput);
                      }
                    }}
                    className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono tabular-nums text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                  />
                </div>
              </div>

              {/* Base Manual Break Slots Section */}
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Coffee className="h-4 w-4 text-amber-600" aria-hidden="true" />
                    <span className="text-xs font-semibold text-slate-800">
                      Jam Istirahat (Senin – Kamis / Standar)
                    </span>
                    <span className="text-[11px] text-slate-500">
                      · Waktu jam pelajaran otomatis menyesuaikan setelah jam istirahat
                    </span>
                  </div>
                  <button
                    type="button"
                    data-testid="btn-add-break"
                    onClick={handleAddBreak}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-200 bg-amber-50 text-xs font-semibold text-amber-800 hover:bg-amber-100 transition-colors whitespace-nowrap"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Tambah Istirahat</span>
                  </button>
                </div>

                {draft.istirahat.length === 0 ? (
                  <p className="text-xs text-slate-500">
                    Belum ada jam istirahat. Klik <strong>Tambah Istirahat</strong> untuk menambahkan Istirahat 1, Istirahat 2, dst.
                  </p>
                ) : (
                  <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                    {draft.istirahat.map((brk, idx) => (
                      <div
                        key={brk.id}
                        data-testid={`break-slot-${idx + 1}`}
                        className="flex flex-col gap-2 rounded-xl border border-amber-200/80 bg-amber-50/40 p-3 min-w-0"
                      >
                        <div className="flex items-center justify-between gap-2 min-w-0">
                          <input
                            type="text"
                            aria-label={`Nama istirahat ${idx + 1}`}
                            value={brk.label}
                            onChange={(e) =>
                              handleBreakChange(brk.id, { label: e.target.value })
                            }
                            className="flex-1 min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleRemoveBreak(brk.id)}
                            aria-label={`Hapus ${brk.label}`}
                            title={`Hapus ${brk.label}`}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                        <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 min-w-0">
                          <input
                            type="time"
                            aria-label={`Jam mulai ${brk.label}`}
                            value={brk.jam_mulai}
                            onChange={(e) =>
                              handleBreakChange(brk.id, { jam_mulai: e.target.value })
                            }
                            className="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900 focus:border-indigo-500 focus:outline-none"
                          />
                          <span className="text-[11px] font-medium text-slate-500 shrink-0">s.d.</span>
                          <input
                            type="time"
                            aria-label={`Jam selesai ${brk.label}`}
                            value={brk.jam_selesai}
                            onChange={(e) =>
                              handleBreakChange(brk.id, { jam_selesai: e.target.value })
                            }
                            className="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900 focus:border-indigo-500 focus:outline-none"
                          />
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ) : (() => {
            const targetDay = activeBellTab;
            const isDayIncluded = schoolDays.includes(targetDay);
            const currentOv = draft.day_overrides?.[targetDay];
            const isEnabled = Boolean(currentOv?.enabled);
            const effBell = getEffectiveDayBellConfig(draft, targetDay);
            const previewSlots = generateTimeSlotsForDay(draft, targetDay);
            const firstSlot = previewSlots[0];
            const lastSlot = previewSlots[previewSlots.length - 1];
            const requiredDaysCount: SchoolDayCount = targetDay === 'Minggu' ? 7 : 6;

            return (
              <div
                data-testid={`custom-day-panel-${targetDay}`}
                className="rounded-xl border border-slate-200/80 bg-slate-50/50 p-4 space-y-4"
              >
                {!isDayIncluded && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-amber-900">
                      Hari <strong>{targetDay}</strong> belum tampil di tabel karena Jumlah Hari Sekolah saat ini{' '}
                      <strong>{draft.jumlah_hari} Hari ({formatSchoolDayRangeLabel(draft.jumlah_hari)})</strong>.
                    </p>
                    <button
                      type="button"
                      data-testid={`btn-enable-days-${requiredDaysCount}`}
                      onClick={() => handleSetSchoolDays(requiredDaysCount)}
                      className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-semibold hover:bg-amber-700 transition-colors whitespace-nowrap"
                    >
                      Aktifkan {requiredDaysCount} Hari ({formatSchoolDayRangeLabel(requiredDaysCount)})
                    </button>
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-3">
                  <label className="inline-flex items-center gap-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      data-testid={`toggle-custom-day-${targetDay}`}
                      checked={isEnabled}
                      onChange={(e) => handleToggleCustomDay(targetDay, e.target.checked)}
                      className="h-4 w-4 rounded border-slate-300 text-indigo-600 accent-indigo-600 focus:ring-indigo-500"
                    />
                    <span className="text-xs font-semibold text-slate-900">
                      Atur Jumlah Jam/Hari &amp; Jam Istirahat Khusus Hari {targetDay}
                    </span>
                  </label>

                  {firstSlot && lastSlot && (
                    <span className="text-[11px] font-mono tabular-nums text-slate-600">
                      Rentang {targetDay}: {firstSlot.jam_mulai} – {lastSlot.jam_selesai} ({effBell.jumlah_jp} JP · {effBell.istirahat.length} istirahat)
                    </span>
                  )}
                </div>

                {!isEnabled ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-dashed border-slate-300 bg-white px-4 py-3">
                    <p className="text-xs text-slate-600">
                      Hari <strong>{targetDay}</strong> saat ini mengikuti jadwal standar <strong>Senin–Kamis</strong>{' '}
                      (<span className="font-mono tabular-nums">{draft.jumlah_jp} JP</span> · mulai{' '}
                      <span className="font-mono">{draft.jam_mulai_sekolah}</span> ·{' '}
                      <span className="font-mono tabular-nums">{draft.durasi_jp_menit}</span> mnt/JP ·{' '}
                      <span className="font-mono tabular-nums">{draft.istirahat.length}</span> istirahat).
                    </p>
                    <button
                      type="button"
                      onClick={() => handleToggleCustomDay(targetDay, true)}
                      className="px-3 py-1.5 rounded-lg border border-indigo-200 bg-indigo-50 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 transition-colors whitespace-nowrap"
                    >
                      Aktifkan Pengaturan Khusus {targetDay}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                      <div>
                        <label
                          htmlFor={`tt-custom-start-${targetDay}`}
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Jam Mulai ({targetDay})
                        </label>
                        <input
                          id={`tt-custom-start-${targetDay}`}
                          data-testid={`custom-start-${targetDay}`}
                          type="time"
                          value={customJamMulaiInput}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCustomJamMulaiInput(val);
                            if (/^\d{2}:\d{2}$/.test(val)) {
                              updateCustomDayOverride(
                                targetDay,
                                (prev) => ({ ...prev, jam_mulai_sekolah: val }),
                                false
                              );
                            } else {
                              setHasUnsavedChanges(true);
                            }
                          }}
                          onBlur={() => {
                            if (!/^\d{2}:\d{2}$/.test(customJamMulaiInput)) {
                              setCustomJamMulaiInput(effBell.jam_mulai_sekolah);
                            }
                          }}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`tt-custom-durasi-${targetDay}`}
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Durasi 1 JP ({targetDay}, Menit)
                        </label>
                        <input
                          id={`tt-custom-durasi-${targetDay}`}
                          data-testid={`custom-durasi-${targetDay}`}
                          type="number"
                          min={15}
                          max={180}
                          step={5}
                          value={customDurasiInput}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCustomDurasiInput(val);
                            const parsed = Number(val);
                            if (
                              val.trim() !== '' &&
                              Number.isFinite(parsed) &&
                              parsed >= 15 &&
                              parsed <= 180
                            ) {
                              updateCustomDayOverride(
                                targetDay,
                                (prev) => ({ ...prev, durasi_jp_menit: Math.round(parsed) }),
                                false
                              );
                            }
                          }}
                          onBlur={() => commitCustomDurasiInput(targetDay, customDurasiInput)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitCustomDurasiInput(targetDay, customDurasiInput);
                            }
                          }}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono tabular-nums text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                        />
                      </div>

                      <div>
                        <label
                          htmlFor={`tt-custom-jp-${targetDay}`}
                          className="block text-xs font-medium text-slate-700 mb-1"
                        >
                          Jumlah Jam / Hari ({targetDay})
                        </label>
                        <input
                          id={`tt-custom-jp-${targetDay}`}
                          data-testid={`custom-jp-${targetDay}`}
                          type="number"
                          min={1}
                          max={16}
                          value={customJumlahJpInput}
                          onChange={(e) => {
                            const val = e.target.value;
                            setCustomJumlahJpInput(val);
                            const parsed = Number(val);
                            if (
                              val.trim() !== '' &&
                              Number.isFinite(parsed) &&
                              parsed >= 1 &&
                              parsed <= 16
                            ) {
                              updateCustomDayOverride(
                                targetDay,
                                (prev) => ({ ...prev, jumlah_jp: Math.round(parsed) }),
                                false
                              );
                            }
                          }}
                          onBlur={() => commitCustomJumlahJpInput(targetDay, customJumlahJpInput)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              commitCustomJumlahJpInput(targetDay, customJumlahJpInput);
                            }
                          }}
                          className="w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-mono tabular-nums text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                        />
                      </div>
                    </div>

                    {/* Custom Day Breaks */}
                    <div className="space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <Coffee className="h-4 w-4 text-amber-600" aria-hidden="true" />
                          <span className="text-xs font-semibold text-slate-800">
                            Jam Istirahat Khusus Hari {targetDay}
                          </span>
                        </div>
                        <button
                          type="button"
                          data-testid={`btn-add-break-${targetDay}`}
                          onClick={() => handleAddCustomBreak(targetDay)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-amber-200 bg-amber-50 text-xs font-semibold text-amber-800 hover:bg-amber-100 transition-colors whitespace-nowrap"
                        >
                          <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Tambah Istirahat {targetDay}</span>
                        </button>
                      </div>

                      {effBell.istirahat.length === 0 ? (
                        <p className="text-xs text-slate-500">
                          Tidak ada jam istirahat pada Hari {targetDay}. Klik <strong>Tambah Istirahat {targetDay}</strong> jika diperlukan.
                        </p>
                      ) : (
                        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                          {effBell.istirahat.map((brk, idx) => (
                            <div
                              key={brk.id}
                              data-testid={`custom-break-${targetDay}-${idx + 1}`}
                              className="flex flex-col gap-2 rounded-xl border border-amber-200/80 bg-white p-3 min-w-0"
                            >
                              <div className="flex items-center justify-between gap-2 min-w-0">
                                <input
                                  type="text"
                                  aria-label={`Nama istirahat ${targetDay} ${idx + 1}`}
                                  value={brk.label}
                                  onChange={(e) =>
                                    handleCustomBreakChange(targetDay, brk.id, {
                                      label: e.target.value,
                                    })
                                  }
                                  className="flex-1 min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-800 focus:border-indigo-500 focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() => handleRemoveCustomBreak(targetDay, brk.id)}
                                  aria-label={`Hapus ${brk.label} ${targetDay}`}
                                  title={`Hapus ${brk.label}`}
                                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                </button>
                              </div>
                              <div className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 min-w-0">
                                <input
                                  type="time"
                                  aria-label={`Jam mulai ${brk.label} ${targetDay}`}
                                  value={brk.jam_mulai}
                                  onChange={(e) =>
                                    handleCustomBreakChange(targetDay, brk.id, {
                                      jam_mulai: e.target.value,
                                    })
                                  }
                                  className="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900 focus:border-indigo-500 focus:outline-none"
                                />
                                <span className="text-[11px] font-medium text-slate-500 shrink-0">
                                  s.d.
                                </span>
                                <input
                                  type="time"
                                  aria-label={`Jam selesai ${brk.label} ${targetDay}`}
                                  value={brk.jam_selesai}
                                  onChange={(e) =>
                                    handleCustomBreakChange(targetDay, brk.id, {
                                      jam_selesai: e.target.value,
                                    })
                                  }
                                  className="w-full min-w-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-mono text-slate-900 focus:border-indigo-500 focus:outline-none"
                                />
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </div>
            );
          })()}

          {breakValidationError && (
            <p
              role="alert"
              className="text-xs font-medium text-rose-700 bg-rose-50 border border-rose-200 rounded-xl px-3 py-2"
            >
              {breakValidationError}
            </p>
          )}
        </div>

        {/* Day Filter Tabs + Add Custom Class */}
        <div className="pt-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-3">
          <div
            role="tablist"
            aria-label="Filter tampilan hari jadwal"
            className="flex items-center gap-1 p-1 bg-slate-100 rounded-xl overflow-x-auto max-w-full"
          >
            <button
              type="button"
              role="tab"
              aria-selected={filterDay === 'ALL'}
              onClick={() => setFilterDay('ALL')}
              className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                filterDay === 'ALL'
                  ? 'bg-white text-indigo-700 shadow-xs'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Semua Hari ({schoolDays.length})
            </button>
            {schoolDays.map((day) => {
              const dayBell = getEffectiveDayBellConfig(draft, day);
              return (
                <button
                  key={day}
                  type="button"
                  role="tab"
                  aria-selected={filterDay === day}
                  onClick={() => setFilterDay(day)}
                  className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    filterDay === day
                      ? 'bg-white text-indigo-700 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {day}
                  {dayBell.isCustom ? ` (${dayBell.jumlah_jp} JP)` : ''}
                </button>
              );
            })}
          </div>

          <form onSubmit={handleAddCustomClass} className="flex items-center gap-2">
            <input
              type="text"
              value={newClassName}
              onChange={(e) => setNewClassName(e.target.value)}
              placeholder="Tambah kolom kelas (mis. X IPA 3)"
              aria-label="Tambah kolom kelas baru"
              className="w-52 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none"
            />
            <button
              type="submit"
              disabled={!newClassName.trim()}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-indigo-200 bg-indigo-50 text-xs font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-40 transition-colors whitespace-nowrap"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Tambah Kelas</span>
            </button>
          </form>
        </div>
      </section>

      {/* Teacher Conflict Warning Banner */}
      {conflicts.length > 0 && (
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50/80 px-4 py-3.5 flex items-start gap-3"
        >
          <AlertTriangle className="h-5 w-5 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
          <div className="min-w-0 space-y-1">
            <p className="text-xs font-semibold text-rose-900">
              Terdeteksi {conflicts.length} Bentrok Jadwal Guru
            </p>
            <p className="text-xs text-rose-800">
              {conflicts
                .slice(0, 3)
                .map(
                  (c) =>
                    `${c.teacher_name} pada ${c.hari} Jam ke-${c.jamKe} (${c.classes.join(' & ')})`
                )
                .join(' · ')}
              {conflicts.length > 3 ? ` · dan ${conflicts.length - 3} lainnya` : ''}
            </p>
          </div>
        </div>
      )}

      {/* Timetable Matrix Table */}
      <section className="bg-white rounded-2xl border border-slate-200/80 shadow-[0_1px_3px_rgba(15,23,42,0.04)] overflow-hidden">
        <div className="px-5 py-3.5 border-b border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>
            Pilih <strong>Mata Pelajaran</strong> &amp; <strong>Guru Pengampu</strong> pada setiap kolom kelas, lalu klik <strong>Simpan &amp; Sinkronkan Jadwal</strong> agar otomatis tampil di <em>Jadwal Pelajaran Guru</em> dan <em>Menu Presensi Mapel</em> masing-masing guru.
          </span>
          {hasUnsavedChanges && (
            <div className="flex items-center gap-2 whitespace-nowrap">
              <span className="font-semibold text-amber-700">
                Ada perubahan waktu/jadwal belum disimpan
              </span>
              {externalSyncPending && (
                <button
                  type="button"
                  onClick={() => {
                    const fresh = buildDraftForKey(
                      selectedYear,
                      selectedSemester,
                      timetableConfigs,
                      schedules
                    );
                    setDraft(fresh);
                    setJamMulaiInput(fresh.jam_mulai_sekolah);
                    setDurasiInput(String(fresh.durasi_jp_menit));
                    setJumlahJpInput(String(fresh.jumlah_jp));
                    if (activeBellTab !== 'default') {
                      syncCustomDayInputs(activeBellTab, fresh);
                    }
                    setHasUnsavedChanges(false);
                    setExternalSyncPending(false);
                    setBreakValidationError(null);
                  }}
                  className="text-[11px] font-semibold text-indigo-600 hover:text-indigo-800 underline"
                >
                  Muat data terbaru
                </button>
              )}
            </div>
          )}
        </div>

        <div className="overflow-x-auto">
          <table
            data-testid="timetable-matrix-table"
            className="w-full text-left border-collapse text-xs"
          >
            <thead>
              <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                <th
                  rowSpan={2}
                  className="py-3 px-3.5 border-r border-slate-200/80 w-24 whitespace-nowrap align-middle"
                >
                  Hari
                </th>
                <th
                  rowSpan={2}
                  className="py-3 px-3 border-r border-slate-200/80 w-20 text-center whitespace-nowrap align-middle"
                >
                  Jam ke
                </th>
                <th
                  rowSpan={2}
                  className="py-3 px-3.5 border-r border-slate-200/80 w-32 whitespace-nowrap align-middle"
                >
                  <span className="inline-flex items-center gap-1">
                    <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                    Waktu
                  </span>
                </th>
                <th
                  colSpan={activeClasses.length}
                  className="py-2 px-3 text-center border-b border-slate-200/80 text-indigo-700 bg-indigo-50/40"
                >
                  Kelas ({activeClasses.length} Kelas) — Daftar Mata Pelajaran per Jam Pelajaran
                </th>
              </tr>
              <tr className="bg-slate-50/90 border-b border-slate-200 text-slate-700 font-semibold">
                {activeClasses.map((cls) => (
                  <th
                    key={cls}
                    className="py-2.5 px-3 border-r last:border-r-0 border-slate-200/70 min-w-[175px] whitespace-nowrap"
                  >
                    {cls}
                  </th>
                ))}
              </tr>
            </thead>

            <tbody className="divide-y divide-slate-200/70">
              {visibleDays.map((hari, dayIdx) => {
                const daySlots = slotsByDay[hari] || [];
                const dayBell = getEffectiveDayBellConfig(draft, hari);

                return daySlots.map((slot, slotIdx) => {
                  const isFirstOfDay = slotIdx === 0;
                  const dayBorderTop =
                    isFirstOfDay && dayIdx > 0 ? 'border-t-2 border-t-slate-300' : '';

                  if (slot.kind === 'break') {
                    return (
                      <tr
                        key={`${hari}-brk-${slot.breakId}`}
                        data-day-row={hari}
                        className={`bg-amber-50/70 ${dayBorderTop}`}
                      >
                        {isFirstOfDay && (
                          <td
                            rowSpan={daySlots.length}
                            className="py-3 px-3.5 font-bold text-slate-900 bg-white border-r border-slate-200/80 align-top whitespace-nowrap"
                          >
                            <div>{hari}</div>
                            {dayBell.isCustom && (
                              <div className="mt-1 text-[10px] font-semibold text-indigo-700">
                                {dayBell.jumlah_jp} JP · Khusus
                              </div>
                            )}
                          </td>
                        )}
                        <td className="py-2.5 px-3 text-center font-semibold text-amber-800 border-r border-amber-200/70 whitespace-nowrap">
                          {slot.label}
                        </td>
                        <td className="py-2.5 px-3.5 font-mono tabular-nums font-medium text-amber-900 border-r border-amber-200/70 whitespace-nowrap">
                          {slot.jam_mulai} – {slot.jam_selesai}
                        </td>
                        <td
                          colSpan={activeClasses.length}
                          className="py-2.5 px-4 text-center text-xs font-semibold tracking-wide text-amber-800"
                        >
                          {slot.label} ({slot.jam_mulai} – {slot.jam_selesai})
                        </td>
                      </tr>
                    );
                  }

                  return (
                    <tr
                      key={`${hari}-jp-${slot.jamKe}`}
                      data-day-row={hari}
                      className={`hover:bg-slate-50/50 transition-colors ${dayBorderTop}`}
                    >
                      {isFirstOfDay && (
                        <td
                          rowSpan={daySlots.length}
                          className="py-3 px-3.5 font-bold text-slate-900 bg-white border-r border-slate-200/80 align-top whitespace-nowrap"
                        >
                          <div>{hari}</div>
                          {dayBell.isCustom && (
                            <div className="mt-1 text-[10px] font-semibold text-indigo-700">
                              {dayBell.jumlah_jp} JP · Khusus
                            </div>
                          )}
                        </td>
                      )}
                      <td className="py-2.5 px-3 text-center font-mono tabular-nums font-semibold text-slate-700 border-r border-slate-200/70 whitespace-nowrap">
                        {slot.jamKe}
                      </td>
                      <td className="py-2.5 px-3.5 font-mono tabular-nums text-slate-600 border-r border-slate-200/70 whitespace-nowrap">
                        {slot.jam_mulai} – {slot.jam_selesai}
                      </td>

                      {activeClasses.map((cls) => {
                        const cellKey = makeTimetableCellKey(hari, slot.jamKe, cls);
                        const cell = draft.cells[cellKey];
                        const isFilled = Boolean(cell?.mata_pelajaran);
                        const isConflict = conflictCellSet.has(cellKey);

                        return (
                          <td
                            key={cellKey}
                            className={`p-1.5 border-r last:border-r-0 border-slate-200/70 align-top ${
                              isConflict
                                ? 'bg-rose-50/80'
                                : isFilled
                                  ? 'bg-indigo-50/35'
                                  : 'bg-white'
                            }`}
                          >
                            <div className="space-y-1">
                              <div className="flex items-center gap-1">
                                <select
                                  aria-label={`Mapel ${hari} jam ke ${slot.jamKe} kelas ${cls}`}
                                  data-cell-subject={cellKey}
                                  value={cell?.mata_pelajaran || ''}
                                  onChange={(e) =>
                                    handleCellSubjectChange(
                                      hari,
                                      slot.jamKe,
                                      cls,
                                      e.target.value
                                    )
                                  }
                                  className={`w-full min-w-0 rounded-lg border px-2 py-1.5 text-[11px] focus:border-indigo-500 focus:outline-none ${
                                    isConflict
                                      ? 'border-rose-300 bg-white font-semibold text-rose-900'
                                      : isFilled
                                        ? 'border-indigo-200 bg-white font-semibold text-slate-900'
                                        : 'border-slate-200/90 bg-slate-50/60 text-slate-500 hover:bg-white'
                                  }`}
                                >
                                  <option value="">— Kosong —</option>
                                  {subjectOptions.map((sub) => (
                                    <option key={sub.nama} value={sub.nama}>
                                      {sub.kode ? `[${sub.kode}] ${sub.nama}` : sub.nama}
                                    </option>
                                  ))}
                                </select>

                                {isFilled && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleClearCell(hari, slot.jamKe, cls)
                                    }
                                    aria-label={`Kosongkan ${hari} jam ke ${slot.jamKe} kelas ${cls}`}
                                    title="Kosongkan sel"
                                    className="p-1 rounded-md text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors shrink-0"
                                  >
                                    <X className="h-3 w-3" aria-hidden="true" />
                                  </button>
                                )}
                              </div>

                              {isFilled && (
                                <select
                                  aria-label={`Guru ${hari} jam ke ${slot.jamKe} kelas ${cls}`}
                                  data-cell-teacher={cellKey}
                                  value={cell?.teacher_user_id || ''}
                                  onChange={(e) =>
                                    handleCellTeacherChange(
                                      hari,
                                      slot.jamKe,
                                      cls,
                                      e.target.value
                                    )
                                  }
                                  className={`w-full rounded-lg border px-2 py-1 text-[10.5px] focus:border-indigo-500 focus:outline-none ${
                                    isConflict
                                      ? 'border-rose-300 bg-rose-50 text-rose-800 font-semibold'
                                      : 'border-slate-200/80 bg-white text-slate-600'
                                  }`}
                                >
                                  <option value="">-- Pilih Guru --</option>
                                  {teachingAccounts.map((t) => (
                                    <option key={t.id} value={t.id}>
                                      {t.nama}
                                    </option>
                                  ))}
                                </select>
                              )}

                              {isConflict && (
                                <p className="text-[10px] font-semibold text-rose-700 px-1">
                                  Bentrok guru di jam ini
                                </p>
                              )}
                            </div>
                          </td>
                        );
                      })}
                    </tr>
                  );
                });
              })}
            </tbody>
          </table>
        </div>
      </section>

      {/* Modal: Import Pengaturan Jadwal dari Excel / CSV */}
      {importModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="import-timetable-title"
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-900/50 backdrop-blur-[1px]"
        >
          <div className="bg-white rounded-2xl border border-slate-200 w-full max-w-lg shadow-xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="h-9 w-9 rounded-xl bg-indigo-50 text-indigo-600 flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="h-4.5 w-4.5" aria-hidden="true" />
                </div>
                <div className="min-w-0">
                  <h3 id="import-timetable-title" className="text-base font-semibold text-slate-900 truncate">
                    Import Jadwal Pelajaran (Excel / CSV)
                  </h3>
                  <p className="text-xs text-slate-500">
                    Mendukung file .xlsx, .xls, dan .csv (format matriks kelas atau daftar baris)
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setImportModalOpen(false)}
                aria-label="Tutup modal import jadwal"
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-xs text-slate-600 leading-relaxed">
                  <p className="font-semibold text-slate-800">Belum punya format file?</p>
                  <p className="mt-0.5">
                    Unduh template Excel yang sudah sesuai kolom kelas &amp; jam pelajaran aktif.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    downloadTimetableMatrixTemplate(activeClasses, teachingAccounts, draft)
                  }
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  <Download className="h-3.5 w-3.5 text-emerald-600" aria-hidden="true" />
                  <span>Unduh Template .xlsx</span>
                </button>
              </div>

              <div className="space-y-1.5">
                <label className="block text-xs font-semibold text-slate-700">
                  Mode Penggabungan Data
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setImportMode('replace')}
                    className={`px-3 py-2 rounded-xl border text-xs font-semibold text-left transition-colors ${
                      importMode === 'replace'
                        ? 'border-indigo-500 bg-indigo-50/60 text-indigo-800'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Ganti Isi Tabel Aktif
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportMode('merge')}
                    className={`px-3 py-2 rounded-xl border text-xs font-semibold text-left transition-colors ${
                      importMode === 'merge'
                        ? 'border-indigo-500 bg-indigo-50/60 text-indigo-800'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50'
                    }`}
                  >
                    Gabung dengan Data Lama
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="timetable-excel-input"
                  className="flex flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-200 hover:border-indigo-400 bg-slate-50/50 hover:bg-indigo-50/30 px-4 py-6 cursor-pointer transition-colors text-center"
                >
                  <Upload className="h-6 w-6 text-indigo-500" aria-hidden="true" />
                  <span className="text-xs font-semibold text-slate-800">
                    {importFileName || 'Pilih file Excel (.xlsx / .xls) atau CSV (.csv)'}
                  </span>
                  <span className="text-[11px] text-slate-500">
                    Format sel matriks: <code className="font-mono text-slate-700">Matematika (Nama Guru)</code> atau <code className="font-mono text-slate-700">Matematika</code>
                  </span>
                  <input
                    id="timetable-excel-input"
                    data-testid="input-import-timetable-file"
                    type="file"
                    accept=".xlsx,.xls,.csv"
                    className="sr-only"
                    onChange={async (e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (!file) return;
                      setImportFileName(file.name);
                      setImportError(null);
                      setImportParsing(true);
                      try {
                        const parsed = await parseTimetableMatrixFile(
                          file,
                          teachingAccounts,
                          draft
                        );
                        setImportPreview(parsed);
                        if (parsed.errors.length > 0) {
                          setImportError(parsed.errors[0]);
                        }
                      } catch {
                        setImportPreview(null);
                        setImportError(
                          'Gagal membaca file. Pastikan file berformat Excel (.xlsx/.xls) atau CSV yang valid.'
                        );
                      } finally {
                        setImportParsing(false);
                      }
                    }}
                  />
                </label>
              </div>

              {importParsing && (
                <p className="text-xs text-indigo-600 font-medium text-center">
                  Membaca file jadwal...
                </p>
              )}

              {importError && (
                <div className="rounded-xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700">
                  {importError}
                </div>
              )}

              {importPreview && importPreview.parsedCount > 0 && (
                <div
                  data-testid="timetable-import-preview"
                  className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-3.5 space-y-2 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-emerald-900">
                      Siap diterapkan: {importPreview.parsedCount} slot pelajaran
                    </span>
                    <span className="font-mono tabular-nums text-[11px] text-emerald-700">
                      {importPreview.detectedClasses.length} kelas · Format{' '}
                      {importPreview.formatDetected === 'matrix' ? 'Matriks' : 'Daftar'}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-600">
                    Kelas terdeteksi: {importPreview.detectedClasses.join(', ')}
                    {importPreview.hasSaturday ? ' · Termasuk hari Sabtu (6 hari)' : ''}
                  </p>
                  {importPreview.unmatchedTeachers.length > 0 && (
                    <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200/80 rounded-lg px-2.5 py-1.5">
                      Catatan: Guru berikut belum cocok dengan akun Guru terdaftar ({importPreview.unmatchedTeachers.slice(0, 4).join(', ')}). Anda tetap bisa memilih gurunya langsung di tabel.
                    </p>
                  )}
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setImportModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                >
                  Batal
                </button>
                <button
                  type="button"
                  data-testid="btn-confirm-import-timetable"
                  disabled={!importPreview || importPreview.parsedCount === 0}
                  onClick={() => {
                    if (!importPreview || importPreview.parsedCount === 0) return;
                    const mergedClassesSet = new Set<string>([
                      ...(draft.custom_classes || []),
                      ...importPreview.detectedClasses.filter(
                        (cls) =>
                          !availableClasses.some(
                            (existing) => existing.toLowerCase() === cls.toLowerCase()
                          )
                      ),
                    ]);
                    const nextClassesList = Array.from(
                      new Set([...activeClasses, ...importPreview.detectedClasses])
                    );
                    const nextCells =
                      importMode === 'merge'
                        ? { ...draft.cells, ...importPreview.cells }
                        : { ...importPreview.cells };

                    const nextDraft: TimetableConfig = {
                      ...draft,
                      jumlah_hari:
                        importPreview.hasSaturday && draft.jumlah_hari < 6
                          ? 6
                          : draft.jumlah_hari,
                      jumlah_jp: Math.max(draft.jumlah_jp, Math.min(16, importPreview.maxJp)),
                      custom_classes: Array.from(mergedClassesSet),
                      cells: nextCells,
                      updated_at: new Date().toISOString(),
                    };
                    setDraft(nextDraft);
                    setJamMulaiInput(nextDraft.jam_mulai_sekolah);
                    setDurasiInput(String(nextDraft.durasi_jp_menit));
                    setJumlahJpInput(String(nextDraft.jumlah_jp));
                    if (activeBellTab !== 'default') {
                      syncCustomDayInputs(activeBellTab, nextDraft);
                    }
                    persistAndSyncDraft(nextDraft, nextClassesList, false);
                    setImportModalOpen(false);
                    setImportPreview(null);
                  }}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 text-white text-xs font-semibold hover:bg-indigo-700 disabled:opacity-40 disabled:cursor-not-allowed"
                >
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Terapkan &amp; Sinkronkan</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
