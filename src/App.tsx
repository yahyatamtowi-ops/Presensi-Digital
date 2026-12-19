import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AUTO_WORKSPACE_DISPLAY_NAME,
  AUTO_WORKSPACE_SUBTITLE,
  resolveActiveCloudWorkspaceId,
  resolveEffectiveGasScriptUrl,
  shouldApplyCloudCollectionSnapshot,
  shouldApplyGasCollectionUpdate,
  shouldBridgeGasDataToFirestore,
} from './utils/autoCloudSync';
import {
  buildFonnteDedupeKey,
  buildPendingFonnteRecipients,
  classifyCheckoutCategory,
  evaluateScheduledFonnteRun,
  normalizeFonnteTarget,
  renderFonnteMessage,
  type FonnteConfig,
  type FonnteNotificationCategory,
  type FonnteStatusResponse,
} from './utils/fonntePacing';
import {
  clearLocalFonnteSentKeys,
  enqueueFonnteNotifications,
  fetchFonnteStatus,
  hasSavedFonnteConfigPreference,
  loadFonnteConfig,
  loadLastFonnteScheduleRunKey,
  loadLocalFonnteSentKeys,
  saveFonnteConfig,
  saveLastFonnteScheduleRunKey,
  saveLocalFonnteSentKeys,
  type FonnteClientRole,
} from './utils/fonnteClient';
import { resolveAutoEnabledFonnteConfig } from './utils/fonnteAutoConnect';
import { mergeCloudTimetableConfigs } from './utils/firestorePayloads';
import {
  bulkDeleteAttendanceFromCloud,
  bulkDeleteSubjectRecordsFromCloud,
  bulkUpsertAttendanceToCloud,
  bulkUpsertStudentsToCloud,
  bulkUpsertSubjectRecordsToCloud,
  bulkUpsertTimetableConfigsToCloud,
  clearAllAttendanceInCloud,
  deleteMasterSubjectFromCloud,
  deleteStudentFromCloud,
  deleteSubjectAssignmentFromCloud,
  deleteTeacherScheduleFromCloud,
  ensureSchoolWorkspaceExists,
  pullSchoolWorkspaceFromServer,
  pushFullLocalStateToCloud,
  saveSchoolSettingsToCloud,
  subscribeToSchoolWorkspace,
  syncAllAccountsToCloud,
  upsertAttendanceToCloud,
  upsertLateCorrectionRequestToCloud,
  upsertMasterSubjectToCloud,
  upsertStudentToCloud,
  upsertSubjectAssignmentToCloud,
  upsertSubjectRecordToCloud,
  upsertTeacherScheduleToCloud,
  upsertTimetableConfigToCloud,
  type FullLocalSchoolSnapshot,
  type WorkspaceCollectionKey,
} from './utils/firestoreSync';
import type {
  AppThemeId,
  AttendanceRecord,
  AttendanceStatus,
  AuthSession,
  ConnectionStatus,
  DayOfWeek,
  LateCorrectionRequest,
  MasterSubject,
  ScanActionMode,
  SchoolSettings,
  SemesterKind,
  Student,
  SubjectAssignment,
  SubjectAttendanceRecord,
  TabId,
  TeacherSchedule,
  TimetableConfig,
  ToastMessage,
  UserAccount,
} from './types';
import {
  clearSyncQueue,
  enqueueSyncMutation,
  fetchAllFromGas,
  flushSyncQueue,
  hydrateSyncQueueFromOfflineStore,
  loadDefaultSchoolIdentity,
  loadLocalCache,
  loadSyncQueue,
  postToGas,
  resetLocalDemoData,
  saveDefaultSchoolIdentity,
  saveLocalRecords,
  saveLocalSettings,
  saveLocalStudents,
} from './utils/gasApi';
import {
  clearOfflineIndexedDbCache,
  isBrowserOnline,
  readRecordsBackupFromIdb,
  readStudentsBackupFromIdb,
  readSubjectRecordsBackupFromIdb,
  requestPersistentBrowserStorage,
} from './utils/offlineStore';
import {
  createAppBackupPayload,
  exportFullExcelArchive,
  saveBackupToComputer,
  type AppBackupPayload,
  type LastBackupMeta,
} from './utils/backupStorage';
import {
  authenticateUser,
  canAccessTab,
  canDeleteStudents,
  canEditStudents,
  canExportRecap,
  canModifyRecapStatus,
  canSendParentRecap,
  canViewStudentECard,
  clearAuthSession,
  formatRoleLabel,
  getDefaultTabForRole,
  loadAuthSession,
  loadUserAccounts,
  resetPasswordWithNip,
  saveAuthSession,
  saveUserAccounts,
} from './utils/auth';
import {
  applyCollectiveCheckout,
  collectAcademicYears,
  evaluateWaliKelasLoginReminder,
  filterByAcademicYear,
  getCurrentTimeString,
  getTodayDateString,
  isSameClassName,
  normalizeClassNameKey,
  normalizeScheduleMode,
  normalizeTimeHHMM,
  processQrScan,
  resetAttendanceRecordsForDate,
  resolveCanonicalClassName,
  resolveItemAcademicYear,
  type ScanOutcome,
} from './utils/attendanceLogic';
import {
  cloneStudentsToAcademicYear,
  getStudentYearKey,
  mergeStudentsPreservingArchives,
  preserveArchiveOnAcademicYearChange,
  summarizeStudentsByAcademicYear,
} from './utils/studentArchive';
import {
  approveLateCorrectionRequest,
  createLateCorrectionRequest,
  getPendingLateCorrectionRequests,
  loadLocalLateCorrectionRequests,
  rejectLateCorrectionRequest,
  saveLocalLateCorrectionRequests,
} from './utils/lateCorrectionRequests';
import { isDarkTheme, normalizeThemeId } from './utils/themes';
import {
  initSpeechEngine,
  playWarningBeep,
  preloadSchoolVoiceClips,
  speakCheckoutSuccessNotification,
  speakDuplicateRejectedNotification,
  speakOfflineAttendanceNotification,
  speakSuccessNotification,
  speakWaliKelasReminder,
  speakWelcomeGreeting,
  unlockSpeechForMobile,
} from './utils/sound';
import {
  buildFirestoreQuotaSnapshot,
  loadFirestoreDailyUsage,
  resetFirestoreDailyUsage,
  subscribeFirestoreUsage,
} from './utils/firestoreUsage';
import {
  addMasterSubject,
  addSubjectAssignment,
  addTeacherSchedule,
  deleteTeachingEntryBidirectional,
  formatSemesterLabel,
  generateDemoSubjectAssignments,
  generateDemoTeacherSchedules,
  loadMasterSubjects,
  loadSubjectAssignments,
  loadSubjectRecords,
  loadTeacherSchedules,
  normalizeSemester,
  processSubjectQrScan,
  reconcileSchedulesAndAssignments,
  saveMasterSubjects,
  saveSubjectAssignments,
  saveSubjectRecords,
  saveTeacherSchedules,
  syncAssignmentToTeacherSchedules,
  syncScheduleToSubjectAssignments,
  updateMasterSubject,
  updateTeacherSchedule,
  updateTeachingEntryBidirectional,
  upsertSubjectAttendanceStatus,
  type SubjectScanOutcome,
} from './utils/subjectAttendance';
import {
  createDefaultTimetableConfig,
  getSchoolDaysForCount,
  getTimetableConfigKey,
  hydrateTimetableCellsFromSchedules,
  loadTimetableConfigs,
  renameSubjectInTimetableConfigs,
  saveTimetableConfigs,
  syncTimetableConfigsFromSchedules,
} from './utils/timetableLogic';
import { LayoutShell } from './components/LayoutShell';
import { MenuTransitionLoader } from './components/MenuTransitionLoader';
import { OpeningSplash } from './components/OpeningSplash';
import { AuthLoadingOverlay, type AuthTransitionState } from './components/AuthLoadingOverlay';
import { LoginModal } from './components/LoginModal';
import { DashboardView } from './components/DashboardView';
import { ScannerView } from './components/ScannerView';
import { StudentsView } from './components/StudentsView';
import { RecapView } from './components/RecapView';
import { SubjectAttendanceView } from './components/SubjectAttendanceView';
import { ProfilePhotoSettingsView } from './components/ProfilePhotoSettingsView';
import { ScheduleManagementView } from './components/ScheduleManagementView';
import { TimetableMatrixView } from './components/TimetableMatrixView';
import { TeacherLessonListView } from './components/TeacherLessonListView';
import { TeacherPresenceMonitorView } from './components/TeacherPresenceMonitorView';
import { AnalyticsView } from './components/AnalyticsView';
import { SettingsView, type SettingsSubMenuId } from './components/SettingsView';
import {
  buildExternalStorageSnapshot,
  deleteAttendanceByAcademicYear,
  estimateLiveAppDataBreakdown,
  evaluateMasterAdminStorageAlerts,
  measureLocalStorageUsage,
  STORAGE_ERROR_EVENT,
  summarizeAttendanceByAcademicYear,
  type ClearStorageScope,
} from './utils/storageHealth';
import { formatBytesReadable } from './utils/firestoreUsage';

const TAB_LABELS: Record<TabId, string> = {
  scan: 'Scan QR',
  dashboard: 'Dashboard',
  kehadiran_guru: 'Kehadiran Guru',
  siswa: 'Data Siswa & E-Card',
  rekap: 'Rekap & Export',
  mapel: 'Presensi Mata Pelajaran',
  daftar_pelajaran: 'Daftar Pelajaran',
  jadwal: 'Mapel & Jadwal Pelajaran',
  pengaturan_jadwal: 'Pengaturan Jadwal Mata Pelajaran',
  analisis: 'Analisis Kehadiran',
  pengaturan: 'Pengaturan Sistem',
};

