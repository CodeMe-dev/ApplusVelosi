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
}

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

  const notify = useCallback((type: ToastMessage['type'], message: string) => {
    const id = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    setToasts((prev) => [...prev.slice(-3), { id, type, message }]);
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
          setProfile(DEFAULT_OPEN_PROFILE);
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

  // Attach bounded real-time Firestore listeners when authorized or in open-access mode
  useEffect(() => {
    if (!isAuthorizedActive) {
      setDataLoading(false);
      return;
    }

    setDataLoading(true);
    const unsubs: Array<() => void> = [];

    const onErr = (path: string) => (err: unknown) => {
      notify('error', formatFriendlyFirestoreError(err));
      try {
        handleFirestoreError(err, OperationType.LIST, path);
      } catch {
        // Logged by handleFirestoreError
      }
    };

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
        query(collection(db, 'cv_lineup_history'), orderBy('createdAt', 'desc'), limit(2000)),
        (snap) => {
          setCvLineupHistory(
            snap.docs.map((d) => mapCVLineupHistoryDoc(d.id, d.data() as Record<string, unknown>))
          );
        },
        onErr('cv_lineup_history')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'recruitment_plan'), orderBy('rowOrder', 'asc'), limit(1000)),
        (snap) => {
          setRecruitmentPlan(
            snap.docs.map((d) => mapRecruitmentPlanDoc(d.id, d.data() as Record<string, unknown>))
          );
        },
        onErr('recruitment_plan')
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
        query(collection(db, 'critical_positions'), orderBy('srNo', 'asc'), limit(500)),
        (snap) => {
          setRawCriticalPositions(
            snap.docs.map((d) => mapCriticalPositionDoc(d.id, d.data() as Record<string, unknown>))
          );
        },
        onErr('critical_positions')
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
        query(collection(db, 'master_hr_employees'), orderBy('rowOrder', 'desc'), limit(3500)),
        (snap) => {
          setMasterHrEmployees(
            snap.docs.map((d) => mapMasterHREmployeeDoc(d.id, d.data() as Record<string, unknown>))
          );
        },
        onErr('master_hr_employees')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'master_hr_temp_ids'), orderBy('rowOrder', 'desc'), limit(1500)),
        (snap) => {
          setMasterHrTempIds(
            snap.docs.map((d) => mapMasterHRTempIdDoc(d.id, d.data() as Record<string, unknown>))
          );
        },
        onErr('master_hr_temp_ids')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'department_directory'), orderBy('rowOrder', 'asc'), limit(1000)),
        (snap) => {
          setDepartmentDirectory(
            snap.docs.map((d) =>
              mapDepartmentDirectoryDoc(d.id, d.data() as Record<string, unknown>)
            )
          );
        },
        onErr('department_directory')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'sample_tables'), orderBy('createdAt', 'asc'), limit(100)),
        (snap) => {
          setSampleTables(
            snap.docs.map((d) => mapSampleTableDoc(d.id, d.data() as Record<string, unknown>))
          );
        },
        onErr('sample_tables')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'sample_rows'), orderBy('rowOrder', 'asc'), limit(2000)),
        (snap) => {
          setSampleRows(
            snap.docs.map((d) => mapSampleRowDoc(d.id, d.data() as Record<string, unknown>))
          );
        },
        onErr('sample_rows')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'sample_document_templates'), orderBy('createdAt', 'desc'), limit(200)),
        (snap) => {
          setSampleDocumentTemplates(
            snap.docs.map((d) => mapSampleDocumentTemplateDoc(d.id, d.data() as Record<string, unknown>))
          );
        },
        onErr('sample_document_templates')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'employee_requests'), orderBy('createdAt', 'desc'), limit(300)),
        (snap) => {
          setEmployeeRequests(
            snap.docs.map((d) => mapEmployeeRequestDoc(d.id, d.data() as Record<string, unknown>))
          );
        },
        onErr('employee_requests')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'request_form_templates'), orderBy('createdAt', 'desc'), limit(150)),
        (snap) => {
          setRawRequestFormTemplates(
            snap.docs.map((d) =>
              mapRequestFormTemplateDoc(d.id, d.data() as Record<string, unknown>)
            )
          );
        },
        onErr('request_form_templates')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'activity_logs'), orderBy('createdAt', 'desc'), limit(150)),
        (snap) => {
          setActivityLogs(snap.docs.map((d) => mapActivityLogDoc(d.id, d.data() as Record<string, unknown>)));
        },
        onErr('activity_logs')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'import_jobs'), orderBy('createdAt', 'desc'), limit(40)),
        (snap) => {
          setImportJobs(snap.docs.map((d) => mapImportJobDoc(d.id, d.data() as Record<string, unknown>)));
        },
        onErr('import_jobs')
      )
    );

    unsubs.push(
      onSnapshot(
        query(collection(db, 'manpower_requests'), orderBy('createdAt', 'desc'), limit(500)),
        (snap) => {
          setManpowerRequests(
            snap.docs.map((d) => mapManpowerRequestDoc(d.id, d.data() as Record<string, unknown>))
          );
        },
        onErr('manpower_requests')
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
  }, [isAuthorizedActive, notify]);

  // One-time idempotent replacement of CV Tracker dataset with updated records
  useEffect(() => {
    if (!isAuthorizedActive || !effectiveProfile || !permissions.canDeleteRecords) {
      return;
    }

    let cancelled = false;
    const runSync = async () => {
      if (!cvTrackerSyncPromise) {
        cvTrackerSyncPromise = (async () => {
          const alreadyDone = await hasCompletedCVTrackerSync(CV_TRACKER_SYNC_JOB_ID);
          if (alreadyDone) return;
          if (!cancelled) setCvTrackerSyncing(true);
          const { CV_TRACKER_SEED_ROWS } = await import('../data/cvTrackerSeed');
          const res = await replaceCVTrackerDataset(effectiveProfile, CV_TRACKER_SEED_ROWS, {
            syncJobId: CV_TRACKER_SYNC_JOB_ID,
          });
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
  }, [isAuthorizedActive, effectiveProfile, permissions.canDeleteRecords, notify]);

  // Users directory subscription strictly for Admins / Super Admins
  useEffect(() => {
    if (!isAuthorizedActive || !permissions.canManageUsers) {
      setUsersList([]);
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
  }, [isAuthorizedActive, permissions.canManageUsers, notify]);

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
      applyLiveMetricsToPositions(rawCriticalPositions, {
        cvTracker: resolvedCvTracker,
        activeUnderprocess,
        newlyJoined: resolvedNewlyJoined,
        closedApplicants: resolvedClosedApplicants,
        startDate: criticalStartDate,
      }),
    [
      rawCriticalPositions,
      resolvedCvTracker,
      activeUnderprocess,
      resolvedNewlyJoined,
      resolvedClosedApplicants,
      criticalStartDate,
    ]
  );

  const getDropdownOptions = useCallback(
    (category: MasterDataCategory, preserveValue?: string): string[] => {
      const activeVals = masterData
        .filter((m) => m.category === category && m.active)
        .map((m) => m.value);

      if (preserveValue && preserveValue.trim() && !activeVals.includes(preserveValue.trim())) {
        return [preserveValue.trim(), ...activeVals];
      }
      return activeVals;
    },
    [masterData]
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
  };

  return <AppDataContext.Provider value={value}>{children}</AppDataContext.Provider>;
}

export function useAppData(): AppDataContextValue {
  const ctx = useContext(AppDataContext);
  if (!ctx) throw new Error('useAppData must be used inside AppDataProvider');
  return ctx;
}
