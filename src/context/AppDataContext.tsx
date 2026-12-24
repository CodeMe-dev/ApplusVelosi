import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
} from 'firebase/firestore';
import {
  auth,
  BOOTSTRAP_SUPER_ADMIN_EMAIL,
  db,
  formatFriendlyFirestoreError,
  googleProvider,
  handleFirestoreError,
  OperationType,
  testConnection,
} from '../firebase';
import {
  CV_TRACKER_SYNC_JOB_ID,
  ensureUserProfile,
  hasCompletedCVTrackerSync,
  mapActivityLogDoc,
  mapCandidateDoc,
  mapClosedDoc,
  mapCriticalPositionDoc,
  mapCVLineupHistoryDoc,
  mapCVTrackerDoc,
  mapDepartmentDirectoryDoc,
  mapImportJobDoc,
  mapMasterDataDoc,
  mapMasterHREmployeeDoc,
  mapMasterHRTempIdDoc,
  mapNewlyJoinedDoc,
  mapRecruitmentPlanDoc,
  mapSampleRowDoc,
  mapSampleTableDoc,
  mapSampleDocumentTemplateDoc,
  mapEmployeeRequestDoc,
  mapManpowerRequestDoc,
  mapRequestFormTemplateDoc,
  mapUserDoc,
  replaceCVTrackerDataset,
} from '../services/firestoreService';
import {
  applyLiveMetricsToPositions,
  DEFAULT_CRITICAL_START_DATE,
} from '../services/criticalPositionEngine';
import { DEPARTMENT_DIRECTORY_SEED } from '../data/departmentDirectorySeed';
import { RECRUITMENT_PLAN_SEED_ROWS } from '../data/recruitmentPlanSeed';
import {
  buildAssignedSaltByNameMap,
  resolveAssignedSaltForName,
} from '../utils/saltValidation';
import {
  DEFAULT_REQUEST_FORM_TEMPLATES,
  DEFAULT_SYSTEM_SETTINGS,
  getRolePermissions,
  type ActivityLogEntry,
  type CandidateRecord,
  type ClosedApplicantRecord,
  type CriticalPositionRecord,
  type CVLineupHistoryEntry,
  type CVTrackerRecord,
  type DepartmentDirectoryRecord,
  type ImportJobRecord,
  type MasterDataCategory,
  type MasterDataItem,
  type MasterHREmployeeRecord,
  type MasterHRTempIdRecord,
  type ModuleKey,
  type NewlyJoinedRecord,
  type RecruitmentPlanRecord,
  type RequestFormTemplateRecord,
  type RolePermissions,
  type SampleTableRecord,
  type SampleTableRowRecord,
  type SampleDocumentTemplateRecord,
  type EmployeeRequestRecord,
  type ManpowerRequestRecord,
  type SystemSettings,
  type UserProfile,
  type UserRole,
} from '../types/mobilization';
import { isDepartmentOnlyUserProfile } from '../config/departmentModules';

export const LOGIN_REQUIRED = false;

const DEFAULT_OPEN_PROFILE: UserProfile = {
  id: 'open_super_admin',
  uid: 'open_super_admin',
  email: BOOTSTRAP_SUPER_ADMIN_EMAIL,
  displayName: 'Recruitment Manager',
  role: 'Super Admin',
  status: 'Active',
  department: 'Recruitment',
};

export interface ToastMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  message: string;
}

interface AppDataContextValue {
  loginRequired: boolean;
  authReady: boolean;
  firebaseUser: User | null;
  profile: UserProfile | null;
  permissions: RolePermissions;
  dataLoading: boolean;
  criticalPositionsLoading: boolean;
  cvTrackerSyncing: boolean;
  connectionError: string | null;
  cvTracker: CVTrackerRecord[];
  cvLineupHistory: CVLineupHistoryEntry[];
  recruitmentPlan: RecruitmentPlanRecord[];
  candidates: CandidateRecord[];
  activeUnderprocess: CandidateRecord[];
  newlyJoined: NewlyJoinedRecord[];
  closedApplicants: ClosedApplicantRecord[];
  criticalPositions: CriticalPositionRecord[];
  rawCriticalPositions: CriticalPositionRecord[];
  criticalStartDate: string;
  setCriticalStartDate: (dateStr: string) => void;
  masterData: MasterDataItem[];
  masterHrEmployees: MasterHREmployeeRecord[];
  masterHrTempIds: MasterHRTempIdRecord[];
  departmentDirectory: DepartmentDirectoryRecord[];
  sampleTables: SampleTableRecord[];
  sampleRows: SampleTableRowRecord[];
  sampleDocumentTemplates: SampleDocumentTemplateRecord[];
  employeeRequests: EmployeeRequestRecord[];
  requestFormTemplates: RequestFormTemplateRecord[];
  manpowerRequests: ManpowerRequestRecord[];
  activityLogs: ActivityLogEntry[];
  importJobs: ImportJobRecord[];
  usersList: UserProfile[];
  settings: SystemSettings;
  toasts: ToastMessage[];
  notify: (type: ToastMessage['type'], message: string) => void;
  dismissToast: (id: string) => void;
  signInWithGoogle: () => Promise<void>;
  signOutUser: () => Promise<void>;
  switchDepartmentRole: (department: string, role: UserRole, displayName: string) => void;
  getDropdownOptions: (category: MasterDataCategory, preserveValue?: string) => string[];
  resolveAssignedSalt: (name: string) => string;
  activateModuleData: (mod: ModuleKey) => void;
  exitPublicApplyPortal: () => void;
  refreshCriticalPositions: () => Promise<void>;
}