export default function App() {
  const [initialCache] = useState(() => loadLocalCache());
  const [students, setStudents] = useState<Student[]>(initialCache.students);
  const [records, setRecords] = useState<AttendanceRecord[]>(initialCache.records);
  const [settings, setSettings] = useState<SchoolSettings>(initialCache.settings);
  const [masterSubjects, setMasterSubjects] = useState<MasterSubject[]>(() =>
    loadMasterSubjects()
  );
  const [initialReconciledAcademic] = useState(() =>
    reconcileSchedulesAndAssignments(
      loadTeacherSchedules(),
      loadSubjectAssignments(),
      normalizeSemester(initialCache.settings.semester, 'ganjil')
    )
  );
  const [teacherSchedules, setTeacherSchedules] = useState<TeacherSchedule[]>(
    initialReconciledAcademic.schedules
  );
  const [subjectAssignments, setSubjectAssignments] = useState<SubjectAssignment[]>(
    initialReconciledAcademic.assignments
  );
  const [timetableConfigs, setTimetableConfigs] = useState<
    Record<string, TimetableConfig>
  >(() => {
    const loaded = loadTimetableConfigs();
    if (initialReconciledAcademic.schedules.length === 0) return loaded;
    const initialCanonicalClasses = Array.from(
      new Set(initialCache.students.map((s) => s.kelas.trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));
    const synced = syncTimetableConfigsFromSchedules(
      loaded,
      initialReconciledAcademic.schedules,
      initialCache.settings.batas_jam_masuk || '07:15',
      initialCanonicalClasses
    );
    saveTimetableConfigs(synced);
    return synced;
  });
  const [subjectRecords, setSubjectRecords] = useState<SubjectAttendanceRecord[]>(() =>
    loadSubjectRecords()
  );
  const [previewTheme, setPreviewTheme] = useState<AppThemeId | null>(null);

  const [accounts, setAccounts] = useState<UserAccount[]>(() => loadUserAccounts());
  const [session, setSession] = useState<AuthSession | null>(() => loadAuthSession());
  const [loginModalOpen, setLoginModalOpen] = useState(false);
  const [pendingTab, setPendingTab] = useState<TabId | null>(null);
  const [masterYearFilter, setMasterYearFilter] = useState<string>('ACTIVE');

  // 5-second loading transition overlay on Login & Logout
  const [authTransition, setAuthTransition] = useState<AuthTransitionState | null>(null);
  const pendingAuthCommitRef = useRef<(() => void) | null>(null);

  const [showSplash, setShowSplash] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return !new URLSearchParams(window.location.search).has('autostart');
  });
  const welcomeSpokenRef = useRef(false);

  const handleSplashFinish = useCallback((fromUserGesture = false) => {
    setShowSplash(false);
    if (!welcomeSpokenRef.current) {
      welcomeSpokenRef.current = true;
      speakWelcomeGreeting(latestDataRef.current.settings.nama_sekolah, fromUserGesture);
    }
  }, []);

  const handleReplayVoice = useCallback(() => {
    unlockSpeechForMobile({ skipSpeechPrimer: true, consumePendingWelcome: false });
    speakWelcomeGreeting(latestDataRef.current.settings.nama_sekolah, true);
  }, []);

  // Preload unified Indonesian female voice clips & register mobile/tablet gesture unlock
  useEffect(() => {
    initSpeechEngine();
  }, []);

  // Scan QR is always the default initial page (accessible without login)
  const [activeTab, setActiveTab] = useState<TabId>('scan');
  const [menuLoadingTab, setMenuLoadingTab] = useState<TabId | null>(null);
  const activeTabRef = useRef<TabId>(activeTab);
  activeTabRef.current = activeTab;
  const menuLoadTimerRef = useRef<number | null>(null);
  const menuRafRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (menuLoadTimerRef.current !== null) {
        window.clearTimeout(menuLoadTimerRef.current);
      }
      if (menuRafRef.current !== null) {
        window.cancelAnimationFrame(menuRafRef.current);
      }
    };
  }, []);

  const cancelMenuTransition = useCallback(() => {
    if (menuLoadTimerRef.current !== null) {
      window.clearTimeout(menuLoadTimerRef.current);
      menuLoadTimerRef.current = null;
    }
    if (menuRafRef.current !== null) {
      window.cancelAnimationFrame(menuRafRef.current);
      menuRafRef.current = null;
    }
    setMenuLoadingTab(null);
  }, []);

  const navigateWithLoading = useCallback(
    (nextTab: TabId) => {
      if (nextTab === activeTabRef.current) {
        return;
      }
      cancelMenuTransition();
      setMenuLoadingTab(nextTab);
      menuRafRef.current = window.requestAnimationFrame(() => {
        menuRafRef.current = null;
        menuLoadTimerRef.current = window.setTimeout(() => {
          menuLoadTimerRef.current = null;
          startTransition(() => {
            setActiveTab(nextTab);
            setMenuLoadingTab(null);
          });
        }, 210);
      });
    },
    [cancelMenuTransition]
  );

  const [isOnline, setIsOnline] = useState<boolean>(() => isBrowserOnline());

  useEffect(() => {
    if (isOnline) {
      preloadSchoolVoiceClips(settings.nama_sekolah);
    }
  }, [isOnline, settings.nama_sekolah]);
  const [syncingQueue, setSyncingQueue] = useState<boolean>(false);
  const [connectionStatus, setConnectionStatus] = useState<ConnectionStatus>(
    !isBrowserOnline()
      ? 'offline'
      : initialCache.settings.script_url
        ? 'syncing'
        : 'offline'
  );
  const [sheetsSupportsAkun, setSheetsSupportsAkun] = useState<boolean | null>(null);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [pendingSyncCount, setPendingSyncCount] = useState<number>(
    () => loadSyncQueue().length
  );
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  const [cloudSyncing, setCloudSyncing] = useState(true);
  const [cloudConnected, setCloudConnected] = useState(false);
  const [cloudReconnectNonce, setCloudReconnectNonce] = useState(0);
  const cloudConnectedRef = useRef(false);
  cloudConnectedRef.current = cloudConnected;
  const cloudCountsRef = useRef({
    students: 0,
    records: 0,
    masterSubjects: 0,
    schedules: 0,
    timetableConfigs: 0,
    subjectAssignments: 0,
    subjectRecords: 0,
    accounts: 0,
    lateCorrectionRequests: 0,
  });
  const cloudServerHydratedRef = useRef<Record<WorkspaceCollectionKey, boolean>>({
    settings: false,
    students: false,
    records: false,
    masterSubjects: false,
    schedules: false,
    timetableConfigs: false,
    subjectAssignments: false,
    subjectRecords: false,
    accounts: false,
    lateCorrectionRequests: false,
  });
  const autoBootstrappedTimetableConfigsRef = useRef(false);
  const cloudWorkspaceBootstrappingRef = useRef(false);
  const cloudRetryAttemptRef = useRef(0);
  const cloudHasNonEmptyRef = useRef({
    records: false,
    schedules: false,
    subjectAssignments: false,
    subjectRecords: false,
  });
  const bridgedGasToFirestoreRef = useRef(false);
  const [fonnteConfig, setFonnteConfig] = useState<FonnteConfig>(() => loadFonnteConfig());
  const fonnteConfigRef = useRef<FonnteConfig>(fonnteConfig);
  const [fonnteSentKeys, setFonnteSentKeys] = useState<Set<string>>(() =>
    loadLocalFonnteSentKeys(getTodayDateString())
  );
  const fonnteSentKeysRef = useRef<Set<string>>(fonnteSentKeys);
  const [fonnteLastScheduleRunKey, setFonnteLastScheduleRunKey] = useState<string>(() =>
    loadLastFonnteScheduleRunKey()
  );
  const fonnteLastScheduleRunKeyRef = useRef<string>(fonnteLastScheduleRunKey);
  const fonnteScheduleInFlightRef = useRef<boolean>(false);
  const [fonnteQueueSyncNonce, setFonnteQueueSyncNonce] = useState<number>(0);
  const [fonnteServerStatus, setFonnteServerStatus] = useState<FonnteStatusResponse | null>(null);
  const [firestoreDailyUsage, setFirestoreDailyUsage] = useState(() =>
    loadFirestoreDailyUsage()
  );
  const [storageRefreshTick, setStorageRefreshTick] = useState(0);
  const [deviceStorageEstimate, setDeviceStorageEstimate] = useState<{
    usage: number | null;
    quota: number | null;
    persisted: boolean;
  }>({ usage: null, quota: null, persisted: false });
  const [storageWriteError, setStorageWriteError] = useState<string | null>(null);
  const [settingsInitialSubMenu, setSettingsInitialSubMenu] = useState<
    SettingsSubMenuId | undefined
  >(undefined);
  const [settingsSubMenuNonce, setSettingsSubMenuNonce] = useState(0);

  const syncInFlightRef = useRef(false);
  const lastLocalSettingsSaveAtRef = useRef(0);
  const settingsSaveInFlightRef = useRef(false);
  const lastLocalAccountsSaveAtRef = useRef(0);
  const accountsSaveInFlightRef = useRef(false);
  const lastLocalRecordsSaveAtRef = useRef(0);
  const recordsSaveInFlightCountRef = useRef(0);
  const lastLocalStudentsSaveAtRef = useRef(0);
  const studentsSaveInFlightCountRef = useRef(0);
  const autoSeededAkunForUrlRef = useRef<string | null>(null);
  const lastLocalAcademicSaveAtRef = useRef(0);
  const academicSaveInFlightCountRef = useRef(0);
  const [lateCorrectionRequests, setLateCorrectionRequests] = useState<
    LateCorrectionRequest[]
  >(() => loadLocalLateCorrectionRequests());
  const latestDataRef = useRef({ students, records, settings });
  latestDataRef.current = { students, records, settings };
  const latestFullSnapshotRef = useRef<FullLocalSchoolSnapshot>({
    settings,
    students,
    records,
    masterSubjects,
    teacherSchedules,
    timetableConfigs,
    subjectAssignments,
    subjectRecords,
    accounts,
    lateCorrectionRequests,
  });
  latestFullSnapshotRef.current = {
    settings,
    students,
    records,
    masterSubjects,
    teacherSchedules,
    timetableConfigs,
    subjectAssignments,
    subjectRecords,
    accounts,
    lateCorrectionRequests,
  };

  const pendingLateRequests = useMemo(
    () => getPendingLateCorrectionRequests(lateCorrectionRequests),
    [lateCorrectionRequests]
  );

  const activeTheme = previewTheme ?? settings.tema ?? 'indigo';

  useEffect(() => {
    if (typeof document !== 'undefined') {
      document.documentElement.dataset.theme = activeTheme;
      document.documentElement.dataset.colorMode = isDarkTheme(activeTheme)
        ? 'dark'
        : 'light';
    }
  }, [activeTheme]);

  const pushToast = useCallback((toast: Omit<ToastMessage, 'id'>) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { ...toast, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4200);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const syncTimetablesWithSchedules = useCallback(
    (nextSchedules: TeacherSchedule[], studentsOverride?: Student[]) => {
      const fallbackStart = latestDataRef.current.settings.batas_jam_masuk || '07:15';
      const sourceStudents = studentsOverride ?? latestDataRef.current.students;
      const canonicalClasses = Array.from(
        new Set(sourceStudents.map((s) => s.kelas.trim()).filter(Boolean))
      ).sort((a, b) => a.localeCompare(b));
      setTimetableConfigs((prev) => {
        const next = syncTimetableConfigsFromSchedules(
          prev,
          nextSchedules,
          fallbackStart,
          canonicalClasses
        );
        if (next === prev) {
          return prev;
        }
        saveTimetableConfigs(next);
        return next;
      });
    },
    []
  );

  useEffect(() => {
    return subscribeFirestoreUsage(() => {
      setFirestoreDailyUsage(loadFirestoreDailyUsage());
    });
  }, []);

  const firestoreQuota = useMemo(
    () =>
      buildFirestoreQuotaSnapshot(firestoreDailyUsage, {
        settings,
        students,
        records,
        masterSubjects,
        teacherSchedules,
        subjectAssignments,
        subjectRecords,
        accounts,
      }),
    [
      firestoreDailyUsage,
      settings,
      students,
      records,
      masterSubjects,
      teacherSchedules,
      subjectAssignments,
      subjectRecords,
      accounts,
    ]
  );

  // Request browser Persistent Storage & hydrate large datasets from IndexedDB if localStorage overflowed
  useEffect(() => {
    let cancelled = false;
    async function initMaxLocalStorage() {
      const persisted = await requestPersistentBrowserStorage();
      if (!cancelled && persisted) {
        setDeviceStorageEstimate((prev) => ({ ...prev, persisted: true }));
      }
      // Hydrate from IndexedDB if localStorage was capped at 5 MB and holds fewer records
      try {
        const [idbStudents, idbRecords, idbSubjectRecords] = await Promise.all([
          readStudentsBackupFromIdb(),
          readRecordsBackupFromIdb(),
          readSubjectRecordsBackupFromIdb(),
        ]);
        if (cancelled) return;
        if (idbStudents.length > latestFullSnapshotRef.current.students.length) {
          latestDataRef.current.students = idbStudents;
          latestFullSnapshotRef.current.students = idbStudents;
          setStudents(idbStudents);
        }
        if (idbRecords.length > latestFullSnapshotRef.current.records.length) {
          latestDataRef.current.records = idbRecords;
          latestFullSnapshotRef.current.records = idbRecords;
          setRecords(idbRecords);
        }
        if (
          idbSubjectRecords.length > latestFullSnapshotRef.current.subjectRecords.length
        ) {
          latestFullSnapshotRef.current.subjectRecords = idbSubjectRecords;
          setSubjectRecords(idbSubjectRecords);
        }
      } catch {
        // Ignore IndexedDB read fallback error
      }
    }
    void initMaxLocalStorage();
    return () => {
      cancelled = true;
    };
  }, []);

  // Measure real device/browser storage via Storage Quota API & listen for storage write errors
  useEffect(() => {
    let cancelled = false;
    async function probeDeviceStorage() {
      try {
        if (
          typeof navigator !== 'undefined' &&
          navigator.storage &&
          typeof navigator.storage.estimate === 'function'
        ) {
          const [est, persisted] = await Promise.all([
            navigator.storage.estimate(),
            typeof navigator.storage.persisted === 'function'
              ? navigator.storage.persisted().catch(() => false)
              : Promise.resolve(false),
          ]);
          if (!cancelled) {
            setDeviceStorageEstimate({
              usage: typeof est.usage === 'number' ? est.usage : null,
              quota: typeof est.quota === 'number' ? est.quota : null,
              persisted: Boolean(persisted),
            });
          }
        }
      } catch {
        // Fallback to IndexedDB/localStorage budget automatically
      }
    }
    void probeDeviceStorage();
    return () => {
      cancelled = true;
    };
  }, [storageRefreshTick, records.length, subjectRecords.length, students.length]);

  useEffect(() => {
    function handleStorageWriteErrorEvent(event: Event) {
      const custom = event as CustomEvent<{ message?: string }>;
      const msg =
        custom.detail?.message ||
        'Cache cepat browser (localStorage) penuh. Data besar diamankan di IndexedDB.';
      setStorageWriteError(msg);
      setStorageRefreshTick((t) => t + 1);
    }
    window.addEventListener(STORAGE_ERROR_EVENT, handleStorageWriteErrorEvent);
    return () => {
      window.removeEventListener(STORAGE_ERROR_EVENT, handleStorageWriteErrorEvent);
    };
  }, []);

  const handleRefreshStorageEstimate = useCallback(() => {
    setStorageWriteError(null);
    setStorageRefreshTick((t) => t + 1);
  }, []);

  const localStorageUsage = useMemo(() => {
    // Dependencies ensure recalculation whenever persisted app data or manual refresh changes
    void records.length;
    void subjectRecords.length;
    void students.length;
    void accounts.length;
    void settings;
    void storageRefreshTick;
    return measureLocalStorageUsage();
  }, [
    records.length,
    subjectRecords.length,
    students.length,
    accounts.length,
    settings,
    storageRefreshTick,
  ]);

  const liveAppBreakdown = useMemo(
    () =>
      estimateLiveAppDataBreakdown({
        students,
        records,
        subjectRecords,
        settings,
        otherCollections: {
          masterSubjects,
          teacherSchedules,
          subjectAssignments,
          timetableConfigs,
          accounts,
          lateCorrectionRequests,
        },
      }),
    [
      students,
      records,
      subjectRecords,
      settings,
      masterSubjects,
      teacherSchedules,
      subjectAssignments,
      timetableConfigs,
      accounts,
      lateCorrectionRequests,
    ]
  );

  const externalStorageSnapshot = useMemo(
    () =>
      buildExternalStorageSnapshot({
        deviceUsageBytes: deviceStorageEstimate.usage,
        deviceQuotaBytes: deviceStorageEstimate.quota,
        devicePersisted: deviceStorageEstimate.persisted,
        localUsage: localStorageUsage,
        liveAppBreakdown,
        cloudStorage: firestoreQuota.storage,
        cloudConnected,
      }),
    [
      deviceStorageEstimate,
      localStorageUsage,
      liveAppBreakdown,
      firestoreQuota.storage,
      cloudConnected,
    ]
  );

  const storageAlerts = useMemo(
    () =>
      evaluateMasterAdminStorageAlerts({
        localUsage: localStorageUsage,
        externalStorage: externalStorageSnapshot,
        firestoreQuota,
        cloudConnected,
        storageWriteError,
      }),
    [
      localStorageUsage,
      externalStorageSnapshot,
      firestoreQuota,
      cloudConnected,
      storageWriteError,
    ]
  );

  const academicYearAttendanceStats = useMemo(
    () => summarizeAttendanceByAcademicYear(records, subjectRecords, settings.tahun_ajaran),
    [records, subjectRecords, settings.tahun_ajaran]
  );

  const handleOpenStorageBackup = useCallback(() => {
    setSettingsInitialSubMenu('backup');
    setSettingsSubMenuNonce((n) => n + 1);
    navigateWithLoading('pengaturan');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [navigateWithLoading]);

  const handleResetLocalQuota = useCallback(() => {
    setFirestoreDailyUsage(resetFirestoreDailyUsage());
    pushToast({
      type: 'info',
      title: 'Counter Kuota Lokal Direset',
      description:
        'Penghitung penggunaan harian di perangkat ini direset ke 0. Total resmi tetap mengacu pada Firebase Console.',
    });
  }, [pushToast]);

  const isQuotaExceededError = (err: unknown): boolean => {
    const msg = (err instanceof Error ? err.message : String(err || '')).toLowerCase();
    return msg.includes('resource-exhausted') || msg.includes('quota exceeded');
  };

  // Automatically subscribe to the shared school Firestore workspace on boot (ZERO Google login!)
  // Listeners attach synchronously so even flaky networks or cold Netlify devices sync immediately.
  useEffect(() => {
    const workspaceId = resolveActiveCloudWorkspaceId();
    let cancelled = false;
    let retryTimer: number | null = null;

    setCloudSyncing(true);

    const scheduleAutoReconnect = () => {
      if (cancelled || retryTimer !== null || !isBrowserOnline()) return;
      const attempt = Math.min(cloudRetryAttemptRef.current, 3);
      cloudRetryAttemptRef.current = attempt + 1;
      const delayMs = 5000 * Math.pow(2, attempt);
      retryTimer = window.setTimeout(() => {
        retryTimer = null;
        if (!cancelled && isBrowserOnline()) {
          setCloudReconnectNonce((n) => n + 1);
        }
      }, delayMs);
    };

    const unsubscribeWorkspace = subscribeToSchoolWorkspace(workspaceId, {
      getFallbackSettings: () => latestDataRef.current.settings,
      onWorkspaceMissing: () => {
        if (cancelled || cloudWorkspaceBootstrappingRef.current) return;
        cloudWorkspaceBootstrappingRef.current = true;
        const snapshot = latestFullSnapshotRef.current;
        const effectiveScriptUrl = resolveEffectiveGasScriptUrl(snapshot.settings.script_url);
        const normalizedSnapshot: FullLocalSchoolSnapshot = {
          ...snapshot,
          settings: {
            ...snapshot.settings,
            script_url: effectiveScriptUrl,
          },
        };
        void ensureSchoolWorkspaceExists(workspaceId, normalizedSnapshot)
          .catch(() => {
            scheduleAutoReconnect();
          })
          .finally(() => {
            cloudWorkspaceBootstrappingRef.current = false;
          });
      },
      onServerSync: (collectionKey, count) => {
        if (cancelled) return;
        cloudServerHydratedRef.current[collectionKey] = true;
        if (collectionKey !== 'settings') {
          cloudCountsRef.current[collectionKey] = count;
        }
        if (collectionKey === 'timetableConfigs' && count === 0 && !autoBootstrappedTimetableConfigsRef.current) {
          const localConfigs = latestFullSnapshotRef.current.timetableConfigs || {};
          const hasCustomLocal = Object.values(localConfigs).some(
            (cfg) =>
              Boolean(cfg.bell_locked_by_admin) ||
              Boolean(cfg.day_overrides && Object.keys(cfg.day_overrides).length > 0) ||
              Object.keys(cfg.cells || {}).length > 0
          );
          if (hasCustomLocal) {
            autoBootstrappedTimetableConfigsRef.current = true;
            void bulkUpsertTimetableConfigsToCloud(workspaceId, localConfigs).catch(() => {
              autoBootstrappedTimetableConfigsRef.current = false;
            });
          }
        }
        cloudRetryAttemptRef.current = 0;
        setCloudConnected(true);
        setCloudSyncing(false);
        setLastSyncedAt(getCurrentTimeString());
      },
      onSettings: (cloudSettings) => {
        if (settingsSaveInFlightRef.current) return;
        const resolvedSettings: SchoolSettings = {
          ...cloudSettings,
          script_url: resolveEffectiveGasScriptUrl(
            cloudSettings.script_url || latestDataRef.current.settings.script_url
          ),
        };
        latestDataRef.current.settings = resolvedSettings;
        latestFullSnapshotRef.current.settings = resolvedSettings;
        setSettings(resolvedSettings);
        saveLocalSettings(resolvedSettings);
        saveDefaultSchoolIdentity({
          nama_sekolah: resolvedSettings.nama_sekolah,
          logo_sekolah: resolvedSettings.logo_sekolah || '',
        });
      },
      onStudents: (cloudStudents) => {
        cloudCountsRef.current.students = cloudStudents.length;
        latestDataRef.current.students = cloudStudents;
        latestFullSnapshotRef.current.students = cloudStudents;
        setStudents(cloudStudents);
        saveLocalStudents(cloudStudents);
      },
      onRecords: (cloudRecords) => {
        if (
          !shouldApplyCloudCollectionSnapshot({
            incomingCount: cloudRecords.length,
            localCount: latestDataRef.current.records.length,
            hasReceivedNonEmptyCloud: cloudHasNonEmptyRef.current.records,
            gasAutoSyncConfigured: Boolean(
              resolveEffectiveGasScriptUrl(latestDataRef.current.settings.script_url)
            ),
          })
        ) {
          return;
        }
        if (cloudRecords.length > 0) {
          cloudHasNonEmptyRef.current.records = true;
        }
        cloudCountsRef.current.records = cloudRecords.length;
        latestDataRef.current.records = cloudRecords;
        latestFullSnapshotRef.current.records = cloudRecords;
        setRecords(cloudRecords);
        saveLocalRecords(cloudRecords);
      },
      onMasterSubjects: (cloudSubjects) => {
        cloudCountsRef.current.masterSubjects = cloudSubjects.length;
        latestFullSnapshotRef.current.masterSubjects = cloudSubjects;
        setMasterSubjects(cloudSubjects);
        saveMasterSubjects(cloudSubjects);
      },
      onTeacherSchedules: (cloudSchedules) => {
        if (
          !shouldApplyCloudCollectionSnapshot({
            incomingCount: cloudSchedules.length,
            localCount: latestFullSnapshotRef.current.teacherSchedules.length,
            hasReceivedNonEmptyCloud: cloudHasNonEmptyRef.current.schedules,
            gasAutoSyncConfigured: Boolean(
              resolveEffectiveGasScriptUrl(latestDataRef.current.settings.script_url)
            ),
          })
        ) {
          return;
        }
        if (cloudSchedules.length > 0) {
          cloudHasNonEmptyRef.current.schedules = true;
        }
        cloudCountsRef.current.schedules = cloudSchedules.length;
        latestFullSnapshotRef.current.teacherSchedules = cloudSchedules;
        setTeacherSchedules(cloudSchedules);
        saveTeacherSchedules(cloudSchedules);
        syncTimetablesWithSchedules(cloudSchedules);
      },
      onTimetableConfigs: (cloudConfigs) => {
        const cloudKeys = Object.keys(cloudConfigs);
        cloudCountsRef.current.timetableConfigs = cloudKeys.length;
        if (cloudKeys.length === 0) return;
        const fallbackStart = latestDataRef.current.settings.batas_jam_masuk || '07:15';
        const canonicalClasses = Array.from(
          new Set(latestDataRef.current.students.map((s) => s.kelas.trim()).filter(Boolean))
        ).sort((a, b) => a.localeCompare(b));
        setTimetableConfigs((prev) => {
          const merged = mergeCloudTimetableConfigs(
            prev,
            cloudConfigs,
            latestFullSnapshotRef.current.teacherSchedules,
            fallbackStart,
            canonicalClasses
          );
          latestFullSnapshotRef.current.timetableConfigs = merged;
          saveTimetableConfigs(merged);
          return merged;
        });
      },
      onSubjectAssignments: (cloudAssignments) => {
        if (
          !shouldApplyCloudCollectionSnapshot({
            incomingCount: cloudAssignments.length,
            localCount: latestFullSnapshotRef.current.subjectAssignments.length,
            hasReceivedNonEmptyCloud: cloudHasNonEmptyRef.current.subjectAssignments,
            gasAutoSyncConfigured: Boolean(
              resolveEffectiveGasScriptUrl(latestDataRef.current.settings.script_url)
            ),
          })
        ) {
          return;
        }
        if (cloudAssignments.length > 0) {
          cloudHasNonEmptyRef.current.subjectAssignments = true;
        }
        cloudCountsRef.current.subjectAssignments = cloudAssignments.length;
        latestFullSnapshotRef.current.subjectAssignments = cloudAssignments;
        setSubjectAssignments(cloudAssignments);
        saveSubjectAssignments(cloudAssignments);
      },
      onSubjectRecords: (cloudSubjectRecords) => {
        if (
          !shouldApplyCloudCollectionSnapshot({
            incomingCount: cloudSubjectRecords.length,
            localCount: latestFullSnapshotRef.current.subjectRecords.length,
            hasReceivedNonEmptyCloud: cloudHasNonEmptyRef.current.subjectRecords,
            gasAutoSyncConfigured: Boolean(
              resolveEffectiveGasScriptUrl(latestDataRef.current.settings.script_url)
            ),
          })
        ) {
          return;
        }
        if (cloudSubjectRecords.length > 0) {
          cloudHasNonEmptyRef.current.subjectRecords = true;
        }
        cloudCountsRef.current.subjectRecords = cloudSubjectRecords.length;
        latestFullSnapshotRef.current.subjectRecords = cloudSubjectRecords;
        setSubjectRecords(cloudSubjectRecords);
        saveSubjectRecords(cloudSubjectRecords);
      },
      onAccounts: (cloudAccounts) => {
        cloudCountsRef.current.accounts = cloudAccounts.length;
        latestFullSnapshotRef.current.accounts = cloudAccounts;
        setAccounts(cloudAccounts);
        saveUserAccounts(cloudAccounts);
        setSession((prevSession) => {
          if (!prevSession) return prevSession;
          const matched = cloudAccounts.find(
            (a) =>
              a.id === prevSession.userId ||
              a.username.toLowerCase() === prevSession.username.toLowerCase()
          );
          if (!matched) return prevSession;
          const syncedSession: AuthSession = {
            userId: matched.id,
            username: matched.username,
            nama: matched.nama,
            nip: matched.nip,
            role: matched.role,
            jabatan: formatRoleLabel(matched.role, matched.kelas_binaan),
            kelas_binaan: matched.kelas_binaan,
            foto_profil: matched.foto_profil,
          };
          if (
            syncedSession.userId === prevSession.userId &&
            syncedSession.username === prevSession.username &&
            syncedSession.nama === prevSession.nama &&
            (syncedSession.nip || '') === (prevSession.nip || '') &&
            syncedSession.role === prevSession.role &&
            syncedSession.jabatan === prevSession.jabatan &&
            (syncedSession.kelas_binaan || '') === (prevSession.kelas_binaan || '') &&
            (syncedSession.foto_profil || '') === (prevSession.foto_profil || '')
          ) {
            return prevSession;
          }
          saveAuthSession(syncedSession);
          return syncedSession;
        });
      },
      onLateCorrectionRequests: (cloudRequests) => {
        cloudCountsRef.current.lateCorrectionRequests = cloudRequests.length;
        latestFullSnapshotRef.current.lateCorrectionRequests = cloudRequests;
        setLateCorrectionRequests(cloudRequests);
        saveLocalLateCorrectionRequests(cloudRequests);
      },
      onSyncActivity: () => {
        if (cancelled) return;
        setCloudConnected(true);
        setCloudSyncing(false);
        setLastSyncedAt(getCurrentTimeString());
      },
      onError: (err, path) => {
        if (cancelled) return;
        setCloudSyncing(false);
        if (isQuotaExceededError(err)) {
          pushToast({
            type: 'warning',
            title: 'Kuota Gratis Firestore Hari Ini Habis',
            description:
              'Batas gratis harian Spark Plan tercapai (reset otomatis 00:00 PT / 14:00 WIB). Data lokal tetap aman digunakan.',
          });
          return;
        }
        setCloudConnected(false);
        scheduleAutoReconnect();
        if (isBrowserOnline()) {
          pushToast({
            type: 'warning',
            title: 'Menyambungkan Ulang Cloud Firebase',
            description: `Koneksi ke ${path} terganggu sementara. Aplikasi mencoba menyinkronkan ulang otomatis.`,
          });
        }
      },
    });

    return () => {
      cancelled = true;
      if (retryTimer !== null) {
        window.clearTimeout(retryTimer);
      }
      unsubscribeWorkspace();
    };
  }, [cloudReconnectNonce, pushToast]);

  const runCloudWrite = useCallback(
    (writer: (workspaceId: string) => Promise<void>) => {
      const workspaceId = resolveActiveCloudWorkspaceId();
      void writer(workspaceId)
        .then(() => {
          setCloudConnected(true);
          setLastSyncedAt(getCurrentTimeString());
        })
        .catch((err) => {
          if (isQuotaExceededError(err)) {
            pushToast({
              type: 'warning',
              title: 'Kuota Gratis Firestore Tercapai',
              description:
                'Perubahan tersimpan lokal. Kuota gratis Spark Plan akan reset otomatis besok atau cek di menu Cloud & Sheets.',
            });
            return;
          }
          if (isBrowserOnline()) {
            pushToast({
              type: 'warning',
              title: 'Perubahan Tersimpan Lokal',
              description:
                'Sinkronisasi cloud tertunda. Pastikan perangkat terhubung ke internet.',
            });
          }
        });
    },
    [pushToast]
  );

  // Pull the latest server data directly from Firestore (zero Google Auth required)
  const handlePullLatestFromCloud = useCallback(
    async (silent = false): Promise<boolean> => {
      const workspaceId = resolveActiveCloudWorkspaceId();
      setCloudSyncing(true);
      try {
        const remote = await pullSchoolWorkspaceFromServer(
          workspaceId,
          latestDataRef.current.settings
        );

        const resolvedSettings: SchoolSettings = {
          ...remote.settings,
          script_url: resolveEffectiveGasScriptUrl(
            remote.settings.script_url || latestDataRef.current.settings.script_url
          ),
        };
        latestDataRef.current.settings = resolvedSettings;
        latestFullSnapshotRef.current.settings = resolvedSettings;
        setSettings(resolvedSettings);
        saveLocalSettings(resolvedSettings);
        saveDefaultSchoolIdentity({
          nama_sekolah: resolvedSettings.nama_sekolah,
          logo_sekolah: resolvedSettings.logo_sekolah || '',
        });
        cloudServerHydratedRef.current.settings = true;

        if (remote.students.length > 0) {
          cloudCountsRef.current.students = remote.students.length;
          cloudServerHydratedRef.current.students = true;
          latestDataRef.current.students = remote.students;
          latestFullSnapshotRef.current.students = remote.students;
          setStudents(remote.students);
          saveLocalStudents(remote.students);
        }

        if (remote.records.length > 0 || cloudHasNonEmptyRef.current.records) {
          if (remote.records.length > 0) {
            cloudHasNonEmptyRef.current.records = true;
          }
          cloudCountsRef.current.records = remote.records.length;
          cloudServerHydratedRef.current.records = true;
          latestDataRef.current.records = remote.records;
          latestFullSnapshotRef.current.records = remote.records;
          setRecords(remote.records);
          saveLocalRecords(remote.records);
        }

        if (remote.masterSubjects.length > 0) {
          cloudCountsRef.current.masterSubjects = remote.masterSubjects.length;
          cloudServerHydratedRef.current.masterSubjects = true;
          latestFullSnapshotRef.current.masterSubjects = remote.masterSubjects;
          setMasterSubjects(remote.masterSubjects);
          saveMasterSubjects(remote.masterSubjects);
        }

        if (remote.teacherSchedules.length > 0 || cloudHasNonEmptyRef.current.schedules) {
          if (remote.teacherSchedules.length > 0) {
            cloudHasNonEmptyRef.current.schedules = true;
          }
          cloudCountsRef.current.schedules = remote.teacherSchedules.length;
          cloudServerHydratedRef.current.schedules = true;
          latestFullSnapshotRef.current.teacherSchedules = remote.teacherSchedules;
          setTeacherSchedules(remote.teacherSchedules);
          saveTeacherSchedules(remote.teacherSchedules);
          syncTimetablesWithSchedules(remote.teacherSchedules);
        }

        if (
          remote.timetableConfigs &&
          Object.keys(remote.timetableConfigs).length > 0
        ) {
          const remoteTt = remote.timetableConfigs;
          const fallbackStart = resolvedSettings.batas_jam_masuk || '07:15';
          const canonicalClasses = Array.from(
            new Set(
              (remote.students.length > 0 ? remote.students : latestDataRef.current.students)
                .map((s) => s.kelas.trim())
                .filter(Boolean)
            )
          ).sort((a, b) => a.localeCompare(b));
          const schedulesForMerge =
            remote.teacherSchedules.length > 0
              ? remote.teacherSchedules
              : latestFullSnapshotRef.current.teacherSchedules;
          cloudCountsRef.current.timetableConfigs = Object.keys(remoteTt).length;
          cloudServerHydratedRef.current.timetableConfigs = true;
          setTimetableConfigs((prev) => {
            const merged = mergeCloudTimetableConfigs(
              prev,
              remoteTt,
              schedulesForMerge,
              fallbackStart,
              canonicalClasses
            );
            latestFullSnapshotRef.current.timetableConfigs = merged;
            saveTimetableConfigs(merged);
            return merged;
          });
        }

        if (
          remote.subjectAssignments.length > 0 ||
          cloudHasNonEmptyRef.current.subjectAssignments
        ) {
          if (remote.subjectAssignments.length > 0) {
            cloudHasNonEmptyRef.current.subjectAssignments = true;
          }
          cloudCountsRef.current.subjectAssignments = remote.subjectAssignments.length;
          cloudServerHydratedRef.current.subjectAssignments = true;
          latestFullSnapshotRef.current.subjectAssignments = remote.subjectAssignments;
          setSubjectAssignments(remote.subjectAssignments);
          saveSubjectAssignments(remote.subjectAssignments);
        }

        if (remote.subjectRecords.length > 0 || cloudHasNonEmptyRef.current.subjectRecords) {
          if (remote.subjectRecords.length > 0) {
            cloudHasNonEmptyRef.current.subjectRecords = true;
          }
          cloudCountsRef.current.subjectRecords = remote.subjectRecords.length;
          cloudServerHydratedRef.current.subjectRecords = true;
          latestFullSnapshotRef.current.subjectRecords = remote.subjectRecords;
          setSubjectRecords(remote.subjectRecords);
          saveSubjectRecords(remote.subjectRecords);
        }

        if (remote.accounts.length > 0) {
          cloudCountsRef.current.accounts = remote.accounts.length;
          cloudServerHydratedRef.current.accounts = true;
          latestFullSnapshotRef.current.accounts = remote.accounts;
          setAccounts(remote.accounts);
          saveUserAccounts(remote.accounts);
        }

        if (remote.lateCorrectionRequests) {
          cloudCountsRef.current.lateCorrectionRequests = remote.lateCorrectionRequests.length;
          cloudServerHydratedRef.current.lateCorrectionRequests = true;
          latestFullSnapshotRef.current.lateCorrectionRequests = remote.lateCorrectionRequests;
          setLateCorrectionRequests(remote.lateCorrectionRequests);
          saveLocalLateCorrectionRequests(remote.lateCorrectionRequests);
        }

        setCloudConnected(true);
        setCloudSyncing(false);
        setLastSyncedAt(getCurrentTimeString());
        if (!silent) {
          pushToast({
            type: 'success',
            title: 'Data Terbaru Berhasil Dimuat dari Cloud',
            description: `${remote.students.length} siswa, ${remote.records.length} presensi, ${remote.accounts.length} akun, dan ${remote.teacherSchedules.length} jadwal diperbarui otomatis tanpa login Google.`,
          });
        }
        return true;
      } catch (err) {
        setCloudSyncing(false);
        if (!silent) {
          pushToast({
            type: 'warning',
            title: 'Gagal Memuat Ulang Cloud Firebase',
            description:
              err instanceof Error
                ? err.message
                : 'Periksa koneksi internet Anda lalu coba kembali.',
          });
        }
        return false;
      }
    },
    [pushToast]
  );

  // Automatic reconnect without Google OAuth login popup
  const handleConnectCloud = useCallback(async (): Promise<boolean> => {
    setCloudSyncing(true);
    cloudRetryAttemptRef.current = 0;
    setCloudReconnectNonce((n) => n + 1);
    return handlePullLatestFromCloud(false);
  }, [handlePullLatestFromCloud]);

  const handlePushLocalToCloud = useCallback(async () => {
    const workspaceId = resolveActiveCloudWorkspaceId();
    setCloudSyncing(true);
    try {
      const snapshot = latestFullSnapshotRef.current;
      await pushFullLocalStateToCloud(workspaceId, snapshot, false);
      setCloudConnected(true);
      setLastSyncedAt(getCurrentTimeString());
      pushToast({
        type: 'success',
        title: 'Data Lokal Tersinkron ke Cloud',
        description: `${snapshot.students.length} siswa, ${snapshot.records.length} presensi, jadwal mapel, dan pengaturan berhasil dikirim ke Firebase.`,
      });
    } catch (err) {
      pushToast({
        type: 'error',
        title: 'Gagal Mengirim ke Cloud',
        description: err instanceof Error ? err.message : 'Periksa koneksi internet Anda.',
      });
    } finally {
      setCloudSyncing(false);
    }
  }, [pushToast]);

  const syncFromGas = useCallback(
    async (
      scriptUrl: string,
      silent = false,
      options?: { forcePullRemote?: boolean }
    ): Promise<{
      ok: boolean;
      hasRemoteData: boolean;
      studentsCount: number;
      recordsCount: number;
      accountsCount: number;
      schedulesCount: number;
      subjectRecordsCount: number;
    }> => {
      const emptyResult = {
        ok: false,
        hasRemoteData: false,
        studentsCount: 0,
        recordsCount: 0,
        accountsCount: 0,
        schedulesCount: 0,
        subjectRecordsCount: 0,
      };
      const trimmed = scriptUrl.trim();
      if (!trimmed) {
        setConnectionStatus('offline');
        setSheetsSupportsAkun(null);
        if (!silent) {
          pushToast({
            type: 'info',
            title: 'Mode Offline / Cache Lokal',
            description:
              'Isi Web App URL Google Apps Script di menu Pengaturan untuk sinkronisasi ke Google Sheets.',
          });
        }
        return emptyResult;
      }

      if (!isBrowserOnline()) {
        setIsOnline(false);
        setConnectionStatus('offline');
        if (!silent) {
          pushToast({
            type: 'warning',
            title: 'Perangkat Sedang Offline',
            description:
              'Koneksi internet belum tersedia. Data tetap aman di penyimpanan offline dan akan tersinkron otomatis saat terhubung kembali.',
          });
        }
        return emptyResult;
      }

      const forcePullRemote = Boolean(options?.forcePullRemote);
      if (syncInFlightRef.current && !forcePullRemote) return emptyResult;
      syncInFlightRef.current = true;

      if (!silent || forcePullRemote) {
        setConnectionStatus('syncing');
      }

      try {
        // Flush any queued offline mutations before pulling remote state
        // (Skip flush when connecting a fresh device via forcePullRemote so stale defaults aren't pushed)
        const flushResult = forcePullRemote
          ? { flushed: 0, remaining: loadSyncQueue().length, lastError: undefined as string | undefined }
          : await flushSyncQueue(trimmed);
        setPendingSyncCount(flushResult.remaining);
        if (flushResult.flushed > 0) {
          pushToast({
            type: 'success',
            title: 'Data Offline Tersinkronisasi',
            description: `${flushResult.flushed} data yang disimpan saat offline berhasil dikirim otomatis ke Google Sheets.`,
          });
        } else if (flushResult.remaining > 0 && !silent && flushResult.lastError) {
          pushToast({
            type: 'warning',
            title: 'Sebagian Antrean Belum Tersimpan ke Sheets',
            description: `${flushResult.remaining} perubahan masih menunggu: ${flushResult.lastError}`,
          });
        }

        const fetchStartedAt = Date.now();
        const remote = await fetchAllFromGas(trimmed);
        setSheetsSupportsAkun(remote.supportsAkun);

        const canApplyRemoteStudents =
          (forcePullRemote ||
            (flushResult.remaining === 0 &&
              studentsSaveInFlightCountRef.current === 0 &&
              lastLocalStudentsSaveAtRef.current <= fetchStartedAt)) &&
          shouldApplyGasCollectionUpdate({
            forcePullRemote,
            cloudServerHydrated: cloudServerHydratedRef.current.students,
            cloudItemCount: cloudCountsRef.current.students,
            gasItemCount: remote.students.length,
          });

        if (canApplyRemoteStudents) {
          const mergedStudents = mergeStudentsPreservingArchives(
            latestDataRef.current.students,
            remote.students,
            latestDataRef.current.settings.tahun_ajaran
          );
          latestDataRef.current.students = mergedStudents;
          latestFullSnapshotRef.current.students = mergedStudents;
          setStudents(mergedStudents);
          saveLocalStudents(mergedStudents);
        }

        const canApplyRemoteRecords =
          (forcePullRemote ||
            (flushResult.remaining === 0 &&
              recordsSaveInFlightCountRef.current === 0 &&
              lastLocalRecordsSaveAtRef.current <= fetchStartedAt)) &&
          shouldApplyGasCollectionUpdate({
            forcePullRemote,
            cloudServerHydrated: cloudServerHydratedRef.current.records,
            cloudItemCount: cloudCountsRef.current.records,
            gasItemCount: remote.records.length,
          });

        if (canApplyRemoteRecords) {
          latestDataRef.current.records = remote.records;
          latestFullSnapshotRef.current.records = remote.records;
          setRecords(remote.records);
          saveLocalRecords(remote.records);
        }

        const shouldSkipSettingsMerge =
          !forcePullRemote &&
          (settingsSaveInFlightRef.current ||
            lastLocalSettingsSaveAtRef.current > fetchStartedAt ||
            cloudServerHydratedRef.current.settings);

        const hasRemoteSettingsFields =
          Boolean(remote.settings) &&
          (Boolean(remote.settings.nama_sekolah) ||
            remote.settings.nama_kepala_sekolah !== undefined ||
            remote.settings.nip_kepala_sekolah !== undefined ||
            remote.settings.ttd_kepala_sekolah !== undefined ||
            remote.settings.cap_sekolah !== undefined ||
            Boolean(remote.settings.batas_jam_masuk) ||
            Boolean(remote.settings.mode_presensi) ||
            Boolean(remote.settings.jam_pulang_standar) ||
            Boolean(remote.settings.tahun_ajaran) ||
            Boolean(remote.settings.semester) ||
            Boolean(remote.settings.tema) ||
            Boolean(remote.settings.logo_sekolah));

        if (!shouldSkipSettingsMerge && (hasRemoteSettingsFields || forcePullRemote)) {
          setSettings((prev) => {
            const merged: SchoolSettings = {
              ...prev,
              nama_sekolah: remote.settings.nama_sekolah?.trim()
                ? remote.settings.nama_sekolah.trim()
                : prev.nama_sekolah,
              nama_kepala_sekolah:
                remote.settings.nama_kepala_sekolah !== undefined
                  ? forcePullRemote
                    ? String(remote.settings.nama_kepala_sekolah).trim()
                    : remote.settings.nama_kepala_sekolah.trim() || prev.nama_kepala_sekolah
                  : prev.nama_kepala_sekolah,
              nip_kepala_sekolah:
                remote.settings.nip_kepala_sekolah !== undefined
                  ? forcePullRemote
                    ? String(remote.settings.nip_kepala_sekolah).trim()
                    : remote.settings.nip_kepala_sekolah.trim() || prev.nip_kepala_sekolah
                  : prev.nip_kepala_sekolah,
              ttd_kepala_sekolah:
                remote.settings.ttd_kepala_sekolah !== undefined
                  ? forcePullRemote
                    ? String(remote.settings.ttd_kepala_sekolah).trim()
                    : remote.settings.ttd_kepala_sekolah.trim() || prev.ttd_kepala_sekolah
                  : prev.ttd_kepala_sekolah,
              cap_sekolah:
                remote.settings.cap_sekolah !== undefined
                  ? forcePullRemote
                    ? String(remote.settings.cap_sekolah).trim()
                    : remote.settings.cap_sekolah.trim() || prev.cap_sekolah
                  : prev.cap_sekolah,
              batas_jam_masuk: remote.settings.batas_jam_masuk
                ? normalizeTimeHHMM(remote.settings.batas_jam_masuk, prev.batas_jam_masuk)
                : prev.batas_jam_masuk,
              mode_presensi: remote.settings.mode_presensi
                ? normalizeScheduleMode(remote.settings.mode_presensi, prev.mode_presensi)
                : prev.mode_presensi,
              jam_pulang_standar: remote.settings.jam_pulang_standar
                ? normalizeTimeHHMM(
                    remote.settings.jam_pulang_standar,
                    prev.jam_pulang_standar
                  )
                : prev.jam_pulang_standar,
              tahun_ajaran: remote.settings.tahun_ajaran?.trim() || prev.tahun_ajaran,
              semester: remote.settings.semester
                ? normalizeSemester(remote.settings.semester, prev.semester || 'ganjil')
                : prev.semester || 'ganjil',
              tema: remote.settings.tema
                ? normalizeThemeId(remote.settings.tema, prev.tema)
                : prev.tema,
              logo_sekolah: remote.settings.logo_sekolah?.trim()
                ? remote.settings.logo_sekolah.trim()
                : prev.logo_sekolah,
              logo_provinsi:
                remote.settings.logo_provinsi !== undefined
                  ? String(remote.settings.logo_provinsi).trim() || prev.logo_provinsi
                  : prev.logo_provinsi,
              kop_baris_1:
                remote.settings.kop_baris_1 !== undefined
                  ? String(remote.settings.kop_baris_1).trim() || prev.kop_baris_1
                  : prev.kop_baris_1,
              kop_baris_2:
                remote.settings.kop_baris_2 !== undefined
                  ? String(remote.settings.kop_baris_2).trim() || prev.kop_baris_2
                  : prev.kop_baris_2,
              kop_baris_3:
                remote.settings.kop_baris_3 !== undefined
                  ? String(remote.settings.kop_baris_3).trim() || prev.kop_baris_3
                  : prev.kop_baris_3,
              script_url: trimmed,
            };
            const unchanged =
              merged.nama_sekolah === prev.nama_sekolah &&
              (merged.nama_kepala_sekolah || '') === (prev.nama_kepala_sekolah || '') &&
              (merged.nip_kepala_sekolah || '') === (prev.nip_kepala_sekolah || '') &&
              (merged.ttd_kepala_sekolah || '') === (prev.ttd_kepala_sekolah || '') &&
              (merged.cap_sekolah || '') === (prev.cap_sekolah || '') &&
              merged.batas_jam_masuk === prev.batas_jam_masuk &&
              merged.mode_presensi === prev.mode_presensi &&
              merged.jam_pulang_standar === prev.jam_pulang_standar &&
              merged.tahun_ajaran === prev.tahun_ajaran &&
              (merged.semester || 'ganjil') === (prev.semester || 'ganjil') &&
              merged.tema === prev.tema &&
              (merged.logo_sekolah || '') === (prev.logo_sekolah || '') &&
              (merged.logo_provinsi || '') === (prev.logo_provinsi || '') &&
              (merged.kop_baris_1 || '') === (prev.kop_baris_1 || '') &&
              (merged.kop_baris_2 || '') === (prev.kop_baris_2 || '') &&
              (merged.kop_baris_3 || '') === (prev.kop_baris_3 || '') &&
              merged.script_url === prev.script_url;
            if (unchanged) {
              return prev;
            }
            latestDataRef.current.settings = merged;
            latestFullSnapshotRef.current.settings = merged;
            saveLocalSettings(merged);
            saveDefaultSchoolIdentity({
              nama_sekolah: merged.nama_sekolah,
              logo_sekolah: merged.logo_sekolah || '',
            });
            return merged;
          });
        }

        let syncedAccountsCount = remote.accounts.length;
        const canApplyRemoteAccounts =
          shouldApplyGasCollectionUpdate({
            forcePullRemote,
            cloudServerHydrated: cloudServerHydratedRef.current.accounts,
            cloudItemCount: cloudCountsRef.current.accounts,
            gasItemCount: remote.accounts.length,
          }) &&
          (forcePullRemote ||
            (!accountsSaveInFlightRef.current &&
              lastLocalAccountsSaveAtRef.current <= fetchStartedAt));

        if (canApplyRemoteAccounts) {
          const prevAccounts = latestFullSnapshotRef.current.accounts;
          const mergedRemoteAccounts = remote.accounts.map((acc) => {
            if (acc.foto_profil) return acc;
            const existingLocal = prevAccounts.find(
              (a) =>
                a.id === acc.id ||
                a.username.toLowerCase() === acc.username.toLowerCase()
            );
            return existingLocal?.foto_profil
              ? { ...acc, foto_profil: existingLocal.foto_profil }
              : acc;
          });
          latestFullSnapshotRef.current.accounts = mergedRemoteAccounts;
          setAccounts(mergedRemoteAccounts);
          saveUserAccounts(mergedRemoteAccounts);
          setSession((prevSession) => {
            if (!prevSession) return prevSession;
            const matched = mergedRemoteAccounts.find(
              (a) =>
                a.id === prevSession.userId ||
                a.username.toLowerCase() === prevSession.username.toLowerCase()
            );
            if (!matched) return prevSession;
            const syncedSession: AuthSession = {
              userId: matched.id,
              username: matched.username,
              nama: matched.nama,
              nip: matched.nip,
              role: matched.role,
              jabatan: formatRoleLabel(matched.role, matched.kelas_binaan),
              kelas_binaan: matched.kelas_binaan,
              foto_profil: matched.foto_profil,
            };
            if (
              syncedSession.userId === prevSession.userId &&
              syncedSession.username === prevSession.username &&
              syncedSession.nama === prevSession.nama &&
              (syncedSession.nip || '') === (prevSession.nip || '') &&
              syncedSession.role === prevSession.role &&
              syncedSession.jabatan === prevSession.jabatan &&
              (syncedSession.kelas_binaan || '') === (prevSession.kelas_binaan || '') &&
              (syncedSession.foto_profil || '') === (prevSession.foto_profil || '')
            ) {
              return prevSession;
            }
            saveAuthSession(syncedSession);
            return syncedSession;
          });
        } else if (
          !forcePullRemote &&
          remote.supportsAkun &&
          remote.accounts.length === 0 &&
          !accountsSaveInFlightRef.current &&
          autoSeededAkunForUrlRef.current !== trimmed &&
          latestFullSnapshotRef.current.accounts.length > 0
        ) {
          autoSeededAkunForUrlRef.current = trimmed;
          accountsSaveInFlightRef.current = true;
          try {
            await postToGas(trimmed, 'syncAkun', {
              accounts: latestFullSnapshotRef.current.accounts,
            });
            syncedAccountsCount = latestFullSnapshotRef.current.accounts.length;
          } catch {
            // Will retry on next manual push or account edit
          } finally {
            lastLocalAccountsSaveAtRef.current = Date.now();
            accountsSaveInFlightRef.current = false;
          }
        }

        if (
          forcePullRemote ||
          (flushResult.remaining === 0 &&
            academicSaveInFlightCountRef.current === 0 &&
            lastLocalAcademicSaveAtRef.current <= fetchStartedAt)
        ) {
          if (
            shouldApplyGasCollectionUpdate({
              forcePullRemote,
              cloudServerHydrated: cloudServerHydratedRef.current.masterSubjects,
              cloudItemCount: cloudCountsRef.current.masterSubjects,
              gasItemCount: remote.masterSubjects.length,
            })
          ) {
            latestFullSnapshotRef.current.masterSubjects = remote.masterSubjects;
            setMasterSubjects(remote.masterSubjects);
            saveMasterSubjects(remote.masterSubjects);
          }
          const applyGasSchedules = shouldApplyGasCollectionUpdate({
            forcePullRemote,
            cloudServerHydrated: cloudServerHydratedRef.current.schedules,
            cloudItemCount: cloudCountsRef.current.schedules,
            gasItemCount: remote.teacherSchedules.length,
          });
          const applyGasAssignments = shouldApplyGasCollectionUpdate({
            forcePullRemote,
            cloudServerHydrated: cloudServerHydratedRef.current.subjectAssignments,
            cloudItemCount: cloudCountsRef.current.subjectAssignments,
            gasItemCount: remote.subjectAssignments.length,
          });
          if (applyGasSchedules || applyGasAssignments) {
            const baseSchedules = applyGasSchedules
              ? remote.teacherSchedules
              : latestFullSnapshotRef.current.teacherSchedules;
            const baseAssignments = applyGasAssignments
              ? remote.subjectAssignments
              : latestFullSnapshotRef.current.subjectAssignments;
            const reconciled = reconcileSchedulesAndAssignments(
              baseSchedules,
              baseAssignments,
              normalizeSemester(latestDataRef.current.settings.semester, 'ganjil')
            );
            latestFullSnapshotRef.current.teacherSchedules = reconciled.schedules;
            setTeacherSchedules(reconciled.schedules);
            saveTeacherSchedules(reconciled.schedules);
            syncTimetablesWithSchedules(reconciled.schedules);
            latestFullSnapshotRef.current.subjectAssignments = reconciled.assignments;
            setSubjectAssignments(reconciled.assignments);
            saveSubjectAssignments(reconciled.assignments);
          }
          if (
            shouldApplyGasCollectionUpdate({
              forcePullRemote,
              cloudServerHydrated: cloudServerHydratedRef.current.subjectRecords,
              cloudItemCount: cloudCountsRef.current.subjectRecords,
              gasItemCount: remote.subjectRecords.length,
            })
          ) {
            latestFullSnapshotRef.current.subjectRecords = remote.subjectRecords;
            setSubjectRecords(remote.subjectRecords);
            saveSubjectRecords(remote.subjectRecords);
          }
        }

        const gasResultSummary = {
          ok: true,
          hasRemoteData: remote.hasRemoteData,
          studentsCount: remote.students.length,
          recordsCount: remote.records.length,
          accountsCount: syncedAccountsCount,
          schedulesCount: remote.teacherSchedules.length,
          subjectRecordsCount: remote.subjectRecords.length,
        };

        // Bridge Google Sheets data -> Firestore automatically once ONLY AFTER Firestore
        // server hydration confirms a collection is empty (prevents fresh-device 500-write races).
        const isCloudServerHydrated =
          cloudServerHydratedRef.current.settings &&
          cloudServerHydratedRef.current.students &&
          cloudServerHydratedRef.current.accounts;
        if (
          shouldBridgeGasDataToFirestore({
            cloudConnected: cloudConnectedRef.current,
            cloudServerHydrated: isCloudServerHydrated,
            alreadyBridged: bridgedGasToFirestoreRef.current,
            forcePullRemote,
            gasResult: gasResultSummary,
            cloudCountsBeforeGas: cloudCountsRef.current,
          })
        ) {
          bridgedGasToFirestoreRef.current = true;
          const workspaceId = resolveActiveCloudWorkspaceId();
          void pushFullLocalStateToCloud(workspaceId, latestFullSnapshotRef.current, false).catch(
            () => {
              // Keep silent; local and Sheets data remain intact
            }
          );
        }

        setConnectionStatus(flushResult.remaining > 0 ? 'error' : 'connected');
        setLastSyncedAt(getCurrentTimeString());
        if (!silent && flushResult.remaining === 0) {
          if (!remote.supportsAkun) {
            pushToast({
              type: 'warning',
              title: 'Sinkronisasi Berhasil — Sheet Akun Belum Aktif',
              description:
                'Code.gs pada Spreadsheet masih versi lama dan belum memiliki Sheet Akun. Salin Code.gs terbaru di Pengaturan → Cloud & Sheets lalu lakukan Deploy Versi Baru agar Data Akun & Akses tersinkron.',
            });
          } else {
            pushToast({
              type: 'success',
              title: 'Sinkronisasi Penuh Berhasil',
              description: `Semua data disinkronkan dari Google Sheets (${remote.students.length} siswa, ${remote.records.length} presensi, ${syncedAccountsCount} akun, ${remote.masterSubjects.length} mapel, ${remote.teacherSchedules.length} jadwal, ${remote.subjectRecords.length} presensi mapel & pengaturan sekolah).`,
            });
          }
        }
        return gasResultSummary;
      } catch (err) {
        setConnectionStatus(!isBrowserOnline() ? 'offline' : 'error');
        if (!silent) {
          pushToast({
            type: 'error',
            title: 'Gagal Memuat dari Google Sheets',
            description:
              err instanceof Error
                ? `${err.message}. Menggunakan data cache lokal.`
                : 'Menggunakan data cache lokal.',
          });
        }
        return emptyResult;
      } finally {
        syncInFlightRef.current = false;
      }
    },
    [pushToast]
  );

  // Hydrate offline queue from IndexedDB backup on mount
  useEffect(() => {
    let active = true;
    void hydrateSyncQueueFromOfflineStore()
      .then((queue) => {
        if (!active) return;
        setPendingSyncCount(queue.length);
      })
      .catch(() => {
        // Ignore IndexedDB hydration errors on restricted browsers
      });
    return () => {
      active = false;
    };
  }, []);

  const flushOfflineQueueNow = useCallback(
    async (opts?: { fromReconnect?: boolean; silentIfEmpty?: boolean }) => {
      if (!isBrowserOnline()) {
        setIsOnline(false);
        setConnectionStatus('offline');
        return;
      }
      const targetUrl = latestFullSnapshotRef.current.settings.script_url.trim();
      const pendingBefore = loadSyncQueue().length;

      if (targetUrl && pendingBefore > 0) {
        setSyncingQueue(true);
        setConnectionStatus('syncing');
        try {
          const flushResult = await flushSyncQueue(targetUrl);
          setPendingSyncCount(flushResult.remaining);
          if (flushResult.flushed > 0) {
            setLastSyncedAt(getCurrentTimeString());
            setConnectionStatus(flushResult.remaining > 0 ? 'error' : 'connected');
            pushToast({
              type: 'success',
              title: opts?.fromReconnect
                ? 'Koneksi Internet Kembali — Data Offline Tersinkron'
                : 'Antrean Offline Berhasil Disinkronkan',
              description:
                flushResult.remaining === 0
                  ? `${flushResult.flushed} data presensi/perubahan offline berhasil disimpan otomatis ke Google Sheets.`
                  : `${flushResult.flushed} data terkirim, ${flushResult.remaining} data masih menunggu koneksi stabil.`,
            });
            if (flushResult.remaining === 0) {
              void syncFromGas(targetUrl, true);
            }
          } else if (flushResult.remaining > 0 && flushResult.lastError) {
            setConnectionStatus('error');
            pushToast({
              type: 'warning',
              title: 'Sinkronisasi Antrean Tertunda',
              description: `${flushResult.remaining} data tetap aman di perangkat: ${flushResult.lastError}`,
            });
          }
        } finally {
          setSyncingQueue(false);
        }
        return;
      }

      if (opts?.fromReconnect) {
        if (targetUrl) {
          void syncFromGas(targetUrl, true);
        }
        if (cloudConnected) {
          pushToast({
            type: 'success',
            title: 'Koneksi Internet Kembali',
            description:
              'Data offline otomatis disinkronkan dengan Cloud Firebase & perangkat lain.',
          });
        } else if (targetUrl) {
          pushToast({
            type: 'success',
            title: 'Koneksi Internet Kembali',
            description: 'Terhubung kembali ke Google Sheets.',
          });
        }
      } else if (!opts?.silentIfEmpty && pendingBefore === 0 && targetUrl) {
        await syncFromGas(targetUrl, false);
      }
    },
    [cloudConnected, pushToast, syncFromGas]
  );

  // Global browser online / offline detection + auto-flush when connection returns
  useEffect(() => {
    const handleBrowserOffline = () => {
      setIsOnline(false);
      setConnectionStatus('offline');
      pushToast({
        type: 'warning',
        title: 'Koneksi Internet Terputus — Mode Offline Aktif',
        description:
          'Presensi siswa tetap berjalan normal. Semua data disimpan aman di perangkat dan akan tersinkron otomatis saat internet kembali.',
      });
    };

    const handleBrowserOnline = () => {
      setIsOnline(true);
      if (!cloudConnectedRef.current) {
        setCloudReconnectNonce((n) => n + 1);
      }
      void flushOfflineQueueNow({ fromReconnect: true });
    };

    window.addEventListener('offline', handleBrowserOffline);
    window.addEventListener('online', handleBrowserOnline);
    return () => {
      window.removeEventListener('offline', handleBrowserOffline);
      window.removeEventListener('online', handleBrowserOnline);
    };
  }, [flushOfflineQueueNow, pushToast]);

  // Realtime & everytime sync: on mount/URL change, every 10s, on focus and visibility
  useEffect(() => {
    const url = settings.script_url.trim();
    if (!url) {
      setConnectionStatus('offline');
      return;
    }

    if (isBrowserOnline()) {
      void syncFromGas(url, true);
    } else {
      setConnectionStatus('offline');
    }

    const intervalId = window.setInterval(() => {
      if (document.visibilityState === 'visible' && isBrowserOnline()) {
        if (loadSyncQueue().length > 0) {
          void flushOfflineQueueNow({ silentIfEmpty: true });
        } else {
          void syncFromGas(url, true);
        }
      }
    }, 10000);

    const handleResumeSync = () => {
      if (document.visibilityState === 'visible' && isBrowserOnline()) {
        if (!cloudConnectedRef.current) {
          cloudRetryAttemptRef.current = 0;
          setCloudReconnectNonce((n) => n + 1);
        }
        if (loadSyncQueue().length > 0) {
          void flushOfflineQueueNow({ silentIfEmpty: true });
        } else {
          void syncFromGas(url, true);
        }
      }
    };

    window.addEventListener('focus', handleResumeSync);
    document.addEventListener('visibilitychange', handleResumeSync);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener('focus', handleResumeSync);
      document.removeEventListener('visibilitychange', handleResumeSync);
    };
  }, [settings.script_url, syncFromGas, flushOfflineQueueNow]);

  const syncMutation = useCallback(
    async (
      action: Parameters<typeof postToGas>[1],
      payload: Record<string, unknown>,
      urlOverride?: string
    ): Promise<boolean> => {
      const targetUrl = (urlOverride ?? settings.script_url).trim();
      if (!targetUrl) {
        setConnectionStatus('offline');
        return false;
      }

      // Immediate zero-latency offline queueing when internet is unavailable
      if (!isBrowserOnline()) {
        setIsOnline(false);
        const updatedQueue = enqueueSyncMutation(action, payload);
        setPendingSyncCount(updatedQueue.length);
        setConnectionStatus('offline');
        return false;
      }

      const isAcademicAction =
        action === 'upsertMasterMapel' ||
        action === 'deleteMasterMapel' ||
        action === 'upsertJadwalGuru' ||
        action === 'deleteJadwalGuru' ||
        action === 'upsertMapelKelas' ||
        action === 'deleteMapelKelas' ||
        action === 'recordPresensiMapel' ||
        action === 'bulkRecordPresensiMapel';

      if (isAcademicAction) {
        academicSaveInFlightCountRef.current += 1;
        lastLocalAcademicSaveAtRef.current = Date.now();
      }

      setConnectionStatus('syncing');
      try {
        await postToGas(targetUrl, action, payload);
        if (action === 'syncAkun' || action === 'upsertAkun' || action === 'deleteAkun' || action === 'syncAll') {
          setSheetsSupportsAkun(true);
        }
        await flushSyncQueue(targetUrl);
        setPendingSyncCount(loadSyncQueue().length);
        setConnectionStatus('connected');
        setLastSyncedAt(getCurrentTimeString());
        return true;
      } catch (err) {
        const updatedQueue = enqueueSyncMutation(action, payload);
        setPendingSyncCount(updatedQueue.length);
        const currentlyOnline = isBrowserOnline();
        setIsOnline(currentlyOnline);
        setConnectionStatus(currentlyOnline ? 'error' : 'offline');
        const msg =
          err instanceof Error
            ? err.message
            : 'Perubahan disimpan offline dan akan disinkronkan otomatis saat terhubung.';
        if (msg.toLowerCase().includes('sheet akun')) {
          setSheetsSupportsAkun(false);
        }
        if (currentlyOnline) {
          pushToast({
            type: 'warning',
            title: 'Disimpan di Antrean Offline',
            description: `Data tetap aman di perangkat (${updatedQueue.length} antrean) dan akan disinkronkan otomatis: ${msg}`,
          });
        }
        return false;
      } finally {
        if (isAcademicAction) {
          lastLocalAcademicSaveAtRef.current = Date.now();
          academicSaveInFlightCountRef.current = Math.max(
            0,
            academicSaveInFlightCountRef.current - 1
          );
        }
      }
    },
    [settings.script_url, pushToast]
  );

  const syncRecordsMutation = useCallback(
    async (
      action: Parameters<typeof postToGas>[1],
      payload: Record<string, unknown>,
      urlOverride?: string
    ): Promise<boolean> => {
      recordsSaveInFlightCountRef.current += 1;
      lastLocalRecordsSaveAtRef.current = Date.now();
      try {
        return await syncMutation(action, payload, urlOverride);
      } finally {
        lastLocalRecordsSaveAtRef.current = Date.now();
        recordsSaveInFlightCountRef.current = Math.max(
          0,
          recordsSaveInFlightCountRef.current - 1
        );
      }
    },
    [syncMutation]
  );

  const syncStudentsMutation = useCallback(
    async (
      action: Parameters<typeof postToGas>[1],
      payload: Record<string, unknown>,
      urlOverride?: string
    ): Promise<boolean> => {
      studentsSaveInFlightCountRef.current += 1;
      lastLocalStudentsSaveAtRef.current = Date.now();
      try {
        return await syncMutation(action, payload, urlOverride);
      } finally {
        lastLocalStudentsSaveAtRef.current = Date.now();
        studentsSaveInFlightCountRef.current = Math.max(
          0,
          studentsSaveInFlightCountRef.current - 1
        );
      }
    },
    [syncMutation]
  );

  const handlePushAllToSheets = useCallback(
    async (scriptUrl: string) => {
      const targetUrl = scriptUrl.trim();
      if (!targetUrl) {
        pushToast({
          type: 'info',
          title: 'URL Belum Diisi',
          description: 'Masukkan Web App URL Google Apps Script terlebih dahulu.',
        });
        return;
      }
      accountsSaveInFlightRef.current = true;
      setConnectionStatus('syncing');
      try {
        const snapshot = latestFullSnapshotRef.current;
        await postToGas(targetUrl, 'syncAll', {
          students: snapshot.students,
          records: snapshot.records,
          settings: {
            nama_sekolah: snapshot.settings.nama_sekolah,
            nama_kepala_sekolah: snapshot.settings.nama_kepala_sekolah || '',
            nip_kepala_sekolah: snapshot.settings.nip_kepala_sekolah || '',
            ttd_kepala_sekolah: snapshot.settings.ttd_kepala_sekolah || '',
            cap_sekolah: snapshot.settings.cap_sekolah || '',
            batas_jam_masuk: snapshot.settings.batas_jam_masuk,
            mode_presensi: snapshot.settings.mode_presensi,
            jam_pulang_standar: snapshot.settings.jam_pulang_standar,
            tahun_ajaran: snapshot.settings.tahun_ajaran,
            semester: normalizeSemester(snapshot.settings.semester, 'ganjil'),
            tema: snapshot.settings.tema,
            logo_sekolah: snapshot.settings.logo_sekolah || '',
          },
          accounts: snapshot.accounts,
          masterSubjects: snapshot.masterSubjects,
          teacherSchedules: snapshot.teacherSchedules,
          subjectAssignments: snapshot.subjectAssignments,
          subjectRecords: snapshot.subjectRecords,
        });
        clearSyncQueue();
        setPendingSyncCount(0);
        setSheetsSupportsAkun(true);
        setConnectionStatus('connected');
        setLastSyncedAt(getCurrentTimeString());
        pushToast({
          type: 'success',
          title: 'Seluruh Data Lokal Terkirim ke Sheets',
          description: `${snapshot.students.length} siswa, ${snapshot.records.length} presensi, ${snapshot.accounts.length} akun, ${snapshot.masterSubjects.length} mapel, ${snapshot.teacherSchedules.length} jadwal, dan ${snapshot.subjectRecords.length} presensi mapel berhasil disinkronkan.`,
        });
      } catch (err) {
        setConnectionStatus('error');
        pushToast({
          type: 'error',
          title: 'Gagal Mengirim Data ke Sheets',
          description:
            err instanceof Error ? err.message : 'Periksa kembali URL Web App Anda.',
        });
      } finally {
        lastLocalAccountsSaveAtRef.current = Date.now();
        accountsSaveInFlightRef.current = false;
      }
    },
    [pushToast]
  );

  const handlePushAccountsToSheets = useCallback(async () => {
    const targetUrl = latestFullSnapshotRef.current.settings.script_url.trim();
    if (!targetUrl) {
      pushToast({
        type: 'info',
        title: 'Spreadsheet Belum Terhubung',
        description:
          'Masukkan Web App URL Google Apps Script di Pengaturan → Cloud & Sheets terlebih dahulu.',
      });
      return;
    }
    const currentAccounts = latestFullSnapshotRef.current.accounts;
    accountsSaveInFlightRef.current = true;
    lastLocalAccountsSaveAtRef.current = Date.now();
    setConnectionStatus('syncing');
    try {
      await postToGas(targetUrl, 'syncAkun', { accounts: currentAccounts });
      setSheetsSupportsAkun(true);
      setConnectionStatus('connected');
      setLastSyncedAt(getCurrentTimeString());
      pushToast({
        type: 'success',
        title: 'Data Akun Terkirim ke Spreadsheet',
        description: `${currentAccounts.length} akun (Master Admin, Kepala Sekolah, Wali Kelas & Guru) berhasil disimpan ke Sheet Akun di Google Spreadsheet.`,
      });
    } catch (err) {
      setConnectionStatus('error');
      const msg =
        err instanceof Error
          ? err.message
          : 'Gagal mengirim Data Akun ke Google Spreadsheet.';
      if (msg.toLowerCase().includes('sheet akun')) {
        setSheetsSupportsAkun(false);
      }
      pushToast({
        type: 'error',
        title: 'Gagal Sinkronisasi Data Akun',
        description: msg,
      });
    } finally {
      lastLocalAccountsSaveAtRef.current = Date.now();
      accountsSaveInFlightRef.current = false;
    }
  }, [pushToast]);

  const handlePullAccountsFromSheets = useCallback(async () => {
    const targetUrl = latestFullSnapshotRef.current.settings.script_url.trim();
    if (!targetUrl) {
      pushToast({
        type: 'info',
        title: 'Spreadsheet Belum Terhubung',
        description:
          'Masukkan Web App URL Google Apps Script di Pengaturan → Cloud & Sheets terlebih dahulu.',
      });
      return;
    }
    lastLocalAccountsSaveAtRef.current = 0;
    await syncFromGas(targetUrl, false, { forcePullRemote: true });
  }, [pushToast, syncFromGas]);

  const handleTestAndSyncSheets = useCallback(
    async (urlInput: string): Promise<boolean> => {
      const trimmed = urlInput.trim();
      if (!trimmed) {
        pushToast({
          type: 'info',
          title: 'URL Spreadsheet Belum Diisi',
          description:
            'Tempelkan Web App URL Google Apps Script (berakhiran /exec) terlebih dahulu.',
        });
        return false;
      }
      // Persist the entered URL locally and mirror to Cloud Firebase automatically
      if (latestFullSnapshotRef.current.settings.script_url.trim() !== trimmed) {
        const linkedSettings: SchoolSettings = {
          ...latestFullSnapshotRef.current.settings,
          script_url: trimmed,
        };
        latestDataRef.current.settings = linkedSettings;
        latestFullSnapshotRef.current.settings = linkedSettings;
        setSettings(linkedSettings);
        saveLocalSettings(linkedSettings);
        const workspaceId = resolveActiveCloudWorkspaceId();
        void saveSchoolSettingsToCloud(workspaceId, linkedSettings).catch(() => {});
      }
      lastLocalSettingsSaveAtRef.current = 0;
      lastLocalAccountsSaveAtRef.current = 0;
      lastLocalStudentsSaveAtRef.current = 0;
      lastLocalRecordsSaveAtRef.current = 0;
      lastLocalAcademicSaveAtRef.current = 0;
      const syncResult = await syncFromGas(trimmed, false, { forcePullRemote: true });
      return syncResult.ok;
    },
    [pushToast, syncFromGas]
  );

  const handleUpdateFonnteConfig = useCallback((next: FonnteConfig) => {
    const saved = saveFonnteConfig(next);
    fonnteConfigRef.current = saved;
    setFonnteConfig(saved);
  }, []);

  // Automatically connect to the server/Netlify primary FONNTE_TOKEN on app startup
  // without requiring manual sync or manual device checks.
  useEffect(() => {
    let cancelled = false;
    const role: FonnteClientRole = session?.role || 'scan_kiosk';

    const probePrimaryFonnte = async () => {
      if (!isBrowserOnline()) return;
      try {
        const res = await fetchFonnteStatus(role, true, false);
        if (cancelled) return;
        setFonnteServerStatus(res);

        const resolved = resolveAutoEnabledFonnteConfig({
          currentConfig: fonnteConfigRef.current,
          hasSavedPreference: hasSavedFonnteConfigPreference(),
          serverStatus: res,
        });
        if (resolved.autoActivated) {
          fonnteConfigRef.current = resolved.nextConfig;
          setFonnteConfig(resolved.nextConfig);
        }
      } catch {
        // Non-blocking: offline or cold-start failure must never interrupt app usage
      }
    };

    void probePrimaryFonnte();

    const handleOnlineReconnect = () => {
      void probePrimaryFonnte();
    };
    const handleVisibilityRefresh = () => {
      if (document.visibilityState === 'visible') {
        void probePrimaryFonnte();
      }
    };
    window.addEventListener('online', handleOnlineReconnect);
    document.addEventListener('visibilitychange', handleVisibilityRefresh);
    return () => {
      cancelled = true;
      window.removeEventListener('online', handleOnlineReconnect);
      document.removeEventListener('visibilitychange', handleVisibilityRefresh);
    };
  }, [session?.role]);

  const handleMarkFonnteSentKeys = useCallback((keys: string[]) => {
    if (keys.length === 0) return;
    const today = getTodayDateString();
    const next = new Set(fonnteSentKeysRef.current);
    for (const key of keys) {
      next.add(key);
    }
    fonnteSentKeysRef.current = next;
    setFonnteSentKeys(next);
    saveLocalFonnteSentKeys(today, next);
  }, []);

  const handleClearFonnteSentKeys = useCallback(() => {
    const empty = new Set<string>();
    fonnteSentKeysRef.current = empty;
    setFonnteSentKeys(empty);
    clearLocalFonnteSentKeys();
  }, []);

  const handleResetFonnteScheduleToday = useCallback(() => {
    fonnteLastScheduleRunKeyRef.current = '';
    setFonnteLastScheduleRunKey('');
    saveLastFonnteScheduleRunKey('');
    pushToast({
      type: 'info',
      title: 'Jadwal Kirim Otomatis Direset',
      description: `Jadwal otomatis pukul ${fonnteConfigRef.current.autoAbsentScheduleTime} siap dijalankan ulang hari ini.`,
    });
  }, [pushToast]);

  const triggerAutoFonnteSingle = useCallback(
    (params: {
      student: { nis: string; nama: string; kelas: string; no_wa_ortu?: string };
      tanggal: string;
      status: FonnteNotificationCategory;
      jamMasuk: string;
      jamPulang?: string;
      alasanPulangCepat?: string;
      roleOverride?: FonnteClientRole;
    }) => {
      const cfg = fonnteConfigRef.current;
      if (!cfg.enabled || !isBrowserOnline()) return;
      if (params.status === 'Hadir Tepat Waktu' && !cfg.autoSendOnTime) return;
      if (params.status === 'Terlambat' && !cfg.autoSendLate) return;
      if (
        (params.status === 'Alpa' || params.status === 'Belum Presensi') &&
        !cfg.autoSendAbsent
      ) {
        return;
      }
      if (params.status === 'Pulang Tepat Waktu' && !cfg.autoSendCheckoutOnTime) return;
      if (params.status === 'Pulang Cepat' && !cfg.autoSendCheckoutEarly) return;

      const target = normalizeFonnteTarget(params.student.no_wa_ortu);
      if (!target) return;

      const dedupeKey = buildFonnteDedupeKey(
        params.tanggal,
        params.student.nis,
        params.status
      );
      if (fonnteSentKeysRef.current.has(dedupeKey)) return;

      const currentSettings = latestDataRef.current.settings;
      const template =
        params.status === 'Hadir Tepat Waktu'
          ? cfg.onTimeTemplate
          : params.status === 'Terlambat'
            ? cfg.lateTemplate
            : params.status === 'Pulang Tepat Waktu'
              ? cfg.checkoutOnTimeTemplate
              : params.status === 'Pulang Cepat'
                ? cfg.checkoutEarlyTemplate
                : cfg.absentTemplate;
      const message = renderFonnteMessage(
        template,
        {
          nama: params.student.nama,
          nisn: params.student.nis,
          kelas: params.student.kelas,
          tanggal: params.tanggal,
          jam_masuk: params.jamMasuk || '-',
          batas_jam: currentSettings.batas_jam_masuk,
          jam_pulang: params.jamPulang || '-',
          batas_pulang: currentSettings.jam_pulang_standar,
          alasan_pulang: params.alasanPulangCepat?.trim() || 'Izin pulang lebih awal',
          status: params.status,
          sekolah: currentSettings.nama_sekolah,
        },
        fonnteSentKeysRef.current.size
      );

      const role: FonnteClientRole =
        params.roleOverride || session?.role || 'scan_kiosk';

      void enqueueFonnteNotifications({
        role,
        pacing: cfg.pacing,
        items: [
          {
            nis: params.student.nis,
            studentName: params.student.nama,
            kelas: params.student.kelas,
            target,
            status: params.status,
            tanggal: params.tanggal,
            message,
          },
        ],
      })
        .then((res) => {
          if (res.enqueued > 0) {
            handleMarkFonnteSentKeys([dedupeKey]);
            setFonnteQueueSyncNonce((n) => n + 1);
            pushToast({
              type: 'info',
              title: 'Antrean WhatsApp Ortu Dijadwalkan',
              description: `Notifikasi ${params.status} untuk orang tua ${params.student.nama} masuk antrean bertahap Fonnte.`,
            });
          }
        })
        .catch(() => {
          // Non-blocking: attendance remains saved even if Fonnte server token isn't active yet
        });
    },
    [handleMarkFonnteSentKeys, pushToast, session?.role]
  );

  // Daily scheduled auto-enqueue for pending late & absent students (Alpa / Belum Presensi / Terlambat)
  useEffect(() => {
    if (!fonnteConfig.enabled || !fonnteConfig.autoAbsentScheduleEnabled) return;

    const checkSchedule = () => {
      if (!isBrowserOnline() || fonnteScheduleInFlightRef.current) return;
      const now = new Date();
      const evaluation = evaluateScheduledFonnteRun({
        now,
        config: fonnteConfigRef.current,
        lastRunKey: fonnteLastScheduleRunKeyRef.current,
      });

      if (!evaluation.shouldRun) return;

      const today = evaluation.todayDate;
      const currentSettings = latestDataRef.current.settings;
      const cfg = fonnteConfigRef.current;

      const activeStudents = filterByAcademicYear(latestDataRef.current.students, {
        activeAcademicYear: currentSettings.tahun_ajaran,
        isMasterAdmin: false,
      });
      const todayRecs = filterByAcademicYear(latestDataRef.current.records, {
        activeAcademicYear: currentSettings.tahun_ajaran,
        isMasterAdmin: false,
      }).filter((r) => r.tanggal === today);

      const candidates = buildPendingFonnteRecipients({
        students: activeStudents,
        todayRecords: todayRecs,
        tanggal: today,
        sekolah: currentSettings.nama_sekolah,
        batasJamMasuk: currentSettings.batas_jam_masuk,
        jamPulangStandar: currentSettings.jam_pulang_standar,
        config: cfg,
        sentDedupeKeys: fonnteSentKeysRef.current,
        includeOnTime: cfg.autoSendOnTime,
        includeLate: cfg.autoSendLate,
        includeAbsent: true,
        includeUnrecorded: cfg.includeUnrecordedAsAbsent,
        includeCheckoutOnTime: cfg.autoSendCheckoutOnTime,
        includeCheckoutEarly: cfg.autoSendCheckoutEarly,
      }).filter((c) => c.hasValidPhone && !c.alreadyNotified);

      if (candidates.length === 0) return;

      fonnteScheduleInFlightRef.current = true;
      const dispatchRole: FonnteClientRole =
        session && ['master_admin', 'kepala_sekolah', 'wali_kelas'].includes(session.role)
          ? session.role
          : 'auto_scheduler';

      void enqueueFonnteNotifications({
        role: dispatchRole,
        pacing: cfg.pacing,
        items: candidates.map((c) => ({
          nis: c.nis,
          studentName: c.nama,
          kelas: c.kelas,
          target: c.normalizedTarget,
          status: c.status,
          tanggal: today,
          message: c.message,
        })),
      })
        .then((res) => {
          fonnteLastScheduleRunKeyRef.current = evaluation.runKey;
          setFonnteLastScheduleRunKey(evaluation.runKey);
          saveLastFonnteScheduleRunKey(evaluation.runKey);
          handleMarkFonnteSentKeys(candidates.map((c) => c.dedupeKey));
          setFonnteQueueSyncNonce((n) => n + 1);

          if (res.enqueued > 0) {
            pushToast({
              type: 'success',
              title: `Jadwal Otomatis Pukul ${evaluation.targetHHMM} Berjalan`,
              description: `${res.enqueued} pesan WhatsApp orang tua otomatis masuk antrean bertahap Fonnte.`,
            });
          }
        })
        .catch((err) => {
          pushToast({
            type: 'warning',
            title: `Jadwal Otomatis Pukul ${evaluation.targetHHMM} Tertunda`,
            description:
              err instanceof Error
                ? err.message
                : 'Gagal menghubungi server Fonnte. Sistem akan mencoba kembali otomatis.',
          });
        })
        .finally(() => {
          fonnteScheduleInFlightRef.current = false;
        });
    };

    checkSchedule();
    const interval = window.setInterval(checkSchedule, 5000);
    return () => window.clearInterval(interval);
  }, [fonnteConfig, fonnteLastScheduleRunKey, handleMarkFonnteSentKeys, pushToast, session]);

  const isMasterAdmin = session?.role === 'master_admin';

  const availableAcademicYears = useMemo(
    () => collectAcademicYears(students, records, settings.tahun_ajaran),
    [students, records, settings.tahun_ajaran]
  );

  const studentYearSummaries = useMemo(
    () => summarizeStudentsByAcademicYear(students, settings.tahun_ajaran),
    [students, settings.tahun_ajaran]
  );

  // Strictly scoped active academic year students (never falls back to archived years)
  const strictActiveYearStudents = useMemo(
    () =>
      filterByAcademicYear(students, {
        activeAcademicYear: settings.tahun_ajaran,
        isMasterAdmin: false,
      }),
    [students, settings.tahun_ajaran]
  );

  // Active academic year datasets (used by Scan QR and non-Master Admin accounts)
  const activeYearStudents = useMemo(() => {
    if (strictActiveYearStudents.length > 0) return strictActiveYearStudents;
    // Only fall back when storage contains legacy untagged students with no tahun_ajaran set.
    const hasUntaggedOnly = students.length > 0 && students.every((s) => !s.tahun_ajaran?.trim());
    return hasUntaggedOnly ? students : strictActiveYearStudents;
  }, [strictActiveYearStudents, students]);

  const activeYearRecords = useMemo(
    () =>
      filterByAcademicYear(records, {
        activeAcademicYear: settings.tahun_ajaran,
        isMasterAdmin: false,
      }),
    [records, settings.tahun_ajaran]
  );

  // Academic-year filtered datasets for logged-in views (Master Admin can switch archive years)
  const yearVisibleStudents = useMemo(() => {
    const filtered = filterByAcademicYear(students, {
      activeAcademicYear: settings.tahun_ajaran,
      isMasterAdmin,
      masterYearFilter,
    });
    if (
      !isMasterAdmin &&
      filtered.length === 0 &&
      students.length > 0 &&
      students.every((s) => !s.tahun_ajaran?.trim())
    ) {
      return students;
    }
    return filtered;
  }, [students, settings.tahun_ajaran, isMasterAdmin, masterYearFilter]);

  const yearVisibleRecords = useMemo(
    () =>
      filterByAcademicYear(records, {
        activeAcademicYear: settings.tahun_ajaran,
        isMasterAdmin,
        masterYearFilter,
      }),
    [records, settings.tahun_ajaran, isMasterAdmin, masterYearFilter]
  );

  const availableClasses = useMemo(() => {
    const set = new Set(activeYearStudents.map((s) => s.kelas.trim()).filter(Boolean));
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [activeYearStudents]);

  const waliClass = useMemo(() => {
    if (session?.role !== 'wali_kelas') return undefined;
    const fromSession = session.kelas_binaan?.trim() || '';
    const matchedAccount = accounts.find(
      (a) =>
        a.id === session.userId ||
        a.username.trim().toLowerCase() === session.username.trim().toLowerCase()
    );
    const rawWaliClass = fromSession || matchedAccount?.kelas_binaan?.trim() || '';
    if (!rawWaliClass) return '';
    return resolveCanonicalClassName(rawWaliClass, availableClasses);
  }, [session, accounts, availableClasses]);

  const scopedStudents = useMemo(() => {
    if (waliClass === undefined) return yearVisibleStudents;
    if (!waliClass) return [];
    const matchedInYear = yearVisibleStudents.filter((s) =>
      isSameClassName(s.kelas, waliClass)
    );
    if (matchedInYear.length > 0) return matchedInYear;
    const hasUntaggedOnly = students.length > 0 && students.every((s) => !s.tahun_ajaran?.trim());
    return hasUntaggedOnly ? students.filter((s) => isSameClassName(s.kelas, waliClass)) : [];
  }, [yearVisibleStudents, students, waliClass]);

  const scopedRecords = useMemo(() => {
    if (waliClass === undefined) return yearVisibleRecords;
    if (!waliClass) return [];
    return yearVisibleRecords.filter((r) => isSameClassName(r.kelas, waliClass));
  }, [yearVisibleRecords, waliClass]);

  const handleCloneStudentsFromYear = useCallback(
    (sourceYear: string, autoPromoteClass: boolean) => {
      if (!canEditStudents(session?.role ?? null)) return;
      const targetYear = latestDataRef.current.settings.tahun_ajaran;
      const res = cloneStudentsToAcademicYear({
        allStudents: latestDataRef.current.students,
        sourceYear,
        targetYear,
        autoPromoteClass,
      });

      if (res.createdStudents.length === 0) {
        const parts: string[] = [];
        if (res.skippedDuplicates > 0) {
          parts.push(`${res.skippedDuplicates} siswa sudah terdaftar di TA ${targetYear}`);
        }
        if (res.graduatedCount > 0) {
          parts.push(`${res.graduatedCount} siswa tingkat akhir (lulus) tidak dinaikkan`);
        }
        pushToast({
          type: 'info',
          title: 'Tidak Ada Siswa Baru untuk Disalin',
          description:
            parts.length > 0
              ? `${parts.join(' · ')}. Arsip TA ${sourceYear} tetap tersimpan utuh.`
              : `Belum ada data siswa pada TA ${sourceYear}.`,
        });
        return;
      }

      const nextStudents = [...latestDataRef.current.students, ...res.createdStudents];
      latestDataRef.current.students = nextStudents;
      latestFullSnapshotRef.current.students = nextStudents;
      lastLocalStudentsSaveAtRef.current = Date.now();
      setStudents(nextStudents);
      saveLocalStudents(nextStudents);
      setMasterYearFilter('ACTIVE');

      const extraNotes: string[] = [];
      if (res.skippedDuplicates > 0) extraNotes.push(`${res.skippedDuplicates} sudah ada`);
      if (res.graduatedCount > 0) extraNotes.push(`${res.graduatedCount} lulus tidak disalin`);

      pushToast({
        type: 'success',
        title: autoPromoteClass
          ? `${res.createdStudents.length} Siswa Dinaikkan ke TA ${targetYear}`
          : `${res.createdStudents.length} Siswa Disalin ke TA ${targetYear}`,
        description: `Arsip TA ${sourceYear} tetap tersimpan utuh${extraNotes.length > 0 ? ` (${extraNotes.join(', ')})` : ''}.`,
      });

      void syncStudentsMutation('bulkAddSiswa', { students: res.createdStudents });
      runCloudWrite((uid) => bulkUpsertStudentsToCloud(uid, res.createdStudents));
    },
    [pushToast, runCloudWrite, session?.role, syncStudentsMutation]
  );

  const masterYearControl = isMasterAdmin
    ? {
        selectedYear: masterYearFilter,
        availableYears: availableAcademicYears,
        onChangeYear: (yr: string) => setMasterYearFilter(yr),
        yearSummaries: studentYearSummaries,
        onCloneFromYear: handleCloneStudentsFromYear,
      }
    : undefined;

  const handleCompleteAuthTransition = useCallback(() => {
    const commit = pendingAuthCommitRef.current;
    pendingAuthCommitRef.current = null;
    setAuthTransition(null);
    if (commit) {
      commit();
    }
  }, []);

  function handleSelectTab(tab: TabId) {
    const role = session?.role ?? null;
    if (canAccessTab(role, tab)) {
      navigateWithLoading(tab);
      if (settings.script_url.trim()) {
        void syncFromGas(settings.script_url, true);
      }
      return;
    }

    if (!session) {
      setPendingTab(tab);
      setLoginModalOpen(true);
      return;
    }

    if (session.role === 'guru') {
      pushToast({
        type: 'warning',
        title: 'Akses Terbatas untuk Guru Mata Pelajaran',
        description:
          'Akun Guru Mata Pelajaran khusus mengakses Presensi Mapel, Daftar Pelajaran, Rekap & Export, Analisis, Pemindai QR, dan Pengaturan Profil.',
      });
      return;
    }

    if (session.role === 'kepala_sekolah') {
      pushToast({
        type: 'warning',
        title: 'Akses Terbatas untuk Kepala Sekolah',
        description:
          'Akun Kepala Sekolah khusus mengakses Dashboard, Kehadiran Guru, Data Siswa, Rekap, Analisis, dan Pengaturan Profil.',
      });
      return;
    }

    pushToast({
      type: 'warning',
      title: 'Akses Khusus Master Admin',
      description: 'Menu ini hanya dapat diakses oleh akun Master Admin.',
    });
  }

  function handleLoginSubmit(
    username: string,
    password: string
  ): { ok: boolean; error?: string } {
    const result = authenticateUser(accounts, username, password);
    if (!result.ok) {
      return result;
    }

    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.getVoices();
      } catch {
        // Ignore voice priming errors
      }
    }

    const destination = pendingTab;
    setPendingTab(null);
    cancelMenuTransition();

    pendingAuthCommitRef.current = () => {
      cancelMenuTransition();
      setSession(result.session);
      saveAuthSession(result.session);
      if (result.session.role !== 'master_admin') {
        setMasterYearFilter('ACTIVE');
      }
      pushToast({
        type: 'success',
        title: `Selamat datang, ${result.session.nama}`,
        description: `Login sebagai ${result.session.jabatan}.`,
      });

      if (result.session.role === 'wali_kelas' && result.session.kelas_binaan) {
        const snapshot = latestDataRef.current;
        const yearStudents = filterByAcademicYear(snapshot.students, {
          activeAcademicYear: snapshot.settings.tahun_ajaran,
          isMasterAdmin: false,
        });
        const yearRecords = filterByAcademicYear(snapshot.records, {
          activeAcademicYear: snapshot.settings.tahun_ajaran,
          isMasterAdmin: false,
        });
        const reminder = evaluateWaliKelasLoginReminder({
          students: yearStudents,
          records: yearRecords,
          kelasBinaan: result.session.kelas_binaan,
          targetDate: getTodayDateString(),
          modePresensi: snapshot.settings.mode_presensi,
        });

        if (reminder.messages.length > 0) {
          speakWaliKelasReminder(reminder.messages);
          const summaryParts: string[] = [];
          if (reminder.belumHadirCount > 0) {
            summaryParts.push(
              `${reminder.belumHadirCount} siswa belum presensi kehadiran`
            );
          }
          if (reminder.belumPulangCount > 0) {
            summaryParts.push(
              `${reminder.belumPulangCount} siswa belum presensi pulang`
            );
          }
          pushToast({
            type: 'warning',
            title: `Pengingat Wali Kelas ${reminder.kelasBinaan}`,
            description: `${summaryParts.join(' · ')}. Mohon cek dan konfirmasi kehadiran siswa kelas Anda.`,
          });
        }
      }

      const defaultTab = getDefaultTabForRole(result.session.role);
      if (destination && canAccessTab(result.session.role, destination)) {
        setActiveTab(destination);
      } else if (destination && !canAccessTab(result.session.role, destination)) {
        setActiveTab(defaultTab);
        pushToast({
          type: 'warning',
          title: `Dialihkan ke ${TAB_LABELS[defaultTab]}`,
          description:
            result.session.role === 'guru'
              ? 'Akun Guru Mata Pelajaran memiliki akses ke menu Presensi Mapel, Daftar Pelajaran, Rekap & Export, dan Analisis.'
              : result.session.role === 'kepala_sekolah'
                ? 'Akun Kepala Sekolah memiliki akses ke menu Dashboard, Kehadiran Guru, Data Siswa, Rekap, Analisis, dan Pengaturan Profil.'
                : 'Menu ini hanya dapat diakses oleh Master Admin.',
        });
      } else if (!canAccessTab(result.session.role, activeTab) || activeTab === 'scan') {
        setActiveTab(defaultTab);
      }
    };

    setAuthTransition({
      mode: 'login',
      userName: result.session.nama,
      roleLabel: result.session.jabatan,
    });

    return { ok: true };
  }

  function handleResetPasswordWithNip(params: {
    username: string;
    nip: string;
    newPassword: string;
    confirmPassword: string;
  }): { ok: boolean; error?: string } {
    const res = resetPasswordWithNip(
      accounts,
      params.username,
      params.nip,
      params.newPassword,
      params.confirmPassword
    );
    if (!res.ok) {
      return res;
    }
    lastLocalAccountsSaveAtRef.current = Date.now();
    accountsSaveInFlightRef.current = true;
    setAccounts(res.accounts);
    saveUserAccounts(res.accounts);
    void (async () => {
      try {
        await syncMutation('syncAkun', { accounts: res.accounts });
      } finally {
        lastLocalAccountsSaveAtRef.current = Date.now();
        accountsSaveInFlightRef.current = false;
      }
    })();
    runCloudWrite((uid) => syncAllAccountsToCloud(uid, res.accounts));
    pushToast({
      type: 'success',
      title: 'Password Diperbarui',
      description: `Password akun ${res.updatedAccount.username} berhasil direset melalui konfirmasi NIP.`,
    });
    return { ok: true };
  }

  function handleLogout() {
    cancelMenuTransition();
    pendingAuthCommitRef.current = () => {
      cancelMenuTransition();
      clearAuthSession();
      setSession(null);
      setMasterYearFilter('ACTIVE');
      setPreviewTheme(null);
      setActiveTab('scan');
      pushToast({
        type: 'info',
        title: 'Berhasil Keluar',
        description: 'Aplikasi kembali ke mode Pemindai QR Code.',
      });
    };

    setAuthTransition({
      mode: 'logout',
    });
  }

  function handleScanSubmit(
    rawCode: string,
    scanAction: ScanActionMode = 'auto',
    alasanPulangCepat?: string
  ): ScanOutcome {
    const currentSettings = latestDataRef.current.settings;
    const currentStudents = latestDataRef.current.students;
    const currentRecords = latestDataRef.current.records;
    const currentActiveYearStudents = filterByAcademicYear(currentStudents, {
      activeAcademicYear: currentSettings.tahun_ajaran,
      isMasterAdmin: false,
    });
    const currentActiveYearRecords = filterByAcademicYear(currentRecords, {
      activeAcademicYear: currentSettings.tahun_ajaran,
      isMasterAdmin: false,
    });

    const outcome = processQrScan({
      qrRaw: rawCode,
      students: currentActiveYearStudents,
      records: currentActiveYearRecords,
      batasJamMasuk: currentSettings.batas_jam_masuk,
      modePresensi: currentSettings.mode_presensi,
      jamPulangStandar: currentSettings.jam_pulang_standar,
      scanAction,
      alasanPulangCepat,
      tahunAjaran: currentSettings.tahun_ajaran,
    });

    if (outcome.ok) {
      const offlineNow = !isBrowserOnline();
      if (offlineNow) {
        const speechStatus =
          outcome.record.status === 'Terlambat' ? 'Terlambat' : 'Hadir';
        speakOfflineAttendanceNotification(outcome.scanType, speechStatus);
      } else if (outcome.scanType === 'pulang') {
        speakCheckoutSuccessNotification();
      } else {
        speakSuccessNotification('Presensi Berhasil');
      }
      const taggedRecord: AttendanceRecord = {
        ...outcome.record,
        tahun_ajaran: outcome.record.tahun_ajaran || currentSettings.tahun_ajaran,
      };
      let nextRecords: AttendanceRecord[];
      if (outcome.scanType === 'pulang') {
        const targetNisNorm = taggedRecord.nis.trim().toLowerCase();
        let replaced = false;
        const mapped = currentRecords.map((r) => {
          const matchesTarget =
            r.id === taggedRecord.id ||
            (r.tanggal === taggedRecord.tanggal &&
              r.nis.trim().toLowerCase() === targetNisNorm);
          if (!replaced && matchesTarget) {
            replaced = true;
            return taggedRecord;
          }
          return r;
        });
        nextRecords = replaced ? mapped : [taggedRecord, ...currentRecords];
      } else {
        nextRecords = [taggedRecord, ...currentRecords];
      }
      latestDataRef.current.records = nextRecords;
      lastLocalRecordsSaveAtRef.current = Date.now();
      setRecords(nextRecords);
      saveLocalRecords(nextRecords);

      const offlineSuffix = !isBrowserOnline()
        ? ' · Disimpan offline di perangkat, akan tersinkron otomatis saat internet kembali.'
        : '';

      if (outcome.scanType === 'pulang') {
        const earlyReason = taggedRecord.alasan_pulang_cepat?.trim();
        pushToast({
          type: earlyReason ? 'warning' : 'success',
          title: earlyReason
            ? `${outcome.student.nama} — Pulang Cepat`
            : `${outcome.student.nama} — Pulang`,
          description: earlyReason
            ? `NISN ${outcome.student.nis} (${outcome.student.kelas}) pulang cepat pukul ${taggedRecord.jam_pulang} · Alasan: ${earlyReason}${offlineSuffix}`
            : `NISN ${outcome.student.nis} (${outcome.student.kelas}) scan pulang pukul ${taggedRecord.jam_pulang}${offlineSuffix}`,
        });
      } else {
        pushToast({
          type: taggedRecord.status === 'Hadir' ? 'success' : 'warning',
          title: `${outcome.student.nama} — ${taggedRecord.status}`,
          description: `NISN ${outcome.student.nis} (${outcome.student.kelas}) dicatat masuk pukul ${taggedRecord.jam_masuk}${offlineSuffix}`,
        });
      }
      void syncRecordsMutation('recordPresensi', {
        ...taggedRecord,
        record: { ...taggedRecord },
      });
      runCloudWrite((uid) => upsertAttendanceToCloud(uid, taggedRecord));
      if (outcome.scanType === 'pulang') {
        const checkoutStatus = classifyCheckoutCategory(
          taggedRecord,
          currentSettings.jam_pulang_standar
        );
        if (checkoutStatus) {
          triggerAutoFonnteSingle({
            student: outcome.student,
            tanggal: taggedRecord.tanggal,
            status: checkoutStatus,
            jamMasuk: taggedRecord.jam_masuk,
            jamPulang: taggedRecord.jam_pulang,
            alasanPulangCepat: taggedRecord.alasan_pulang_cepat,
            roleOverride: session?.role || 'scan_kiosk',
          });
        }
      } else if (taggedRecord.status === 'Hadir' || taggedRecord.status === 'Terlambat') {
        triggerAutoFonnteSingle({
          student: outcome.student,
          tanggal: taggedRecord.tanggal,
          status: taggedRecord.status === 'Hadir' ? 'Hadir Tepat Waktu' : 'Terlambat',
          jamMasuk: taggedRecord.jam_masuk,
          roleOverride: session?.role || 'scan_kiosk',
        });
      }
      return outcome;
    }

    if (outcome.reason === 'duplicate' || outcome.reason === 'duplicate_checkout') {
      speakDuplicateRejectedNotification('Presensi Ganda, Data Ditolak');
    } else {
      playWarningBeep();
    }

    if (outcome.reason === 'duplicate') {
      pushToast({
        type: 'warning',
        title: 'Scan Ganda Ditolak',
        description: `${outcome.student?.nama} sudah tercatat ${outcome.existingRecord?.status} hari ini.`,
      });
    } else if (outcome.reason === 'duplicate_checkout') {
      pushToast({
        type: 'warning',
        title: 'Sudah Scan Masuk & Pulang',
        description: `${outcome.student?.nama} sudah mencatat jam pulang pukul ${outcome.existingRecord?.jam_pulang}.`,
      });
    } else if (outcome.reason === 'before_checkout_time') {
      pushToast({
        type: 'warning',
        title: 'Belum Jam Pulang — Perlu Konfirmasi Alasan',
        description: `Jadwal pulang dimulai pukul ${settings.jam_pulang_standar}. Konfirmasikan alasan pulang cepat terlebih dahulu.`,
      });
    } else if (outcome.reason === 'not_checked_in') {
      pushToast({
        type: 'error',
        title: 'Belum Scan Masuk',
        description: `${outcome.student?.nama} belum melakukan scan masuk hari ini.`,
      });
    } else if (outcome.reason === 'not_found') {
      pushToast({
        type: 'error',
        title: 'NISN Tidak Terdaftar',
        description: `Siswa dengan NISN "${outcome.nis}" tidak ditemukan pada Tahun Ajaran ${settings.tahun_ajaran}.`,
      });
    } else {
      pushToast({
        type: 'error',
        title: 'QR Tidak Valid',
        description: 'Kode QR kosong atau tidak dapat dibaca.',
      });
    }
    return outcome;
  }

  function handleAddStudent(student: Student): { ok: boolean; error?: string } {
    if (!canEditStudents(session?.role ?? null)) {
      return { ok: false, error: 'Anda tidak memiliki izin menambah data siswa.' };
    }
    const targetYear = student.tahun_ajaran?.trim() || settings.tahun_ajaran;
    const duplicate = students.some(
      (s) =>
        s.nis.trim().toLowerCase() === student.nis.trim().toLowerCase() &&
        resolveItemAcademicYear(s.tahun_ajaran, settings.tahun_ajaran) ===
          resolveItemAcademicYear(targetYear, settings.tahun_ajaran)
    );
    if (duplicate) {
      return {
        ok: false,
        error: `NISN ${student.nis} sudah terdaftar pada Tahun Ajaran ${targetYear}.`,
      };
    }
    const taggedStudent: Student = {
      ...student,
      tahun_ajaran: targetYear,
    };
    const nextStudents = [...students, taggedStudent];
    latestDataRef.current.students = nextStudents;
    latestFullSnapshotRef.current.students = nextStudents;
    lastLocalStudentsSaveAtRef.current = Date.now();
    setStudents(nextStudents);
    saveLocalStudents(nextStudents);
    pushToast({
      type: 'success',
      title: 'Siswa Ditambahkan',
      description: `${taggedStudent.nama} (${taggedStudent.kelas}) berhasil disimpan ke TA ${targetYear}.`,
    });
    void syncStudentsMutation('addSiswa', { ...taggedStudent });
    runCloudWrite((uid) => upsertStudentToCloud(uid, taggedStudent));
    return { ok: true };
  }

  function handleBulkImportStudents(newStudents: Student[]) {
    if (!canEditStudents(session?.role ?? null)) return;
    if (newStudents.length === 0) return;
    const existingActiveNis = new Set(
      strictActiveYearStudents.map((s) => s.nis.trim().toLowerCase())
    );
    const tagged = newStudents
      .filter((s) => !existingActiveNis.has(s.nis.trim().toLowerCase()))
      .map((s) => ({
        ...s,
        tahun_ajaran: settings.tahun_ajaran,
      }));
    if (tagged.length === 0) return;
    const nextStudents = [...students, ...tagged];
    latestDataRef.current.students = nextStudents;
    latestFullSnapshotRef.current.students = nextStudents;
    lastLocalStudentsSaveAtRef.current = Date.now();
    setStudents(nextStudents);
    saveLocalStudents(nextStudents);
    pushToast({
      type: 'success',
      title: 'Import Siswa Berhasil',
      description: `${tagged.length} siswa baru berhasil ditambahkan ke Tahun Ajaran ${settings.tahun_ajaran}.`,
    });
    void syncStudentsMutation('bulkAddSiswa', { students: tagged });
    runCloudWrite((uid) => bulkUpsertStudentsToCloud(uid, tagged));
  }

  function handleBulkUpdateStudentPhotos(
    updates: Array<{ nis: string; tahun_ajaran?: string; foto_siswa: string }>
  ) {
    if (!canEditStudents(session?.role ?? null)) return;
    if (updates.length === 0) return;

    const photoMap = new Map<string, string>();
    for (const u of updates) {
      const yr = resolveItemAcademicYear(u.tahun_ajaran, settings.tahun_ajaran);
      photoMap.set(`${yr}|${u.nis.trim().toLowerCase()}`, u.foto_siswa);
    }

    const updatedStudents: Student[] = [];
    const nextStudents = students.map((s) => {
      const yr = resolveItemAcademicYear(s.tahun_ajaran, settings.tahun_ajaran);
      const key = `${yr}|${s.nis.trim().toLowerCase()}`;
      const nextPhoto = photoMap.get(key);
      if (nextPhoto === undefined) return s;
      const merged: Student = {
        ...s,
        tahun_ajaran: yr,
        foto_siswa: nextPhoto,
      };
      updatedStudents.push(merged);
      return merged;
    });

    if (updatedStudents.length === 0) return;

    latestDataRef.current.students = nextStudents;
    latestFullSnapshotRef.current.students = nextStudents;
    lastLocalStudentsSaveAtRef.current = Date.now();
    setStudents(nextStudents);
    saveLocalStudents(nextStudents);

    pushToast({
      type: 'success',
      title: 'Foto Siswa Kolektif Tersimpan',
      description: `${updatedStudents.length} foto siswa (2×3 cm) berhasil diperbarui dan disinkronkan.`,
    });

    runCloudWrite((uid) => bulkUpsertStudentsToCloud(uid, updatedStudents));
  }

  function handleUpdateStudent(
    originalNis: string,
    updated: Student,
    originalTahunAjaran?: string
  ): { ok: boolean; error?: string } {
    if (!canEditStudents(session?.role ?? null)) {
      return { ok: false, error: 'Anda tidak memiliki izin mengubah data siswa.' };
    }
    const targetYear = resolveItemAcademicYear(
      originalTahunAjaran || updated.tahun_ajaran,
      settings.tahun_ajaran
    );
    const origNisNorm = originalNis.trim().toLowerCase();
    const nextNisNorm = updated.nis.trim().toLowerCase();

    const conflict = students.some(
      (s) =>
        resolveItemAcademicYear(s.tahun_ajaran, settings.tahun_ajaran) === targetYear &&
        s.nis.trim().toLowerCase() === nextNisNorm &&
        s.nis.trim().toLowerCase() !== origNisNorm
    );
    if (conflict) {
      return {
        ok: false,
        error: `NISN ${updated.nis} sudah digunakan siswa lain pada TA ${targetYear}.`,
      };
    }

    const nextStudents = students.map((s) =>
      s.nis.trim().toLowerCase() === origNisNorm &&
      resolveItemAcademicYear(s.tahun_ajaran, settings.tahun_ajaran) === targetYear
        ? { ...updated, tahun_ajaran: targetYear }
        : s
    );
    latestDataRef.current.students = nextStudents;
    latestFullSnapshotRef.current.students = nextStudents;
    lastLocalStudentsSaveAtRef.current = Date.now();
    setStudents(nextStudents);
    saveLocalStudents(nextStudents);

    const nextRecords = records.map((r) =>
      r.nis.trim().toLowerCase() === origNisNorm &&
      resolveItemAcademicYear(r.tahun_ajaran, settings.tahun_ajaran) === targetYear
        ? { ...r, nis: updated.nis, nama: updated.nama, kelas: updated.kelas }
        : r
    );
    latestDataRef.current.records = nextRecords;
    latestFullSnapshotRef.current.records = nextRecords;
    lastLocalRecordsSaveAtRef.current = Date.now();
    setRecords(nextRecords);
    saveLocalRecords(nextRecords);

    const savedStudent = nextStudents.find(
      (s) =>
        s.nis.trim().toLowerCase() === nextNisNorm &&
        resolveItemAcademicYear(s.tahun_ajaran, settings.tahun_ajaran) === targetYear
    ) ?? {
      ...updated,
      tahun_ajaran: targetYear,
    };
    const affectedRecords = nextRecords.filter(
      (r) =>
        r.nis.trim().toLowerCase() === nextNisNorm &&
        resolveItemAcademicYear(r.tahun_ajaran, settings.tahun_ajaran) === targetYear
    );
    pushToast({
      type: 'success',
      title: 'Data Siswa Diperbarui',
      description: `${updated.nama} (TA ${targetYear}) berhasil diperbarui.`,
    });
    void syncStudentsMutation('updateSiswa', {
      originalNis,
      originalTahunAjaran: targetYear,
      ...savedStudent,
    });
    runCloudWrite(async (uid) => {
      if (origNisNorm !== nextNisNorm) {
        await deleteStudentFromCloud(uid, {
          nis: originalNis,
          tahun_ajaran: targetYear,
        });
      }
      await upsertStudentToCloud(uid, savedStudent);
      if (affectedRecords.length > 0) {
        await bulkUpsertAttendanceToCloud(uid, affectedRecords);
      }
    });
    return { ok: true };
  }

  function handleDeleteStudent(nis: string, tahunAjaran?: string) {
    if (!canDeleteStudents(session?.role ?? null)) {
      pushToast({
        type: 'warning',
        title: 'Akses Ditolak',
        description: 'Hanya Master Admin yang memiliki wewenang menghapus data siswa.',
      });
      return;
    }
    const target = tahunAjaran
      ? students.find(
          (s) =>
            s.nis.trim().toLowerCase() === nis.trim().toLowerCase() &&
            resolveItemAcademicYear(s.tahun_ajaran, settings.tahun_ajaran) ===
              resolveItemAcademicYear(tahunAjaran, settings.tahun_ajaran)
        )
      : scopedStudents.find((s) => s.nis.trim().toLowerCase() === nis.trim().toLowerCase());
    const targetYear = resolveItemAcademicYear(
      tahunAjaran || target?.tahun_ajaran,
      settings.tahun_ajaran
    );
    const nextStudents = students.filter(
      (s) =>
        !(
          s.nis.trim().toLowerCase() === nis.trim().toLowerCase() &&
          resolveItemAcademicYear(s.tahun_ajaran, settings.tahun_ajaran) === targetYear
        )
    );
    latestDataRef.current.students = nextStudents;
    latestFullSnapshotRef.current.students = nextStudents;
    lastLocalStudentsSaveAtRef.current = Date.now();
    setStudents(nextStudents);
    saveLocalStudents(nextStudents);
    pushToast({
      type: 'info',
      title: 'Siswa Dihapus',
      description: target
        ? `${target.nama} (TA ${targetYear}) dihapus dari daftar siswa.`
        : undefined,
    });
    void syncStudentsMutation('deleteSiswa', { nis, tahun_ajaran: targetYear });
    runCloudWrite((uid) =>
      deleteStudentFromCloud(uid, { nis, tahun_ajaran: targetYear })
    );
  }

  function handleBulkDeleteStudents(targets: Array<{ nis: string; tahun_ajaran?: string }>) {
    if (!canDeleteStudents(session?.role ?? null)) {
      pushToast({
        type: 'warning',
        title: 'Akses Ditolak',
        description: 'Hanya Master Admin yang memiliki wewenang menghapus data siswa.',
      });
      return;
    }
    if (targets.length === 0) return;
    const delKeySet = new Set(
      targets.map((t) => getStudentYearKey(t, settings.tahun_ajaran))
    );
    const deletedTargets = students.filter((s) =>
      delKeySet.has(getStudentYearKey(s, settings.tahun_ajaran))
    );
    if (deletedTargets.length === 0) return;

    const nextStudents = students.filter(
      (s) => !delKeySet.has(getStudentYearKey(s, settings.tahun_ajaran))
    );
    latestDataRef.current.students = nextStudents;
    latestFullSnapshotRef.current.students = nextStudents;
    lastLocalStudentsSaveAtRef.current = Date.now();
    setStudents(nextStudents);
    saveLocalStudents(nextStudents);
    pushToast({
      type: 'info',
      title: `${deletedTargets.length} Siswa Dihapus`,
      description: 'Data siswa terpilih telah dihapus tanpa memengaruhi arsip tahun ajaran lain.',
    });
    void syncStudentsMutation('bulkDeleteSiswa', {
      nisList: deletedTargets.map((s) => s.nis),
      targets: deletedTargets.map((s) => ({
        nis: s.nis,
        tahun_ajaran: resolveItemAcademicYear(s.tahun_ajaran, settings.tahun_ajaran),
      })),
    });
    runCloudWrite(async (uid) => {
      for (const s of deletedTargets) {
        await deleteStudentFromCloud(uid, s);
      }
    });
  }

  function handleUpdateRecapStatus(params: {
    tanggal: string;
    student: { nis: string; nama: string; kelas: string };
    status: AttendanceStatus;
  }) {
    const { tanggal, student, status } = params;
    const existing = scopedRecords.find(
      (r) =>
        r.tanggal === tanggal &&
        r.nis.trim().toLowerCase() === student.nis.trim().toLowerCase()
    );

    const isPresentStatus = status === 'Hadir' || status === 'Terlambat';
    const jam_masuk = existing
      ? existing.jam_masuk && existing.jam_masuk !== '-'
        ? existing.jam_masuk
        : isPresentStatus
          ? getCurrentTimeString()
          : '-'
      : isPresentStatus
        ? getCurrentTimeString()
        : '-';

    const studentMatch = scopedStudents.find(
      (s) => s.nis.trim().toLowerCase() === student.nis.trim().toLowerCase()
    );
    const targetAcademicYear =
      existing?.tahun_ajaran || studentMatch?.tahun_ajaran || settings.tahun_ajaran;

    const updatedRecord: AttendanceRecord = existing
      ? {
          ...existing,
          status,
          jam_masuk,
          keterangan: `Diubah manual (${status})`,
        }
      : {
          id: `${tanggal}_${student.nis}`,
          tanggal,
          nis: student.nis,
          nama: student.nama,
          kelas: student.kelas,
          jam_masuk,
          jam_pulang: '-',
          status,
          keterangan: `Diinput manual (${status})`,
          tahun_ajaran: targetAcademicYear,
        };

    const nextRecords = existing
      ? records.map((r) =>
          r.id === existing.id &&
          resolveItemAcademicYear(r.tahun_ajaran) ===
            resolveItemAcademicYear(existing.tahun_ajaran)
            ? updatedRecord
            : r
        )
      : [updatedRecord, ...records];

    latestDataRef.current.records = nextRecords;
    lastLocalRecordsSaveAtRef.current = Date.now();
    setRecords(nextRecords);
    saveLocalRecords(nextRecords);
    pushToast({
      type: 'success',
      title: 'Status Presensi Diperbarui',
      description: `${student.nama} pada ${tanggal} ditandai ${status}.`,
    });
    void syncRecordsMutation('updateStatusPresensi', {
      ...updatedRecord,
      record: { ...updatedRecord },
    });
    runCloudWrite((uid) => upsertAttendanceToCloud(uid, updatedRecord));
    if (
      tanggal === getTodayDateString() &&
      (status === 'Hadir' || status === 'Alpa' || status === 'Terlambat') &&
      studentMatch
    ) {
      triggerAutoFonnteSingle({
        student: studentMatch,
        tanggal,
        status: status === 'Hadir' ? 'Hadir Tepat Waktu' : status,
        jamMasuk: updatedRecord.jam_masuk,
      });
    }
  }

  function handleResetRecapStatus(params: {
    tanggal: string;
    students: Array<{ nis: string; nama: string; kelas: string }>;
  }) {
    if (session?.role !== 'master_admin') return;
    const { tanggal, students: targetStudents } = params;
    const currentRecords = latestDataRef.current.records;
    const { nextRecords, removedRecords } = resetAttendanceRecordsForDate(
      currentRecords,
      tanggal,
      targetStudents.map((s) => s.nis)
    );
    if (removedRecords.length === 0) return;

    latestDataRef.current.records = nextRecords;
    lastLocalRecordsSaveAtRef.current = Date.now();
    setRecords(nextRecords);
    saveLocalRecords(nextRecords);

    pushToast({
      type: 'success',
      title: 'Status Diubah ke Belum Presensi',
      description:
        removedRecords.length === 1
          ? `${removedRecords[0].nama} pada ${tanggal} berhasil direset ke Belum Presensi.`
          : `${removedRecords.length} siswa pada ${tanggal} berhasil direset secara kolektif ke Belum Presensi.`,
    });

    runCloudWrite((uid) => bulkDeleteAttendanceFromCloud(uid, removedRecords));
    if (settings.script_url.trim()) {
      void syncRecordsMutation('syncAll', {
        students: latestDataRef.current.students,
        records: nextRecords,
        settings: latestDataRef.current.settings,
      });
    }
  }

  function handleSaveAdminWaPhone(phone: string) {
    const trimmed = phone.trim();
    if (trimmed === (settings.no_wa_admin || '').trim()) return;
    const nextSettings: SchoolSettings = {
      ...settings,
      no_wa_admin: trimmed,
    };
    latestDataRef.current.settings = nextSettings;
    setSettings(nextSettings);
    saveLocalSettings(nextSettings);
    runCloudWrite((uid) => saveSchoolSettingsToCloud(uid, nextSettings));
  }

  function handleCreateLateCorrectionRequest(input: {
    tanggal: string;
    nis: string;
    nama: string;
    kelas: string;
    jam_masuk_asal: string;
    alasan: string;
    adminWaPhone?: string;
  }) {
    if (session?.role !== 'wali_kelas') {
      return {
        ok: false,
        error: 'Permohonan ubah kehadiran tepat waktu hanya dapat diajukan oleh akun Wali Kelas.',
      };
    }

    const result = createLateCorrectionRequest(lateCorrectionRequests, {
      tanggal: input.tanggal,
      nis: input.nis,
      nama: input.nama,
      kelas: input.kelas,
      jam_masuk_asal: input.jam_masuk_asal,
      alasan: input.alasan,
      requested_by_user_id: session.userId,
      requested_by_name: session.nama,
      tahun_ajaran: settings.tahun_ajaran,
    });

    if (!result.ok || !result.request) {
      return { ok: false, error: result.error };
    }

    setLateCorrectionRequests(result.nextRequests);
    saveLocalLateCorrectionRequests(result.nextRequests);
    runCloudWrite((uid) => upsertLateCorrectionRequestToCloud(uid, result.request!));

    pushToast({
      type: 'success',
      title: 'Permohonan Diajukan ke Master Admin',
      description: `Permohonan ubah kehadiran ${result.request.nama} masuk ke bilah notifikasi Master Admin dan siap dikirim via WhatsApp.`,
    });

    return { ok: true, request: result.request };
  }

  function handleApproveLateCorrectionRequest(requestId: string) {
    if (session?.role !== 'master_admin') return;
    const currentRecords = latestDataRef.current.records;
    const result = approveLateCorrectionRequest({
      requests: lateCorrectionRequests,
      records: currentRecords,
      requestId,
      adminName: session.nama,
      batasJamMasuk: settings.batas_jam_masuk,
    });
    if (!result.ok || !result.updatedRequest) return;

    setLateCorrectionRequests(result.nextRequests);
    saveLocalLateCorrectionRequests(result.nextRequests);
    runCloudWrite((uid) =>
      upsertLateCorrectionRequestToCloud(uid, result.updatedRequest!)
    );

    if (result.updatedRecord) {
      latestDataRef.current.records = result.nextRecords;
      lastLocalRecordsSaveAtRef.current = Date.now();
      setRecords(result.nextRecords);
      saveLocalRecords(result.nextRecords);
      void syncRecordsMutation('updateStatusPresensi', {
        ...result.updatedRecord,
        record: { ...result.updatedRecord },
      });
      runCloudWrite((uid) => upsertAttendanceToCloud(uid, result.updatedRecord!));
    }

    pushToast({
      type: 'success',
      title: 'Permohonan Disetujui',
      description: `Kehadiran ${result.updatedRequest.nama} (${result.updatedRequest.tanggal}) berhasil diubah menjadi Hadir tepat waktu.`,
    });
  }

  function handleRejectLateCorrectionRequest(requestId: string) {
    if (session?.role !== 'master_admin') return;
    const result = rejectLateCorrectionRequest({
      requests: lateCorrectionRequests,
      requestId,
      adminName: session.nama,
    });
    if (!result.ok || !result.updatedRequest) return;

    setLateCorrectionRequests(result.nextRequests);
    saveLocalLateCorrectionRequests(result.nextRequests);
    runCloudWrite((uid) =>
      upsertLateCorrectionRequestToCloud(uid, result.updatedRequest!)
    );

    pushToast({
      type: 'info',
      title: 'Permohonan Ditolak',
      description: `Permohonan ubah kehadiran ${result.updatedRequest.nama} telah ditolak. Status tetap Terlambat.`,
    });
  }

  function handleConfirmCheckout(params: {
    tanggal: string;
    student: { nis: string; nama: string; kelas: string };
    alasanPulangCepat?: string;
  }) {
    const { tanggal, student, alasanPulangCepat } = params;
    const targetNisNorm = student.nis.trim().toLowerCase();
    const currentRecords = latestDataRef.current.records;
    const existing = currentRecords.find(
      (r) =>
        r.tanggal === tanggal && r.nis.trim().toLowerCase() === targetNisNorm
    );
    if (!existing) return;

    const nowTime = getCurrentTimeString();
    const trimmedReason = (alasanPulangCepat || '').trim();
    const checkoutNote = trimmedReason
      ? `Pulang cepat ${nowTime} (Alasan: ${trimmedReason})`
      : `Pulang ${nowTime}`;
    const updatedRecord: AttendanceRecord = {
      ...existing,
      jam_pulang: nowTime,
      ...(trimmedReason ? { alasan_pulang_cepat: trimmedReason } : {}),
      keterangan: existing.keterangan
        ? `${existing.keterangan} · ${checkoutNote}`
        : checkoutNote,
    };

    const nextRecords = currentRecords.map((r) =>
      r.tanggal === tanggal && r.nis.trim().toLowerCase() === targetNisNorm
        ? updatedRecord
        : r
    );
    latestDataRef.current.records = nextRecords;
    lastLocalRecordsSaveAtRef.current = Date.now();
    setRecords(nextRecords);
    saveLocalRecords(nextRecords);
    speakCheckoutSuccessNotification();
    pushToast({
      type: trimmedReason ? 'warning' : 'success',
      title: trimmedReason
        ? `${student.nama} — Pulang Cepat Dicatat`
        : `${student.nama} — Pulang Dicatat`,
      description: trimmedReason
        ? `Jam pulang ${nowTime} (${tanggal}) dikonfirmasi · Alasan: ${trimmedReason}`
        : `Jam pulang ${nowTime} pada ${tanggal} berhasil dikonfirmasi.`,
    });
    void syncRecordsMutation('recordPresensi', {
      ...updatedRecord,
      record: { ...updatedRecord },
    });
    runCloudWrite((uid) => upsertAttendanceToCloud(uid, updatedRecord));

    const matchedStudent = latestDataRef.current.students.find(
      (s) => s.nis.trim().toLowerCase() === targetNisNorm
    );
    const checkoutStatus = classifyCheckoutCategory(
      updatedRecord,
      latestDataRef.current.settings.jam_pulang_standar
    );
    if (matchedStudent && checkoutStatus) {
      triggerAutoFonnteSingle({
        student: matchedStudent,
        tanggal: updatedRecord.tanggal,
        status: checkoutStatus,
        jamMasuk: updatedRecord.jam_masuk,
        jamPulang: updatedRecord.jam_pulang,
        alasanPulangCepat: updatedRecord.alasan_pulang_cepat,
        roleOverride: session?.role || 'wali_kelas',
      });
    }
  }

  function handleBulkConfirmCheckout(params: {
    tanggal: string;
    students: Array<{ nis: string; nama: string; kelas: string }>;
    checkoutTime: string;
    alasanPulangCepat?: string;
  }) {
    if (!session || (session.role !== 'master_admin' && session.role !== 'wali_kelas')) {
      return;
    }
    const { tanggal, students: requestedStudents, checkoutTime, alasanPulangCepat } = params;
    const allowedStudents =
      session.role === 'wali_kelas' && waliClass
        ? requestedStudents.filter((s) => isSameClassName(s.kelas, waliClass))
        : requestedStudents;
    if (allowedStudents.length === 0) return;

    const currentRecords = latestDataRef.current.records;
    const { nextRecords, updatedRecords } = applyCollectiveCheckout({
      records: currentRecords,
      tanggal,
      targetNisList: allowedStudents.map((s) => s.nis),
      checkoutTime,
      alasanPulangCepat,
    });

    if (updatedRecords.length === 0) {
      pushToast({
        type: 'info',
        title: 'Tidak Ada Siswa yang Dapat Dikonfirmasi',
        description:
          'Siswa terpilih belum melakukan presensi masuk atau sudah tercatat pulang.',
      });
      return;
    }

    latestDataRef.current.records = nextRecords;
    latestFullSnapshotRef.current.records = nextRecords;
    lastLocalRecordsSaveAtRef.current = Date.now();
    setRecords(nextRecords);
    saveLocalRecords(nextRecords);
    speakCheckoutSuccessNotification();

    const trimmedReason = (alasanPulangCepat || '').trim();
    const displayTime = updatedRecords[0].jam_pulang;
    pushToast({
      type: trimmedReason ? 'warning' : 'success',
      title: trimmedReason
        ? `${updatedRecords.length} Siswa — Pulang Cepat Kolektif Dicatat`
        : `${updatedRecords.length} Siswa — Jam Pulang Kolektif Dicatat`,
      description: trimmedReason
        ? `Jam pulang ${displayTime} (${tanggal}) dikonfirmasi · Keterangan: ${trimmedReason}`
        : `Jam pulang ${displayTime} pada ${tanggal} berhasil dikonfirmasi untuk ${updatedRecords.length} siswa.`,
    });

    // Sync each updated record to Google Sheets and batch-upsert to Cloud Firestore
    for (const rec of updatedRecords) {
      void syncRecordsMutation('recordPresensi', {
        ...rec,
        record: { ...rec },
      });
    }
    runCloudWrite((uid) => bulkUpsertAttendanceToCloud(uid, updatedRecords));

    // Automatically enqueue deduplicated Fonnte WhatsApp checkout notifications
    const cfg = fonnteConfigRef.current;
    if (cfg.enabled) {
      const currentSettings = latestDataRef.current.settings;
      const studentMap = new Map<string, Student>();
      for (const s of latestDataRef.current.students) {
        const key = s.nis.trim().toLowerCase();
        if (!studentMap.has(key) || resolveItemAcademicYear(s.tahun_ajaran) === resolveItemAcademicYear(currentSettings.tahun_ajaran)) {
          studentMap.set(key, s);
        }
      }

      const itemsToQueue: Array<{
        dedupeKey: string;
        nis: string;
        studentName: string;
        kelas: string;
        target: string;
        status: FonnteNotificationCategory;
        tanggal: string;
        message: string;
      }> = [];

      let variantIdx = fonnteSentKeysRef.current.size;
      for (const rec of updatedRecords) {
        const checkoutStatus = classifyCheckoutCategory(rec, currentSettings.jam_pulang_standar);
        if (!checkoutStatus) continue;
        const autoAllowed =
          (checkoutStatus === 'Pulang Cepat' && cfg.autoSendCheckoutEarly) ||
          (checkoutStatus === 'Pulang Tepat Waktu' && cfg.autoSendCheckoutOnTime);
        if (!autoAllowed) continue;

        const studentObj = studentMap.get(rec.nis.trim().toLowerCase());
        if (!studentObj) continue;
        const target = normalizeFonnteTarget(studentObj.no_wa_ortu);
        if (!target) continue;

        const dedupeKey = buildFonnteDedupeKey(rec.tanggal, studentObj.nis, checkoutStatus);
        if (fonnteSentKeysRef.current.has(dedupeKey)) continue;

        const template =
          checkoutStatus === 'Pulang Cepat'
            ? cfg.checkoutEarlyTemplate
            : cfg.checkoutOnTimeTemplate;
        const message = renderFonnteMessage(
          template,
          {
            nama: studentObj.nama,
            nisn: studentObj.nis,
            kelas: studentObj.kelas,
            tanggal: rec.tanggal,
            jam_masuk: rec.jam_masuk || '-',
            batas_jam: currentSettings.batas_jam_masuk,
            jam_pulang: rec.jam_pulang || '-',
            batas_pulang: currentSettings.jam_pulang_standar,
            alasan_pulang: rec.alasan_pulang_cepat?.trim() || 'Izin pulang lebih awal',
            status: checkoutStatus,
            sekolah: currentSettings.nama_sekolah,
          },
          variantIdx++
        );

        itemsToQueue.push({
          dedupeKey,
          nis: studentObj.nis,
          studentName: studentObj.nama,
          kelas: studentObj.kelas,
          target,
          status: checkoutStatus,
          tanggal: rec.tanggal,
          message,
        });
      }

      if (itemsToQueue.length > 0) {
        void enqueueFonnteNotifications({
          role: session.role,
          pacing: cfg.pacing,
          items: itemsToQueue.map(({ dedupeKey: _dk, ...rest }) => rest),
        })
          .then((res) => {
            if (res.enqueued > 0) {
              handleMarkFonnteSentKeys(itemsToQueue.map((item) => item.dedupeKey));
              setFonnteQueueSyncNonce((n) => n + 1);
              pushToast({
                type: 'info',
                title: 'Antrean WhatsApp Pulang Kolektif Dijadwalkan',
                description: `${res.enqueued} notifikasi kepulangan orang tua masuk antrean bertahap Fonnte.`,
              });
            }
          })
          .catch(() => {
            // Non-blocking: checkout records are already persisted locally & in cloud
          });
      }
    }
  }

  async function handleSaveSettings(newSettings: SchoolSettings) {
    const previousYear = latestFullSnapshotRef.current.settings.tahun_ajaran;
    const previousUrl = latestFullSnapshotRef.current.settings.script_url.trim();
    const nextUrl = newSettings.script_url.trim();
    const isConnectingNewSpreadsheet = Boolean(nextUrl) && nextUrl !== previousUrl;

    // Cross-Device Protection:
    // When connecting a device to a new/different Spreadsheet URL, PULL all 8 sheets first
    // so Device B's local defaults NEVER overwrite existing Pengaturan, Akun, Mapel, or Jadwal in Sheets!
    if (isConnectingNewSpreadsheet && isBrowserOnline()) {
      setPreviewTheme(null);
      const linkedLocal: SchoolSettings = {
        ...latestFullSnapshotRef.current.settings,
        script_url: nextUrl,
      };
      latestDataRef.current.settings = linkedLocal;
      latestFullSnapshotRef.current.settings = linkedLocal;
      setSettings(linkedLocal);
      saveLocalSettings(linkedLocal);

      const pullRes = await syncFromGas(nextUrl, true, { forcePullRemote: true });
      if (pullRes.ok && pullRes.hasRemoteData) {
        pushToast({
          type: 'success',
          title: 'Terhubung & Tersinkron Penuh dari Spreadsheet',
          description: `Seluruh data berhasil disamakan (${pullRes.studentsCount} siswa, ${pullRes.recordsCount} presensi, ${pullRes.accountsCount} akun, ${pullRes.schedulesCount} jadwal, pengaturan & logo) tanpa menimpa data Spreadsheet.`,
        });
        return;
      }
      // If Spreadsheet is genuinely blank (brand-new), fall through and initialize it with local settings & accounts
    }

    settingsSaveInFlightRef.current = true;
    lastLocalSettingsSaveAtRef.current = Date.now();
    try {
      // Preserve previous academic year student & attendance archive BEFORE switching Tahun Ajaran
      const archiveRes = preserveArchiveOnAcademicYearChange({
        students: latestDataRef.current.students,
        records: latestDataRef.current.records,
        previousYear,
        nextYear: newSettings.tahun_ajaran,
      });

      if (archiveRes.stampedStudents.length > 0) {
        latestDataRef.current.students = archiveRes.students;
        latestFullSnapshotRef.current.students = archiveRes.students;
        lastLocalStudentsSaveAtRef.current = Date.now();
        setStudents(archiveRes.students);
        saveLocalStudents(archiveRes.students);
      }
      if (archiveRes.stampedRecords.length > 0) {
        latestDataRef.current.records = archiveRes.records;
        latestFullSnapshotRef.current.records = archiveRes.records;
        lastLocalRecordsSaveAtRef.current = Date.now();
        setRecords(archiveRes.records);
        saveLocalRecords(archiveRes.records);
      }
      if (archiveRes.yearChanged) {
        setMasterYearFilter('ACTIVE');
      }

      setPreviewTheme(null);
      latestDataRef.current.settings = newSettings;
      latestFullSnapshotRef.current.settings = newSettings;
      setSettings(newSettings);
      const localSaveRes = saveLocalSettings(newSettings);
      saveDefaultSchoolIdentity({
        nama_sekolah: newSettings.nama_sekolah,
        logo_sekolah: newSettings.logo_sekolah || '',
      });
      const modeLabel =
        newSettings.mode_presensi === 'masuk_pulang'
          ? `Masuk ${newSettings.batas_jam_masuk} · Pulang ${newSettings.jam_pulang_standar}`
          : `Masuk Saja · Batas ${newSettings.batas_jam_masuk}`;
      const prevYearStudentCount = archiveRes.yearChanged
        ? archiveRes.students.filter(
            (s) => resolveItemAcademicYear(s.tahun_ajaran, previousYear) === previousYear
          ).length
        : 0;
      if (!localSaveRes.ok) {
        pushToast({
          type: 'error',
          title: 'Gagal Menyimpan ke Penyimpanan Lokal',
          description:
            localSaveRes.error ||
            'Ukuran file gambar terlalu besar untuk disimpan di browser.',
        });
      } else {
        pushToast({
          type: 'success',
          title: archiveRes.yearChanged
            ? `Tahun Ajaran Beralih ke ${newSettings.tahun_ajaran}`
            : 'Pengaturan Disimpan',
          description: archiveRes.yearChanged
            ? `${prevYearStudentCount} data siswa TA ${previousYear} tetap tersimpan aman di Arsip Tahun Ajaran.`
            : `${newSettings.nama_sekolah} · TA ${newSettings.tahun_ajaran} (Smt ${formatSemesterLabel(
                newSettings.semester
              )}) · ${modeLabel}`,
        });
      }

      const workspaceId = resolveActiveCloudWorkspaceId();
      const studentsToArchiveInCloud = archiveRes.yearChanged
        ? archiveRes.students.filter(
            (s) => resolveItemAcademicYear(s.tahun_ajaran, previousYear) === previousYear
          )
        : archiveRes.stampedStudents;
      if (studentsToArchiveInCloud.length > 0) {
        runCloudWrite((uid) => bulkUpsertStudentsToCloud(uid, studentsToArchiveInCloud));
      }
      if (archiveRes.stampedRecords.length > 0) {
        runCloudWrite((uid) => bulkUpsertAttendanceToCloud(uid, archiveRes.stampedRecords));
      }
      try {
        await saveSchoolSettingsToCloud(workspaceId, newSettings);
        setCloudConnected(true);
        setLastSyncedAt(getCurrentTimeString());
      } catch (err) {
        if (isQuotaExceededError(err)) {
          pushToast({
            type: 'warning',
            title: 'Kuota Gratis Firestore Tercapai',
            description:
              'Pengaturan dan logo tersimpan lokal, namun sinkronisasi Cloud tertunda hingga kuota reset.',
          });
        } else if (isBrowserOnline()) {
          pushToast({
            type: 'warning',
            title: 'Pengaturan Tersimpan Lokal',
            description:
              'Sinkronisasi pengaturan ke Cloud Firebase tertunda. Cek koneksi internet Anda.',
          });
        }
      }

      await syncMutation(
        'savePengaturan',
        {
          nama_sekolah: newSettings.nama_sekolah,
          nama_kepala_sekolah: newSettings.nama_kepala_sekolah || '',
          nip_kepala_sekolah: newSettings.nip_kepala_sekolah || '',
          ttd_kepala_sekolah: newSettings.ttd_kepala_sekolah || '',
          cap_sekolah: newSettings.cap_sekolah || '',
          batas_jam_masuk: newSettings.batas_jam_masuk,
          mode_presensi: newSettings.mode_presensi,
          jam_pulang_standar: newSettings.jam_pulang_standar,
          tahun_ajaran: newSettings.tahun_ajaran,
          semester: normalizeSemester(newSettings.semester, 'ganjil'),
          tema: newSettings.tema,
          logo_sekolah: newSettings.logo_sekolah || '',
          logo_provinsi: newSettings.logo_provinsi || '',
          kop_baris_1: newSettings.kop_baris_1 || '',
          kop_baris_2: newSettings.kop_baris_2 || '',
          kop_baris_3: newSettings.kop_baris_3 || '',
          show_creator_credit: newSettings.show_creator_credit !== false,
          accounts: latestFullSnapshotRef.current.accounts,
        },
        newSettings.script_url
      );
    } finally {
      lastLocalSettingsSaveAtRef.current = Date.now();
      settingsSaveInFlightRef.current = false;
    }
  }

  async function handleSetDefaultIdentity(namaSekolah: string, logoSekolah?: string) {
    settingsSaveInFlightRef.current = true;
    lastLocalSettingsSaveAtRef.current = Date.now();
    try {
      const saved = saveDefaultSchoolIdentity({
        nama_sekolah: namaSekolah,
        logo_sekolah: logoSekolah || '',
      });
      const nextSettings: SchoolSettings = {
        ...settings,
        nama_sekolah: saved.nama_sekolah,
        logo_sekolah: saved.logo_sekolah || '',
      };
      setSettings(nextSettings);
      saveLocalSettings(nextSettings);
      pushToast({
        type: 'success',
        title: 'Identitas Default Diperbarui',
        description: `"${saved.nama_sekolah}" dan logo saat ini telah dijadikan default aplikasi.`,
      });

      const workspaceId = resolveActiveCloudWorkspaceId();
      try {
        await saveSchoolSettingsToCloud(workspaceId, nextSettings);
        setCloudConnected(true);
        setLastSyncedAt(getCurrentTimeString());
      } catch {
        // Already saved locally
      }

      if (nextSettings.script_url.trim()) {
        await syncMutation('savePengaturan', {
          nama_sekolah: nextSettings.nama_sekolah,
          nama_kepala_sekolah: nextSettings.nama_kepala_sekolah || '',
          nip_kepala_sekolah: nextSettings.nip_kepala_sekolah || '',
          ttd_kepala_sekolah: nextSettings.ttd_kepala_sekolah || '',
          cap_sekolah: nextSettings.cap_sekolah || '',
          batas_jam_masuk: nextSettings.batas_jam_masuk,
          mode_presensi: nextSettings.mode_presensi,
          jam_pulang_standar: nextSettings.jam_pulang_standar,
          tahun_ajaran: nextSettings.tahun_ajaran,
          semester: normalizeSemester(nextSettings.semester, 'ganjil'),
          tema: nextSettings.tema,
          logo_sekolah: nextSettings.logo_sekolah || '',
          accounts: latestFullSnapshotRef.current.accounts,
        });
      }
    } finally {
      lastLocalSettingsSaveAtRef.current = Date.now();
      settingsSaveInFlightRef.current = false;
    }
  }

  async function handleUpdateAccounts(nextAccounts: UserAccount[]): Promise<void> {
    accountsSaveInFlightRef.current = true;
    lastLocalAccountsSaveAtRef.current = Date.now();
    setAccounts(nextAccounts);
    saveUserAccounts(nextAccounts);

    if (session) {
      const updatedCurrent = nextAccounts.find((a) => a.id === session.userId);
      if (updatedCurrent) {
        const syncedSession: AuthSession = {
          userId: updatedCurrent.id,
          username: updatedCurrent.username,
          nama: updatedCurrent.nama,
          nip: updatedCurrent.nip,
          role: updatedCurrent.role,
          jabatan: formatRoleLabel(updatedCurrent.role, updatedCurrent.kelas_binaan),
          kelas_binaan: updatedCurrent.kelas_binaan,
          foto_profil: updatedCurrent.foto_profil,
        };
        setSession(syncedSession);
        saveAuthSession(syncedSession);
      }
    }

    runCloudWrite((uid) => syncAllAccountsToCloud(uid, nextAccounts));

    try {
      const hasSheetsUrl = Boolean(settings.script_url.trim());
      if (hasSheetsUrl) {
        const synced = await syncMutation('syncAkun', { accounts: nextAccounts });
        if (synced) {
          pushToast({
            type: 'success',
            title: 'Daftar Akun Tersimpan ke Spreadsheet',
            description: `Total ${nextAccounts.length} akun aktif tersimpan lokal & disinkronkan ke Sheet Akun di Google Spreadsheet.`,
          });
        }
      } else {
        pushToast({
          type: 'success',
          title: 'Daftar Akun Diperbarui',
          description: `Total ${nextAccounts.length} akun aktif tersimpan. Hubungkan Google Spreadsheet di Cloud & Sheets untuk sinkronisasi otomatis.`,
        });
      }
    } finally {
      lastLocalAccountsSaveAtRef.current = Date.now();
      accountsSaveInFlightRef.current = false;
    }
  }

  async function handleUpdateOwnProfilePhoto(
    photoDataUrl: string | undefined
  ): Promise<void> {
    if (!session) return;
    const cleanPhoto = photoDataUrl?.trim() || undefined;
    const nextAccounts = accounts.map((acc) => {
      const isMatch =
        acc.id === session.userId ||
        acc.username.trim().toLowerCase() === session.username.trim().toLowerCase();
      if (!isMatch) return acc;
      if (cleanPhoto) {
        return { ...acc, foto_profil: cleanPhoto };
      }
      const { foto_profil: _removed, ...rest } = acc;
      return rest;
    });

    const updatedAccount = nextAccounts.find(
      (acc) =>
        acc.id === session.userId ||
        acc.username.trim().toLowerCase() === session.username.trim().toLowerCase()
    );

    accountsSaveInFlightRef.current = true;
    lastLocalAccountsSaveAtRef.current = Date.now();
    latestFullSnapshotRef.current.accounts = nextAccounts;
    setAccounts(nextAccounts);
    saveUserAccounts(nextAccounts);

    const nextSession: AuthSession = {
      ...session,
      foto_profil: cleanPhoto,
    };
    setSession(nextSession);
    saveAuthSession(nextSession);

    runCloudWrite((uid) => syncAllAccountsToCloud(uid, nextAccounts));

    try {
      if (settings.script_url.trim() && updatedAccount) {
        await syncMutation('upsertAkun', { account: updatedAccount });
      }
      pushToast({
        type: 'success',
        title: cleanPhoto ? 'Foto Profil Diperbarui' : 'Foto Profil Dihapus',
        description: cleanPhoto
          ? 'Foto profil Anda kini tampil di bagian kiri atas nama Anda.'
          : 'Foto profil telah dikembalikan ke ikon standar.',
      });
    } finally {
      lastLocalAccountsSaveAtRef.current = Date.now();
      accountsSaveInFlightRef.current = false;
    }
  }

  async function handleClearStorage(scope: ClearStorageScope) {
    if (scope === 'device_cache') {
      await clearOfflineIndexedDbCache();
      clearSyncQueue();
      setPendingSyncCount(0);
      setFirestoreDailyUsage(resetFirestoreDailyUsage());
      try {
        // Remove legacy or temporary non-core cache entries while preserving active data & login
        const keysToKeep = new Set([
          'presensiqr_auth_session_v2',
          'presensiqr_user_accounts_v2',
          'presensiqr_kepsek_seeded_v1',
          'presensiqr_students_v2',
          'presensiqr_records_v2',
          'presensiqr_settings_v2',
          'presensiqr_default_identity_v2',
          'presensiqr_subject_assignments_v2',
          'presensiqr_subject_records_v2',
          'presensiqr_master_subjects_v2',
          'presensiqr_teacher_schedules_v2',
          'presensiqr_timetable_configs_v1',
          'presensiqr_late_requests_v1',
          'presensiqr_last_backup_meta_v2',
        ]);
        const allKeys: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k) allKeys.push(k);
        }
        for (const k of allKeys) {
          if (!keysToKeep.has(k)) {
            localStorage.removeItem(k);
          }
        }
      } catch {
        // Ignore storage removal errors
      }
      setStorageWriteError(null);
      setStorageRefreshTick((t) => t + 1);
      pushToast({
        type: 'success',
        title: 'Cache & Storage Sementara Dibersihkan',
        description:
          'Cache browser, IndexedDB sementara, dan antrean offline telah dibersihkan. Data utama aplikasi tetap aman.',
      });
      return;
    }

    // scope === 'app_local': clear all local application datasets on this device (preserve login session & accounts)
    await clearOfflineIndexedDbCache();
    clearSyncQueue();
    setPendingSyncCount(0);
    setFirestoreDailyUsage(resetFirestoreDailyUsage());

    const defaultIdentity = loadDefaultSchoolIdentity();
    const cleanSettings: SchoolSettings = {
      nama_sekolah: defaultIdentity.nama_sekolah,
      logo_sekolah: defaultIdentity.logo_sekolah || '',
      nama_kepala_sekolah: '',
      nip_kepala_sekolah: '',
      ttd_kepala_sekolah: '',
      cap_sekolah: '',
      batas_jam_masuk: '07:15',
      mode_presensi: 'masuk_saja',
      jam_pulang_standar: '15:00',
      tahun_ajaran: settings.tahun_ajaran || '2026/2027',
      semester: normalizeSemester(settings.semester, 'ganjil'),
      tema: 'indigo',
      script_url: settings.script_url || '',
      no_wa_admin: settings.no_wa_admin || '',
      show_creator_credit: settings.show_creator_credit !== false,
    };

    try {
      const preservedKeys = new Set([
        'presensiqr_auth_session_v2',
        'presensiqr_user_accounts_v2',
        'presensiqr_kepsek_seeded_v1',
        'presensiqr_default_identity_v2',
      ]);
      const allKeys: string[] = [];
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k) allKeys.push(k);
      }
      for (const k of allKeys) {
        if (!preservedKeys.has(k)) {
          localStorage.removeItem(k);
        }
      }
    } catch {
      // Ignore storage removal errors
    }

    latestDataRef.current = { students: [], records: [], settings: cleanSettings };
    latestFullSnapshotRef.current = {
      ...latestFullSnapshotRef.current,
      students: [],
      records: [],
      subjectRecords: [],
      subjectAssignments: [],
      teacherSchedules: [],
      lateCorrectionRequests: [],
      settings: cleanSettings,
    };
    setPreviewTheme(null);
    setStudents([]);
    saveLocalStudents([]);
    setRecords([]);
    saveLocalRecords([]);
    setSubjectRecords([]);
    saveSubjectRecords([]);
    setSubjectAssignments([]);
    saveSubjectAssignments([]);
    setTeacherSchedules([]);
    saveTeacherSchedules([]);
    setTimetableConfigs({});
    saveTimetableConfigs({});
    setLateCorrectionRequests([]);
    saveLocalLateCorrectionRequests([]);
    setSettings(cleanSettings);
    saveLocalSettings(cleanSettings);
    setStorageWriteError(null);
    setStorageRefreshTick((t) => t + 1);

    pushToast({
      type: 'info',
      title: 'Storage Lokal Aplikasi Dibersihkan',
      description:
        'Seluruh data lokal pada perangkat ini telah dikosongkan. Gunakan Sinkronkan atau Pulihkan Backup (.json) untuk memuat data kembali.',
    });
  }

  function handleDeleteAttendanceByAcademicYear(targetAcademicYear: string) {
    const result = deleteAttendanceByAcademicYear(
      records,
      subjectRecords,
      targetAcademicYear,
      settings.tahun_ajaran
    );
    const totalRemoved =
      result.removedRecords.length + result.removedSubjectRecords.length;
    if (totalRemoved === 0) {
      pushToast({
        type: 'info',
        title: `Tidak Ada Data Presensi TA ${targetAcademicYear}`,
        description: 'Tidak ditemukan catatan presensi pada tahun ajaran tersebut.',
      });
      return;
    }

    latestDataRef.current.records = result.nextRecords;
    latestFullSnapshotRef.current.records = result.nextRecords;
    latestFullSnapshotRef.current.subjectRecords = result.nextSubjectRecords;
    lastLocalRecordsSaveAtRef.current = Date.now();
    lastLocalAcademicSaveAtRef.current = Date.now();
    setRecords(result.nextRecords);
    saveLocalRecords(result.nextRecords);
    setSubjectRecords(result.nextSubjectRecords);
    saveSubjectRecords(result.nextSubjectRecords);
    setStorageWriteError(null);
    setStorageRefreshTick((t) => t + 1);

    pushToast({
      type: 'success',
      title: `Data Presensi TA ${targetAcademicYear} Dihapus`,
      description: `${result.removedRecords.length} presensi harian & ${
        result.removedSubjectRecords.length
      } presensi mapel dihapus (~${formatBytesReadable(result.freedBytes)} storage dibebaskan).`,
    });

    if (settings.script_url.trim()) {
      void syncMutation(
        'syncAll',
        {
          students,
          records: result.nextRecords,
          settings: {
            nama_sekolah: settings.nama_sekolah,
            nama_kepala_sekolah: settings.nama_kepala_sekolah || '',
            nip_kepala_sekolah: settings.nip_kepala_sekolah || '',
            ttd_kepala_sekolah: settings.ttd_kepala_sekolah || '',
            cap_sekolah: settings.cap_sekolah || '',
            batas_jam_masuk: settings.batas_jam_masuk,
            mode_presensi: settings.mode_presensi,
            jam_pulang_standar: settings.jam_pulang_standar,
            tahun_ajaran: settings.tahun_ajaran,
            semester: normalizeSemester(settings.semester, 'ganjil'),
            tema: settings.tema,
            logo_sekolah: settings.logo_sekolah || '',
            show_creator_credit: settings.show_creator_credit !== false,
          },
          accounts,
          masterSubjects,
          teacherSchedules,
          subjectAssignments,
          subjectRecords: result.nextSubjectRecords,
        },
        settings.script_url
      );
    }

    runCloudWrite(async (uid) => {
      await Promise.all([
        bulkDeleteAttendanceFromCloud(uid, result.removedRecords),
        bulkDeleteSubjectRecordsFromCloud(uid, result.removedSubjectRecords),
      ]);
    });
  }

  function handleResetAllAttendance() {
    latestDataRef.current.records = [];
    lastLocalRecordsSaveAtRef.current = Date.now();
    lastLocalAcademicSaveAtRef.current = Date.now();
    setRecords([]);
    saveLocalRecords([]);
    latestFullSnapshotRef.current.subjectRecords = [];
    setSubjectRecords([]);
    saveSubjectRecords([]);
    setStorageWriteError(null);
    setStorageRefreshTick((t) => t + 1);
    pushToast({
      type: 'info',
      title: 'Semua Data Presensi Direset',
      description:
        'Seluruh riwayat presensi harian & mata pelajaran telah dikosongkan. Data siswa tetap tersimpan.',
    });
    void syncRecordsMutation('resetPresensi', {});
    runCloudWrite((uid) => clearAllAttendanceInCloud(uid));
  }

  function handleResetDemo() {
    const fresh = resetLocalDemoData(settings);
    const activeSem = normalizeSemester(fresh.settings.semester, 'ganjil');
    const demoAssignments = generateDemoSubjectAssignments(fresh.settings.tahun_ajaran);
    const demoSchedules = generateDemoTeacherSchedules(fresh.settings.tahun_ajaran, activeSem);
    setPreviewTheme(null);
    setStudents(fresh.students);
    setRecords(fresh.records);
    setSettings(fresh.settings);
    setTeacherSchedules(demoSchedules);
    saveTeacherSchedules(demoSchedules);
    syncTimetablesWithSchedules(demoSchedules);
    setSubjectAssignments(demoAssignments);
    saveSubjectAssignments(demoAssignments);
    setSubjectRecords([]);
    saveSubjectRecords([]);
    pushToast({
      type: 'info',
      title: 'Data Demo Dimuat',
      description:
        'Data siswa, riwayat presensi, dan contoh jadwal pelajaran guru telah dimuat ke penyimpanan lokal.',
    });
    if (fresh.settings.script_url.trim()) {
      void syncMutation(
        'syncAll',
        {
          students: fresh.students,
          records: fresh.records,
          settings: {
            nama_sekolah: fresh.settings.nama_sekolah,
            nama_kepala_sekolah: fresh.settings.nama_kepala_sekolah || '',
            nip_kepala_sekolah: fresh.settings.nip_kepala_sekolah || '',
            ttd_kepala_sekolah: fresh.settings.ttd_kepala_sekolah || '',
            cap_sekolah: fresh.settings.cap_sekolah || '',
            batas_jam_masuk: fresh.settings.batas_jam_masuk,
            mode_presensi: fresh.settings.mode_presensi,
            jam_pulang_standar: fresh.settings.jam_pulang_standar,
            tahun_ajaran: fresh.settings.tahun_ajaran,
            semester: normalizeSemester(fresh.settings.semester, 'ganjil'),
            tema: fresh.settings.tema,
            logo_sekolah: fresh.settings.logo_sekolah || '',
          },
          accounts,
          masterSubjects,
          teacherSchedules: demoSchedules,
          subjectAssignments: demoAssignments,
          subjectRecords: [],
        },
        fresh.settings.script_url
      );
    }
    runCloudWrite((uid) =>
      pushFullLocalStateToCloud(
        uid,
        {
          settings: fresh.settings,
          students: fresh.students,
          records: fresh.records,
          masterSubjects,
          teacherSchedules: demoSchedules,
          timetableConfigs: {},
          subjectAssignments: demoAssignments,
          subjectRecords: [],
          accounts,
        },
        true
      )
    );
  }

  function handleAddMasterSubject(input: {
    kode: string;
    nama: string;
    deskripsi?: string;
  }): { ok: boolean; error?: string } {
    const res = addMasterSubject(masterSubjects, input);
    if (!res.ok) return res;
    lastLocalAcademicSaveAtRef.current = Date.now();
    setMasterSubjects(res.subjects);
    saveMasterSubjects(res.subjects);
    void syncMutation('upsertMasterMapel', { ...res.subject, subject: res.subject });
    runCloudWrite((uid) => upsertMasterSubjectToCloud(uid, res.subject));
    pushToast({
      type: 'success',
      title: 'Mata Pelajaran Ditambahkan',
      description: `[${res.subject.kode}] ${res.subject.nama} ditambahkan ke daftar master.`,
    });
    return { ok: true };
  }

  function handleUpdateMasterSubject(
    id: string,
    input: { kode: string; nama: string; deskripsi?: string }
  ): { ok: boolean; error?: string } {
    const previous = masterSubjects.find((s) => s.id === id);
    const res = updateMasterSubject(masterSubjects, id, input);
    if (!res.ok) return res;
    lastLocalAcademicSaveAtRef.current = Date.now();
    setMasterSubjects(res.subjects);
    saveMasterSubjects(res.subjects);
    void syncMutation('upsertMasterMapel', { ...res.subject, subject: res.subject });
    runCloudWrite((uid) => upsertMasterSubjectToCloud(uid, res.subject));

    // Cascade renamed subject across schedules, assignments, and Pengaturan Jadwal matrix
    if (
      previous &&
      previous.nama.trim().toLowerCase() !== res.subject.nama.trim().toLowerCase()
    ) {
      const oldLower = previous.nama.trim().toLowerCase();
      const updatedSchedules: TeacherSchedule[] = [];
      const nextSchedules = teacherSchedules.map((sch) => {
        if (sch.mata_pelajaran.trim().toLowerCase() !== oldLower) return sch;
        const updated = { ...sch, mata_pelajaran: res.subject.nama };
        updatedSchedules.push(updated);
        return updated;
      });
      if (updatedSchedules.length > 0) {
        setTeacherSchedules(nextSchedules);
        saveTeacherSchedules(nextSchedules);
        for (const sch of updatedSchedules) {
          void syncMutation('upsertJadwalGuru', { ...sch, schedule: sch });
          runCloudWrite((uid) => upsertTeacherScheduleToCloud(uid, sch));
        }
      }

      const updatedAssignments: SubjectAssignment[] = [];
      const nextAssignments = subjectAssignments.map((asg) => {
        if (asg.mata_pelajaran.trim().toLowerCase() !== oldLower) return asg;
        const updated = { ...asg, mata_pelajaran: res.subject.nama };
        updatedAssignments.push(updated);
        return updated;
      });
      if (updatedAssignments.length > 0) {
        setSubjectAssignments(nextAssignments);
        saveSubjectAssignments(nextAssignments);
        for (const asg of updatedAssignments) {
          void syncMutation('upsertMapelKelas', { ...asg, assignment: asg });
          runCloudWrite((uid) => upsertSubjectAssignmentToCloud(uid, asg));
        }
      }

      setTimetableConfigs((prev) => {
        const renamed = renameSubjectInTimetableConfigs(
          prev,
          previous.nama,
          res.subject.nama
        );
        if (renamed !== prev) {
          latestFullSnapshotRef.current.timetableConfigs = renamed;
          saveTimetableConfigs(renamed);
          runCloudWrite((uid) => bulkUpsertTimetableConfigsToCloud(uid, renamed));
        }
        return renamed;
      });
    }

    pushToast({
      type: 'success',
      title: 'Mata Pelajaran Diperbarui',
      description: `[${res.subject.kode}] ${res.subject.nama} berhasil disimpan.`,
    });
    return { ok: true };
  }

  function handleDeleteMasterSubject(id: string) {
    const target = masterSubjects.find((s) => s.id === id);
    const next = masterSubjects.filter((s) => s.id !== id);
    lastLocalAcademicSaveAtRef.current = Date.now();
    setMasterSubjects(next);
    saveMasterSubjects(next);
    void syncMutation('deleteMasterMapel', { id });
    runCloudWrite((uid) => deleteMasterSubjectFromCloud(uid, id));
    pushToast({
      type: 'info',
      title: 'Mata Pelajaran Dihapus',
      description: target ? `${target.nama} telah dihapus.` : undefined,
    });
  }

  function handleAddTeacherSchedule(input: {
    hari: DayOfWeek;
    teacher_user_id: string;
    teacher_name: string;
    kelas: string;
    mata_pelajaran: string;
    jam_mulai: string;
    jam_selesai: string;
    semester?: SemesterKind;
  }): { ok: boolean; error?: string } {
    const activeSem = input.semester ?? normalizeSemester(settings.semester, 'ganjil');
    const res = addTeacherSchedule(teacherSchedules, {
      ...input,
      tahun_ajaran: settings.tahun_ajaran,
      semester: activeSem,
    });
    if (!res.ok) return res;
    lastLocalAcademicSaveAtRef.current = Date.now();
    setTeacherSchedules(res.schedules);
    saveTeacherSchedules(res.schedules);
    syncTimetablesWithSchedules(res.schedules);
    void syncMutation('upsertJadwalGuru', { ...res.schedule, schedule: res.schedule });
    runCloudWrite((uid) => upsertTeacherScheduleToCloud(uid, res.schedule));

    // Bidirectional sync: automatically populate the teacher's Menu Presensi Mapel
    const mirrored = syncScheduleToSubjectAssignments(
      subjectAssignments,
      res.schedule,
      activeSem
    );
    setSubjectAssignments(mirrored.assignments);
    saveSubjectAssignments(mirrored.assignments);
    void syncMutation('upsertMapelKelas', {
      ...mirrored.upsertedAssignment,
      assignment: mirrored.upsertedAssignment,
    });
    runCloudWrite((uid) =>
      upsertSubjectAssignmentToCloud(uid, mirrored.upsertedAssignment)
    );

    pushToast({
      type: 'success',
      title: 'Jadwal Guru Ditambahkan',
      description: `${res.schedule.hari} ${res.schedule.jam_mulai}–${res.schedule.jam_selesai} · ${res.schedule.mata_pelajaran} (${res.schedule.kelas}) — otomatis tampil di Menu Mapel ${res.schedule.teacher_name}.`,
    });
    return { ok: true };
  }

  function handleBulkImportTeacherSchedules(
    items: Array<{
      hari: DayOfWeek;
      teacher_user_id: string;
      teacher_name: string;
      kelas: string;
      mata_pelajaran: string;
      jam_mulai: string;
      jam_selesai: string;
      semester?: SemesterKind;
    }>
  ): { addedCount: number; skippedCount: number } {
    let nextSchedules = [...teacherSchedules];
    let nextAssignments = [...subjectAssignments];
    const addedSchedules: TeacherSchedule[] = [];
    const upsertedAssignments: SubjectAssignment[] = [];
    let skippedCount = 0;

    for (const item of items) {
      const activeSem = item.semester ?? normalizeSemester(settings.semester, 'ganjil');
      const res = addTeacherSchedule(nextSchedules, {
        ...item,
        tahun_ajaran: settings.tahun_ajaran,
        semester: activeSem,
      });
      if (!res.ok) {
        skippedCount += 1;
        continue;
      }
      nextSchedules = res.schedules;
      addedSchedules.push(res.schedule);

      const mirrored = syncScheduleToSubjectAssignments(
        nextAssignments,
        res.schedule,
        activeSem
      );
      nextAssignments = mirrored.assignments;
      upsertedAssignments.push(mirrored.upsertedAssignment);
    }

    if (addedSchedules.length > 0) {
      lastLocalAcademicSaveAtRef.current = Date.now();
      setTeacherSchedules(nextSchedules);
      saveTeacherSchedules(nextSchedules);
      setSubjectAssignments(nextAssignments);
      saveSubjectAssignments(nextAssignments);
      syncTimetablesWithSchedules(nextSchedules);

      addedSchedules.forEach((sch) => {
        void syncMutation('upsertJadwalGuru', { ...sch, schedule: sch });
        runCloudWrite((uid) => upsertTeacherScheduleToCloud(uid, sch));
      });
      upsertedAssignments.forEach((asg) => {
        void syncMutation('upsertMapelKelas', { ...asg, assignment: asg });
        runCloudWrite((uid) => upsertSubjectAssignmentToCloud(uid, asg));
      });

      pushToast({
        type: 'success',
        title: `${addedSchedules.length} Jadwal Guru Berhasil Diimpor`,
        description:
          skippedCount > 0
            ? `${skippedCount} baris dilewati (duplikat). Data tersinkron ke Pengaturan Jadwal & menu guru.`
            : 'Seluruh jadwal tersinkron otomatis ke Pengaturan Jadwal & menu Daftar Pelajaran masing-masing guru.',
      });
    } else {
      pushToast({
        type: 'info',
        title: 'Tidak Ada Jadwal Baru Diimpor',
        description: 'Seluruh baris pada file sudah ada atau dilewati.',
      });
    }

    return { addedCount: addedSchedules.length, skippedCount };
  }

  function handleUpdateTeacherSchedule(
    id: string,
    input: {
      hari: DayOfWeek;
      teacher_user_id: string;
      teacher_name: string;
      kelas: string;
      mata_pelajaran: string;
      jam_mulai: string;
      jam_selesai: string;
      semester?: SemesterKind;
    }
  ): { ok: boolean; error?: string } {
    const currentSchedules = latestFullSnapshotRef.current.teacherSchedules;
    const currentAssignments = latestFullSnapshotRef.current.subjectAssignments;
    const previous = currentSchedules.find((s) => s.id === id);
    const activeSem = input.semester ?? normalizeSemester(settings.semester, 'ganjil');
    const res = updateTeacherSchedule(currentSchedules, id, {
      ...input,
      tahun_ajaran: settings.tahun_ajaran,
      semester: activeSem,
    });
    if (!res.ok) return res;
    lastLocalAcademicSaveAtRef.current = Date.now();
    latestFullSnapshotRef.current.teacherSchedules = res.schedules;
    setTeacherSchedules(res.schedules);
    saveTeacherSchedules(res.schedules);
    syncTimetablesWithSchedules(res.schedules);
    void syncMutation('upsertJadwalGuru', { ...res.schedule, schedule: res.schedule });
    runCloudWrite((uid) => upsertTeacherScheduleToCloud(uid, res.schedule));

    // Bidirectional sync: update or replace mirrored assignment for the teacher
    const removedOldAssignmentIds: string[] = [];
    const cleanedAssignments = previous
      ? currentAssignments.filter((a) => {
          const matchesOld =
            a.id === `asg_from_${previous.id}` ||
            (a.hari === previous.hari &&
              a.teacher_user_id === previous.teacher_user_id &&
              isSameClassName(a.kelas, previous.kelas) &&
              a.mata_pelajaran.trim().toLowerCase() ===
                previous.mata_pelajaran.trim().toLowerCase() &&
              resolveItemAcademicYear(a.tahun_ajaran) ===
                resolveItemAcademicYear(previous.tahun_ajaran));
          if (matchesOld) {
            removedOldAssignmentIds.push(a.id);
            return false;
          }
          return true;
        })
      : currentAssignments;
    const mirrored = syncScheduleToSubjectAssignments(
      cleanedAssignments,
      res.schedule,
      activeSem
    );
    latestFullSnapshotRef.current.subjectAssignments = mirrored.assignments;
    setSubjectAssignments(mirrored.assignments);
    saveSubjectAssignments(mirrored.assignments);
    for (const oldAsgId of removedOldAssignmentIds) {
      if (oldAsgId !== mirrored.upsertedAssignment.id) {
        void syncMutation('deleteMapelKelas', { id: oldAsgId });
        runCloudWrite((uid) => deleteSubjectAssignmentFromCloud(uid, oldAsgId));
      }
    }
    void syncMutation('upsertMapelKelas', {
      ...mirrored.upsertedAssignment,
      assignment: mirrored.upsertedAssignment,
    });
    runCloudWrite((uid) =>
      upsertSubjectAssignmentToCloud(uid, mirrored.upsertedAssignment)
    );

    pushToast({
      type: 'success',
      title: 'Jadwal Guru Diperbarui',
      description: `${res.schedule.hari} · ${res.schedule.mata_pelajaran} (${res.schedule.kelas})`,
    });
    return { ok: true };
  }

  function handleDeleteTeacherSchedule(id: string) {
    const currentSchedules = latestFullSnapshotRef.current.teacherSchedules;
    const currentAssignments = latestFullSnapshotRef.current.subjectAssignments;
    const target = currentSchedules.find((s) => s.id === id);
    const next = currentSchedules.filter((s) => s.id !== id);
    lastLocalAcademicSaveAtRef.current = Date.now();
    latestFullSnapshotRef.current.teacherSchedules = next;
    setTeacherSchedules(next);
    saveTeacherSchedules(next);
    syncTimetablesWithSchedules(next);
    void syncMutation('deleteJadwalGuru', { id });
    runCloudWrite((uid) => deleteTeacherScheduleFromCloud(uid, id));

    if (target) {
      const removedAssignments = currentAssignments.filter(
        (a) =>
          a.id === `asg_from_${target.id}` ||
          (a.hari === target.hari &&
            a.teacher_user_id === target.teacher_user_id &&
            isSameClassName(a.kelas, target.kelas) &&
            a.mata_pelajaran.trim().toLowerCase() ===
              target.mata_pelajaran.trim().toLowerCase() &&
            resolveItemAcademicYear(a.tahun_ajaran) ===
              resolveItemAcademicYear(target.tahun_ajaran))
      );
      if (removedAssignments.length > 0) {
        const removedIds = new Set(removedAssignments.map((a) => a.id));
        const nextAssignments = currentAssignments.filter((a) => !removedIds.has(a.id));
        latestFullSnapshotRef.current.subjectAssignments = nextAssignments;
        setSubjectAssignments(nextAssignments);
        saveSubjectAssignments(nextAssignments);
        for (const rem of removedAssignments) {
          void syncMutation('deleteMapelKelas', { id: rem.id });
          runCloudWrite((uid) => deleteSubjectAssignmentFromCloud(uid, rem.id));
        }
      }
    }

    pushToast({
      type: 'info',
      title: 'Jadwal Dihapus',
      description: target
        ? `${target.hari} · ${target.mata_pelajaran} (${target.kelas}) dihapus.`
        : undefined,
    });
  }

  function handleSaveTimetable(
    config: TimetableConfig,
    syncedSchedules: TeacherSchedule[],
    activeClasses: string[],
    options?: { silent?: boolean }
  ) {
    const key = getTimetableConfigKey(config.tahun_ajaran, config.semester);
    const persistedConfig: TimetableConfig = {
      ...config,
      bell_locked_by_admin: true,
      updated_at: config.updated_at || new Date().toISOString(),
    };
    setTimetableConfigs((prev) => {
      const nextConfigs = {
        ...prev,
        [key]: persistedConfig,
      };
      latestFullSnapshotRef.current.timetableConfigs = nextConfigs;
      saveTimetableConfigs(nextConfigs);
      return nextConfigs;
    });
    runCloudWrite((uid) => upsertTimetableConfigToCloud(uid, key, persistedConfig));

    const currentSchedules = latestFullSnapshotRef.current.teacherSchedules;
    const currentAssignments = latestFullSnapshotRef.current.subjectAssignments;

    const targetYear = resolveItemAcademicYear(config.tahun_ajaran);
    const targetSem = normalizeSemester(config.semester, 'ganjil');
    const classSet = new Set(
      activeClasses.map((c) => normalizeClassNameKey(c) || c.trim().toLowerCase())
    );
    const daySet = new Set(getSchoolDaysForCount(config.jumlah_hari));

    const isInTimetableScope = (item: {
      tahun_ajaran: string;
      semester?: SemesterKind;
      kelas: string;
      hari?: DayOfWeek;
    }) =>
      resolveItemAcademicYear(item.tahun_ajaran) === targetYear &&
      (!item.semester || normalizeSemester(item.semester, 'ganjil') === targetSem) &&
      classSet.has(normalizeClassNameKey(item.kelas) || item.kelas.trim().toLowerCase()) &&
      Boolean(item.hari && daySet.has(item.hari));

    const preservedSchedules = currentSchedules.filter(
      (s) => !isInTimetableScope(s)
    );
    const removedSchedules = currentSchedules.filter((s) => isInTimetableScope(s));
    const nextSchedules = [...preservedSchedules, ...syncedSchedules];

    // Mirror every timetable schedule into SubjectAssignments so teachers see exact synced lessons
    // in both Menu Presensi Mapel and Daftar Pelajaran (replacing stale in-scope assignments cleanly).
    const preservedAssignments = currentAssignments.filter(
      (a) => !isInTimetableScope(a)
    );
    const removedAssignments = currentAssignments.filter((a) =>
      isInTimetableScope(a)
    );

    let nextAssignments = [...preservedAssignments];
    const upsertedAssignments: SubjectAssignment[] = [];
    for (const sch of syncedSchedules) {
      const mirrored = syncScheduleToSubjectAssignments(
        nextAssignments,
        sch,
        targetSem
      );
      nextAssignments = mirrored.assignments;
      upsertedAssignments.push(mirrored.upsertedAssignment);
    }

    lastLocalAcademicSaveAtRef.current = Date.now();
    latestFullSnapshotRef.current.teacherSchedules = nextSchedules;
    latestFullSnapshotRef.current.subjectAssignments = nextAssignments;
    setTeacherSchedules(nextSchedules);
    saveTeacherSchedules(nextSchedules);
    setSubjectAssignments(nextAssignments);
    saveSubjectAssignments(nextAssignments);

    // Sync removed & upserted schedules/assignments to Cloud & Sheets
    const nextScheduleIds = new Set(nextSchedules.map((s) => s.id));
    for (const oldSch of removedSchedules) {
      if (!nextScheduleIds.has(oldSch.id)) {
        void syncMutation('deleteJadwalGuru', { id: oldSch.id });
        runCloudWrite((uid) => deleteTeacherScheduleFromCloud(uid, oldSch.id));
      }
    }
    for (const sch of syncedSchedules) {
      void syncMutation('upsertJadwalGuru', { ...sch, schedule: sch });
      runCloudWrite((uid) => upsertTeacherScheduleToCloud(uid, sch));
    }

    const nextAssignmentIds = new Set(nextAssignments.map((a) => a.id));
    for (const oldAsg of removedAssignments) {
      if (!nextAssignmentIds.has(oldAsg.id)) {
        void syncMutation('deleteMapelKelas', { id: oldAsg.id });
        runCloudWrite((uid) => deleteSubjectAssignmentFromCloud(uid, oldAsg.id));
      }
    }
    for (const asg of upsertedAssignments) {
      void syncMutation('upsertMapelKelas', { ...asg, assignment: asg });
      runCloudWrite((uid) => upsertSubjectAssignmentToCloud(uid, asg));
    }

    if (!options?.silent) {
      pushToast({
        type: 'success',
        title: 'Jadwal Mata Pelajaran Disimpan & Disinkronkan',
        description: `${syncedSchedules.length} sesi jadwal TA ${targetYear} Semester ${formatSemesterLabel(targetSem)} tersinkron ke Jadwal Pelajaran Guru dan Menu Mapel masing-masing guru.`,
      });
    }
  }

  function handleAddSubjectAssignment(input: {
    kelas: string;
    mata_pelajaran: string;
    hari: DayOfWeek;
    jam_mulai?: string;
    jam_selesai?: string;
  }): { ok: boolean; assignment?: SubjectAssignment; error?: string } {
    if (!session) {
      return { ok: false, error: 'Silakan login terlebih dahulu.' };
    }
    const activeSem = normalizeSemester(settings.semester, 'ganjil');
    const res = addSubjectAssignment(latestFullSnapshotRef.current.subjectAssignments, {
      teacher_user_id: session.userId,
      teacher_name: session.nama,
      kelas: input.kelas,
      mata_pelajaran: input.mata_pelajaran,
      hari: input.hari,
      jam_mulai: input.jam_mulai,
      jam_selesai: input.jam_selesai,
      tahun_ajaran: settings.tahun_ajaran,
      semester: activeSem,
    });
    if (!res.ok) return res;
    lastLocalAcademicSaveAtRef.current = Date.now();
    latestFullSnapshotRef.current.subjectAssignments = res.assignments;
    setSubjectAssignments(res.assignments);
    saveSubjectAssignments(res.assignments);
    void syncMutation('upsertMapelKelas', { ...res.assignment, assignment: res.assignment });
    runCloudWrite((uid) => upsertSubjectAssignmentToCloud(uid, res.assignment));

    // Bidirectional sync: automatically populate Master Admin's Sub Menu Jadwal Pelajaran Guru & Pengaturan Jadwal
    const mirrored = syncAssignmentToTeacherSchedules(
      latestFullSnapshotRef.current.teacherSchedules,
      res.assignment,
      activeSem
    );
    if (mirrored.upsertedSchedule) {
      const upsertedSchedule = mirrored.upsertedSchedule;
      latestFullSnapshotRef.current.teacherSchedules = mirrored.schedules;
      setTeacherSchedules(mirrored.schedules);
      saveTeacherSchedules(mirrored.schedules);
      syncTimetablesWithSchedules(mirrored.schedules);
      void syncMutation('upsertJadwalGuru', {
        ...upsertedSchedule,
        schedule: upsertedSchedule,
      });
      runCloudWrite((uid) => upsertTeacherScheduleToCloud(uid, upsertedSchedule));
    }

    pushToast({
      type: 'success',
      title: 'Kelas & Mapel Ditambahkan',
      description: `${res.assignment.kelas} — ${res.assignment.mata_pelajaran} (${input.hari}) ditambahkan dan otomatis masuk ke Jadwal Pelajaran Guru.`,
    });
    return {
      ok: true,
      assignment: mirrored.upsertedSchedule
        ? { ...res.assignment, id: mirrored.upsertedSchedule.id, source: 'schedule' }
        : res.assignment,
    };
  }

  function handleUpdateSubjectAssignment(
    target: SubjectAssignment,
    input: {
      kelas: string;
      mata_pelajaran: string;
      hari: DayOfWeek;
      jam_mulai?: string;
      jam_selesai?: string;
    }
  ): { ok: boolean; assignment?: SubjectAssignment; error?: string } {
    if (!session) {
      return { ok: false, error: 'Silakan login terlebih dahulu.' };
    }
    if (
      session.role !== 'master_admin' &&
      target.teacher_user_id !== session.userId
    ) {
      return {
        ok: false,
        error: 'Anda hanya dapat mengubah jadwal mengajar milik Anda sendiri.',
      };
    }

    const activeSem = normalizeSemester(settings.semester, 'ganjil');
    const res = updateTeachingEntryBidirectional({
      schedules: latestFullSnapshotRef.current.teacherSchedules,
      assignments: latestFullSnapshotRef.current.subjectAssignments,
      target,
      input,
      tahunAjaran: settings.tahun_ajaran,
      semester: activeSem,
    });
    if (!res.ok) return res;

    lastLocalAcademicSaveAtRef.current = Date.now();
    latestFullSnapshotRef.current.teacherSchedules = res.schedules;
    latestFullSnapshotRef.current.subjectAssignments = res.assignments;
    setTeacherSchedules(res.schedules);
    saveTeacherSchedules(res.schedules);
    setSubjectAssignments(res.assignments);
    saveSubjectAssignments(res.assignments);
    syncTimetablesWithSchedules(res.schedules);

    void syncMutation('upsertJadwalGuru', {
      ...res.updatedSchedule,
      schedule: res.updatedSchedule,
    });
    runCloudWrite((uid) => upsertTeacherScheduleToCloud(uid, res.updatedSchedule));

    for (const oldAsgId of res.removedAssignmentIds) {
      void syncMutation('deleteMapelKelas', { id: oldAsgId });
      runCloudWrite((uid) => deleteSubjectAssignmentFromCloud(uid, oldAsgId));
    }
    void syncMutation('upsertMapelKelas', {
      ...res.updatedAssignment,
      assignment: res.updatedAssignment,
    });
    runCloudWrite((uid) =>
      upsertSubjectAssignmentToCloud(uid, res.updatedAssignment)
    );

    pushToast({
      type: 'success',
      title: 'Jadwal Mengajar Diperbarui',
      description: `${res.updatedSchedule.hari} · ${res.updatedSchedule.kelas} — ${res.updatedSchedule.mata_pelajaran} (${res.updatedSchedule.jam_mulai}–${res.updatedSchedule.jam_selesai}) tersinkron ke Pengaturan Jadwal.`,
    });

    return {
      ok: true,
      assignment: {
        ...res.updatedAssignment,
        id: res.updatedSchedule.id,
        source: 'schedule',
      },
    };
  }

  function handleDeleteSubjectAssignment(target: SubjectAssignment) {
    if (!session) return;
    if (
      session.role !== 'master_admin' &&
      target.teacher_user_id !== session.userId
    ) {
      return;
    }

    const res = deleteTeachingEntryBidirectional({
      schedules: latestFullSnapshotRef.current.teacherSchedules,
      assignments: latestFullSnapshotRef.current.subjectAssignments,
      target,
    });

    lastLocalAcademicSaveAtRef.current = Date.now();
    latestFullSnapshotRef.current.teacherSchedules = res.schedules;
    latestFullSnapshotRef.current.subjectAssignments = res.assignments;
    setTeacherSchedules(res.schedules);
    saveTeacherSchedules(res.schedules);
    setSubjectAssignments(res.assignments);
    saveSubjectAssignments(res.assignments);
    syncTimetablesWithSchedules(res.schedules);

    for (const sid of res.removedScheduleIds) {
      void syncMutation('deleteJadwalGuru', { id: sid });
      runCloudWrite((uid) => deleteTeacherScheduleFromCloud(uid, sid));
    }
    for (const aid of res.removedAssignmentIds) {
      void syncMutation('deleteMapelKelas', { id: aid });
      runCloudWrite((uid) => deleteSubjectAssignmentFromCloud(uid, aid));
    }

    pushToast({
      type: 'info',
      title: 'Jadwal Mengajar Dihapus',
      description: `${target.kelas} — ${target.mata_pelajaran}${target.hari ? ` (${target.hari})` : ''} dihapus dan disinkronkan.`,
    });
  }

  function handleScanSubject(
    assignment: SubjectAssignment,
    rawCode: string,
    tanggal: string
  ): SubjectScanOutcome {
    const currentSubjectRecords = latestFullSnapshotRef.current.subjectRecords;
    const outcome = processSubjectQrScan({
      qrRaw: rawCode,
      assignment,
      students: activeYearStudents,
      records: currentSubjectRecords,
      tanggal,
    });

    if (outcome.ok) {
      speakSuccessNotification('Presensi Berhasil');
      const nextRecords = [outcome.record, ...currentSubjectRecords];
      latestFullSnapshotRef.current.subjectRecords = nextRecords;
      lastLocalAcademicSaveAtRef.current = Date.now();
      setSubjectRecords(nextRecords);
      saveSubjectRecords(nextRecords);
      void syncMutation('recordPresensiMapel', {
        ...outcome.record,
        record: { ...outcome.record },
      });
      runCloudWrite((uid) => upsertSubjectRecordToCloud(uid, outcome.record));
      pushToast({
        type: outcome.record.status === 'Hadir' ? 'success' : 'warning',
        title: `${outcome.student.nama} — ${outcome.record.status}`,
        description: `${assignment.mata_pelajaran} (${assignment.kelas}) dicatat pukul ${outcome.record.jam_masuk}`,
      });
      return outcome;
    }

    if (outcome.reason === 'duplicate') {
      speakDuplicateRejectedNotification('Presensi Ganda, Data Ditolak');
      pushToast({
        type: 'warning',
        title: 'Scan Ganda Ditolak',
        description: `${outcome.student?.nama} sudah tercatat ${outcome.existingRecord?.status} pada ${assignment.mata_pelajaran}.`,
      });
    } else {
      playWarningBeep();
      if (outcome.reason === 'wrong_class') {
        pushToast({
          type: 'error',
          title: `Bukan Siswa ${assignment.kelas}`,
          description: `${outcome.student?.nama} terdaftar di kelas ${outcome.student?.kelas}.`,
        });
      } else if (outcome.reason === 'not_found') {
        pushToast({
          type: 'error',
          title: 'NISN Tidak Terdaftar',
          description: `Siswa dengan NISN "${outcome.nis}" tidak ditemukan pada Tahun Ajaran ${settings.tahun_ajaran}.`,
        });
      }
    }
    return outcome;
  }

  function handleUpdateSubjectStatus(params: {
    assignment: SubjectAssignment;
    student: Student;
    tanggal: string;
    status: AttendanceStatus;
  }) {
    const currentSubjectRecords = latestFullSnapshotRef.current.subjectRecords;
    const res = upsertSubjectAttendanceStatus({
      records: currentSubjectRecords,
      assignment: params.assignment,
      student: params.student,
      tanggal: params.tanggal,
      status: params.status,
    });
    latestFullSnapshotRef.current.subjectRecords = res.records;
    lastLocalAcademicSaveAtRef.current = Date.now();
    setSubjectRecords(res.records);
    saveSubjectRecords(res.records);
    void syncMutation('recordPresensiMapel', {
      ...res.record,
      record: { ...res.record },
    });
    runCloudWrite((uid) => upsertSubjectRecordToCloud(uid, res.record));
    pushToast({
      type: 'success',
      title: 'Status Mapel Diperbarui',
      description: `${params.student.nama} (${params.assignment.mata_pelajaran}) ditandai ${params.status}.`,
    });
  }

  function handleMarkAllSubjectPresent(params: {
    assignment: SubjectAssignment;
    students: Student[];
    tanggal: string;
  }) {
    if (params.students.length === 0) return;
    const currentSubjectRecords = latestFullSnapshotRef.current.subjectRecords;
    // Preserve already-recorded statuses (Terlambat, Sakit, Izin, Alpa, Hadir) — only mark unrecorded students
    const recordedNisSet = new Set(
      currentSubjectRecords
        .filter(
          (r) =>
            r.tanggal === params.tanggal &&
            r.assignment_id === params.assignment.id
        )
        .map((r) => r.nis.trim().toLowerCase())
    );
    const unrecordedStudents = params.students.filter(
      (student) => !recordedNisSet.has(student.nis.trim().toLowerCase())
    );
    if (unrecordedStudents.length === 0) {
      pushToast({
        type: 'info',
        title: 'Semua Siswa Sudah Tercatat',
        description: `Seluruh siswa pada ${params.assignment.mata_pelajaran} (${params.assignment.kelas}) sudah memiliki status presensi.`,
      });
      return;
    }
    let nextRecords = [...currentSubjectRecords];
    const updatedBatch: SubjectAttendanceRecord[] = [];
    const nowTime = getCurrentTimeString();
    for (const student of unrecordedStudents) {
      const res = upsertSubjectAttendanceStatus({
        records: nextRecords,
        assignment: params.assignment,
        student,
        tanggal: params.tanggal,
        status: 'Hadir',
        currentTime: nowTime,
      });
      nextRecords = res.records;
      updatedBatch.push(res.record);
    }
    latestFullSnapshotRef.current.subjectRecords = nextRecords;
    lastLocalAcademicSaveAtRef.current = Date.now();
    setSubjectRecords(nextRecords);
    saveSubjectRecords(nextRecords);
    void syncMutation('bulkRecordPresensiMapel', { records: updatedBatch });
    runCloudWrite((uid) => bulkUpsertSubjectRecordsToCloud(uid, updatedBatch));
    speakSuccessNotification('Presensi Berhasil');
    pushToast({
      type: 'success',
      title: `${unrecordedStudents.length} Siswa Ditandai Hadir`,
      description: `${params.assignment.mata_pelajaran} — Kelas ${params.assignment.kelas} (${params.tanggal}). Status siswa yang sudah tercatat tetap dipertahankan.`,
    });
  }

  async function handleSaveBackupToComputer(): Promise<LastBackupMeta | null> {
    if (session?.role !== 'master_admin') {
      pushToast({
        type: 'warning',
        title: 'Akses Ditolak',
        description: 'Hanya Master Admin yang dapat menyimpan backup data aplikasi.',
      });
      return null;
    }
    const payload = createAppBackupPayload({
      students,
      records,
      settings,
      accounts,
      defaultIdentity: loadDefaultSchoolIdentity(),
      subjectAssignments,
      subjectRecords,
      masterSubjects,
      teacherSchedules,
      timetableConfigs,
      exportedBy: session.nama,
    });
    const res = await saveBackupToComputer(payload, true);
    if (!res.ok) {
      if (!res.cancelled) {
        pushToast({
          type: 'error',
          title: 'Gagal Menyimpan Backup',
          description: res.error || 'Terjadi kesalahan saat menyimpan file backup.',
        });
      }
      return null;
    }
    pushToast({
      type: 'success',
      title: 'Backup Tersimpan ke Komputer',
      description: `File ${res.filename} (${students.length} siswa, ${records.length} presensi) berhasil disimpan.`,
    });
    return res.meta;
  }

  function handleExportExcelArchive(): LastBackupMeta | null {
    if (session?.role !== 'master_admin') {
      pushToast({
        type: 'warning',
        title: 'Akses Ditolak',
        description: 'Hanya Master Admin yang dapat mengekspor arsip Excel lengkap.',
      });
      return null;
    }
    const payload = createAppBackupPayload({
      students,
      records,
      settings,
      accounts,
      defaultIdentity: loadDefaultSchoolIdentity(),
      subjectAssignments,
      subjectRecords,
      masterSubjects,
      teacherSchedules,
      timetableConfigs,
      exportedBy: session.nama,
    });
    const { filename, meta } = exportFullExcelArchive(payload);
    pushToast({
      type: 'success',
      title: 'Arsip Excel Tersimpan',
      description: `File ${filename} berisi sheet Siswa, Presensi, Pengaturan, dan Presensi Mapel berhasil diunduh.`,
    });
    return meta;
  }

  async function handleRestoreBackup(backup: AppBackupPayload): Promise<void> {
    if (session?.role !== 'master_admin') {
      pushToast({
        type: 'warning',
        title: 'Akses Ditolak',
        description: 'Hanya Master Admin yang memiliki wewenang memulihkan backup data.',
      });
      return;
    }

    const {
      students: restoredStudents,
      records: restoredRecords,
      settings: restoredSettings,
      accounts: restoredAccounts,
      defaultIdentity: restoredIdentity,
      subjectAssignments: restoredAssignments,
      subjectRecords: restoredSubjectRecords,
      masterSubjects: restoredMasterSubjects,
      teacherSchedules: restoredTeacherSchedules,
      timetableConfigs: restoredTimetableConfigs,
    } = backup.data;

    const nowTs = Date.now();
    lastLocalStudentsSaveAtRef.current = nowTs;
    lastLocalRecordsSaveAtRef.current = nowTs;
    lastLocalSettingsSaveAtRef.current = nowTs;
    lastLocalAcademicSaveAtRef.current = nowTs;

    setPreviewTheme(null);
    setStudents(restoredStudents);
    setRecords(restoredRecords);
    setSettings(restoredSettings);
    latestDataRef.current.students = restoredStudents;
    latestDataRef.current.records = restoredRecords;
    latestDataRef.current.settings = restoredSettings;
    latestFullSnapshotRef.current.students = restoredStudents;
    latestFullSnapshotRef.current.records = restoredRecords;
    latestFullSnapshotRef.current.settings = restoredSettings;
    saveLocalStudents(restoredStudents);
    saveLocalRecords(restoredRecords);
    saveLocalSettings(restoredSettings);
    saveDefaultSchoolIdentity(restoredIdentity);

    const finalAssignments = Array.isArray(restoredAssignments)
      ? restoredAssignments
      : subjectAssignments;
    if (Array.isArray(restoredAssignments)) {
      setSubjectAssignments(restoredAssignments);
      latestFullSnapshotRef.current.subjectAssignments = restoredAssignments;
      saveSubjectAssignments(restoredAssignments);
    }

    const finalSubjectRecords = Array.isArray(restoredSubjectRecords)
      ? restoredSubjectRecords
      : subjectRecords;
    if (Array.isArray(restoredSubjectRecords)) {
      setSubjectRecords(restoredSubjectRecords);
      latestFullSnapshotRef.current.subjectRecords = restoredSubjectRecords;
      saveSubjectRecords(restoredSubjectRecords);
    }

    const finalMasterSubjects =
      Array.isArray(restoredMasterSubjects) && restoredMasterSubjects.length > 0
        ? restoredMasterSubjects
        : masterSubjects;
    if (Array.isArray(restoredMasterSubjects) && restoredMasterSubjects.length > 0) {
      setMasterSubjects(restoredMasterSubjects);
      latestFullSnapshotRef.current.masterSubjects = restoredMasterSubjects;
      saveMasterSubjects(restoredMasterSubjects);
    }

    const finalTeacherSchedules = Array.isArray(restoredTeacherSchedules)
      ? restoredTeacherSchedules
      : teacherSchedules;
    if (Array.isArray(restoredTeacherSchedules)) {
      setTeacherSchedules(restoredTeacherSchedules);
      latestFullSnapshotRef.current.teacherSchedules = restoredTeacherSchedules;
      saveTeacherSchedules(restoredTeacherSchedules);
    }

    const hasRestoredTimetableConfigs =
      restoredTimetableConfigs &&
      typeof restoredTimetableConfigs === 'object' &&
      Object.keys(restoredTimetableConfigs).length > 0;
    const baseTimetableConfigs = hasRestoredTimetableConfigs
      ? restoredTimetableConfigs
      : latestFullSnapshotRef.current.timetableConfigs || timetableConfigs;
    const restoredCanonicalClasses = Array.from(
      new Set(restoredStudents.map((s) => s.kelas.trim()).filter(Boolean))
    ).sort((a, b) => a.localeCompare(b));
    const finalTimetableConfigs = Array.isArray(restoredTeacherSchedules)
      ? syncTimetableConfigsFromSchedules(
          baseTimetableConfigs,
          restoredTeacherSchedules,
          restoredSettings.batas_jam_masuk || '07:15',
          restoredCanonicalClasses
        )
      : baseTimetableConfigs;

    if (hasRestoredTimetableConfigs || Array.isArray(restoredTeacherSchedules)) {
      setTimetableConfigs(finalTimetableConfigs);
      latestFullSnapshotRef.current.timetableConfigs = finalTimetableConfigs;
      saveTimetableConfigs(finalTimetableConfigs);
    }

    const finalAccounts = restoredAccounts.length > 0 ? restoredAccounts : accounts;
    if (restoredAccounts.length > 0) {
      lastLocalAccountsSaveAtRef.current = nowTs;
      setAccounts(restoredAccounts);
      latestFullSnapshotRef.current.accounts = restoredAccounts;
      saveUserAccounts(restoredAccounts);
    }

    clearSyncQueue();
    setPendingSyncCount(0);

    pushToast({
      type: 'success',
      title: 'Data Berhasil Dipulihkan',
      description: `${restoredStudents.length} siswa, ${restoredRecords.length} presensi, dan pengaturan telah dipulihkan dari file backup.`,
    });

    if (restoredSettings.script_url.trim()) {
      await syncMutation(
        'syncAll',
        {
          students: restoredStudents,
          records: restoredRecords,
          settings: {
            nama_sekolah: restoredSettings.nama_sekolah,
            nama_kepala_sekolah: restoredSettings.nama_kepala_sekolah || '',
            nip_kepala_sekolah: restoredSettings.nip_kepala_sekolah || '',
            ttd_kepala_sekolah: restoredSettings.ttd_kepala_sekolah || '',
            cap_sekolah: restoredSettings.cap_sekolah || '',
            batas_jam_masuk: restoredSettings.batas_jam_masuk,
            mode_presensi: restoredSettings.mode_presensi,
            jam_pulang_standar: restoredSettings.jam_pulang_standar,
            tahun_ajaran: restoredSettings.tahun_ajaran,
            semester: normalizeSemester(restoredSettings.semester, 'ganjil'),
            tema: restoredSettings.tema,
            logo_sekolah: restoredSettings.logo_sekolah || '',
          },
          accounts: finalAccounts,
          masterSubjects: finalMasterSubjects,
          teacherSchedules: finalTeacherSchedules,
          subjectAssignments: finalAssignments,
          subjectRecords: finalSubjectRecords,
        },
        restoredSettings.script_url
      );
    }

    runCloudWrite((uid) =>
      pushFullLocalStateToCloud(
        uid,
        {
          settings: restoredSettings,
          students: restoredStudents,
          records: restoredRecords,
          masterSubjects: finalMasterSubjects,
          teacherSchedules: finalTeacherSchedules,
          timetableConfigs: finalTimetableConfigs,
          subjectAssignments: finalAssignments,
          subjectRecords: finalSubjectRecords,
          accounts: finalAccounts,
        },
        true
      )
    );
  }

  const effectiveTab: TabId = canAccessTab(session?.role ?? null, activeTab)
    ? activeTab
    : session
      ? getDefaultTabForRole(session.role)
      : 'scan';

  return (
    <>
      {showSplash && (
        <OpeningSplash
          settings={settings}
          onFinish={handleSplashFinish}
        />
      )}

      <AuthLoadingOverlay
        transition={authTransition}
        settings={settings}
        durationMs={5000}
        onComplete={handleCompleteAuthTransition}
      />

      <LayoutShell
        activeTab={menuLoadingTab ?? effectiveTab}
        onSelectTab={handleSelectTab}
        settings={settings}
        session={session}
        onOpenLogin={() => {
          setPendingTab(null);
          setLoginModalOpen(true);
        }}
        onLogout={handleLogout}
        connectionStatus={connectionStatus}
        isOnline={isOnline}
        pendingSyncCount={pendingSyncCount}
        lastSyncedAt={lastSyncedAt}
        onSyncNow={() => {
          if (pendingSyncCount > 0 && settings.script_url.trim()) {
            void flushOfflineQueueNow();
            return;
          }
          if (!cloudConnected) {
            void handleConnectCloud();
          } else {
            void handlePullLatestFromCloud(false);
          }
          if (settings.script_url.trim()) {
            void syncFromGas(settings.script_url, true);
          }
        }}
        cloudSync={{
          connected: cloudConnected,
          syncing: cloudSyncing,
          email: AUTO_WORKSPACE_SUBTITLE,
          onConnect: () => void handleConnectCloud(),
        }}
        onReplayVoice={handleReplayVoice}
        pendingLateRequests={pendingLateRequests}
        onApproveLateRequest={handleApproveLateCorrectionRequest}
        onRejectLateRequest={handleRejectLateCorrectionRequest}
        storageAlerts={storageAlerts}
        onOpenStorageBackup={handleOpenStorageBackup}
        toasts={toasts}
        onDismissToast={dismissToast}
      >
        {menuLoadingTab ? (
          <MenuTransitionLoader targetTab={menuLoadingTab} />
        ) : (
          <div key={effectiveTab} className="animate-menu-fade-in">
        {effectiveTab === 'scan' && (
          <ScannerView
            students={activeYearStudents}
            records={activeYearRecords}
            settings={settings}
            isOnline={isOnline}
            pendingSyncCount={pendingSyncCount}
            syncingQueue={syncingQueue}
            hasRemoteSync={Boolean(settings.script_url.trim()) || cloudConnected}
            onSyncPendingNow={() => void flushOfflineQueueNow()}
            onScanSubmit={handleScanSubmit}
          />
        )}

        {effectiveTab === 'dashboard' && (
          <DashboardView
            students={scopedStudents}
            records={scopedRecords}
            settings={settings}
            assignedClass={waliClass}
            canAccessScan={canAccessTab(session?.role ?? null, 'scan')}
            masterYearControl={masterYearControl}
            onNavigate={handleSelectTab}
          />
        )}

        {effectiveTab === 'siswa' && (
          <StudentsView
            students={scopedStudents}
            settings={settings}
            assignedClass={waliClass}
            canEdit={canEditStudents(session?.role ?? null)}
            canViewECard={canViewStudentECard(session?.role ?? null)}
            canDelete={canDeleteStudents(session?.role ?? null)}
            masterYearControl={masterYearControl}
            onAddStudent={handleAddStudent}
            onBulkImportStudents={handleBulkImportStudents}
            onUpdateStudent={handleUpdateStudent}
            onBulkUpdateStudentPhotos={handleBulkUpdateStudentPhotos}
            onDeleteStudent={handleDeleteStudent}
            onBulkDeleteStudents={handleBulkDeleteStudents}
          />
        )}

        {effectiveTab === 'rekap' && (
          <RecapView
            students={scopedStudents}
            records={scopedRecords}
            settings={settings}
            accounts={accounts}
            currentSession={session}
            assignedClass={waliClass}
            isGuruMode={session?.role === 'guru'}
            canExport={canExportRecap(session?.role ?? null)}
            canSendParentWa={canSendParentRecap(session?.role ?? null)}
            canModifyStatus={canModifyRecapStatus(session?.role ?? null)}
            masterYearControl={masterYearControl}
            onUpdateStatus={handleUpdateRecapStatus}
            onConfirmCheckout={handleConfirmCheckout}
            onBulkConfirmCheckout={
              session?.role === 'master_admin' || session?.role === 'wali_kelas'
                ? handleBulkConfirmCheckout
                : undefined
            }
            onResetStatus={
              session?.role === 'master_admin' ? handleResetRecapStatus : undefined
            }
            lateCorrectionRequests={lateCorrectionRequests}
            onSubmitLateCorrection={
              session?.role === 'wali_kelas'
                ? handleCreateLateCorrectionRequest
                : undefined
            }
            onSaveAdminWaPhone={handleSaveAdminWaPhone}
          />
        )}

        {effectiveTab === 'mapel' && session && (
          <SubjectAttendanceView
            session={session}
            accounts={accounts}
            students={activeYearStudents}
            settings={settings}
            assignments={subjectAssignments}
            schedules={teacherSchedules}
            masterSubjects={masterSubjects}
            records={subjectRecords}
            onAddAssignment={handleAddSubjectAssignment}
            onUpdateAssignment={handleUpdateSubjectAssignment}
            onDeleteAssignment={handleDeleteSubjectAssignment}
            onScanSubject={handleScanSubject}
            onUpdateStudentStatus={(assignment, student, tanggal, status) =>
              handleUpdateSubjectStatus({ assignment, student, tanggal, status })
            }
            onMarkAllPresent={(assignment, classStudents, tanggal) =>
              handleMarkAllSubjectPresent({
                assignment,
                students: classStudents,
                tanggal,
              })
            }
            onNavigateToSchedule={
              session.role === 'master_admin' ? () => navigateWithLoading('jadwal') : undefined
            }
          />
        )}

        {effectiveTab === 'daftar_pelajaran' &&
          session &&
          (session.role === 'guru' || session.role === 'wali_kelas') && (
            <TeacherLessonListView
              session={session}
              settings={settings}
              schedules={teacherSchedules}
              assignments={subjectAssignments}
              activeTimetableConfig={
                timetableConfigs[
                  getTimetableConfigKey(
                    settings.tahun_ajaran,
                    normalizeSemester(settings.semester, 'ganjil')
                  )
                ] ??
                hydrateTimetableCellsFromSchedules(
                  createDefaultTimetableConfig(
                    settings.tahun_ajaran,
                    normalizeSemester(settings.semester, 'ganjil'),
                    settings.batas_jam_masuk || '07:15'
                  ),
                  teacherSchedules,
                  true,
                  availableClasses
                )
              }
              onOpenSubjectAttendance={() => navigateWithLoading('mapel')}
            />
          )}

        {effectiveTab === 'kehadiran_guru' &&
          session &&
          (session.role === 'kepala_sekolah' || session.role === 'master_admin') && (
            <TeacherPresenceMonitorView
              settings={settings}
              accounts={accounts}
              students={activeYearStudents}
              schedules={teacherSchedules}
              subjectRecords={subjectRecords}
              activeTimetableConfig={
                timetableConfigs[
                  getTimetableConfigKey(
                    settings.tahun_ajaran,
                    normalizeSemester(settings.semester, 'ganjil')
                  )
                ] ??
                hydrateTimetableCellsFromSchedules(
                  createDefaultTimetableConfig(
                    settings.tahun_ajaran,
                    normalizeSemester(settings.semester, 'ganjil'),
                    settings.batas_jam_masuk || '07:15'
                  ),
                  teacherSchedules,
                  true,
                  availableClasses
                )
              }
            />
          )}

        {effectiveTab === 'jadwal' && session?.role === 'master_admin' && (
          <ScheduleManagementView
            settings={settings}
            accounts={accounts}
            availableClasses={availableClasses}
            masterSubjects={masterSubjects}
            schedules={teacherSchedules}
            activeTimetableConfig={
              timetableConfigs[
                getTimetableConfigKey(
                  settings.tahun_ajaran,
                  normalizeSemester(settings.semester, 'ganjil')
                )
              ] ??
              hydrateTimetableCellsFromSchedules(
                createDefaultTimetableConfig(
                  settings.tahun_ajaran,
                  normalizeSemester(settings.semester, 'ganjil'),
                  settings.batas_jam_masuk || '07:15'
                ),
                teacherSchedules,
                true,
                availableClasses
              )
            }
            onAddMasterSubject={handleAddMasterSubject}
            onUpdateMasterSubject={handleUpdateMasterSubject}
            onDeleteMasterSubject={handleDeleteMasterSubject}
            onAddSchedule={handleAddTeacherSchedule}
            onUpdateSchedule={handleUpdateTeacherSchedule}
            onDeleteSchedule={handleDeleteTeacherSchedule}
            onBulkImportSchedules={handleBulkImportTeacherSchedules}
            onNavigateToTimetable={() => navigateWithLoading('pengaturan_jadwal')}
          />
        )}

        {effectiveTab === 'pengaturan_jadwal' && session?.role === 'master_admin' && (
          <TimetableMatrixView
            settings={settings}
            accounts={accounts}
            availableClasses={availableClasses}
            availableYears={availableAcademicYears}
            masterSubjects={masterSubjects}
            schedules={teacherSchedules}
            timetableConfigs={timetableConfigs}
            onSaveTimetable={handleSaveTimetable}
            onNavigateToScheduleManagement={() => navigateWithLoading('jadwal')}
          />
        )}

        {effectiveTab === 'analisis' && (
          <AnalyticsView
            students={scopedStudents}
            records={scopedRecords}
            settings={settings}
            assignedClass={waliClass}
            masterYearControl={masterYearControl}
          />
        )}

        {effectiveTab === 'pengaturan' &&
          session &&
          session.role !== 'master_admin' && (
            <ProfilePhotoSettingsView
              session={session}
              onUpdateProfilePhoto={handleUpdateOwnProfilePhoto}
            />
          )}

        {effectiveTab === 'pengaturan' && session?.role === 'master_admin' && (
          <SettingsView
            settings={settings}
            accounts={accounts}
            availableClasses={availableClasses}
            totalStudentsCount={students.length}
            totalRecordsCount={records.length}
            connectionStatus={connectionStatus}
            isOnline={isOnline}
            pendingSyncCount={pendingSyncCount}
            syncingQueue={syncingQueue}
            onFlushOfflineQueue={() => flushOfflineQueueNow()}
            sheetsSupportsAkun={sheetsSupportsAkun}
            cloudSync={{
              connected: cloudConnected,
              syncing: cloudSyncing,
              email: AUTO_WORKSPACE_SUBTITLE,
              displayName: AUTO_WORKSPACE_DISPLAY_NAME,
              lastSyncedAt,
              quota: firestoreQuota,
              onResetLocalQuota: handleResetLocalQuota,
              onConnect: async () => {
                await handleConnectCloud();
              },
              onPullFromCloud: async () => {
                await handlePullLatestFromCloud(false);
              },
              onPushLocalToCloud: handlePushLocalToCloud,
            }}
            initialSubMenu={settingsInitialSubMenu}
            initialSubMenuNonce={settingsSubMenuNonce}
            academicYearAttendanceStats={academicYearAttendanceStats}
            studentYearSummaries={studentYearSummaries}
            onViewStudentsByYear={(yr) => {
              setMasterYearFilter(yr === settings.tahun_ajaran ? 'ACTIVE' : yr);
              navigateWithLoading('siswa');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onCloneStudentsFromYear={handleCloneStudentsFromYear}
            externalStorage={externalStorageSnapshot}
            onRefreshStorageEstimate={handleRefreshStorageEstimate}
            onClearStorage={handleClearStorage}
            onDeleteAttendanceByAcademicYear={handleDeleteAttendanceByAcademicYear}
            onSaveSettings={handleSaveSettings}
            onSetDefaultIdentity={handleSetDefaultIdentity}
            onPreviewTheme={(tema) => setPreviewTheme(tema)}
            onUpdateAccounts={handleUpdateAccounts}
            onPushAccountsToSheets={handlePushAccountsToSheets}
            onPullAccountsFromSheets={handlePullAccountsFromSheets}
            onTestAndSync={async (url) => {
              await handleTestAndSyncSheets(url);
            }}
            onPushAllToSheets={handlePushAllToSheets}
            onSaveBackupToComputer={handleSaveBackupToComputer}
            onExportExcelArchive={handleExportExcelArchive}
            onRestoreBackup={handleRestoreBackup}
            onResetAllAttendance={handleResetAllAttendance}
            onResetDemo={handleResetDemo}
            fonnte={{
              config: fonnteConfig,
              initialStatus: fonnteServerStatus,
              onStatusUpdated: setFonnteServerStatus,
              students: activeYearStudents,
              todayRecords: activeYearRecords.filter(
                (r) => r.tanggal === getTodayDateString()
              ),
              todayDate: getTodayDateString(),
              sentDedupeKeys: fonnteSentKeys,
              lastScheduleRunKey: fonnteLastScheduleRunKey,
              queueSyncNonce: fonnteQueueSyncNonce,
              clientRole: session?.role || 'master_admin',
              onChangeConfig: handleUpdateFonnteConfig,
              onMarkSentKeys: handleMarkFonnteSentKeys,
              onClearSentKeys: handleClearFonnteSentKeys,
              onResetScheduleToday: handleResetFonnteScheduleToday,
              onNotifyToast: pushToast,
            }}
          />
        )}
          </div>
        )}
      </LayoutShell>

      <LoginModal
        open={loginModalOpen}
        targetHint={pendingTab ? TAB_LABELS[pendingTab] : undefined}
        onClose={() => {
          setLoginModalOpen(false);
          setPendingTab(null);
        }}
        onSubmit={handleLoginSubmit}
        onResetPassword={handleResetPasswordWithNip}
      />
    </>
  );
}