type LazyDataGroup =
  | 'master_hr'
  | 'sample'
  | 'cv_lineup'
  | 'department_directory'
  | 'recruitment_plan'
  | 'request_forms'
  | 'manpower_request'
  | 'activity_logs_full'
  | 'users';

const AppDataContext = createContext<AppDataContextValue | null>(null);

let cvTrackerSyncPromise: Promise<void> | null = null;

export function AppDataProvider({ children }: { children: ReactNode }) {
  const [authReady, setAuthReady] = useState(!LOGIN_REQUIRED);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(
    LOGIN_REQUIRED ? null : DEFAULT_OPEN_PROFILE
  );
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [criticalPositionsLoading, setCriticalPositionsLoading] = useState(true);
  const [cvTrackerSyncing, setCvTrackerSyncing] = useState(false);

  const [cvTracker, setCvTracker] = useState<CVTrackerRecord[]>([]);
  const [cvLineupHistory, setCvLineupHistory] = useState<CVLineupHistoryEntry[]>([]);
  const [recruitmentPlan, setRecruitmentPlan] = useState<RecruitmentPlanRecord[]>([]);
  const [candidates, setCandidates] = useState<CandidateRecord[]>([]);
  const [newlyJoined, setNewlyJoined] = useState<NewlyJoinedRecord[]>([]);
  const [closedApplicants, setClosedApplicants] = useState<ClosedApplicantRecord[]>([]);
  const [rawCriticalPositions, setRawCriticalPositions] = useState<CriticalPositionRecord[]>([]);
  const [criticalStartDate, setCriticalStartDate] = useState<string>(DEFAULT_CRITICAL_START_DATE);
  const [masterData, setMasterData] = useState<MasterDataItem[]>([]);
  const [masterHrEmployees, setMasterHrEmployees] = useState<MasterHREmployeeRecord[]>([]);
  const [masterHrTempIds, setMasterHrTempIds] = useState<MasterHRTempIdRecord[]>([]);
  const [departmentDirectory, setDepartmentDirectory] = useState<DepartmentDirectoryRecord[]>([]);
  const [sampleTables, setSampleTables] = useState<SampleTableRecord[]>([]);
  const [sampleRows, setSampleRows] = useState<SampleTableRowRecord[]>([]);
  const [sampleDocumentTemplates, setSampleDocumentTemplates] = useState<SampleDocumentTemplateRecord[]>([]);
  const [employeeRequests, setEmployeeRequests] = useState<EmployeeRequestRecord[]>([]);
  const [rawRequestFormTemplates, setRawRequestFormTemplates] = useState<
    RequestFormTemplateRecord[]
  >([]);
  const [manpowerRequests, setManpowerRequests] = useState<ManpowerRequestRecord[]>([]);
  const [activityLogs, setActivityLogs] = useState<ActivityLogEntry[]>([]);
  const [importJobs, setImportJobs] = useState<ImportJobRecord[]>([]);
  const [usersList, setUsersList] = useState<UserProfile[]>([]);
  const [settings, setSettings] = useState<SystemSettings>(DEFAULT_SYSTEM_SETTINGS);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [enabledGroups, setEnabledGroups] = useState<Record<LazyDataGroup, boolean>>({
    master_hr: false,
    sample: false,
    cv_lineup: false,
    department_directory: false,
    recruitment_plan: false,
    request_forms: false,
    manpower_request: false,
    activity_logs_full: false,
    users: false,
  });
  const [isPublicApplyPortal, setIsPublicApplyPortal] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return params.get('portal') === 'apply' || params.get('apply') === '1';
  });

  const exitPublicApplyPortal = useCallback(() => {
    setIsPublicApplyPortal(false);
  }, []);

  const fetchCriticalPositionsFast = useCallback(async (): Promise<CriticalPositionRecord[]> => {
    try {
      const snap = await getDocs(
        query(collection(db, 'critical_positions'), orderBy('srNo', 'asc'), limit(300))
      );
      return snap.docs.map((d) =>
        mapCriticalPositionDoc(d.id, d.data() as Record<string, unknown>)
      );
    } catch {
      const fallbackSnap = await getDocs(query(collection(db, 'critical_positions'), limit(300)));
      return fallbackSnap.docs
        .map((d) => mapCriticalPositionDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (a.srNo || 0) - (b.srNo || 0));
    }
  }, []);

  const refreshCriticalPositions = useCallback(async () => {
    setCriticalPositionsLoading(true);
    try {
      const items = await fetchCriticalPositionsFast();
      setRawCriticalPositions(items);
    } catch {
      // Keep existing positions if refresh fails transiently
    } finally {
      setCriticalPositionsLoading(false);
    }
  }, [fetchCriticalPositionsFast]);

  const notify = useCallback((type: ToastMessage['type'], message: string) => {
    const safeMessage = type === 'error' ? formatFriendlyFirestoreError(message) : message;
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message: safeMessage }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  const dismissToast = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  // Validate Firestore connectivity once on boot
  useEffect(() => {
    testConnection().then((res) => {
      if (!res.ok && res.message) {
        setConnectionError(res.message);
      }
    });
  }, []);

  // Firebase Auth listener + profile hydration
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setFirebaseUser(fbUser);
      if (!fbUser) {
        if (LOGIN_REQUIRED) {
          setProfile(null);
          setCvTracker([]);
          setCvLineupHistory([]);
          setRecruitmentPlan([]);
          setCandidates([]);
          setNewlyJoined([]);
          setClosedApplicants([]);
          setRawCriticalPositions([]);
          setMasterData([]);
          setMasterHrEmployees([]);
          setMasterHrTempIds([]);
          setDepartmentDirectory([]);
          setSampleTables([]);
          setSampleRows([]);
          setEmployeeRequests([]);
          setRawRequestFormTemplates([]);
          setActivityLogs([]);
          setImportJobs([]);
          setUsersList([]);
        } else {
          setProfile(DEFAULT_OPEN_PROFILE);
        }
        setAuthReady(true);
        return;
      }

      try {
        const userProf = await ensureUserProfile({
          uid: fbUser.uid,
          email: fbUser.email,
          displayName: fbUser.displayName,
          emailVerified: fbUser.emailVerified,
        });
        setProfile(userProf);
      } catch (err) {
        notify('error', formatFriendlyFirestoreError(err));
        if (!LOGIN_REQUIRED) {
          setProfile({
            ...DEFAULT_OPEN_PROFILE,
            id: fbUser.uid,
            uid: fbUser.uid,
            email: fbUser.email || DEFAULT_OPEN_PROFILE.email,
            displayName: fbUser.displayName || DEFAULT_OPEN_PROFILE.displayName,
          });
        }
      } finally {
        setAuthReady(true);
      }
    });
    return unsub;
  }, [notify]);

  // Listen to own user profile changes in real time when signed in
  const uid = firebaseUser?.uid;
  useEffect(() => {
    if (!authReady || !uid) return;
    const unsub = onSnapshot(
      doc(db, 'users', uid),
      (snap) => {
        if (snap.exists()) {
          setProfile(mapUserDoc(snap.id, snap.data() as Record<string, unknown>));
        }
      },
      (err) => {
        console.error('User profile listener error:', err);
      }
    );
    return unsub;
  }, [authReady, uid]);

  const effectiveProfile = profile ?? (LOGIN_REQUIRED ? null : DEFAULT_OPEN_PROFILE);
  const permissions = useMemo(
    () => getRolePermissions(effectiveProfile?.role),
    [effectiveProfile?.role]
  );
  const isAuthorizedActive = Boolean(
    authReady &&
      (!LOGIN_REQUIRED || (uid && effectiveProfile && effectiveProfile.status === 'Active'))
  );
  const isDeptOnlyUser = isDepartmentOnlyUserProfile(effectiveProfile);

  const activateModuleData = useCallback(
    (mod: ModuleKey) => {
      const needed: LazyDataGroup[] = [];
      if (mod === 'master_hr_record' || mod === 'recruitment_plan' || mod === 'request_forms') {
        needed.push('master_hr');
      }
      if (mod === 'sample') {
        needed.push('sample');
      }
      if (mod === 'cv_tracker' || mod === 'candidate_interview' || mod === 'reports') {
        needed.push('cv_lineup');
      }
      if (
        mod === 'recruitment_plan' ||
        mod === 'master_hr_record' ||
        mod === 'critical_position' ||
        mod === 'reports'
      ) {
        needed.push('recruitment_plan');
      }
      if (mod === 'request_forms') {
        needed.push('request_forms');
      }
      if (mod === 'manpower_request') {
        needed.push('manpower_request');
      }
      if (
        mod === 'department_directory' ||
        mod === 'candidate_interview' ||
        mod === 'request_forms' ||
        mod === 'manpower_request' ||
        mod === 'users' ||
        mod === 'settings'
      ) {
        needed.push('department_directory');
      }
      if (mod === 'activity_logs') {
        needed.push('activity_logs_full');
      }
      if (mod === 'users') {
        needed.push('users');
      }
      if (mod === 'dashboard' && isDeptOnlyUser) {
        needed.push(
          'master_hr',
          'sample',
          'cv_lineup',
          'department_directory',
          'recruitment_plan',
          'request_forms',
          'manpower_request'
        );
      }
      if (needed.length === 0) return;
      setEnabledGroups((prev) => {
        let changed = false;
        const next = { ...prev };
        for (const g of needed) {
          if (!next[g]) {
            next[g] = true;
            changed = true;
          }
        }
        return changed ? next : prev;
      });
    },
    [isDeptOnlyUser]
  );

  // Attach bounded real-time Firestore listeners when authorized or in open-access mode
  useEffect(() => {
    if (!isAuthorizedActive) {
      setDataLoading(false);
      setCriticalPositionsLoading(false);
      return;
    }

    if (isPublicApplyPortal) {
      setDataLoading(false);
      setCriticalPositionsLoading(true);
      let cancelled = false;

      // 1. Fetch open critical positions FIRST and independently so the portal renders immediately
      void fetchCriticalPositionsFast()
        .then((positions) => {
          if (cancelled) return;
          setRawCriticalPositions(positions);
        })
        .catch(() => {
          // Handled cleanly; loading state clears below
        })
        .finally(() => {
          if (!cancelled) setCriticalPositionsLoading(false);
        });

      // 2. Fetch lightweight master dropdown options in the background without blocking positions
      void getDocs(query(collection(db, 'master_data'), limit(300)))
        .then((masterSnap) => {
          if (cancelled) return;
          const items = masterSnap.docs
            .map((d) => mapMasterDataDoc(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => a.sortOrder - b.sortOrder || a.value.localeCompare(b.value));
          setMasterData(items);
        })
        .catch(() => {
          // Fallback standard catalog is already available
        });

      return () => {
        cancelled = true;
      };
    }

    setDataLoading(true);
    setCriticalPositionsLoading(true);
    const unsubs: Array<() => void> = [];

    let quotaToastShown = false;
    const onErr = (path: string) => (err: unknown) => {
      if (path === 'candidates') {
        setDataLoading(false);
      }
      if (path === 'critical_positions') {
        setCriticalPositionsLoading(false);
      }
      const friendly = formatFriendlyFirestoreError(err);
      const isQuotaErr = friendly.toLowerCase().includes('quota exceeded');
      if (!isQuotaErr || !quotaToastShown) {
        if (isQuotaErr) quotaToastShown = true;
        notify('error', friendly);
      }
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch {
        // Logged by handleFirestoreError
      }
    };

    // Prioritize lightweight critical_positions listener first
    unsubs.push(
      onSnapshot(
        query(collection(db, 'critical_positions'), orderBy('srNo', 'asc'), limit(500)),
        (snap) => {
          setRawCriticalPositions(
            snap.docs.map((d) => mapCriticalPositionDoc(d.id, d.data() as Record<string, unknown>))
          );
          setCriticalPositionsLoading(false);
        },
        onErr('critical_positions')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'cv_tracker'), orderBy('srNo', 'desc'), limit(3000)),
        (snap) => {
          setCvTracker(snap.docs.map((d) => mapCVTrackerDoc(d.id, d.data() as Record<string, unknown>)));
        },
        onErr('cv_tracker')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'candidates'), orderBy('srNo', 'asc'), limit(1500)),
        (snap) => {
          setCandidates(snap.docs.map((d) => mapCandidateDoc(d.id, d.data() as Record<string, unknown>)));
          setDataLoading(false);
        },
        onErr('candidates')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'newly_joined'), orderBy('srNo', 'desc'), limit(1500)),
        (snap) => {
          setNewlyJoined(snap.docs.map((d) => mapNewlyJoinedDoc(d.id, d.data() as Record<string, unknown>)));
        },
        onErr('newly_joined')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'closed_applicants'), orderBy('updatedAt', 'desc'), limit(1500)),
        (snap) => {
          setClosedApplicants(snap.docs.map((d) => mapClosedDoc(d.id, d.data() as Record<string, unknown>)));
        },
        onErr('closed_applicants')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'master_data'), limit(500)),
        (snap) => {
          const items = snap.docs
            .map((d) => mapMasterDataDoc(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => a.sortOrder - b.sortOrder || a.value.localeCompare(b.value));
          setMasterData(items);
        },
        onErr('master_data')
      )
    );

    unsubs.push(
      onSnapshot(
        doc(db, 'system_settings', 'global'),
        (snap) => {
          if (snap.exists()) {
            const d = snap.data() as Partial<SystemSettings>;
            setSettings({
              organizationName: d.organizationName || DEFAULT_SYSTEM_SETTINGS.organizationName,
              overdueDaysThreshold:
                typeof d.overdueDaysThreshold === 'number'
                  ? d.overdueDaysThreshold
                  : DEFAULT_SYSTEM_SETTINGS.overdueDaysThreshold,
              duplicateMatchRule: d.duplicateMatchRule || DEFAULT_SYSTEM_SETTINGS.duplicateMatchRule,
              balanceFormula: d.balanceFormula || DEFAULT_SYSTEM_SETTINGS.balanceFormula,
              allowNegativeBalanceDefault: Boolean(d.allowNegativeBalanceDefault),
              navAccessJson: typeof d.navAccessJson === 'string' ? d.navAccessJson : '',
            });
          } else {
            setSettings(DEFAULT_SYSTEM_SETTINGS);
          }
        },
        onErr('system_settings/global')
      )
    );

    return () => {
      unsubs.forEach((fn) => fn());
    };
  }, [isAuthorizedActive, isPublicApplyPortal, fetchCriticalPositionsFast, notify]);

  // Lazy group: Master HR Employees & Temp IDs (largest collections — only read when opened)
  useEffect(() => {
    if (!isAuthorizedActive || !enabledGroups.master_hr) return;
    const onErr = (path: string) => (err: unknown) => {
      notify('error', formatFriendlyFirestoreError(err));
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch {
        // Logged by handleFirestoreError
      }
    };
    const u1 = onSnapshot(
      query(collection(db, 'master_hr_employees'), orderBy('rowOrder', 'desc'), limit(3500)),
      (snap) => {
        setMasterHrEmployees(
          snap.docs.map((d) => mapMasterHREmployeeDoc(d.id, d.data() as Record<string, unknown>))
        );
      },
      onErr('master_hr_employees')
    );
    const u2 = onSnapshot(
      query(collection(db, 'master_hr_temp_ids'), orderBy('rowOrder', 'desc'), limit(1500)),
      (snap) => {
        setMasterHrTempIds(
          snap.docs.map((d) => mapMasterHRTempIdDoc(d.id, d.data() as Record<string, unknown>))
        );
      },
      onErr('master_hr_temp_ids')
    );
    return () => {
      u1();
      u2();
    };
  }, [isAuthorizedActive, enabledGroups.master_hr, notify]);

  // Lazy group: Sample Tables, Rows & Document Templates
  useEffect(() => {
    if (!isAuthorizedActive || !enabledGroups.sample) return;
    const onErr = (path: string) => (err: unknown) => {
      notify('error', formatFriendlyFirestoreError(err));
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch {
        // Logged
      }
    };
    const u1 = onSnapshot(
      query(collection(db, 'sample_tables'), orderBy('createdAt', 'asc'), limit(100)),
      (snap) => {
        setSampleTables(
          snap.docs.map((d) => mapSampleTableDoc(d.id, d.data() as Record<string, unknown>))
        );
      },
      onErr('sample_tables')
    );
    const u2 = onSnapshot(
      query(collection(db, 'sample_rows'), orderBy('rowOrder', 'asc'), limit(2000)),
      (snap) => {
        setSampleRows(
          snap.docs.map((d) => mapSampleRowDoc(d.id, d.data() as Record<string, unknown>))
        );
      },
      onErr('sample_rows')
    );
    const u3 = onSnapshot(
      query(collection(db, 'sample_document_templates'), orderBy('createdAt', 'desc'), limit(200)),
      (snap) => {
        setSampleDocumentTemplates(
          snap.docs.map((d) => mapSampleDocumentTemplateDoc(d.id, d.data() as Record<string, unknown>))
        );
      },
      onErr('sample_document_templates')
    );
    return () => {
      u1();
      u2();
      u3();
    };
  }, [isAuthorizedActive, enabledGroups.sample, notify]);

  // Lazy group: CV Lineup History
  useEffect(() => {
    if (!isAuthorizedActive || !enabledGroups.cv_lineup) return;
    const u = onSnapshot(
      query(collection(db, 'cv_lineup_history'), orderBy('createdAt', 'desc'), limit(2000)),
      (snap) => {
        setCvLineupHistory(
          snap.docs.map((d) => mapCVLineupHistoryDoc(d.id, d.data() as Record<string, unknown>))
        );
      },
      (err) => {
        notify('error', formatFriendlyFirestoreError(err));
      }
    );
    return u;
  }, [isAuthorizedActive, enabledGroups.cv_lineup, notify]);

  // Lazy group: Department Directory
  useEffect(() => {
    if (!isAuthorizedActive || !enabledGroups.department_directory) return;
    const u = onSnapshot(
      query(collection(db, 'department_directory'), orderBy('rowOrder', 'asc'), limit(1000)),
      (snap) => {
        setDepartmentDirectory(
          snap.docs.map((d) =>
            mapDepartmentDirectoryDoc(d.id, d.data() as Record<string, unknown>)
          )
        );
      },
      (err) => {
        notify('error', formatFriendlyFirestoreError(err));
      }
    );
    return u;
  }, [isAuthorizedActive, enabledGroups.department_directory, notify]);

  // Lazy group: Recruitment Plan (falls back to bundled seed until tab opens)
  useEffect(() => {
    if (!isAuthorizedActive || !enabledGroups.recruitment_plan) return;
    const u = onSnapshot(
      query(collection(db, 'recruitment_plan'), orderBy('rowOrder', 'asc'), limit(1000)),
      (snap) => {
        setRecruitmentPlan(
          snap.docs.map((d) => mapRecruitmentPlanDoc(d.id, d.data() as Record<string, unknown>))
        );
      },
      (err) => {
        notify('error', formatFriendlyFirestoreError(err));
      }
    );
    return u;
  }, [isAuthorizedActive, enabledGroups.recruitment_plan, notify]);

  // Lazy group: Employee Requests & Request Form Templates
  useEffect(() => {
    if (!isAuthorizedActive || !enabledGroups.request_forms) return;
    let quotaShown = false;
    const onErr = (err: unknown) => {
      const friendly = formatFriendlyFirestoreError(err);
      const isQuota = friendly.toLowerCase().includes('quota exceeded');
      if (!isQuota || !quotaShown) {
        if (isQuota) quotaShown = true;
        notify('error', friendly);
      }
    };
    const u1 = onSnapshot(
      query(collection(db, 'employee_requests'), orderBy('createdAt', 'desc'), limit(300)),
      (snap) => {
        setEmployeeRequests(
          snap.docs.map((d) => mapEmployeeRequestDoc(d.id, d.data() as Record<string, unknown>))
        );
      },
      onErr
    );
    const u2 = onSnapshot(
      query(collection(db, 'request_form_templates'), orderBy('createdAt', 'desc'), limit(150)),
      (snap) => {
        setRawRequestFormTemplates(
          snap.docs.map((d) =>
            mapRequestFormTemplateDoc(d.id, d.data() as Record<string, unknown>)
          )
        );
      },
      onErr
    );
    return () => {
      u1();
      u2();
    };
  }, [isAuthorizedActive, enabledGroups.request_forms, notify]);

  // Lazy group: Manpower Requests
  useEffect(() => {
    if (!isAuthorizedActive || !enabledGroups.manpower_request) return;
    const u = onSnapshot(
      query(collection(db, 'manpower_requests'), orderBy('createdAt', 'desc'), limit(500)),
      (snap) => {
        setManpowerRequests(
          snap.docs.map((d) => mapManpowerRequestDoc(d.id, d.data() as Record<string, unknown>))
        );
      },
      (err) => {
        notify('error', formatFriendlyFirestoreError(err));
      }
    );
    return u;
  }, [isAuthorizedActive, enabledGroups.manpower_request, notify]);

  // Activity Logs: limit(15) on boot for Dashboard recent list; limit(150) + import_jobs only when Activity Logs opens
  useEffect(() => {
    if (!isAuthorizedActive || isPublicApplyPortal) return;
    const logLimit = enabledGroups.activity_logs_full ? 150 : 15;
    const uLogs = onSnapshot(
      query(collection(db, 'activity_logs'), orderBy('createdAt', 'desc'), limit(logLimit)),
      (snap) => {
        setActivityLogs(snap.docs.map((d) => mapActivityLogDoc(d.id, d.data() as Record<string, unknown>)));
      },
      (err) => {
        notify('error', formatFriendlyFirestoreError(err));
      }
    );
    let uJobs: (() => void) | null = null;
    if (enabledGroups.activity_logs_full) {
      uJobs = onSnapshot(
        query(collection(db, 'import_jobs'), orderBy('createdAt', 'desc'), limit(40)),
        (snap) => {
          setImportJobs(snap.docs.map((d) => mapImportJobDoc(d.id, d.data() as Record<string, unknown>)));
        },
        (err) => {
          notify('error', formatFriendlyFirestoreError(err));
        }
      );
    }
    return () => {
      uLogs();
      if (uJobs) uJobs();
    };
  }, [isAuthorizedActive, isPublicApplyPortal, enabledGroups.activity_logs_full, notify]);

  // One-time idempotent replacement of CV Tracker dataset with updated records
  useEffect(() => {
    if (!isAuthorizedActive || isPublicApplyPortal || !effectiveProfile || !permissions.canDeleteRecords) {
      return;
    }

    const sentinelKey = `cv_tracker_sync_done_${CV_TRACKER_SYNC_JOB_ID}`;
    try {
      if (typeof localStorage !== 'undefined' && localStorage.getItem(sentinelKey) === '1') {
        return;
      }
    } catch {
      // Ignore storage errors
    }

    let cancelled = false;
    const runSync = async () => {
      if (!cvTrackerSyncPromise) {
        cvTrackerSyncPromise = (async () => {
          const alreadyDone = await hasCompletedCVTrackerSync(CV_TRACKER_SYNC_JOB_ID);
          if (alreadyDone) {
            try {
              localStorage.setItem(sentinelKey, '1');
            } catch {
              // Ignore storage errors
            }
            return;
          }
          if (!cancelled) setCvTrackerSyncing(true);
          const { CV_TRACKER_SEED_ROWS } = await import('../data/cvTrackerSeed');
          const res = await replaceCVTrackerDataset(effectiveProfile, CV_TRACKER_SEED_ROWS, {
            syncJobId: CV_TRACKER_SYNC_JOB_ID,
          });
          try {
            localStorage.setItem(sentinelKey, '1');
          } catch {
            // Ignore storage errors
          }
          if (!res.alreadySynced && !cancelled) {
            notify(
              'success',
              `CV Tracker updated: removed ${res.deletedCount} old records and loaded ${res.insertedCount} updated candidates.`
            );
          }
        })();
      }

      try {
        await cvTrackerSyncPromise;
      } catch (err) {
        cvTrackerSyncPromise = null;
        if (!cancelled) {
          notify('error', formatFriendlyFirestoreError(err));
        }
      } finally {
        if (!cancelled) {
          setCvTrackerSyncing(false);
        }
      }
    };

    void runSync();
    return () => {
      cancelled = true;
    };
  }, [isAuthorizedActive, isPublicApplyPortal, effectiveProfile, permissions.canDeleteRecords, notify]);

  // Users directory subscription strictly for Admins / Super Admins when Users module opens
  useEffect(() => {
    if (!isAuthorizedActive || !permissions.canManageUsers || !enabledGroups.users) {
      if (!permissions.canManageUsers) setUsersList([]);
      return;
    }
    const unsub = onSnapshot(
      query(collection(db, 'users'), limit(200)),
      (snap) => {
        setUsersList(
          snap.docs
            .map((d) => mapUserDoc(d.id, d.data() as Record<string, unknown>))
            .sort((a, b) => a.email.localeCompare(b.email))
        );
      },
      (err) => {
        notify('error', formatFriendlyFirestoreError(err));
      }
    );
    return unsub;
  }, [isAuthorizedActive, permissions.canManageUsers, enabledGroups.users, notify]);

  const assignedSaltByNameMap = useMemo(
    () =>
      buildAssignedSaltByNameMap(
        recruitmentPlan.length > 0 ? recruitmentPlan : RECRUITMENT_PLAN_SEED_ROWS
      ),
    [recruitmentPlan]
  );

  const resolveAssignedSalt = useCallback(
    (name: string): string => resolveAssignedSaltForName(name, assignedSaltByNameMap),
    [assignedSaltByNameMap]
  );

  const resolvedCvTracker = useMemo(
    () =>
      cvTracker.map((r) => {
        const matched = resolveAssignedSaltForName(r.candidateName, assignedSaltByNameMap);
        return matched && matched !== r.saltNumber ? { ...r, saltNumber: matched } : r;
      }),
    [cvTracker, assignedSaltByNameMap]
  );

  const resolvedCandidates = useMemo(
    () =>
      candidates.map((c) => {
        const matched = resolveAssignedSaltForName(c.name, assignedSaltByNameMap);
        return matched && matched !== c.salt ? { ...c, salt: matched } : c;
      }),
    [candidates, assignedSaltByNameMap]
  );

  const resolvedNewlyJoined = useMemo(
    () =>
      newlyJoined.map((n) => {
        const matched = resolveAssignedSaltForName(n.name, assignedSaltByNameMap);
        return matched && matched !== n.salt ? { ...n, salt: matched } : n;
      }),
    [newlyJoined, assignedSaltByNameMap]
  );

  const resolvedClosedApplicants = useMemo(
    () =>
      closedApplicants.map((cl) => {
        const matched = resolveAssignedSaltForName(cl.name, assignedSaltByNameMap);
        return matched && matched !== cl.salt ? { ...cl, salt: matched } : cl;
      }),
    [closedApplicants, assignedSaltByNameMap]
  );

  const resolvedMasterHrEmployees = useMemo(
    () =>
      masterHrEmployees
        .filter((emp) =>
          [
            emp.name,
            emp.department,
            emp.position,
            emp.badgeNo,
            emp.email,
            emp.companyEmail,
            emp.iqamaNumber,
          ].some((v) => String(v || '').trim().length > 0)
        )
        .map((emp) => {
          const matched = resolveAssignedSaltForName(emp.name, assignedSaltByNameMap);
          return matched && matched !== emp.saltNumber ? { ...emp, saltNumber: matched } : emp;
        }),
    [masterHrEmployees, assignedSaltByNameMap]
  );

  const requestFormTemplates = useMemo(() => {
    const byId = new Map<string, RequestFormTemplateRecord>();
    DEFAULT_REQUEST_FORM_TEMPLATES.forEach((tpl) => {
      byId.set(tpl.id, tpl);
    });
    rawRequestFormTemplates.forEach((tpl) => {
      byId.set(tpl.id, tpl);
    });
    return Array.from(byId.values());
  }, [rawRequestFormTemplates]);

  const activeUnderprocess = useMemo(
    () => resolvedCandidates.filter((c) => c.recordStatus === 'Underprocess'),
    [resolvedCandidates]
  );

  const criticalPositions = useMemo(
    () =>
      isPublicApplyPortal
        ? rawCriticalPositions
        : applyLiveMetricsToPositions(rawCriticalPositions, {
            cvTracker: resolvedCvTracker,
            activeUnderprocess,
            newlyJoined: resolvedNewlyJoined,
            closedApplicants: resolvedClosedApplicants,
            startDate: criticalStartDate,
          }),
    [
      isPublicApplyPortal,
      rawCriticalPositions,
      resolvedCvTracker,
      activeUnderprocess,
      resolvedNewlyJoined,
      resolvedClosedApplicants,
      criticalStartDate,
    ]
  );

  const officialDepartments = useMemo(() => {
    const source =
      departmentDirectory.length > 0 ? departmentDirectory : DEPARTMENT_DIRECTORY_SEED;
    const list: string[] = [];
    const seen = new Set<string>();
    for (const row of source) {
      const name = (row.department || '').trim();
      if (!name) continue;
      const key = name.toLowerCase();
      if (!seen.has(key)) {
        seen.add(key);
        list.push(name);
      }
    }
    return list;
  }, [departmentDirectory]);

  const getDropdownOptions = useCallback(
    (category: MasterDataCategory, preserveValue?: string): string[] => {
      if (category === 'departments') {
        const trimmed = (preserveValue || '').trim();
        if (
          trimmed &&
          !officialDepartments.some((d) => d.toLowerCase() === trimmed.toLowerCase())
        ) {
          return [trimmed, ...officialDepartments];
        }
        return officialDepartments;
      }

      const activeVals = masterData
        .filter((m) => m.category === category && m.active)
        .map((m) => m.value);

      if (preserveValue && preserveValue.trim() && !activeVals.includes(preserveValue.trim())) {
        return [preserveValue.trim(), ...activeVals];
      }
      return activeVals;
    },
    [masterData, officialDepartments]
  );

  const signInWithGoogle = useCallback(async () => {
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Google sign-in failed.';
      if (!message.includes('popup-closed-by-user')) {
        notify('error', message);
      }
    }
  }, [notify]);

  const signOutUser = useCallback(async () => {
    await signOut(auth);
  }, []);

  const switchDepartmentRole = useCallback((department: string, role: UserRole, displayName: string) => {
    setProfile((prev) => ({
      ...(prev || DEFAULT_OPEN_PROFILE),
      department,
      role,
      displayName,
    }));
    notify('success', `Switched view to ${department} (${role})`);
  }, [notify]);

  const value: AppDataContextValue = {
    loginRequired: LOGIN_REQUIRED,
    authReady,
    firebaseUser,
    profile: effectiveProfile,
    permissions,
    dataLoading,
    criticalPositionsLoading,
    cvTrackerSyncing,
    connectionError,
    cvTracker: resolvedCvTracker,
    cvLineupHistory,
    recruitmentPlan,
    candidates: resolvedCandidates,
    activeUnderprocess,
    newlyJoined: resolvedNewlyJoined,
    closedApplicants: resolvedClosedApplicants,
    criticalPositions,
    rawCriticalPositions,
    criticalStartDate,
    setCriticalStartDate,
    masterData,
    masterHrEmployees: resolvedMasterHrEmployees,
    masterHrTempIds,
    departmentDirectory,
    sampleTables,
    sampleRows,
    sampleDocumentTemplates,
    employeeRequests,
    requestFormTemplates,
    manpowerRequests,
    activityLogs,
    importJobs,
    usersList,
    settings,
    toasts,
    notify,
    dismissToast,
    signInWithGoogle,
    signOutUser,
    switchDepartmentRole,
    getDropdownOptions,
    resolveAssignedSalt,
    activateModuleData,
    exitPublicApplyPortal,
    refreshCriticalPositions,
  };

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}

export function useAppData(): AppDataContextValue {
  const ctx = useContext(AppDataContext);
  if (!ctx) throw new Error('useAppData must be used inside AppDataProvider');
  return ctx;
}
