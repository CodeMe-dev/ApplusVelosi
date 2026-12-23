import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  auth,
  BOOTSTRAP_SUPER_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  computeBaselineEta,
  computeDaysPassed,
  CV_LINEUP_OUTCOMES,
  DEFAULT_SYSTEM_SETTINGS,
  DEPARTMENT_MEMBER_ROLES,
  deriveMasterHRAgentFromVisa,
  deriveMobilizationStage,
  EMPTY_CANDIDATE_FIELDS,
  EMPTY_CV_TRACKER_FIELDS,
  EMPTY_DEPARTMENT_DIRECTORY_FIELDS,
  EMPTY_MASTER_HR_EMPLOYEE_FIELDS,
  EMPTY_MASTER_HR_TEMP_ID_FIELDS,
  EMPTY_RECRUITMENT_PLAN_FIELDS,
  getMissingTransferMandatoryFields,
  isCandidateInInterviewQueue,
  isLocalTransferCandidate,
  resolveCandidateInterviewMode,
  resolveCandidateInterviewQueueStatus,
  resolveCandidateInterviewType,
  type ActivityLogEntry,
  type CandidateBaseFields,
  type CandidateHistoryEntry,
  type CandidateRecord,
  type ClosedApplicantRecord,
  type CriticalPositionRecord,
  type CVLineupHistoryEntry,
  type CVLineupOutcome,
  type CVTrackerBaseFields,
  type CVTrackerRecord,
  type DepartmentDirectoryBaseFields,
  type DepartmentDirectoryRecord,
  type DepartmentMemberRole,
  type ImportJobRecord,
  type InterviewDeliveryMode,
  type InterviewQueueStatus,
  type InterviewStageType,
  type ManpowerRequestApprovalStatus,
  type ManpowerRequestBaseFields,
  type ManpowerRequestRecord,
  type ManpowerRequestRecruitmentStatus,
  type MasterDataCategory,
  type MasterDataItem,
  type MasterHREmployeeBaseFields,
  type MasterHREmployeeRecord,
  type MasterHRTempIdBaseFields,
  type MasterHRTempIdRecord,
  type NewlyJoinedRecord,
  type OnlineApplicationCertificationEntry,
  type OnlineApplicationDetails,
  type OnlineApplicationWorkEntry,
  type RecruitmentPlanBaseFields,
  type RecruitmentPlanRecord,
  type SampleColumnDef,
  type SampleColumnType,
  type SampleTableBaseFields,
  type SampleTableKind,
  type SampleTableRecord,
  type SampleTableRowBaseFields,
  type SampleTableRowRecord,
  type SampleDocumentTemplateRecord,
  type AccommodationType,
  type DriverRequirement,
  type EmployeeRequestBaseFields,
  type EmployeeRequestCommentEntry,
  type EmployeeRequestCustomFieldEntry,
  type EmployeeRequestFollowUpEntry,
  type EmployeeRequestRecord,
  type EmployeeRequestStatus,
  type EmployeeRequestType,
  type RequestFormFieldDef,
  type RequestFormFieldType,
  type RequestFormTemplateBaseFields,
  type RequestFormTemplateRecord,
  type RequestUrgency,
  type SharedLinkRecord,
  type SharedLinkType,
  type VacationLeaveType,
  type VehicleRequestType,
  type SystemSettings,
  type UserProfile,
  type UserRole,
  type UserStatus,
} from '../types/mobilization';
import {
  formatDepartmentList,
  getPrimaryDepartment,
  parseDepartmentList,
} from '../utils/textFormat';

function tsToIso(val: unknown): string {
  if (!val) return '';
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  if (typeof val === 'string') return val;
  return '';
}

function clampStr(value: unknown, maxLen: number): string {
  if (value === null || value === undefined) return '';
  return String(value).trim().slice(0, maxLen);
}

function clampNum(value: unknown, min: number, max: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function generateDocId(prefix: string): string {
  const rand = Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now().toString(36)}_${rand}`.replace(/[^a-zA-Z0-9_-]/g, '');
}

function sanitizeCandidateBase(input: Partial<CandidateBaseFields>): CandidateBaseFields {
  const merged = { ...EMPTY_CANDIDATE_FIELDS, ...input };
  const interviewDate = clampStr(merged.interviewResultSentDate, 40);
  const computedDays = interviewDate
    ? computeDaysPassed(interviewDate, clampNum(merged.daysPassed, 0, 10000))
    : clampNum(merged.daysPassed, 0, 10000);

  const sanitized: CandidateBaseFields = {
    srNo: clampNum(merged.srNo, 0, 1000000),
    name: clampStr(merged.name, 160),
    nationality: clampStr(merged.nationality, 80),
    discipline: clampStr(merged.discipline, 120),
    department: clampStr(merged.department, 120),
    positionDisc: clampStr(merged.positionDisc, 160),
    salt: clampStr(merged.salt, 80),
    currentLocation: clampStr(merged.currentLocation, 120),
    source: clampStr(merged.source, 100),
    processMethod: clampStr(merged.processMethod, 100),
    processingAgent: clampStr(merged.processingAgent, 120),
    interviewResultSentDate: interviewDate,
    daysPassed: computedDays,
    biStatus: clampStr(merged.biStatus, 80),
    biDatePaid: clampStr(merged.biDatePaid, 40),
    medicalTestDate: clampStr(merged.medicalTestDate, 40),
    medicalStatus: clampStr(merged.medicalStatus, 80),
    medicalResult: clampStr(merged.medicalResult, 80),
    jobOfferAttestation: clampStr(merged.jobOfferAttestation, 80),
    degreeAttestation: clampStr(merged.degreeAttestation, 80),
    biometric: clampStr(merged.biometric, 80),
    biometricDate: clampStr(merged.biometricDate, 40),
    biometricDone: clampStr(merged.biometricDone, 80),
    skillTest: clampStr(merged.skillTest, 80),
    passportSubmittedConsulate: clampStr(merged.passportSubmittedConsulate, 80),
    visaStatus: clampStr(merged.visaStatus, 80),
    visaStampedDate: clampStr(merged.visaStampedDate, 40),
    oecClearance: clampStr(merged.oecClearance, 80),
    immigrationClearance: clampStr(merged.immigrationClearance, 80),
    passportDispatchDate: clampStr(merged.passportDispatchDate, 40),
    ticketStatus: clampStr(merged.ticketStatus, 80),
    tentativeTravelDate: clampStr(merged.tentativeTravelDate, 40),
    finalRemarks: clampStr(merged.finalRemarks, 2000),
    eLearningSentDate: clampStr(merged.eLearningSentDate, 40),
    eLearningDone: clampStr(merged.eLearningDone, 80),
    joinedDate: clampStr(merged.joinedDate, 40),
    drivingLicense: clampStr(merged.drivingLicense, 80),
    projectProposed: clampStr(merged.projectProposed, 140),
    currentStage: '',
    status: clampStr(merged.status || 'Active', 80),
    finalStatus: clampStr(merged.finalStatus || 'Underprocess', 80),
    criticalPositionId: clampStr(merged.criticalPositionId, 128),
  };

  sanitized.currentStage = clampStr(
    input.currentStage || deriveMobilizationStage(sanitized),
    80
  );
  return sanitized;
}

export function mapCandidateDoc(id: string, data: Record<string, unknown>): CandidateRecord {
  const base = sanitizeCandidateBase(data as Partial<CandidateBaseFields>);
  return {
    id,
    ...base,
    recordStatus: (data.recordStatus as CandidateRecord['recordStatus']) || 'Underprocess',
    createdBy: String(data.createdBy ?? ''),
    updatedBy: String(data.updatedBy ?? ''),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapNewlyJoinedDoc(id: string, data: Record<string, unknown>): NewlyJoinedRecord {
  const base = sanitizeCandidateBase(data as Partial<CandidateBaseFields>);
  return {
    id,
    ...base,
    sourceCandidateId: String(data.sourceCandidateId ?? id),
    outstandingDocs: String(data.outstandingDocs ?? ''),
    transferredBy: String(data.transferredBy ?? ''),
    transferredByName: String(data.transferredByName ?? ''),
    transferredAt: tsToIso(data.transferredAt),
    createdBy: String(data.createdBy ?? ''),
    updatedBy: String(data.updatedBy ?? ''),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapClosedDoc(id: string, data: Record<string, unknown>): ClosedApplicantRecord {
  const base = sanitizeCandidateBase(data as Partial<CandidateBaseFields>);
  return {
    id,
    ...base,
    sourceCandidateId: String(data.sourceCandidateId ?? id),
    closureReason: String(data.closureReason ?? ''),
    closedBy: String(data.closedBy ?? ''),
    closedByName: String(data.closedByName ?? ''),
    closedAt: tsToIso(data.closedAt),
    isReopened: Boolean(data.isReopened),
    reopenedAt: tsToIso(data.reopenedAt) || undefined,
    reopenedBy: data.reopenedBy ? String(data.reopenedBy) : undefined,
    createdBy: String(data.createdBy ?? ''),
    updatedBy: String(data.updatedBy ?? ''),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapCriticalPositionDoc(
  id: string,
  data: Record<string, unknown>
): CriticalPositionRecord {
  return {
    id,
    srNo: clampNum(data.srNo, 0, 1000000),
    position: clampStr(data.position, 160),
    department: clampStr(data.department, 120),
    project: clampStr(data.project, 140),
    requiredProcess: clampStr(data.requiredProcess, 100),
    required: clampNum(data.required, 0, 100000),
    balance: clampNum(data.balance, -10000, 100000),
    cvDevelop: clampNum(data.cvDevelop, 0, 100000),
    cvSuitable: clampNum(data.cvSuitable, 0, 100000),
    cvPending: clampNum(data.cvPending, 0, 100000),
    cvShortlisted: clampNum(data.cvShortlisted, 0, 100000),
    pendingForInterview: clampNum(data.pendingForInterview, 0, 100000),
    cvRejected: clampNum(data.cvRejected, 0, 100000),
    startHiring: clampNum(data.startHiring, 0, 100000),
    forClientInterview: clampNum(data.forClientInterview, 0, 100000),
    pendingForInterviewByClient: clampNum(data.pendingForInterviewByClient, 0, 100000),
    rejected: clampNum(data.rejected, 0, 100000),
    recommendedToHire: clampNum(data.recommendedToHire, 0, 100000),
    underHiring: clampNum(data.underHiring, 0, 100000),
    arrivedJoined: clampNum(data.arrivedJoined, 0, 100000),
    droppedBackout: clampNum(data.droppedBackout, 0, 100000),
    status: clampStr(data.status || 'Open', 60),
    allowNegativeBalance: Boolean(data.allowNegativeBalance),
    nationalityRequirement: clampStr(data.nationalityRequirement, 80),
    yearsOfExperience: clampStr(data.yearsOfExperience, 60),
    genderPreference: clampStr(data.genderPreference, 40),
    jobDescription: clampStr(data.jobDescription, 4000),
    educationRequirement: clampStr(data.educationRequirement, 160),
    trainingCertificates: clampStr(data.trainingCertificates, 1000),
    createdBy: String(data.createdBy ?? ''),
    updatedBy: String(data.updatedBy ?? ''),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapUserDoc(id: string, data: Record<string, unknown>): UserProfile {
  return {
    id,
    uid: String(data.uid ?? id),
    email: String(data.email ?? ''),
    displayName: String(data.displayName ?? ''),
    role: (data.role as UserRole) || 'Viewer',
    status: (data.status as UserStatus) || 'Pending',
    department: String(data.department ?? ''),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapMasterDataDoc(id: string, data: Record<string, unknown>): MasterDataItem {
  return {
    id,
    category: (data.category as MasterDataCategory) || 'departments',
    value: String(data.value ?? ''),
    code: String(data.code ?? ''),
    active: data.active !== false,
    sortOrder: clampNum(data.sortOrder, 0, 100000),
    createdBy: String(data.createdBy ?? ''),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapActivityLogDoc(id: string, data: Record<string, unknown>): ActivityLogEntry {
  return {
    id,
    userId: String(data.userId ?? ''),
    userName: String(data.userName ?? ''),
    userEmail: String(data.userEmail ?? ''),
    userRole: String(data.userRole ?? ''),
    action: String(data.action ?? ''),
    module: String(data.module ?? ''),
    recordId: String(data.recordId ?? ''),
    recordRef: String(data.recordRef ?? ''),
    previousValue: String(data.previousValue ?? ''),
    updatedValue: String(data.updatedValue ?? ''),
    createdAt: tsToIso(data.createdAt),
  };
}

export function mapHistoryDoc(id: string, data: Record<string, unknown>): CandidateHistoryEntry {
  return {
    id,
    candidateId: String(data.candidateId ?? ''),
    candidateName: String(data.candidateName ?? ''),
    eventType: String(data.eventType ?? ''),
    fromModule: String(data.fromModule ?? ''),
    toModule: String(data.toModule ?? ''),
    summary: String(data.summary ?? ''),
    performedBy: String(data.performedBy ?? ''),
    performedByName: String(data.performedByName ?? ''),
    createdAt: tsToIso(data.createdAt),
  };
}

export function mapImportJobDoc(id: string, data: Record<string, unknown>): ImportJobRecord {
  return {
    id,
    fileName: String(data.fileName ?? ''),
    importedCount: clampNum(data.importedCount, 0, 100000),
    skippedDuplicates: clampNum(data.skippedDuplicates, 0, 100000),
    errorCount: clampNum(data.errorCount, 0, 100000),
    summary: String(data.summary ?? ''),
    importedBy: String(data.importedBy ?? ''),
    importedByName: String(data.importedByName ?? ''),
    createdAt: tsToIso(data.createdAt),
  };
}

// =========================================================================
// USER PROFILE BOOTSTRAP & MANAGEMENT
// =========================================================================

export async function ensureUserProfile(firebaseUser: {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
}): Promise<UserProfile> {
  const ref = doc(db, 'users', firebaseUser.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return mapUserDoc(snap.id, snap.data() as Record<string, unknown>);
    }

    const email = (firebaseUser.email || '').toLowerCase();
    const isBootstrap =
      firebaseUser.emailVerified && email === BOOTSTRAP_SUPER_ADMIN_EMAIL.toLowerCase();

    const payload = {
      uid: firebaseUser.uid,
      email: clampStr(email, 160),
      displayName: clampStr(firebaseUser.displayName || email.split('@')[0] || 'User', 120),
      role: (isBootstrap ? 'Super Admin' : 'Viewer') as UserRole,
      status: (isBootstrap ? 'Active' : 'Pending') as UserStatus,
      department: isBootstrap ? 'Recruitment' : '',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(ref, payload);
    return {
      id: firebaseUser.uid,
      uid: payload.uid,
      email: payload.email,
      displayName: payload.displayName,
      role: payload.role,
      status: payload.status,
      department: payload.department,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${firebaseUser.uid}`);
  }
}

export async function updateUserRoleAndStatus(
  actor: UserProfile,
  targetUser: UserProfile,
  updates: { role: UserRole; status: UserStatus; department: string; displayName: string }
): Promise<void> {
  const path = `users/${targetUser.uid}`;
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'users', targetUser.uid), {
      displayName: clampStr(updates.displayName, 120),
      role: updates.role,
      status: updates.status,
      department: clampStr(updates.department, 100),
      updatedAt: serverTimestamp(),
    });
    const logId = generateDocId('log');
    batch.set(doc(db, 'activity_logs', logId), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'User Permission Updated',
      module: 'User Management',
      recordId: targetUser.uid,
      recordRef: clampStr(targetUser.email, 160),
      previousValue: clampStr(`Role: ${targetUser.role}, Status: ${targetUser.status}`, 1000),
      updatedValue: clampStr(`Role: ${updates.role}, Status: ${updates.status}`, 1000),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

// =========================================================================
// ACTIVITY LOG HELPER
// =========================================================================

export async function recordActivityLog(
  actor: UserProfile,
  entry: {
    action: string;
    module: string;
    recordId?: string;
    recordRef: string;
    previousValue?: string;
    updatedValue?: string;
  }
): Promise<void> {
  const logId = generateDocId('log');
  try {
    await setDoc(doc(db, 'activity_logs', logId), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: clampStr(entry.action, 80),
      module: clampStr(entry.module, 80),
      recordId: clampStr(entry.recordId ?? '', 128),
      recordRef: clampStr(entry.recordRef, 160),
      previousValue: clampStr(entry.previousValue ?? '', 1000),
      updatedValue: clampStr(entry.updatedValue ?? '', 1000),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `activity_logs/${logId}`);
  }
}

// =========================================================================
// UNDERPROCESS CANDIDATE OPERATIONS
// =========================================================================

export async function createCandidate(
  actor: UserProfile,
  input: Partial<CandidateBaseFields>
): Promise<string> {
  const id = generateDocId('cand');
  const base = sanitizeCandidateBase(input);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'candidates', id), {
      ...base,
      recordStatus: 'Underprocess',
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const histId = generateDocId('hist');
    batch.set(doc(db, 'candidate_history', histId), {
      candidateId: id,
      candidateName: base.name,
      eventType: 'Registered',
      fromModule: 'Registration',
      toModule: 'Underprocess',
      summary: clampStr(
        `Registered in Underprocess (${base.department} — ${base.positionDisc || 'General'})`,
        1000
      ),
      performedBy: actor.uid,
      performedByName: clampStr(actor.displayName, 120),
      createdAt: serverTimestamp(),
    });

    const logId = generateDocId('log');
    batch.set(doc(db, 'activity_logs', logId), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Candidate Created',
      module: 'Underprocess',
      recordId: id,
      recordRef: clampStr(`${base.name}${base.salt ? ` (${base.salt})` : ''}`, 160),
      previousValue: '',
      updatedValue: clampStr(`Dept: ${base.department}, Stage: ${base.currentStage}`, 1000),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `candidates/${id}`);
  }
}

export async function updateCandidate(
  actor: UserProfile,
  existing: CandidateRecord,
  updates: Partial<CandidateBaseFields>,
  options?: { etaChangeReason?: string }
): Promise<void> {
  const base = sanitizeCandidateBase({ ...existing, ...updates });
  const nextFinalLower = (base.finalStatus || '').trim().toLowerCase();
  const isCompletingHiring =
    nextFinalLower === 'joined' ||
    nextFinalLower === 'hired' ||
    nextFinalLower === 'completed';
  if (isCompletingHiring) {
    const missingMandatory = getMissingTransferMandatoryFields(base);
    if (missingMandatory.length > 0) {
      const modeLabel = isLocalTransferCandidate(base) ? 'Local Transfer' : 'Overseas';
      throw new Error(
        `Cannot complete hiring for ${modeLabel} candidate. Mandatory requirements not met: ${missingMandatory
          .map((m) => (m.requirementText ? `${m.label} (${m.requirementText})` : m.label))
          .join(', ')}.`
      );
    }
  }
  const changedFields: string[] = [];
  const trackKeys: Array<keyof CandidateBaseFields> = [
    'processMethod',
    'biStatus',
    'medicalStatus',
    'medicalResult',
    'biometricDone',
    'visaStatus',
    'oecClearance',
    'immigrationClearance',
    'ticketStatus',
    'tentativeTravelDate',
    'eLearningDone',
    'joinedDate',
    'finalStatus',
    'processingAgent',
    'department',
  ];
  for (const key of trackKeys) {
    if (String(existing[key] ?? '') !== String(base[key] ?? '')) {
      changedFields.push(`${key}: ${existing[key] || '—'} → ${base[key] || '—'}`);
    }
  }
  const etaChanged = String(existing.tentativeTravelDate ?? '') !== String(base.tentativeTravelDate ?? '');
  const trimmedEtaReason = (options?.etaChangeReason || '').trim();
  if (etaChanged && trimmedEtaReason) {
    changedFields.push(`ETA revision reason: ${trimmedEtaReason}`);
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'candidates', existing.id), {
      ...base,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });

    const summary =
      changedFields.length > 0
        ? changedFields.join('; ')
        : `Updated candidate profile details (${base.currentStage})`;

    batch.set(doc(db, 'candidate_history', generateDocId('hist')), {
      candidateId: existing.id,
      candidateName: base.name,
      eventType: 'Processing Update',
      fromModule: 'Underprocess',
      toModule: 'Underprocess',
      summary: clampStr(summary, 1000),
      performedBy: actor.uid,
      performedByName: clampStr(actor.displayName, 120),
      createdAt: serverTimestamp(),
    });

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Candidate Updated',
      module: 'Underprocess',
      recordId: existing.id,
      recordRef: clampStr(`${base.name}${base.salt ? ` (${base.salt})` : ''}`, 160),
      previousValue: clampStr(`Stage: ${existing.currentStage}, Status: ${existing.finalStatus}`, 1000),
      updatedValue: clampStr(summary, 1000),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `candidates/${existing.id}`);
  }
}

export async function transferCandidateToNewlyJoined(
  actor: UserProfile,
  candidate: CandidateRecord,
  options: { joinedDate: string; outstandingDocs: string; finalStatus: string; status: string }
): Promise<void> {
  const joinedDate = clampStr(options.joinedDate, 40);
  if (!joinedDate) {
    throw new Error('Actual joining date is required before transferring to Newly Joined.');
  }

  const missingMandatory = getMissingTransferMandatoryFields(candidate);
  if (missingMandatory.length > 0) {
    const details = missingMandatory
      .map((m) => (m.requirementText ? `${m.label} (${m.requirementText})` : m.label))
      .join(', ');
    throw new Error(
      isLocalTransferCandidate(candidate)
        ? `Cannot complete hiring for Local Transfer candidate. Required: ${details}.`
        : `Cannot move candidate to Newly Joined. Mandatory fields required: ${details}.`
    );
  }

  // Duplicate guard using deterministic ID equal to candidate.id
  const targetRef = doc(db, 'newly_joined', candidate.id);
  try {
    const existingJoined = await getDoc(targetRef);
    if (existingJoined.exists()) {
      throw new Error('This candidate has already been transferred to Newly Joined.');
    }

    const base = sanitizeCandidateBase({
      ...candidate,
      joinedDate,
      status: clampStr(options.status || 'Joined', 80),
      finalStatus: clampStr(options.finalStatus || 'Joined', 80),
    });

    const batch = writeBatch(db);
    batch.set(targetRef, {
      ...base,
      sourceCandidateId: candidate.id,
      outstandingDocs: clampStr(options.outstandingDocs, 500),
      transferredBy: actor.uid,
      transferredByName: clampStr(actor.displayName, 120),
      transferredAt: serverTimestamp(),
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'candidates', candidate.id), {
      ...base,
      recordStatus: 'Transferred',
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'candidate_history', generateDocId('hist')), {
      candidateId: candidate.id,
      candidateName: base.name,
      eventType: 'Transferred to Newly Joined',
      fromModule: 'Underprocess',
      toModule: 'Newly Joined',
      summary: clampStr(
        `Controlled transfer approved by ${actor.displayName}. Joined Date: ${joinedDate}.${
          options.outstandingDocs ? ` Outstanding docs: ${options.outstandingDocs}` : ''
        }`,
        1000
      ),
      performedBy: actor.uid,
      performedByName: clampStr(actor.displayName, 120),
      createdAt: serverTimestamp(),
    });

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Candidate Transferred',
      module: 'Newly Joined',
      recordId: candidate.id,
      recordRef: clampStr(base.name, 160),
      previousValue: clampStr(`Underprocess (${candidate.finalStatus})`, 1000),
      updatedValue: clampStr(`Newly Joined on ${joinedDate}`, 1000),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    if (error instanceof Error && error.message.includes('already been transferred')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.WRITE, `newly_joined/${candidate.id}`);
  }
}

export async function updateNewlyJoinedRecord(
  actor: UserProfile,
  existing: NewlyJoinedRecord,
  updates: Partial<NewlyJoinedRecord>
): Promise<void> {
  const base = sanitizeCandidateBase({
    ...existing,
    ...updates,
    currentStage: existing.currentStage,
  });
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'newly_joined', existing.id), {
      ...base,
      outstandingDocs: clampStr(updates.outstandingDocs ?? existing.outstandingDocs, 500),
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Newly Joined Updated',
      module: 'Newly Joined',
      recordId: existing.id,
      recordRef: clampStr(base.name, 160),
      previousValue: clampStr(`Joined: ${existing.joinedDate}, Docs: ${existing.outstandingDocs || 'None'}`, 1000),
      updatedValue: clampStr(`Joined: ${base.joinedDate}, Docs: ${(updates.outstandingDocs ?? existing.outstandingDocs) || 'None'}`, 1000),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `newly_joined/${existing.id}`);
  }
}

export async function closeCandidateApplicant(
  actor: UserProfile,
  candidate: CandidateRecord,
  closureReason: string,
  finalStatus: string
): Promise<void> {
  const reason = clampStr(closureReason, 500);
  if (!reason) {
    throw new Error('Please provide a closure reason.');
  }

  const targetRef = doc(db, 'closed_applicants', candidate.id);
  const base = sanitizeCandidateBase({
    ...candidate,
    finalStatus: clampStr(finalStatus || 'Closed', 80),
    status: 'Closed',
    finalRemarks: candidate.finalRemarks
      ? `${candidate.finalRemarks} | Closed: ${reason}`
      : `Closed: ${reason}`,
  });

  try {
    const batch = writeBatch(db);
    batch.set(targetRef, {
      ...base,
      sourceCandidateId: candidate.id,
      closureReason: reason,
      closedBy: actor.uid,
      closedByName: clampStr(actor.displayName, 120),
      closedAt: serverTimestamp(),
      isReopened: false,
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.update(doc(db, 'candidates', candidate.id), {
      recordStatus: 'Closed',
      finalStatus: base.finalStatus,
      status: 'Closed',
      finalRemarks: base.finalRemarks,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'candidate_history', generateDocId('hist')), {
      candidateId: candidate.id,
      candidateName: base.name,
      eventType: 'Applicant Closed',
      fromModule: 'Underprocess',
      toModule: 'Closed Applicant',
      summary: clampStr(`Closed (${base.finalStatus}): ${reason}`, 1000),
      performedBy: actor.uid,
      performedByName: clampStr(actor.displayName, 120),
      createdAt: serverTimestamp(),
    });

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Applicant Closed',
      module: 'Closed Applicant',
      recordId: candidate.id,
      recordRef: clampStr(base.name, 160),
      previousValue: clampStr(`Underprocess (${candidate.finalStatus})`, 1000),
      updatedValue: clampStr(`Closed (${base.finalStatus}): ${reason}`, 1000),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `closed_applicants/${candidate.id}`);
  }
}

export async function reopenClosedApplicant(
  actor: UserProfile,
  closedRecord: ClosedApplicantRecord,
  reopenNote: string
): Promise<void> {
  const sourceId = closedRecord.sourceCandidateId || closedRecord.id;
  try {
    const sourceSnap = await getDoc(doc(db, 'candidates', sourceId));
    const batch = writeBatch(db);
    const updatedRemarks = closedRecord.finalRemarks
      ? `${closedRecord.finalRemarks} | Reopened: ${reopenNote || 'Restored to Underprocess'}`
      : `Reopened: ${reopenNote || 'Restored to Underprocess'}`;

    if (sourceSnap.exists()) {
      batch.update(doc(db, 'candidates', sourceId), {
        recordStatus: 'Underprocess',
        finalStatus: 'Underprocess',
        status: 'Active',
        finalRemarks: clampStr(updatedRemarks, 2000),
        updatedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      const base = sanitizeCandidateBase({
        ...closedRecord,
        finalStatus: 'Underprocess',
        status: 'Active',
        finalRemarks: clampStr(updatedRemarks, 2000),
      });
      batch.set(doc(db, 'candidates', sourceId), {
        ...base,
        recordStatus: 'Underprocess',
        createdBy: actor.uid,
        updatedBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.update(doc(db, 'closed_applicants', closedRecord.id), {
      isReopened: true,
      reopenedAt: serverTimestamp(),
      reopenedBy: actor.uid,
      finalStatus: 'Reopened',
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'candidate_history', generateDocId('hist')), {
      candidateId: sourceId,
      candidateName: closedRecord.name,
      eventType: 'Applicant Reopened',
      fromModule: 'Closed Applicant',
      toModule: 'Underprocess',
      summary: clampStr(
        `Reopened by ${actor.displayName}. Note: ${reopenNote || 'Restored original processing data.'}`,
        1000
      ),
      performedBy: actor.uid,
      performedByName: clampStr(actor.displayName, 120),
      createdAt: serverTimestamp(),
    });

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Applicant Reopened',
      module: 'Closed Applicant',
      recordId: sourceId,
      recordRef: clampStr(closedRecord.name, 160),
      previousValue: clampStr(`Closed (${closedRecord.closureReason})`, 1000),
      updatedValue: clampStr(`Restored to Underprocess (${reopenNote || 'Authorized reopen'})`, 1000),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `closed_applicants/${closedRecord.id}`);
  }
}

export async function fetchCandidateHistory(candidateId: string): Promise<CandidateHistoryEntry[]> {
  try {
    const q = query(
      collection(db, 'candidate_history'),
      where('candidateId', '==', candidateId),
      orderBy('createdAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => mapHistoryDoc(d.id, d.data() as Record<string, unknown>));
  } catch {
    // Fallback without composite index if index is not yet built
    try {
      const q = query(
        collection(db, 'candidate_history'),
        where('candidateId', '==', candidateId),
        limit(50)
      );
      const snap = await getDocs(q);
      return snap.docs
        .map((d) => mapHistoryDoc(d.id, d.data() as Record<string, unknown>))
        .sort((a, b) => (b.createdAt || '').localeCompare(a.createdAt || ''));
    } catch (innerErr) {
      handleFirestoreError(innerErr, OperationType.LIST, 'candidate_history');
    }
  }
}

// =========================================================================
// CRITICAL POSITIONS OPERATIONS
// =========================================================================

export function calculatePositionBalance(
  input: { required: number; arrivedJoined: number; underHiring: number },
  formula: SystemSettings['balanceFormula']
): number {
  if (formula === 'required_minus_joined_and_under_hiring') {
    return input.required - (input.arrivedJoined + input.underHiring);
  }
  return input.required - input.arrivedJoined;
}

export async function saveCriticalPosition(
  actor: UserProfile,
  input: Omit<CriticalPositionRecord, 'id' | 'createdBy' | 'updatedBy' | 'createdAt' | 'updatedAt'>,
  existing?: CriticalPositionRecord | null
): Promise<string> {
  const id = existing ? existing.id : generateDocId('cpos');
  const payload = {
    srNo: clampNum(input.srNo, 0, 1000000),
    position: clampStr(input.position, 160),
    department: clampStr(input.department, 120),
    project: clampStr(input.project, 140),
    requiredProcess: clampStr(input.requiredProcess, 100),
    required: clampNum(input.required, 0, 100000),
    balance: clampNum(input.balance, -10000, 100000),
    cvDevelop: clampNum(input.cvDevelop, 0, 100000),
    cvSuitable: clampNum(input.cvSuitable, 0, 100000),
    cvPending: clampNum(input.cvPending, 0, 100000),
    cvShortlisted: clampNum(input.cvShortlisted, 0, 100000),
    pendingForInterview: clampNum(input.pendingForInterview, 0, 100000),
    cvRejected: clampNum(input.cvRejected, 0, 100000),
    startHiring: clampNum(input.startHiring, 0, 100000),
    forClientInterview: clampNum(input.forClientInterview, 0, 100000),
    pendingForInterviewByClient: clampNum(input.pendingForInterviewByClient, 0, 100000),
    rejected: clampNum(input.rejected, 0, 100000),
    recommendedToHire: clampNum(input.recommendedToHire, 0, 100000),
    underHiring: clampNum(input.underHiring, 0, 100000),
    arrivedJoined: clampNum(input.arrivedJoined, 0, 100000),
    droppedBackout: clampNum(input.droppedBackout, 0, 100000),
    status: clampStr(input.status || 'Open', 60),
    allowNegativeBalance: Boolean(input.allowNegativeBalance),
    nationalityRequirement: clampStr(input.nationalityRequirement, 80),
    yearsOfExperience: clampStr(input.yearsOfExperience, 60),
    genderPreference: clampStr(input.genderPreference, 40),
    jobDescription: clampStr(input.jobDescription, 4000),
    educationRequirement: clampStr(input.educationRequirement, 160),
    trainingCertificates: clampStr(input.trainingCertificates, 1000),
  };

  const lowerStatus = payload.status.trim().toLowerCase();
  if (lowerStatus !== 'cancelled' && lowerStatus !== 'canceled') {
    if (payload.balance <= 0) {
      payload.status = 'Closed';
    } else if (lowerStatus === 'closed' || !lowerStatus) {
      payload.status = 'Open';
    }
  }

  if (payload.balance < 0 && !payload.allowNegativeBalance) {
    throw new Error(
      'Remaining balance cannot be negative unless explicitly authorized by a Manager or Administrator.'
    );
  }

  try {
    const batch = writeBatch(db);
    if (existing) {
      batch.update(doc(db, 'critical_positions', id), {
        ...payload,
        updatedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(doc(db, 'critical_positions', id), {
        ...payload,
        createdBy: actor.uid,
        updatedBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: existing ? 'Critical Position Updated' : 'Critical Position Created',
      module: 'Critical Position',
      recordId: id,
      recordRef: clampStr(`${payload.position} (${payload.department})`, 160),
      previousValue: existing
        ? clampStr(`Req: ${existing.required}, Bal: ${existing.balance}, Status: ${existing.status}`, 1000)
        : '',
      updatedValue: clampStr(
        `Req: ${payload.required}, Bal: ${payload.balance}, Joined: ${payload.arrivedJoined}, Status: ${payload.status}`,
        1000
      ),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return id;
  } catch (error) {
    handleFirestoreError(
      error,
      existing ? OperationType.UPDATE : OperationType.CREATE,
      `critical_positions/${id}`
    );
  }
}

export async function deleteCriticalPosition(
  actor: UserProfile,
  position: CriticalPositionRecord
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'critical_positions', position.id));
    await recordActivityLog(actor, {
      action: 'Critical Position Deleted',
      module: 'Critical Position',
      recordId: position.id,
      recordRef: `${position.position} (${position.department})`,
      previousValue: `Required: ${position.required}, Balance: ${position.balance}`,
      updatedValue: 'Deleted by Administrator',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `critical_positions/${position.id}`);
  }
}

export async function syncCriticalPositionsMetricsToFirestore(
  actor: UserProfile,
  computedPositions: CriticalPositionRecord[],
  startDate: string
): Promise<number> {
  if (computedPositions.length === 0) return 0;

  try {
    for (let i = 0; i < computedPositions.length; i += 300) {
      const slice = computedPositions.slice(i, i + 300);
      const batch = writeBatch(db);
      for (const pos of slice) {
        batch.update(doc(db, 'critical_positions', pos.id), {
          balance: clampNum(pos.balance, -10000, 100000),
          status: clampStr(pos.status || 'Open', 60),
          cvDevelop: clampNum(pos.cvDevelop, 0, 100000),
          cvSuitable: clampNum(pos.cvSuitable, 0, 100000),
          cvPending: clampNum(pos.cvPending, 0, 100000),
          cvShortlisted: clampNum(pos.cvShortlisted, 0, 100000),
          pendingForInterview: clampNum(pos.pendingForInterview, 0, 100000),
          cvRejected: clampNum(pos.cvRejected, 0, 100000),
          startHiring: clampNum(pos.startHiring, 0, 100000),
          forClientInterview: clampNum(pos.forClientInterview, 0, 100000),
          pendingForInterviewByClient: clampNum(pos.pendingForInterviewByClient, 0, 100000),
          rejected: clampNum(pos.rejected, 0, 100000),
          recommendedToHire: clampNum(pos.recommendedToHire, 0, 100000),
          underHiring: clampNum(pos.underHiring, 0, 100000),
          arrivedJoined: clampNum(pos.arrivedJoined, 0, 100000),
          droppedBackout: clampNum(pos.droppedBackout, 0, 100000),
          updatedBy: actor.uid,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    await recordActivityLog(actor, {
      action: 'Critical Positions Recalculated',
      module: 'Critical Position',
      recordRef: `${computedPositions.length} position(s)`,
      previousValue: `CV Cutoff >= ${startDate} (Priority: Top)`,
      updatedValue: `Synced 14 funnel counters from CV Tracker, Underprocess, Newly Joined & Closed Applicant`,
    });

    return computedPositions.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'critical_positions');
  }
}

// =========================================================================
// MASTER DATA & NORMALIZED REFERENCE COLLECTIONS
// =========================================================================

const CATEGORY_TO_REF_COLLECTION: Partial<Record<MasterDataCategory, string>> = {
  departments: 'departments',
  positions: 'positions',
  projects: 'projects',
  processing_agents: 'processing_agents',
};

export async function saveMasterDataItem(
  actor: UserProfile,
  input: {
    id?: string;
    category: MasterDataCategory;
    value: string;
    code?: string;
    active: boolean;
    sortOrder?: number;
  }
): Promise<string> {
  const id = input.id || generateDocId('md');
  const value = clampStr(input.value, 160);
  const code = clampStr(input.code ?? '', 40);
  const sortOrder = clampNum(input.sortOrder ?? 0, 0, 100000);

  if (!value) {
    throw new Error('Option value cannot be empty.');
  }

  try {
    const batch = writeBatch(db);
    if (input.id) {
      batch.update(doc(db, 'master_data', id), {
        category: input.category,
        value,
        code,
        active: input.active,
        sortOrder,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(doc(db, 'master_data', id), {
        category: input.category,
        value,
        code,
        active: input.active,
        sortOrder,
        createdBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    // Mirror into normalized reference collection when applicable
    const refCol = CATEGORY_TO_REF_COLLECTION[input.category];
    if (refCol) {
      if (input.id) {
        const refSnap = await getDoc(doc(db, refCol, id));
        if (refSnap.exists()) {
          batch.update(doc(db, refCol, id), {
            name: value,
            code,
            active: input.active,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(doc(db, refCol, id), {
            name: value,
            code,
            active: input.active,
            notes: '',
            createdBy: actor.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      } else {
        batch.set(doc(db, refCol, id), {
          name: value,
          code,
          active: input.active,
          notes: '',
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
    }

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: input.id ? 'Master Data Updated' : 'Master Data Added',
      module: 'Master Data',
      recordId: id,
      recordRef: clampStr(`${input.category}: ${value}`, 160),
      previousValue: '',
      updatedValue: clampStr(`Active: ${input.active ? 'Yes' : 'No'}`, 1000),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `master_data/${id}`);
  }
}

export function normalizeClientProjectKey(raw: string): string {
  return (raw || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/['’`]/g, '')
    .toUpperCase();
}

export async function addClientProjectOption(
  actor: UserProfile,
  clientName: string
): Promise<{ id: string; value: string; alreadyExists: boolean }> {
  const cleanName = clampStr(clientName.trim().replace(/\s+/g, ' ').toUpperCase(), 160);
  if (!cleanName) {
    throw new Error('Client / Project Name cannot be empty.');
  }
  const targetKey = normalizeClientProjectKey(cleanName);

  // Check Firestore master_data to prevent duplicates across concurrent users
  try {
    const existingSnap = await getDocs(
      query(collection(db, 'master_data'), where('category', '==', 'projects'))
    );
    for (const d of existingSnap.docs) {
      const data = d.data() as { value?: string; active?: boolean };
      const existingVal = String(data.value || '').trim().replace(/\s+/g, ' ').toUpperCase();
      if (existingVal && normalizeClientProjectKey(existingVal) === targetKey) {
        return {
          id: d.id,
          value: existingVal,
          alreadyExists: true,
        };
      }
    }
  } catch {
    // If lookup fails transiently, continue to save check below
  }

  const id = await saveMasterDataItem(actor, {
    category: 'projects',
    value: cleanName,
    active: true,
    sortOrder: 0,
  });
  return { id, value: cleanName, alreadyExists: false };
}

export const STANDARD_MASTER_DATA_CATALOG: Record<MasterDataCategory, string[]> = {
  departments: ['Energy & Industry', 'NDT & Inspection', 'QA/QC', 'Engineering', 'Laboratories', 'HSE', 'Operations', 'Corporate'],
  positions: ['NDT Inspector', 'Welding Inspector', 'QA/QC Engineer', 'Electrical Inspector', 'Mechanical Inspector', 'Civil Inspector', 'HSE Officer', 'Project Engineer'],
  disciplines: ['Mechanical', 'Electrical', 'Civil', 'Instrumentation', 'NDT', 'Welding', 'Piping', 'HSE'],
  nationalities: ['India', 'Philippines', 'Pakistan', 'Egypt', 'Saudi Arabia', 'Jordan', 'United Kingdom', 'Spain', 'Nepal', 'Bangladesh'],
  projects: ['ARAMCO INSPECTION SERVICES', 'SABIC TURNAROUND', 'NEOM INFRASTRUCTURE QA', 'OFFSHORE ASSET INTEGRITY', 'MAADEN INDUSTRIAL'],
  sources: ['Direct Application', 'Agency', 'Employee Referral', 'LinkedIn', 'SRACO', 'Internal Transfer'],
  process_methods: ['Overseas', 'Local Transfer', 'Overseas Mobilization', 'Local Transfer (Iqama)'],
  processing_agents: ['Direct / Internal HR', 'SRACO', 'VFS / Enjaz Partner', 'Manila Recruitment Agency', 'Mumbai Mobilization Desk'],
  bi_status: ['Not Started', 'Submitted', 'In Progress', 'Cleared', 'Completed', 'Done', 'Hold', 'N/A'],
  medical_status: ['Pending', 'Scheduled', 'Under Review', 'Fit to Work', 'Medically Fit', 'Completed', 'Re-Medical Required'],
  medical_result: ['Pending', 'Fit to Work', 'Fit', 'Unfit', 'Deferred'],
  job_offer_attestation: ['Not Required', 'Pending', 'In Progress', 'Attested'],
  apostille_status: ['Not Required', 'Pending', 'Submitted', 'Attested / Apostilled'],
  biometric_status: ['Pending', 'Scheduled', 'Done', 'Exempted'],
  skill_test: ['Not Required', 'Scheduled', 'Passed', 'Failed'],
  visa_status: ['Not Started', 'Wakala Issued', 'Submitted to Consulate', 'Under Processing', 'Visa Stamped', 'Rejected'],
  oec_clearance: ['Not Applicable', 'Pending', 'Submitted', 'Cleared'],
  immigration_clearance: ['Not Applicable', 'Pending', 'Cleared'],
  ticket_status: ['Pending', 'In Progress', 'Ticket Issued', 'Not Required'],
  elearning_status: ['Not Sent', 'Sent', 'In Progress', 'Completed', 'Done'],
  driving_license: ['None', 'Home Country Valid', 'GCC / Saudi Valid', 'International'],
  final_status: ['Underprocess', 'Ready to Travel', 'Joined', 'On Hold', 'Backed Out', 'Rejected', 'Medical Unfit', 'Closed'],
  critical_position_status: ['Open', 'In Progress', 'On Hold', 'Filled', 'Closed'],
};

export async function initializeStandardMasterData(
  actor: UserProfile,
  existingItems: MasterDataItem[]
): Promise<number> {
  const existingSet = new Set(
    existingItems.map((i) => `${i.category}::${i.value.trim().toLowerCase()}`)
  );

  const toAdd: Array<{ category: MasterDataCategory; value: string; sortOrder: number }> = [];
  for (const [cat, values] of Object.entries(STANDARD_MASTER_DATA_CATALOG)) {
    values.forEach((value, idx) => {
      const key = `${cat}::${value.toLowerCase()}`;
      if (!existingSet.has(key)) {
        toAdd.push({ category: cat as MasterDataCategory, value, sortOrder: idx + 1 });
      }
    });
  }

  if (toAdd.length === 0) return 0;

  try {
    // Commit in chunks of 200 to stay safely within Firestore 500-op batch limit
    for (let i = 0; i < toAdd.length; i += 200) {
      const chunk = toAdd.slice(i, i + 200);
      const batch = writeBatch(db);
      for (const item of chunk) {
        const id = generateDocId('md');
        batch.set(doc(db, 'master_data', id), {
          category: item.category,
          value: item.value,
          code: '',
          active: true,
          sortOrder: item.sortOrder,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        const refCol = CATEGORY_TO_REF_COLLECTION[item.category];
        if (refCol) {
          batch.set(doc(db, refCol, id), {
            name: item.value,
            code: '',
            active: true,
            notes: '',
            createdBy: actor.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
    }

    await recordActivityLog(actor, {
      action: 'Master Data Initialized',
      module: 'Master Data',
      recordRef: `${toAdd.length} standard dropdown values`,
      updatedValue: 'Populated baseline recruitment & mobilization dropdown catalog',
    });

    return toAdd.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'master_data');
  }
}

// =========================================================================
// SYSTEM SETTINGS
// =========================================================================

export async function saveSystemSettings(
  actor: UserProfile,
  settings: SystemSettings
): Promise<void> {
  try {
    const payload: Record<string, unknown> = {
      organizationName: clampStr(settings.organizationName || DEFAULT_SYSTEM_SETTINGS.organizationName, 140),
      overdueDaysThreshold: clampNum(settings.overdueDaysThreshold, 1, 365),
      duplicateMatchRule: settings.duplicateMatchRule,
      balanceFormula: settings.balanceFormula,
      allowNegativeBalanceDefault: Boolean(settings.allowNegativeBalanceDefault),
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    };
    if (typeof settings.navAccessJson === 'string') {
      payload.navAccessJson = clampStr(settings.navAccessJson, 12000);
    }
    await setDoc(doc(db, 'system_settings', 'global'), payload);
    await recordActivityLog(actor, {
      action: 'System Settings Updated',
      module: 'Settings',
      recordId: 'global',
      recordRef: 'Global Settings',
      updatedValue: `Overdue: ${settings.overdueDaysThreshold}d, Duplicate Rule: ${settings.duplicateMatchRule}, Balance: ${settings.balanceFormula}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'system_settings/global');
  }
}

export async function saveNavigationAccessSettings(
  actor: UserProfile,
  currentSettings: SystemSettings,
  navAccessJson: string,
  summaryText: string
): Promise<void> {
  try {
    const clampedJson = clampStr(navAccessJson, 12000);
    await setDoc(doc(db, 'system_settings', 'global'), {
      organizationName: clampStr(
        currentSettings.organizationName || DEFAULT_SYSTEM_SETTINGS.organizationName,
        140
      ),
      overdueDaysThreshold: clampNum(
        currentSettings.overdueDaysThreshold || DEFAULT_SYSTEM_SETTINGS.overdueDaysThreshold,
        1,
        365
      ),
      duplicateMatchRule:
        currentSettings.duplicateMatchRule || DEFAULT_SYSTEM_SETTINGS.duplicateMatchRule,
      balanceFormula: currentSettings.balanceFormula || DEFAULT_SYSTEM_SETTINGS.balanceFormula,
      allowNegativeBalanceDefault: Boolean(currentSettings.allowNegativeBalanceDefault),
      navAccessJson: clampedJson,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    await recordActivityLog(actor, {
      action: 'Navigation Access Updated',
      module: 'User Management',
      recordId: 'global',
      recordRef: 'Navigation Visibility Control',
      updatedValue: clampStr(summaryText, 500),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'system_settings/global');
  }
}

// =========================================================================
// CONFIRMED EXCEL IMPORT COMMIT
// =========================================================================

export interface ConfirmedImportPayload {
  fileName: string;
  cvTrackerRows?: Array<{
    data: Partial<CVTrackerBaseFields>;
    existingId?: string;
    overwriteApproved?: boolean;
  }>;
  underprocessRows: Array<{
    data: Partial<CandidateBaseFields>;
    existingId?: string;
    overwriteApproved?: boolean;
  }>;
  newlyJoinedRows: Array<{
    data: Partial<CandidateBaseFields> & { outstandingDocs?: string };
    existingId?: string;
    overwriteApproved?: boolean;
  }>;
  closedRows: Array<{
    data: Partial<CandidateBaseFields> & { closureReason?: string };
    existingId?: string;
    overwriteApproved?: boolean;
  }>;
  criticalPositionRows: Array<{
    data: Omit<CriticalPositionRecord, 'id' | 'createdBy' | 'updatedBy' | 'createdAt' | 'updatedAt'>;
    existingId?: string;
    overwriteApproved?: boolean;
  }>;
  masterDataRows: Array<{ category: MasterDataCategory; value: string }>;
  skippedDuplicates: number;
  errorCount: number;
}

export async function commitConfirmedExcelImport(
  actor: UserProfile,
  payload: ConfirmedImportPayload,
  canImportMasterData: boolean
): Promise<{ importedCount: number; updatedCount: number }> {
  let importedCount = 0;
  let updatedCount = 0;

  type BatchOp = (batch: ReturnType<typeof writeBatch>) => void;
  const ops: BatchOp[] = [];

  for (const row of payload.cvTrackerRows || []) {
    if (row.existingId && !row.overwriteApproved) continue;
    const cleanCv = sanitizeCVTrackerBase(row.data);
    if (!cleanCv.candidateName) continue;

    if (row.existingId && row.overwriteApproved) {
      const targetId = row.existingId;
      ops.push((batch) => {
        batch.update(doc(db, 'cv_tracker', targetId), {
          ...cleanCv,
          updatedBy: actor.uid,
          updatedAt: serverTimestamp(),
        });
      });
      updatedCount++;
    } else {
      const newId = generateDocId('cvt');
      ops.push((batch) => {
        batch.set(doc(db, 'cv_tracker', newId), {
          ...cleanCv,
          createdBy: actor.uid,
          updatedBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      importedCount++;
    }
  }

  for (const row of payload.underprocessRows) {
    if (row.existingId && !row.overwriteApproved) continue;
    const base = sanitizeCandidateBase(row.data);
    if (!base.name || !base.department) continue;

    if (row.existingId && row.overwriteApproved) {
      const targetId = row.existingId;
      ops.push((batch) => {
        batch.update(doc(db, 'candidates', targetId), {
          ...base,
          updatedBy: actor.uid,
          updatedAt: serverTimestamp(),
        });
      });
      updatedCount++;
    } else {
      const newId = generateDocId('cand');
      ops.push((batch) => {
        batch.set(doc(db, 'candidates', newId), {
          ...base,
          recordStatus: 'Underprocess',
          createdBy: actor.uid,
          updatedBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      importedCount++;
    }
  }

  for (const row of payload.newlyJoinedRows) {
    if (row.existingId && !row.overwriteApproved) continue;
    const base = sanitizeCandidateBase({
      ...row.data,
      joinedDate: row.data.joinedDate || new Date().toISOString().slice(0, 10),
      finalStatus: row.data.finalStatus || 'Joined',
      status: row.data.status || 'Joined',
    });
    if (!base.name || !base.department) continue;

    if (row.existingId && row.overwriteApproved) {
      const targetId = row.existingId;
      ops.push((batch) => {
        batch.update(doc(db, 'newly_joined', targetId), {
          ...base,
          outstandingDocs: clampStr(row.data.outstandingDocs ?? '', 500),
          updatedBy: actor.uid,
          updatedAt: serverTimestamp(),
        });
      });
      updatedCount++;
    } else {
      const newId = generateDocId('nj');
      ops.push((batch) => {
        batch.set(doc(db, 'newly_joined', newId), {
          ...base,
          sourceCandidateId: newId,
          outstandingDocs: clampStr(row.data.outstandingDocs ?? '', 500),
          transferredBy: actor.uid,
          transferredByName: clampStr(actor.displayName, 120),
          transferredAt: serverTimestamp(),
          createdBy: actor.uid,
          updatedBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      importedCount++;
    }
  }

  for (const row of payload.closedRows) {
    if (row.existingId && !row.overwriteApproved) continue;
    const base = sanitizeCandidateBase({
      ...row.data,
      finalStatus: row.data.finalStatus || 'Closed',
      status: 'Closed',
    });
    if (!base.name || !base.department) continue;
    const closureReason = clampStr(
      row.data.closureReason || row.data.finalStatus || row.data.finalRemarks || 'Imported Closed Applicant',
      500
    );

    if (row.existingId && row.overwriteApproved) {
      const targetId = row.existingId;
      ops.push((batch) => {
        batch.update(doc(db, 'closed_applicants', targetId), {
          closureReason,
          finalRemarks: base.finalRemarks,
          finalStatus: base.finalStatus,
          updatedBy: actor.uid,
          updatedAt: serverTimestamp(),
        });
      });
      updatedCount++;
    } else {
      const newId = generateDocId('cls');
      ops.push((batch) => {
        batch.set(doc(db, 'closed_applicants', newId), {
          ...base,
          sourceCandidateId: newId,
          closureReason,
          closedBy: actor.uid,
          closedByName: clampStr(actor.displayName, 120),
          closedAt: serverTimestamp(),
          isReopened: false,
          createdBy: actor.uid,
          updatedBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      importedCount++;
    }
  }

  for (const row of payload.criticalPositionRows) {
    if (row.existingId && !row.overwriteApproved) continue;
    const d = row.data;
    if (!d.position || !d.department) continue;
    const safeBalance = d.balance < 0 && !d.allowNegativeBalance ? 0 : d.balance;
    const cleanPos = {
      srNo: clampNum(d.srNo, 0, 1000000),
      position: clampStr(d.position, 160),
      department: clampStr(d.department, 120),
      project: clampStr(d.project, 140),
      requiredProcess: clampStr(d.requiredProcess, 100),
      required: clampNum(d.required, 0, 100000),
      balance: clampNum(safeBalance, -10000, 100000),
      cvDevelop: clampNum(d.cvDevelop, 0, 100000),
      cvSuitable: clampNum(d.cvSuitable, 0, 100000),
      cvPending: clampNum(d.cvPending, 0, 100000),
      cvShortlisted: clampNum(d.cvShortlisted, 0, 100000),
      pendingForInterview: clampNum(d.pendingForInterview, 0, 100000),
      cvRejected: clampNum(d.cvRejected, 0, 100000),
      startHiring: clampNum(d.startHiring, 0, 100000),
      forClientInterview: clampNum(d.forClientInterview, 0, 100000),
      pendingForInterviewByClient: clampNum(d.pendingForInterviewByClient, 0, 100000),
      rejected: clampNum(d.rejected, 0, 100000),
      recommendedToHire: clampNum(d.recommendedToHire, 0, 100000),
      underHiring: clampNum(d.underHiring, 0, 100000),
      arrivedJoined: clampNum(d.arrivedJoined, 0, 100000),
      droppedBackout: clampNum(d.droppedBackout, 0, 100000),
      status: clampStr(d.status || 'Open', 60),
      allowNegativeBalance: Boolean(d.allowNegativeBalance),
      nationalityRequirement: clampStr(d.nationalityRequirement, 80),
      yearsOfExperience: clampStr(d.yearsOfExperience, 60),
      genderPreference: clampStr(d.genderPreference, 40),
      jobDescription: clampStr(d.jobDescription, 4000),
      educationRequirement: clampStr(d.educationRequirement, 160),
      trainingCertificates: clampStr(d.trainingCertificates, 1000),
    };

    if (row.existingId && row.overwriteApproved) {
      const targetId = row.existingId;
      ops.push((batch) => {
        batch.update(doc(db, 'critical_positions', targetId), {
          ...cleanPos,
          updatedBy: actor.uid,
          updatedAt: serverTimestamp(),
        });
      });
      updatedCount++;
    } else {
      const newId = generateDocId('cpos');
      ops.push((batch) => {
        batch.set(doc(db, 'critical_positions', newId), {
          ...cleanPos,
          createdBy: actor.uid,
          updatedBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      importedCount++;
    }
  }

  if (canImportMasterData) {
    for (const md of payload.masterDataRows) {
      const cleanVal = clampStr(md.value, 160);
      if (!cleanVal) continue;
      const newId = generateDocId('md');
      ops.push((batch) => {
        batch.set(doc(db, 'master_data', newId), {
          category: md.category,
          value: cleanVal,
          code: '',
          active: true,
          sortOrder: 0,
          createdBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      importedCount++;
    }
  }

  try {
    for (let i = 0; i < ops.length; i += 350) {
      const slice = ops.slice(i, i + 350);
      const batch = writeBatch(db);
      for (const fn of slice) {
        fn(batch);
      }
      await batch.commit();
    }

    const summary = `Imported ${importedCount} new, updated ${updatedCount}, skipped ${payload.skippedDuplicates} duplicates, ${payload.errorCount} validation warnings.`;
    const jobId = generateDocId('imp');
    const logBatch = writeBatch(db);
    logBatch.set(doc(db, 'import_jobs', jobId), {
      fileName: clampStr(payload.fileName, 200),
      importedCount: importedCount + updatedCount,
      skippedDuplicates: clampNum(payload.skippedDuplicates, 0, 100000),
      errorCount: clampNum(payload.errorCount, 0, 100000),
      summary: clampStr(summary, 1500),
      importedBy: actor.uid,
      importedByName: clampStr(actor.displayName, 120),
      createdAt: serverTimestamp(),
    });
    logBatch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Excel Workbook Imported',
      module: 'Excel Import',
      recordId: jobId,
      recordRef: clampStr(payload.fileName, 160),
      previousValue: '',
      updatedValue: clampStr(summary, 1000),
      createdAt: serverTimestamp(),
    });
    await logBatch.commit();

    return { importedCount, updatedCount };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'import_jobs');
  }
}

// =========================================================================
// CV TRACKER OPERATIONS
// =========================================================================

function sanitizeOnlineWorkHistory(
  raw: unknown
): OnlineApplicationWorkEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 15)
    .map((item) => {
      const entry = (item && typeof item === 'object' ? item : {}) as Partial<OnlineApplicationWorkEntry>;
      return {
        companyName: clampStr(entry.companyName, 160),
        position: clampStr(entry.position, 160),
        country: clampStr(entry.country, 80),
        startDate: clampStr(entry.startDate, 40),
        endDate: clampStr(entry.endDate, 40),
      };
    })
    .filter(
      (entry) =>
        Boolean(entry.companyName) ||
        Boolean(entry.position) ||
        Boolean(entry.country) ||
        Boolean(entry.startDate) ||
        Boolean(entry.endDate)
    );
}

function sanitizeOnlineCertificationsList(
  raw: unknown
): OnlineApplicationCertificationEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 25)
    .map((item) => {
      const entry = (item && typeof item === 'object'
        ? item
        : {}) as Partial<OnlineApplicationCertificationEntry>;
      return {
        certificateType: clampStr(entry.certificateType, 160),
        certificateNo: clampStr(entry.certificateNo, 100),
        issuedDate: clampStr(entry.issuedDate, 40),
        expiryDate: clampStr(entry.expiryDate, 40),
        yearsAfterCertification: clampStr(entry.yearsAfterCertification, 40),
      };
    })
    .filter(
      (entry) =>
        Boolean(entry.certificateType) ||
        Boolean(entry.certificateNo) ||
        Boolean(entry.issuedDate) ||
        Boolean(entry.expiryDate) ||
        Boolean(entry.yearsAfterCertification)
    );
}

function sanitizeOnlineApplication(
  raw: unknown
): OnlineApplicationDetails | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const app = raw as Partial<OnlineApplicationDetails>;
  const clean: OnlineApplicationDetails = {
    formStartedAt: clampStr(app.formStartedAt, 60),
    formCompletedAt: clampStr(app.formCompletedAt, 60),
    preferredLanguage: clampStr(app.preferredLanguage, 40),
    currentLocation: clampStr(app.currentLocation, 160),
    homeCountryMobile: clampStr(app.homeCountryMobile, 60),
    gccKsaMobile: clampStr(app.gccKsaMobile, 60),
    whatsappImoNumber: clampStr(app.whatsappImoNumber, 80),
    highestQualification: clampStr(app.highestQualification, 140),
    majorIn: clampStr(app.majorIn, 140),
    graduationDate: clampStr(app.graduationDate, 60),
    schoolName: clampStr(app.schoolName, 200),
    heightCm: clampStr(app.heightCm, 20),
    weightKg: clampStr(app.weightKg, 20),
    iqamaStatus: clampStr(app.iqamaStatus, 100),
    needVisaForHiring: clampStr(app.needVisaForHiring, 60),
    noticePeriod: clampStr(app.noticePeriod, 100),
    sceRegistered: clampStr(app.sceRegistered, 40),
    sceDetails: clampStr(app.sceDetails, 200),
    certificationsAndTrainings: clampStr(app.certificationsAndTrainings, 1000),
    certificationsList: sanitizeOnlineCertificationsList(app.certificationsList),
    clientApprovals: clampStr(app.clientApprovals, 300),
    workHistory: sanitizeOnlineWorkHistory(app.workHistory),
    aramcoQaQcYears: clampStr(app.aramcoQaQcYears, 40),
    nonAramcoQaQcYears: clampStr(app.nonAramcoQaQcYears, 40),
    currentBasicSalary: clampStr(app.currentBasicSalary, 40),
    currentAccommodation: clampStr(app.currentAccommodation, 80),
    currentTransportation: clampStr(app.currentTransportation, 80),
    currentOtherAllowance: clampStr(app.currentOtherAllowance, 80),
    totalCurrentPackage: clampStr(app.totalCurrentPackage, 60),
    expectedBasicSalary: clampStr(app.expectedBasicSalary, 40),
    expectedHousingAllowance: clampStr(app.expectedHousingAllowance, 80),
    expectedOtherAllowance: clampStr(app.expectedOtherAllowance, 80),
    totalExpectedPackage: clampStr(app.totalExpectedPackage, 60),
    englishRating: clampStr(app.englishRating, 20),
    aramcoSapStatus: clampStr(app.aramcoSapStatus, 40),
    aramcoSapNumber: clampStr(app.aramcoSapNumber, 120),
    aramcoCbtStatus: clampStr(app.aramcoCbtStatus, 40),
    aramcoCbtDetails: clampStr(app.aramcoCbtDetails, 240),
    aramcoBlockedStatus: clampStr(app.aramcoBlockedStatus, 40),
    aramcoBlockedDetails: clampStr(app.aramcoBlockedDetails, 500),
    exVelosiEmployee: clampStr(app.exVelosiEmployee, 40),
    exVelosiBadgeNumber: clampStr(app.exVelosiBadgeNumber, 80),
    reasonLeavingVelosi: clampStr(app.reasonLeavingVelosi, 500),
    submittedFileNames: clampStr(app.submittedFileNames, 400),
    externalCvUrl: clampStr(app.externalCvUrl, 400),
    storageStatus: clampStr(app.storageStatus, 80),
  };
  return clean;
}

function sanitizeCVTrackerBase(input: Partial<CVTrackerBaseFields>): CVTrackerBaseFields {
  const m = { ...EMPTY_CV_TRACKER_FIELDS, ...input };
  const cleanOnlineApp = sanitizeOnlineApplication(m.onlineApplication);
  const base: CVTrackerBaseFields = {
    srNo: clampNum(m.srNo, 0, 1000000),
    submissionDate: clampStr(m.submissionDate, 40),
    saltNumber: clampStr(m.saltNumber, 80),
    candidateName: clampStr(m.candidateName, 160),
    positionApplied: clampStr(m.positionApplied, 160),
    positionLevel: clampStr(m.positionLevel, 80),
    departments: clampStr(m.departments, 500),
    priority: clampStr(m.priority, 60),
    nationality: clampStr(m.nationality, 80),
    birthday: clampStr(m.birthday, 40),
    age: clampStr(m.age, 20),
    totalYearsExperience: clampStr(m.totalYearsExperience, 60),
    education: clampStr(m.education, 240),
    email: clampStr(m.email, 160),
    contactNumber: clampStr(m.contactNumber, 200),
    driverLicense: clampStr(m.driverLicense, 80),
    recruiter: clampStr(m.recruiter, 120),
    sourceAgent: clampStr(m.sourceAgent, 120),
    recruitmentCvReviewResult: clampStr(m.recruitmentCvReviewResult, 120),
    coordinator: clampStr(m.coordinator, 600),
    recruitmentCvReviewRemarks: clampStr(m.recruitmentCvReviewRemarks, 1000),
    offerAcceptance: clampStr(m.offerAcceptance, 80),
    statusOfHiringProcess: clampStr(m.statusOfHiringProcess, 120),
    eta: clampStr(m.eta, 60),
    recruitmentInterviewResult: clampStr(m.recruitmentInterviewResult, 120),
    recruitmentInterviewSendCvTo: clampStr(m.recruitmentInterviewSendCvTo, 200),
    recruitmentInterviewRemarks: clampStr(m.recruitmentInterviewRemarks, 1000),
    departmentEvaluationResult: clampStr(m.departmentEvaluationResult, 120),
    departmentShortlistingDate: clampStr(m.departmentShortlistingDate, 60),
    deptInterviewDate: clampStr(m.deptInterviewDate, 60),
    timeStart: clampStr(m.timeStart, 40),
    timeEnd: clampStr(m.timeEnd, 40),
    interviewStatusDept: clampStr(m.interviewStatusDept, 120),
    interviewResultDateDept: clampStr(m.interviewResultDateDept, 200),
    interviewScheduledDate: clampStr(m.interviewScheduledDate, 200),
    interviewStatusClient: clampStr(m.interviewStatusClient, 120),
    interviewFeedbackDate: clampStr(m.interviewFeedbackDate, 120),
    candidateResultProvidedDate: clampStr(m.candidateResultProvidedDate, 60),
    jobOfferIssuedDate: clampStr(m.jobOfferIssuedDate, 60),
    offerStatus: clampStr(m.offerStatus, 100),
    offerFeedback: clampStr(m.offerFeedback, 1000),
    proceedToMobilization: clampStr(m.proceedToMobilization, 80),
    processingAgent: clampStr(m.processingAgent, 120),
    processDate: clampStr(m.processDate, 120),
    candidateFinalStatus: clampStr(m.candidateFinalStatus, 100),
    finalStatusDate: clampStr(m.finalStatusDate, 60),
    basicSalary: clampStr(m.basicSalary, 40),
    housing: clampStr(m.housing, 40),
    transportation: clampStr(m.transportation, 40),
    food: clampStr(m.food, 40),
    otherAllowance: clampStr(m.otherAllowance, 40),
    mobilizedCandidateId: clampStr(m.mobilizedCandidateId, 128),
    interviewQueueStatus: (
      m.interviewQueueStatus === 'Pending Arrangement' ||
      m.interviewQueueStatus === 'Confirmed' ||
      m.interviewQueueStatus === 'Completed'
        ? m.interviewQueueStatus
        : ''
    ) as InterviewQueueStatus,
    interviewType: (
      m.interviewType === 'Internal Interview' || m.interviewType === 'Client Interview'
        ? m.interviewType
        : ''
    ) as InterviewStageType,
    interviewMode: (
      m.interviewMode === 'Online' || m.interviewMode === 'Face-to-Face' ? m.interviewMode : ''
    ) as InterviewDeliveryMode,
    interviewLinkOrVenue: clampStr(m.interviewLinkOrVenue, 400),
    interviewClientName: clampStr(m.interviewClientName, 160),
    interviewArrangedBy: clampStr(m.interviewArrangedBy, 120),
    interviewArrangedAt: clampStr(m.interviewArrangedAt, 60),
    interviewRequestedBy: clampStr(m.interviewRequestedBy, 120),
    interviewNotes: clampStr(m.interviewNotes, 1000),
    interviewReminder2hSentAt: clampStr(m.interviewReminder2hSentAt, 60),
    interviewReminder2hSentBy: clampStr(m.interviewReminder2hSentBy, 160),
    interviewReminder2hSlotKey: clampStr(m.interviewReminder2hSlotKey, 120),
  };
  if (cleanOnlineApp) {
    base.onlineApplication = cleanOnlineApp;
  }
  return base;
}

export function mapCVTrackerDoc(id: string, data: Record<string, unknown>): CVTrackerRecord {
  const base = sanitizeCVTrackerBase(data as Partial<CVTrackerBaseFields>);
  return {
    id,
    ...base,
    createdBy: String(data.createdBy ?? ''),
    updatedBy: String(data.updatedBy ?? ''),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export async function createCVTrackerRecord(
  actor: UserProfile,
  input: Partial<CVTrackerBaseFields>
): Promise<string> {
  const id = generateDocId('cvt');
  const base = sanitizeCVTrackerBase(input);
  if (!base.candidateName) {
    throw new Error('Candidate Name is required.');
  }
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'cv_tracker', id), {
      ...base,
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'CV Added',
      module: 'CV Tracker',
      recordId: id,
      recordRef: clampStr(`${base.candidateName}${base.saltNumber ? ` (${base.saltNumber})` : ''}`, 160),
      previousValue: '',
      updatedValue: clampStr(`Dept: ${base.departments || '—'}, Pos: ${base.positionApplied || '—'}`, 1000),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `cv_tracker/${id}`);
  }
}

export async function submitOnlineCandidateApplication(
  input: Partial<CVTrackerBaseFields> & { onlineApplication: OnlineApplicationDetails }
): Promise<{ id: string; srNo: number }> {
  const id = generateDocId('cvt_app');
  let nextSrNo = 1;
  try {
    const topSnap = await getDocs(
      query(collection(db, 'cv_tracker'), orderBy('srNo', 'desc'), limit(1))
    );
    if (!topSnap.empty) {
      const topSr = Number((topSnap.docs[0].data() as { srNo?: unknown }).srNo ?? 0);
      if (Number.isFinite(topSr) && topSr >= 0) {
        nextSrNo = Math.round(topSr) + 1;
      }
    }
  } catch {
    nextSrNo = 0;
  }

  const base = sanitizeCVTrackerBase({
    ...input,
    srNo: nextSrNo,
    sourceAgent: input.sourceAgent || 'Online Application Form',
    recruitmentCvReviewResult: '',
  });
  if (!base.candidateName) {
    throw new Error('Full Name is required.');
  }

  const applicantActorId = 'online_applicant_portal';
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'cv_tracker', id), {
      ...base,
      createdBy: applicantActorId,
      updatedBy: applicantActorId,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: applicantActorId,
      userName: clampStr(base.candidateName, 120),
      userEmail: clampStr(base.email, 160),
      userRole: 'Candidate',
      action: 'Online Application Submitted',
      module: 'CV Tracker',
      recordId: id,
      recordRef: clampStr(`${base.candidateName} (${base.positionApplied || 'Applicant'})`, 160),
      previousValue: '',
      updatedValue: clampStr(
        `Applied via Online Form | Pos: ${base.positionApplied || '—'} | Iqama: ${base.onlineApplication?.iqamaStatus || '—'} | Aramco Blocked: ${base.onlineApplication?.aramcoBlockedStatus || 'No'}`,
        1000
      ),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return { id, srNo: nextSrNo };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `cv_tracker/${id}`);
  }
}

export async function updateCVTrackerRecord(
  actor: UserProfile,
  existing: CVTrackerRecord,
  updates: Partial<CVTrackerBaseFields>,
  editSection?: string
): Promise<void> {
  const base = sanitizeCVTrackerBase({ ...existing, ...updates });
  if (!base.candidateName) {
    throw new Error('Candidate Name is required.');
  }
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'cv_tracker', existing.id), {
      ...base,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: editSection ? `CV Updated (${editSection})` : 'CV Updated',
      module: 'CV Tracker',
      recordId: existing.id,
      recordRef: clampStr(`${base.candidateName}${base.saltNumber ? ` (${base.saltNumber})` : ''}`, 160),
      previousValue: clampStr(`Hiring: ${existing.statusOfHiringProcess || '—'}, Final: ${existing.candidateFinalStatus || '—'}`, 1000),
      updatedValue: clampStr(`Hiring: ${base.statusOfHiringProcess || '—'}, Offer: ${base.offerStatus || '—'}, Final: ${base.candidateFinalStatus || '—'}`, 1000),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `cv_tracker/${existing.id}`);
  }
}

export async function deleteCVTrackerRecord(
  actor: UserProfile,
  record: CVTrackerRecord
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'cv_tracker', record.id));
    await recordActivityLog(actor, {
      action: 'CV Record Deleted',
      module: 'CV Tracker',
      recordId: record.id,
      recordRef: `${record.candidateName}${record.saltNumber ? ` (${record.saltNumber})` : ''}`,
      previousValue: `Dept: ${record.departments}, Position: ${record.positionApplied}`,
      updatedValue: `Deleted by ${actor.role || 'Super Admin'}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `cv_tracker/${record.id}`);
  }
}

export async function mobilizeCVTrackerToUnderprocess(
  actor: UserProfile,
  record: CVTrackerRecord,
  nextSrNo: number
): Promise<string> {
  if (record.mobilizedCandidateId) {
    throw new Error('This CV Tracker candidate has already been mobilized to Underprocess.');
  }
  const candId = generateDocId('cand');
  const todayIso = new Date().toISOString().slice(0, 10);
  const startDate = record.candidateResultProvidedDate || record.processDate || todayIso;
  const inferredProcessMethod = (record.nationality || '').trim().toLowerCase().includes('saudi')
    ? 'Local Transfer'
    : '';
  const initialEta = inferredProcessMethod
    ? computeBaselineEta(
        { processMethod: inferredProcessMethod, interviewResultSentDate: startDate },
        todayIso
      ).etaDate
    : '';
  const candidateBase = sanitizeCandidateBase({
    srNo: nextSrNo,
    name: record.candidateName,
    nationality: record.nationality,
    department: getPrimaryDepartment(record.departments) || 'General',
    positionDisc: record.positionApplied,
    salt: record.saltNumber,
    source: record.sourceAgent,
    processMethod: inferredProcessMethod,
    processingAgent: record.processingAgent,
    interviewResultSentDate: startDate,
    tentativeTravelDate: initialEta,
    drivingLicense: record.driverLicense,
    finalRemarks: [record.offerFeedback, record.recruitmentInterviewRemarks].filter(Boolean).join(' | '),
    status: 'Active',
    finalStatus: 'Underprocess',
  });

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'candidates', candId), {
      ...candidateBase,
      recordStatus: 'Underprocess',
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const resolvedProceed =
      !record.proceedToMobilization ||
      record.proceedToMobilization.trim().toLowerCase().includes('pending')
        ? 'Yes'
        : record.proceedToMobilization;

    batch.update(doc(db, 'cv_tracker', record.id), {
      proceedToMobilization: resolvedProceed,
      processDate: record.processDate || todayIso,
      mobilizedCandidateId: candId,
      interviewQueueStatus: '',
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'candidate_history', generateDocId('hist')), {
      candidateId: candId,
      candidateName: candidateBase.name,
      eventType: 'Mobilized from CV Tracker',
      fromModule: 'CV Tracker',
      toModule: 'Underprocess',
      summary: clampStr(
        `Mobilized from CV Tracker SR #${record.srNo || '—'} (${record.positionApplied || 'General'}) by ${actor.displayName}.`,
        1000
      ),
      performedBy: actor.uid,
      performedByName: clampStr(actor.displayName, 120),
      createdAt: serverTimestamp(),
    });

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Candidate Mobilized',
      module: 'CV Tracker',
      recordId: candId,
      recordRef: clampStr(record.candidateName, 160),
      previousValue: clampStr(`CV Tracker SR #${record.srNo || '—'}`, 1000),
      updatedValue: clampStr(`Created in Underprocess (${candidateBase.department})`, 1000),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return candId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `candidates/${candId}`);
  }
}

export const PENDING_RECRUITMENT_MOBILIZATION_STATUS = 'Pending Recruitment Approval';

export async function requestCVTrackerMobilization(
  actor: UserProfile,
  record: CVTrackerRecord,
  notes: string
): Promise<void> {
  if (record.mobilizedCandidateId) {
    throw new Error('This candidate has already been mobilized to Underprocess.');
  }
  const todayIso = new Date().toISOString().slice(0, 10);
  const deptLabel = (actor.department || getPrimaryDepartment(record.departments) || 'Department').trim();
  const cleanNotes = notes.trim();
  const requestTag = cleanNotes
    ? `[Mobilization Requested by ${deptLabel} (${actor.displayName}) on ${todayIso}: ${cleanNotes}]`
    : `[Mobilization Requested by ${deptLabel} (${actor.displayName}) on ${todayIso}]`;
  const mergedFeedback = clampStr(
    [record.offerFeedback, requestTag].filter((v) => Boolean(v && v.trim())).join(' | '),
    1000
  );

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'cv_tracker', record.id), {
      proceedToMobilization: PENDING_RECRUITMENT_MOBILIZATION_STATUS,
      processDate: record.processDate || todayIso,
      offerFeedback: mergedFeedback,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Mobilization Requested',
      module: 'CV Tracker',
      recordId: record.id,
      recordRef: clampStr(record.candidateName, 160),
      previousValue: clampStr(`Proceed: ${record.proceedToMobilization || '—'}`, 1000),
      updatedValue: clampStr(
        `${PENDING_RECRUITMENT_MOBILIZATION_STATUS} (${deptLabel})${cleanNotes ? ` — ${cleanNotes}` : ''}`,
        1000
      ),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `cv_tracker/${record.id}`);
  }
}

export async function declineCVTrackerMobilizationRequest(
  actor: UserProfile,
  record: CVTrackerRecord,
  reason = ''
): Promise<void> {
  const todayIso = new Date().toISOString().slice(0, 10);
  const cleanReason = reason.trim();
  const declineTag = cleanReason
    ? `[Mobilization Request Declined by ${actor.displayName} on ${todayIso}: ${cleanReason}]`
    : `[Mobilization Request Declined by ${actor.displayName} on ${todayIso}]`;
  const mergedFeedback = clampStr(
    [record.offerFeedback, declineTag].filter((v) => Boolean(v && v.trim())).join(' | '),
    1000
  );

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'cv_tracker', record.id), {
      proceedToMobilization: '',
      offerFeedback: mergedFeedback,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Mobilization Request Declined',
      module: 'CV Tracker',
      recordId: record.id,
      recordRef: clampStr(record.candidateName, 160),
      previousValue: clampStr(PENDING_RECRUITMENT_MOBILIZATION_STATUS, 1000),
      updatedValue: clampStr(
        cleanReason ? `Declined: ${cleanReason}` : 'Declined by Recruitment',
        1000
      ),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `cv_tracker/${record.id}`);
  }
}

export const INTERVIEW_LINEUP_REQUEST_PREFIX = 'Interview Requested by Dept';

export type DeptInterviewMode = 'Online' | 'Face-to-Face';
export type CandidateInterviewType = 'Internal Interview' | 'Client Interview';

export function isPendingDeptInterviewArrangement(record: CVTrackerRecord): boolean {
  if (!isCandidateInInterviewQueue(record)) return false;
  return resolveCandidateInterviewQueueStatus(record) === 'Pending Arrangement';
}

export function parseDeptInterviewRequestMode(status: string): DeptInterviewMode {
  return (status || '').toLowerCase().includes('face') ? 'Face-to-Face' : 'Online';
}

export async function requestDepartmentInterviewLineup(
  actor: UserProfile,
  record: CVTrackerRecord,
  params: {
    interviewType?: CandidateInterviewType;
    interviewDate: string;
    timeStart: string;
    timeEnd?: string;
    interviewMode: DeptInterviewMode;
    clientName?: string;
    linkOrVenue?: string;
    notes?: string;
    initiatedByRecruitment?: boolean;
  }
): Promise<void> {
  const cleanDate = params.interviewDate.trim();
  const cleanStart = params.timeStart.trim();
  const cleanEnd = (params.timeEnd || '').trim();
  const cleanClient = (params.clientName || '').trim().toUpperCase();
  const cleanLinkOrVenue = (params.linkOrVenue || '').trim();
  const cleanNotes = (params.notes || '').trim();
  const interviewType: CandidateInterviewType = params.interviewType || 'Internal Interview';

  if (!cleanDate || !cleanStart) {
    throw new Error('Interview date and start time are required.');
  }

  const actorDept = (actor.department || '').trim();
  const deptLabel = clampStr(
    (params.initiatedByRecruitment
      ? getPrimaryDepartment(record.departments) || actorDept || 'Recruitment'
      : actorDept || getPrimaryDepartment(record.departments) || 'Department'
    ).trim(),
    120
  );
  const timeWindow = cleanEnd ? `${cleanStart} - ${cleanEnd}` : cleanStart;
  const isImmediateConfirm = Boolean(params.initiatedByRecruitment && cleanLinkOrVenue);
  const queueStatus: InterviewQueueStatus = isImmediateConfirm
    ? 'Confirmed'
    : 'Pending Arrangement';

  const legacyStatusLabel = isImmediateConfirm
    ? `Scheduled (${params.interviewMode})`
    : `${INTERVIEW_LINEUP_REQUEST_PREFIX} (${params.interviewMode})`;

  const requesterTag = clampStr(
    `${actorDept || 'Recruitment'} (${actor.displayName})`,
    120
  );

  const summaryParts = [
    `${interviewType} (${params.interviewMode})`,
    cleanClient && interviewType === 'Client Interview' ? `Client: ${cleanClient}` : '',
    `Date: ${cleanDate} at ${timeWindow}`,
    cleanLinkOrVenue ? `Link/Venue: ${cleanLinkOrVenue}` : '',
    cleanNotes ? `Notes: ${cleanNotes}` : '',
  ].filter(Boolean);
  const summaryNote = summaryParts.join(' · ');
  const lineupId = generateDocId('lineup');

  try {
    const batch = writeBatch(db);
    const updatePayload: Record<string, unknown> = {
      deptInterviewDate: clampStr(cleanDate, 40),
      timeStart: clampStr(cleanStart, 40),
      timeEnd: clampStr(cleanEnd, 40),
      interviewQueueStatus: queueStatus,
      interviewType,
      interviewMode: params.interviewMode,
      interviewLinkOrVenue: clampStr(cleanLinkOrVenue, 400),
      interviewClientName: clampStr(
        interviewType === 'Client Interview' ? cleanClient : '',
        160
      ),
      interviewRequestedBy: requesterTag,
      interviewNotes: clampStr(cleanNotes, 1000),
      interviewArrangedBy: isImmediateConfirm ? clampStr(actor.displayName, 120) : '',
      interviewArrangedAt: isImmediateConfirm ? new Date().toISOString() : '',
      interviewReminder2hSentAt: '',
      interviewReminder2hSentBy: '',
      interviewReminder2hSlotKey: '',
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    };

    if (interviewType === 'Client Interview') {
      updatePayload.interviewScheduledDate = clampStr(cleanDate, 40);
      updatePayload.interviewStatusClient = clampStr(
        isImmediateConfirm ? `Scheduled (${params.interviewMode})` : 'Pending Arrangement',
        120
      );
      if (cleanClient) {
        updatePayload.recruitmentInterviewSendCvTo = clampStr(cleanClient, 160);
      }
    } else {
      updatePayload.interviewStatusDept = clampStr(legacyStatusLabel, 120);
    }

    batch.update(doc(db, 'cv_tracker', record.id), updatePayload);

    batch.set(doc(db, 'cv_lineup_history', lineupId), {
      cvTrackerId: record.id,
      candidateName: clampStr(record.candidateName, 160),
      saltNumber: clampStr(record.saltNumber || '', 80),
      department: deptLabel,
      clientName: clampStr(
        interviewType === 'Client Interview'
          ? cleanClient || record.recruitmentInterviewSendCvTo || ''
          : '',
        160
      ),
      positionApplied: clampStr(record.positionApplied || '', 160),
      lineupDate: clampStr(cleanDate, 40),
      outcome: 'Interview Scheduled',
      rejectionReason: '',
      remarks: clampStr(summaryNote, 1000),
      linedUpByName: clampStr(actor.displayName, 120),
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: `${interviewType} Lined Up`,
      module: 'Candidate for Interview',
      recordId: record.id,
      recordRef: clampStr(record.candidateName, 160),
      previousValue: clampStr(record.interviewQueueStatus || 'CV Tracker', 1000),
      updatedValue: clampStr(`${queueStatus} · ${summaryNote}`, 1000),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `cv_tracker/${record.id}`);
  }
}

export async function confirmInterviewArrangement(
  actor: UserProfile,
  record: CVTrackerRecord,
  params: {
    interviewType: CandidateInterviewType;
    interviewDate: string;
    timeStart: string;
    timeEnd?: string;
    interviewMode: DeptInterviewMode;
    linkOrVenue: string;
    clientName?: string;
    notes?: string;
  }
): Promise<void> {
  const cleanDate = params.interviewDate.trim();
  const cleanStart = params.timeStart.trim();
  const cleanEnd = (params.timeEnd || '').trim();
  const cleanLinkOrVenue = params.linkOrVenue.trim();
  const cleanClient = (params.clientName || '').trim().toUpperCase();
  const cleanNotes = (params.notes || '').trim();

  if (!cleanDate || !cleanStart) {
    throw new Error('Interview date and start time are required.');
  }
  if (!cleanLinkOrVenue) {
    throw new Error(
      params.interviewMode === 'Online'
        ? 'Please enter the online meeting link or platform details.'
        : 'Please enter the interview venue or office location.'
    );
  }

  const timeWindow = cleanEnd ? `${cleanStart} - ${cleanEnd}` : cleanStart;
  const detail = [
    `Confirmed ${params.interviewType} (${params.interviewMode})`,
    cleanClient && params.interviewType === 'Client Interview' ? `Client: ${cleanClient}` : '',
    `Date: ${cleanDate} at ${timeWindow}`,
    `Link/Venue: ${cleanLinkOrVenue}`,
    cleanNotes ? `Notes: ${cleanNotes}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  try {
    const batch = writeBatch(db);
    const updatePayload: Record<string, unknown> = {
      deptInterviewDate: clampStr(cleanDate, 40),
      timeStart: clampStr(cleanStart, 40),
      timeEnd: clampStr(cleanEnd, 40),
      interviewQueueStatus: 'Confirmed',
      interviewType: params.interviewType,
      interviewMode: params.interviewMode,
      interviewLinkOrVenue: clampStr(cleanLinkOrVenue, 400),
      interviewClientName: clampStr(
        params.interviewType === 'Client Interview' ? cleanClient : '',
        160
      ),
      interviewArrangedBy: clampStr(actor.displayName, 120),
      interviewArrangedAt: new Date().toISOString(),
      interviewNotes: clampStr(cleanNotes, 1000),
      ...(record.deptInterviewDate !== cleanDate || record.timeStart !== cleanStart
        ? {
            interviewReminder2hSentAt: '',
            interviewReminder2hSentBy: '',
            interviewReminder2hSlotKey: '',
          }
        : {}),
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    };

    if (params.interviewType === 'Client Interview') {
      updatePayload.interviewScheduledDate = clampStr(cleanDate, 40);
      updatePayload.interviewStatusClient = clampStr(`Scheduled (${params.interviewMode})`, 120);
      if (cleanClient) {
        updatePayload.recruitmentInterviewSendCvTo = clampStr(cleanClient, 160);
      }
    } else {
      updatePayload.interviewStatusDept = clampStr(`Scheduled (${params.interviewMode})`, 120);
    }

    batch.update(doc(db, 'cv_tracker', record.id), updatePayload);

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Interview Confirmed',
      module: 'Candidate for Interview',
      recordId: record.id,
      recordRef: clampStr(record.candidateName, 160),
      previousValue: clampStr(resolveCandidateInterviewQueueStatus(record), 1000),
      updatedValue: clampStr(detail, 1000),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `cv_tracker/${record.id}`);
  }
}

export async function markInterviewCompleted(
  actor: UserProfile,
  record: CVTrackerRecord,
  notes = ''
): Promise<void> {
  const todayIso = new Date().toISOString().slice(0, 10);
  const interviewType = resolveCandidateInterviewType(record);
  const cleanNotes = notes.trim();
  const mergedNotes = clampStr(
    cleanNotes
      ? [record.interviewNotes, `Completed (${todayIso} by ${actor.displayName}): ${cleanNotes}`]
          .filter(Boolean)
          .join(' | ')
      : record.interviewNotes || `Completed on ${todayIso} by ${actor.displayName}`,
    1000
  );

  try {
    const batch = writeBatch(db);
    const updatePayload: Record<string, unknown> = {
      interviewQueueStatus: 'Completed',
      interviewNotes: mergedNotes,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    };

    if (interviewType === 'Client Interview') {
      updatePayload.interviewFeedbackDate = todayIso;
      updatePayload.interviewStatusClient = 'Interview Completed';
    } else {
      updatePayload.interviewResultDateDept = todayIso;
      updatePayload.interviewStatusDept = 'Interview Completed';
    }

    batch.update(doc(db, 'cv_tracker', record.id), updatePayload);

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Interview Marked Completed',
      module: 'Candidate for Interview',
      recordId: record.id,
      recordRef: clampStr(record.candidateName, 160),
      previousValue: clampStr(resolveCandidateInterviewQueueStatus(record), 1000),
      updatedValue: clampStr(
        `${interviewType} completed${cleanNotes ? ` — ${cleanNotes}` : ''}`,
        1000
      ),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `cv_tracker/${record.id}`);
  }
}

export async function advanceCandidateToClientInterview(
  actor: UserProfile,
  record: CVTrackerRecord,
  params: {
    clientName: string;
    interviewDate: string;
    timeStart: string;
    timeEnd?: string;
    interviewMode: DeptInterviewMode;
    linkOrVenue?: string;
    notes?: string;
    initiatedByRecruitment?: boolean;
  }
): Promise<void> {
  const cleanClient = params.clientName.trim().toUpperCase();
  const cleanDate = params.interviewDate.trim();
  const cleanStart = params.timeStart.trim();
  const cleanEnd = (params.timeEnd || '').trim();
  const cleanLinkOrVenue = (params.linkOrVenue || '').trim();
  const cleanNotes = (params.notes || '').trim();

  if (!cleanClient) {
    throw new Error('Client Name is required when advancing to Client Interview.');
  }
  if (!cleanDate || !cleanStart) {
    throw new Error('Client interview date and start time are required.');
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const timeWindow = cleanEnd ? `${cleanStart} - ${cleanEnd}` : cleanStart;
  const isImmediateConfirm = Boolean(params.initiatedByRecruitment && cleanLinkOrVenue);
  const queueStatus: InterviewQueueStatus = isImmediateConfirm
    ? 'Confirmed'
    : 'Pending Arrangement';

  const deptLabel = clampStr(
    (getPrimaryDepartment(record.departments) || actor.department || 'Department').trim(),
    120
  );
  const summaryNote = [
    `Advanced to Client Interview (${cleanClient}, ${params.interviewMode})`,
    `Date: ${cleanDate} at ${timeWindow}`,
    cleanLinkOrVenue ? `Link/Venue: ${cleanLinkOrVenue}` : '',
    cleanNotes ? `Notes: ${cleanNotes}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'cv_tracker', record.id), {
      interviewQueueStatus: queueStatus,
      interviewType: 'Client Interview',
      interviewMode: params.interviewMode,
      interviewClientName: clampStr(cleanClient, 160),
      recruitmentInterviewSendCvTo: clampStr(cleanClient, 160),
      deptInterviewDate: clampStr(cleanDate, 40),
      interviewScheduledDate: clampStr(cleanDate, 40),
      timeStart: clampStr(cleanStart, 40),
      timeEnd: clampStr(cleanEnd, 40),
      interviewLinkOrVenue: clampStr(cleanLinkOrVenue, 400),
      interviewNotes: clampStr(cleanNotes, 1000),
      interviewStatusDept: 'Passed — Client Interview',
      interviewResultDateDept: record.interviewResultDateDept || todayIso,
      interviewStatusClient: isImmediateConfirm
        ? `Scheduled (${params.interviewMode})`
        : 'Pending Arrangement',
      interviewRequestedBy: clampStr(`${actor.department || 'Recruitment'} (${actor.displayName})`, 120),
      interviewArrangedBy: isImmediateConfirm ? clampStr(actor.displayName, 120) : '',
      interviewArrangedAt: isImmediateConfirm ? new Date().toISOString() : '',
      interviewReminder2hSentAt: '',
      interviewReminder2hSentBy: '',
      interviewReminder2hSlotKey: '',
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'cv_lineup_history', generateDocId('lineup')), {
      cvTrackerId: record.id,
      candidateName: clampStr(record.candidateName, 160),
      saltNumber: clampStr(record.saltNumber || '', 80),
      department: deptLabel,
      clientName: clampStr(cleanClient, 160),
      positionApplied: clampStr(record.positionApplied || '', 160),
      lineupDate: clampStr(cleanDate, 40),
      outcome: 'Interview Scheduled',
      rejectionReason: '',
      remarks: clampStr(summaryNote, 1000),
      linedUpByName: clampStr(actor.displayName, 120),
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Advanced to Client Interview',
      module: 'Candidate for Interview',
      recordId: record.id,
      recordRef: clampStr(record.candidateName, 160),
      previousValue: 'Internal Interview',
      updatedValue: clampStr(summaryNote, 1000),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `cv_tracker/${record.id}`);
  }
}

export async function rescheduleCandidateInterview(
  actor: UserProfile,
  record: CVTrackerRecord,
  params: {
    interviewType: CandidateInterviewType;
    interviewDate: string;
    timeStart: string;
    timeEnd?: string;
    interviewMode: DeptInterviewMode;
    clientName?: string;
    linkOrVenue?: string;
    reason: string;
    initiatedByRecruitment?: boolean;
  }
): Promise<void> {
  const cleanDate = params.interviewDate.trim();
  const cleanStart = params.timeStart.trim();
  const cleanEnd = (params.timeEnd || '').trim();
  const cleanClient = (params.clientName || '').trim().toUpperCase();
  const cleanLinkOrVenue = (params.linkOrVenue || '').trim();
  const cleanReason = params.reason.trim();

  if (!cleanDate || !cleanStart) {
    throw new Error('New interview date and start time are required.');
  }
  if (!cleanReason) {
    throw new Error('Please enter a reason or note for rescheduling.');
  }

  const timeWindow = cleanEnd ? `${cleanStart} - ${cleanEnd}` : cleanStart;
  const isConfirmed = Boolean(params.initiatedByRecruitment && cleanLinkOrVenue);
  const queueStatus: InterviewQueueStatus = isConfirmed ? 'Confirmed' : 'Pending Arrangement';
  const deptLabel = clampStr(
    (getPrimaryDepartment(record.departments) || actor.department || 'Department').trim(),
    120
  );
  const summaryNote = [
    `Rescheduled ${params.interviewType} (${params.interviewMode}) to ${cleanDate} at ${timeWindow}`,
    cleanClient && params.interviewType === 'Client Interview' ? `Client: ${cleanClient}` : '',
    cleanLinkOrVenue ? `Link/Venue: ${cleanLinkOrVenue}` : '',
    `Reason: ${cleanReason}`,
  ]
    .filter(Boolean)
    .join(' · ');

  try {
    const batch = writeBatch(db);
    const updatePayload: Record<string, unknown> = {
      interviewQueueStatus: queueStatus,
      interviewType: params.interviewType,
      interviewMode: params.interviewMode,
      deptInterviewDate: clampStr(cleanDate, 40),
      timeStart: clampStr(cleanStart, 40),
      timeEnd: clampStr(cleanEnd, 40),
      interviewLinkOrVenue: clampStr(cleanLinkOrVenue, 400),
      interviewClientName: clampStr(
        params.interviewType === 'Client Interview' ? cleanClient : '',
        160
      ),
      interviewNotes: clampStr(cleanReason, 1000),
      interviewArrangedBy: isConfirmed ? clampStr(actor.displayName, 120) : '',
      interviewArrangedAt: isConfirmed ? new Date().toISOString() : '',
      interviewReminder2hSentAt: '',
      interviewReminder2hSentBy: '',
      interviewReminder2hSlotKey: '',
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    };

    if (params.interviewType === 'Client Interview') {
      updatePayload.interviewScheduledDate = clampStr(cleanDate, 40);
      updatePayload.interviewStatusClient = isConfirmed
        ? `Rescheduled (${params.interviewMode})`
        : 'Pending Arrangement';
      if (cleanClient) {
        updatePayload.recruitmentInterviewSendCvTo = clampStr(cleanClient, 160);
      }
    } else {
      updatePayload.interviewStatusDept = isConfirmed
        ? `Scheduled (${params.interviewMode})`
        : `${INTERVIEW_LINEUP_REQUEST_PREFIX} (${params.interviewMode})`;
    }

    batch.update(doc(db, 'cv_tracker', record.id), updatePayload);

    batch.set(doc(db, 'cv_lineup_history', generateDocId('lineup')), {
      cvTrackerId: record.id,
      candidateName: clampStr(record.candidateName, 160),
      saltNumber: clampStr(record.saltNumber || '', 80),
      department: deptLabel,
      clientName: clampStr(
        params.interviewType === 'Client Interview' ? cleanClient : '',
        160
      ),
      positionApplied: clampStr(record.positionApplied || '', 160),
      lineupDate: clampStr(cleanDate, 40),
      outcome: 'Interview Scheduled',
      rejectionReason: '',
      remarks: clampStr(summaryNote, 1000),
      linedUpByName: clampStr(actor.displayName, 120),
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Interview Rescheduled',
      module: 'Candidate for Interview',
      recordId: record.id,
      recordRef: clampStr(record.candidateName, 160),
      previousValue: clampStr(
        `${record.deptInterviewDate || '—'} ${record.timeStart || ''}`.trim(),
        1000
      ),
      updatedValue: clampStr(summaryNote, 1000),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `cv_tracker/${record.id}`);
  }
}

export async function rejectCandidateFromInterview(
  actor: UserProfile,
  record: CVTrackerRecord,
  remarks: string
): Promise<void> {
  const cleanRemarks = remarks.trim();
  if (!cleanRemarks) {
    throw new Error('Please enter rejection remarks before saving.');
  }

  const todayIso = new Date().toISOString().slice(0, 10);
  const interviewType = resolveCandidateInterviewType(record);
  const deptLabel = clampStr(
    (actor.department || getPrimaryDepartment(record.departments) || 'Department').trim(),
    120
  );
  const mergedRemarks = clampStr(
    [
      record.recruitmentInterviewRemarks,
      `[${interviewType} Rejected by ${deptLabel} (${actor.displayName}) on ${todayIso}: ${cleanRemarks}]`,
    ]
      .filter((v) => Boolean(v && v.trim()))
      .join(' | '),
    1000
  );

  try {
    const batch = writeBatch(db);
    const updatePayload: Record<string, unknown> = {
      interviewQueueStatus: '',
      interviewNotes: clampStr(cleanRemarks, 1000),
      recruitmentInterviewRemarks: mergedRemarks,
      departmentEvaluationResult: 'Rejected',
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    };

    if (interviewType === 'Client Interview') {
      updatePayload.interviewStatusClient = 'Rejected';
      updatePayload.interviewFeedbackDate = todayIso;
    } else {
      updatePayload.interviewStatusDept = 'Rejected';
      updatePayload.interviewResultDateDept = todayIso;
    }

    batch.update(doc(db, 'cv_tracker', record.id), updatePayload);

    batch.set(doc(db, 'cv_lineup_history', generateDocId('lineup')), {
      cvTrackerId: record.id,
      candidateName: clampStr(record.candidateName, 160),
      saltNumber: clampStr(record.saltNumber || '', 80),
      department: deptLabel,
      clientName: clampStr(
        interviewType === 'Client Interview'
          ? record.interviewClientName || record.recruitmentInterviewSendCvTo || ''
          : '',
        160
      ),
      positionApplied: clampStr(record.positionApplied || '', 160),
      lineupDate: todayIso,
      outcome: 'Rejected',
      rejectionReason: clampStr(cleanRemarks, 1000),
      remarks: clampStr(`Rejected during ${interviewType} by ${actor.displayName}.`, 1000),
      linedUpByName: clampStr(actor.displayName, 120),
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: `${interviewType} Rejected`,
      module: 'Candidate for Interview',
      recordId: record.id,
      recordRef: clampStr(record.candidateName, 160),
      previousValue: clampStr(resolveCandidateInterviewQueueStatus(record), 1000),
      updatedValue: clampStr(`Rejected: ${cleanRemarks}`, 1000),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `cv_tracker/${record.id}`);
  }
}

export async function cancelCandidateInterview(
  actor: UserProfile,
  record: CVTrackerRecord,
  reason = ''
): Promise<void> {
  const cleanReason = reason.trim();
  const interviewType = resolveCandidateInterviewType(record);
  const previousStatus = resolveCandidateInterviewQueueStatus(record);
  const todayIso = new Date().toISOString().slice(0, 10);
  const deptLabel = clampStr(
    (actor.department || '').trim() ||
      (record.departments || '').split(/[,/|]+/)[0]?.trim() ||
      'General',
    120
  );
  const actorScope = (actor.department || '').trim() || actor.role || 'User';
  const wasPendingMob =
    !record.mobilizedCandidateId &&
    (record.proceedToMobilization || '').trim().toLowerCase() ===
      PENDING_RECRUITMENT_MOBILIZATION_STATUS.toLowerCase();

  try {
    const batch = writeBatch(db);
    const updatePayload: Record<string, unknown> = {
      interviewQueueStatus: '',
      interviewType: '',
      interviewMode: '',
      interviewLinkOrVenue: '',
      interviewClientName: '',
      interviewArrangedBy: '',
      interviewArrangedAt: '',
      interviewRequestedBy: '',
      interviewNotes: '',
      interviewStatusDept: '',
      interviewStatusClient: '',
      deptInterviewDate: '',
      interviewScheduledDate: '',
      timeStart: '',
      timeEnd: '',
      interviewReminder2hSentAt: '',
      interviewReminder2hSentBy: '',
      interviewReminder2hSlotKey: '',
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    };

    if (wasPendingMob) {
      updatePayload.proceedToMobilization = '';
    }

    batch.update(doc(db, 'cv_tracker', record.id), updatePayload);

    batch.set(doc(db, 'cv_lineup_history', generateDocId('lineup')), {
      cvTrackerId: record.id,
      candidateName: clampStr(record.candidateName, 160),
      saltNumber: clampStr(record.saltNumber || '', 80),
      department: deptLabel,
      clientName: clampStr(
        interviewType === 'Client Interview'
          ? record.interviewClientName || record.recruitmentInterviewSendCvTo || ''
          : '',
        160
      ),
      positionApplied: clampStr(record.positionApplied || '', 160),
      lineupDate: todayIso,
      outcome: 'On Hold',
      rejectionReason: '',
      remarks: clampStr(
        cleanReason
          ? `${interviewType} cancelled by ${actor.displayName} (${actorScope}): ${cleanReason} — Returned to CV Tracker for future use.`
          : `${interviewType} cancelled by ${actor.displayName} (${actorScope}) — Returned to CV Tracker for future use.`,
        1000
      ),
      linedUpByName: clampStr(actor.displayName, 120),
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Interview Cancelled',
      module: 'Candidate for Interview',
      recordId: record.id,
      recordRef: clampStr(record.candidateName, 160),
      previousValue: clampStr(`${interviewType} (${previousStatus})`, 1000),
      updatedValue: clampStr(
        cleanReason
          ? `Cancelled & returned to CV Tracker: ${cleanReason}`
          : 'Cancelled & returned to active CV Tracker pool',
        1000
      ),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `cv_tracker/${record.id}`);
  }
}

export async function returnCandidateToCVTracker(
  actor: UserProfile,
  record: CVTrackerRecord,
  reason = ''
): Promise<void> {
  return cancelCandidateInterview(actor, record, reason);
}

export async function markDeptInterviewArranged(
  actor: UserProfile,
  record: CVTrackerRecord
): Promise<void> {
  const mode = resolveCandidateInterviewMode(record);
  const interviewType = resolveCandidateInterviewType(record);
  const timeWindow = [record.timeStart, record.timeEnd].filter(Boolean).join(' - ');
  const detail = [
    `${interviewType} (${mode}) arranged by ${actor.displayName}`,
    record.deptInterviewDate ? `Date: ${record.deptInterviewDate}` : '',
    timeWindow ? `Time: ${timeWindow}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

  try {
    const batch = writeBatch(db);

    batch.update(doc(db, 'cv_tracker', record.id), {
      interviewQueueStatus: 'Confirmed',
      interviewType,
      interviewMode: mode,
      interviewArrangedBy: clampStr(actor.displayName, 120),
      interviewArrangedAt: new Date().toISOString(),
      interviewStatusDept:
        interviewType === 'Internal Interview'
          ? `Scheduled (${mode})`
          : record.interviewStatusDept,
      interviewStatusClient:
        interviewType === 'Client Interview'
          ? `Scheduled (${mode})`
          : record.interviewStatusClient,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Interview Arranged',
      module: 'Candidate for Interview',
      recordId: record.id,
      recordRef: clampStr(record.candidateName, 160),
      previousValue: clampStr(record.interviewStatusDept || '', 1000),
      updatedValue: clampStr(detail, 1000),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `cv_tracker/${record.id}`);
  }
}

export async function markInterviewReminder2hSent(
  actor: UserProfile,
  record: CVTrackerRecord,
  meta: {
    slotKey: string;
    toAddr: string;
    ccAddr?: string;
    channelLabel: string;
  }
): Promise<string> {
  const sentAtIso = new Date().toISOString();
  const sentBy = clampStr(actor.email || actor.displayName || actor.uid, 160);
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'cv_tracker', record.id), {
      interviewReminder2hSentAt: clampStr(sentAtIso, 60),
      interviewReminder2hSentBy: sentBy,
      interviewReminder2hSlotKey: clampStr(meta.slotKey, 120),
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Interview 2h Reminder Sent',
      module: 'Candidate for Interview',
      recordId: record.id,
      recordRef: clampStr(record.candidateName, 160),
      previousValue: 'Pending 2h Reminder',
      updatedValue: clampStr(
        `${meta.channelLabel} | To: ${meta.toAddr || '—'}${meta.ccAddr ? ` | CC: ${meta.ccAddr}` : ''}`,
        1000
      ),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return sentAtIso;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `cv_tracker/${record.id}`);
  }
}

export const CV_TRACKER_SYNC_JOB_ID = 'cv_tracker_sync_2026_12_07';

export async function hasCompletedCVTrackerSync(
  syncJobId: string = CV_TRACKER_SYNC_JOB_ID
): Promise<boolean> {
  try {
    const snap = await getDoc(doc(db, 'import_jobs', syncJobId));
    return snap.exists();
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, `import_jobs/${syncJobId}`);
  }
}

export async function replaceCVTrackerDataset(
  actor: UserProfile,
  rows: Array<Partial<CVTrackerBaseFields>>,
  options?: {
    syncJobId?: string;
    force?: boolean;
    onProgress?: (phase: 'deleting' | 'inserting', completed: number, total: number) => void;
  }
): Promise<{ deletedCount: number; insertedCount: number; alreadySynced: boolean }> {
  const syncJobId = options?.syncJobId;
  if (!options?.force && syncJobId) {
    const alreadyDone = await hasCompletedCVTrackerSync(syncJobId);
    if (alreadyDone) {
      return { deletedCount: 0, insertedCount: 0, alreadySynced: true };
    }
  }

  let deletedCount = 0;
  let insertedCount = 0;

  try {
    // 1. Delete all existing records in cv_tracker in safe batches
    const existingSnap = await getDocs(collection(db, 'cv_tracker'));
    const existingDocs = existingSnap.docs;
    for (let i = 0; i < existingDocs.length; i += 350) {
      const slice = existingDocs.slice(i, i + 350);
      const batch = writeBatch(db);
      for (const d of slice) {
        batch.delete(d.ref);
      }
      await batch.commit();
      deletedCount += slice.length;
      options?.onProgress?.('deleting', deletedCount, existingDocs.length);
    }

    // 2. Insert all updated rows in safe batches
    const validRows = rows
      .map((row) => sanitizeCVTrackerBase(row))
      .filter((r) => Boolean(r.candidateName));

    for (let i = 0; i < validRows.length; i += 300) {
      const slice = validRows.slice(i, i + 300);
      const batch = writeBatch(db);
      slice.forEach((cleanCv, offset) => {
        const seq = i + offset + 1;
        const docId = `cvt_20261207_${String(seq).padStart(4, '0')}_${String(cleanCv.srNo || seq).padStart(4, '0')}`;
        batch.set(doc(db, 'cv_tracker', docId), {
          ...cleanCv,
          createdBy: actor.uid,
          updatedBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      });
      await batch.commit();
      insertedCount += slice.length;
      options?.onProgress?.('inserting', insertedCount, validRows.length);
    }

    // 3. Record completion marker & audit log
    const markerAlreadyExists = syncJobId ? await hasCompletedCVTrackerSync(syncJobId) : false;
    const jobId = syncJobId && !markerAlreadyExists ? syncJobId : generateDocId('imp');
    const summary = `Replaced CV Tracker dataset: deleted ${deletedCount} old records and loaded ${insertedCount} updated records.`;

    const logBatch = writeBatch(db);
    logBatch.set(doc(db, 'import_jobs', jobId), {
      fileName: clampStr(syncJobId || 'CV_Tracker_Dataset_Update', 200),
      importedCount: clampNum(insertedCount, 0, 100000),
      skippedDuplicates: 0,
      errorCount: 0,
      summary: clampStr(summary, 1500),
      importedBy: actor.uid,
      importedByName: clampStr(actor.displayName, 120),
      createdAt: serverTimestamp(),
    });
    logBatch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'CV Tracker Dataset Replaced',
      module: 'CV Tracker',
      recordId: jobId,
      recordRef: clampStr(`${insertedCount} CV Tracker records`, 160),
      previousValue: clampStr(`Deleted ${deletedCount} previous records`, 1000),
      updatedValue: clampStr(`Loaded ${insertedCount} updated CV Tracker records`, 1000),
      createdAt: serverTimestamp(),
    });
    await logBatch.commit();

    return { deletedCount, insertedCount, alreadySynced: false };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'cv_tracker');
  }
}

// =========================================================================
// CV LINEUP HISTORY OPERATIONS
// =========================================================================

function normalizeLineupOutcome(val: unknown): CVLineupOutcome {
  const str = String(val ?? '').trim();
  if ((CV_LINEUP_OUTCOMES as string[]).includes(str)) {
    return str as CVLineupOutcome;
  }
  return 'Lined Up';
}

export function mapCVLineupHistoryDoc(
  id: string,
  data: Record<string, unknown>
): CVLineupHistoryEntry {
  return {
    id,
    cvTrackerId: clampStr(data.cvTrackerId, 128),
    candidateName: clampStr(data.candidateName, 160),
    saltNumber: clampStr(data.saltNumber, 80),
    department: clampStr(data.department, 120),
    clientName: clampStr(data.clientName, 160),
    positionApplied: clampStr(data.positionApplied, 160),
    lineupDate: clampStr(data.lineupDate, 40),
    outcome: normalizeLineupOutcome(data.outcome),
    rejectionReason: clampStr(data.rejectionReason, 1000),
    remarks: clampStr(data.remarks, 1000),
    linedUpByName: clampStr(data.linedUpByName, 120),
    createdBy: String(data.createdBy ?? ''),
    updatedBy: String(data.updatedBy ?? ''),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export interface CVLineupHistoryInput {
  department: string;
  clientName: string;
  positionApplied: string;
  lineupDate: string;
  outcome: CVLineupOutcome;
  rejectionReason: string;
  remarks: string;
  updateActiveTracker?: boolean;
}

export async function createCVLineupHistoryEntry(
  actor: UserProfile,
  record: CVTrackerRecord,
  input: CVLineupHistoryInput
): Promise<string> {
  const department = clampStr(input.department, 120);
  const clientName = clampStr(input.clientName.trim().toUpperCase(), 160);
  const positionApplied = clampStr(input.positionApplied || record.positionApplied, 160);
  const lineupDate = clampStr(input.lineupDate || new Date().toISOString().slice(0, 10), 40);
  const outcome = normalizeLineupOutcome(input.outcome);
  const rejectionReason = clampStr(input.rejectionReason, 1000);
  const remarks = clampStr(input.remarks, 1000);

  if (!department) {
    throw new Error('Department is required for a lineup entry.');
  }
  if (outcome === 'Rejected' && !rejectionReason) {
    throw new Error('Please enter the reason of rejection so other departments can review it.');
  }

  const id = generateDocId('lnp');
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'cv_lineup_history', id), {
      cvTrackerId: record.id,
      candidateName: clampStr(record.candidateName, 160),
      saltNumber: clampStr(record.saltNumber, 80),
      department,
      clientName,
      positionApplied,
      lineupDate,
      outcome,
      rejectionReason,
      remarks,
      linedUpByName: clampStr(actor.displayName, 120),
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    if (input.updateActiveTracker) {
      const mergedDepartments = clampStr(
        formatDepartmentList([...parseDepartmentList(record.departments), department]),
        500
      );
      batch.update(doc(db, 'cv_tracker', record.id), {
        departments: mergedDepartments || department,
        positionApplied: positionApplied || record.positionApplied,
        updatedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Lineup History Added',
      module: 'CV Tracker',
      recordId: record.id,
      recordRef: clampStr(`${record.candidateName}${record.saltNumber ? ` (${record.saltNumber})` : ''}`, 160),
      previousValue: clampStr(`Dept: ${record.departments || '—'}`, 1000),
      updatedValue: clampStr(
        `Lineup: ${department}${clientName ? ` / ${clientName}` : ''} (${outcome})${rejectionReason ? ` — ${rejectionReason}` : ''}`,
        1000
      ),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `cv_lineup_history/${id}`);
  }
}

export async function updateCVLineupHistoryEntry(
  actor: UserProfile,
  existing: CVLineupHistoryEntry,
  input: Omit<CVLineupHistoryInput, 'updateActiveTracker'>
): Promise<void> {
  const department = clampStr(input.department, 120);
  const clientName = clampStr(input.clientName.trim().toUpperCase(), 160);
  const positionApplied = clampStr(input.positionApplied, 160);
  const lineupDate = clampStr(input.lineupDate || existing.lineupDate, 40);
  const outcome = normalizeLineupOutcome(input.outcome);
  const rejectionReason = clampStr(input.rejectionReason, 1000);
  const remarks = clampStr(input.remarks, 1000);

  if (!department) {
    throw new Error('Department is required for a lineup entry.');
  }
  if (outcome === 'Rejected' && !rejectionReason) {
    throw new Error('Please enter the reason of rejection so other departments can review it.');
  }

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'cv_lineup_history', existing.id), {
      department,
      clientName,
      positionApplied,
      lineupDate,
      outcome,
      rejectionReason,
      remarks,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Lineup History Updated',
      module: 'CV Tracker',
      recordId: existing.cvTrackerId,
      recordRef: clampStr(existing.candidateName, 160),
      previousValue: clampStr(`${existing.department}${existing.clientName ? ` / ${existing.clientName}` : ''}: ${existing.outcome}`, 1000),
      updatedValue: clampStr(
        `${department}${clientName ? ` / ${clientName}` : ''}: ${outcome}${rejectionReason ? ` — ${rejectionReason}` : ''}`,
        1000
      ),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `cv_lineup_history/${existing.id}`);
  }
}

export async function deleteCVLineupHistoryEntry(
  actor: UserProfile,
  entry: CVLineupHistoryEntry
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'cv_lineup_history', entry.id));
    await recordActivityLog(actor, {
      action: 'Lineup History Deleted',
      module: 'CV Tracker',
      recordId: entry.cvTrackerId,
      recordRef: entry.candidateName,
      previousValue: `${entry.department}${entry.clientName ? ` / ${entry.clientName}` : ''} (${entry.outcome})`,
      updatedValue: 'Deleted by Administrator',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `cv_lineup_history/${entry.id}`);
  }
}

// =========================================================================
// RECRUITMENT PLAN OPERATIONS
// =========================================================================

function sanitizeRecruitmentPlanBase(
  input: Partial<RecruitmentPlanBaseFields>
): RecruitmentPlanBaseFields {
  const m = { ...EMPTY_RECRUITMENT_PLAN_FIELDS, ...input };
  return {
    rowOrder: clampNum(m.rowOrder, 0, 1000000),
    srNo: clampStr(m.srNo, 20),
    saltNo: clampStr(m.saltNo, 160),
    dateReqRaised: clampStr(m.dateReqRaised, 80),
    department: clampStr(m.department || 'General', 120),
    saltPosition: clampStr(m.saltPosition, 200),
    actualPosition: clampStr(m.actualPosition, 200),
    contractNo: clampStr(m.contractNo, 120),
    name: clampStr(m.name, 160),
    status: clampStr(m.status, 80),
    joiningDate: clampStr(m.joiningDate, 60),
    badgeNo: clampStr(m.badgeNo, 60),
    remarks: clampStr(m.remarks, 500),
  };
}

export function mapRecruitmentPlanDoc(
  id: string,
  data: Record<string, unknown>
): RecruitmentPlanRecord {
  const base = sanitizeRecruitmentPlanBase(data as Partial<RecruitmentPlanBaseFields>);
  return {
    id,
    ...base,
    createdBy: String(data.createdBy ?? ''),
    updatedBy: String(data.updatedBy ?? ''),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export async function createRecruitmentPlanRecord(
  actor: UserProfile,
  input: Partial<RecruitmentPlanBaseFields>
): Promise<string> {
  const id = generateDocId('rplan');
  const base = sanitizeRecruitmentPlanBase(input);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'recruitment_plan', id), {
      ...base,
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Recruitment Plan Row Added',
      module: 'Recruitment Plan',
      recordId: id,
      recordRef: clampStr(
        base.contractNo || base.name || base.saltNo || `${base.department} #${base.rowOrder}`,
        160
      ),
      previousValue: '',
      updatedValue: clampStr(
        `Dept: ${base.department}, Status: ${base.status || 'Open'}${base.name ? `, Name: ${base.name}` : ''}`,
        1000
      ),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `recruitment_plan/${id}`);
  }
}

export async function createRecruitmentPlanSaltSlots(
  actor: UserProfile,
  rows: Array<Partial<RecruitmentPlanBaseFields>>
): Promise<number> {
  if (rows.length === 0) return 0;
  const first = sanitizeRecruitmentPlanBase(rows[0]);
  try {
    for (let i = 0; i < rows.length; i += 200) {
      const slice = rows.slice(i, i + 200);
      const batch = writeBatch(db);
      for (const row of slice) {
        const id = generateDocId('rplan');
        const base = sanitizeRecruitmentPlanBase(row);
        batch.set(doc(db, 'recruitment_plan', id), {
          ...base,
          createdBy: actor.uid,
          updatedBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    await recordActivityLog(actor, {
      action: 'SALT Added',
      module: 'Recruitment Plan',
      recordRef: clampStr(
        `${first.saltNo || first.department}${first.srNo ? ` (Sr No ${first.srNo})` : ''}`,
        160
      ),
      updatedValue: clampStr(
        `Dept: ${first.department}, SALT Position: ${first.saltPosition || '—'}, Slots: ${rows.length}`,
        1000
      ),
    });

    return rows.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'recruitment_plan');
  }
}

export async function updateRecruitmentPlanRecord(
  actor: UserProfile,
  existing: RecruitmentPlanRecord,
  updates: Partial<RecruitmentPlanBaseFields>
): Promise<void> {
  const base = sanitizeRecruitmentPlanBase({ ...existing, ...updates });
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'recruitment_plan', existing.id), {
      ...base,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Recruitment Plan Updated',
      module: 'Recruitment Plan',
      recordId: existing.id,
      recordRef: clampStr(
        base.contractNo || base.name || base.saltNo || `${base.department} #${base.rowOrder}`,
        160
      ),
      previousValue: clampStr(
        `Name: ${existing.name || 'Open'}, Status: ${existing.status || 'Open'}`,
        1000
      ),
      updatedValue: clampStr(
        `Name: ${base.name || 'Open'}, Status: ${base.status || 'Open'}`,
        1000
      ),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `recruitment_plan/${existing.id}`);
  }
}

export async function deleteRecruitmentPlanRecord(
  actor: UserProfile,
  record: RecruitmentPlanRecord
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'recruitment_plan', record.id));
    await recordActivityLog(actor, {
      action: 'Recruitment Plan Row Deleted',
      module: 'Recruitment Plan',
      recordId: record.id,
      recordRef: record.contractNo || record.name || `${record.department} #${record.rowOrder}`,
      previousValue: `Dept: ${record.department}, Name: ${record.name || 'Open'}`,
      updatedValue: 'Deleted by Administrator',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `recruitment_plan/${record.id}`);
  }
}

export async function seedRecruitmentPlanBaseline(
  actor: UserProfile,
  rows: RecruitmentPlanBaseFields[]
): Promise<number> {
  if (rows.length === 0) return 0;
  try {
    for (let i = 0; i < rows.length; i += 200) {
      const slice = rows.slice(i, i + 200);
      const batch = writeBatch(db);
      for (const row of slice) {
        const docId = `rp_${String(row.rowOrder).padStart(4, '0')}`;
        const base = sanitizeRecruitmentPlanBase(row);
        batch.set(doc(db, 'recruitment_plan', docId), {
          ...base,
          createdBy: actor.uid,
          updatedBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    await recordActivityLog(actor, {
      action: 'Recruitment Plan Baseline Synced',
      module: 'Recruitment Plan',
      recordRef: `${rows.length} contract slot rows`,
      updatedValue: 'Saved Recruitment Plan dataset to Cloud Firestore',
    });

    return rows.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'recruitment_plan');
  }
}

// =========================================================================
// MASTER HR RECORD OPERATIONS (ALL EMPLOYEES & TEMPORARY ID)
// =========================================================================

function sanitizeMasterHREmployeeBase(
  input: Partial<MasterHREmployeeBaseFields>
): MasterHREmployeeBaseFields {
  const m = { ...EMPTY_MASTER_HR_EMPLOYEE_FIELDS, ...input };
  return {
    rowOrder: clampNum(m.rowOrder, 0, 1000000),
    srNo: clampStr(m.srNo, 20),
    name: clampStr(m.name, 160),
    department: clampStr(m.department, 120),
    position: clampStr(m.position, 200),
    badgeNo: clampStr(m.badgeNo, 60),
    location: clampStr(m.location, 120),
    doj: clampStr(m.doj, 60),
    nationality: clampStr(m.nationality, 80),
    saltNumber: clampStr(m.saltNumber, 80),
    agent: clampStr(
      (m.agent && String(m.agent).trim()) || deriveMasterHRAgentFromVisa(String(m.visa ?? '')),
      120
    ),
    visa: clampStr(m.visa, 120),
    visaNumber: clampStr(m.visaNumber, 80),
    contractor: clampStr(m.contractor, 80),
    contractorDesc: clampStr(m.contractorDesc, 160),
    mobileNumber: clampStr(m.mobileNumber, 120),
    countryNumber: clampStr(m.countryNumber, 80),
    ksaNumber: clampStr(m.ksaNumber, 80),
    email: clampStr(m.email, 160),
    companyEmail: clampStr(m.companyEmail, 160),
    temporaryPassword: clampStr(m.temporaryPassword, 100),
    manager: clampStr(m.manager, 120),
    costCenter: clampStr(m.costCenter, 60),
    managerEmail: clampStr(m.managerEmail, 160),
    iqamaNumber: clampStr(m.iqamaNumber, 60),
    iqamaProfession: clampStr(m.iqamaProfession, 120),
    iqamaExpiryDate: clampStr(m.iqamaExpiryDate, 60),
    address: clampStr(m.address, 300),
    shortAddress: clampStr(m.shortAddress, 120),
    remarks: clampStr(m.remarks, 500),
    probationRenewed: clampStr(m.probationRenewed, 120),
    probation15DaySentAt: clampStr(m.probation15DaySentAt, 60),
    probation15DaySentBy: clampStr(m.probation15DaySentBy, 160),
  };
}

export function mapMasterHREmployeeDoc(
  id: string,
  data: Record<string, unknown>
): MasterHREmployeeRecord {
  const base = sanitizeMasterHREmployeeBase(data as Partial<MasterHREmployeeBaseFields>);
  return {
    id,
    ...base,
    createdBy: String(data.createdBy ?? ''),
    updatedBy: String(data.updatedBy ?? ''),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export async function createMasterHREmployeeRecord(
  actor: UserProfile,
  input: Partial<MasterHREmployeeBaseFields>
): Promise<string> {
  const id = generateDocId('mhemp');
  const base = sanitizeMasterHREmployeeBase(input);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'master_hr_employees', id), {
      ...base,
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Master HR Employee Added',
      module: 'Master HR Record',
      recordId: id,
      recordRef: clampStr(
        base.name || base.badgeNo || `Emp #${base.srNo || base.rowOrder}`,
        160
      ),
      previousValue: '',
      updatedValue: clampStr(
        `Dept: ${base.department || '—'}, Badge: ${base.badgeNo || '—'}, Pos: ${base.position || '—'}`,
        1000
      ),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `master_hr_employees/${id}`);
  }
}

export async function updateMasterHREmployeeRecord(
  actor: UserProfile,
  existing: MasterHREmployeeRecord,
  updates: Partial<MasterHREmployeeBaseFields>
): Promise<void> {
  const base = sanitizeMasterHREmployeeBase({ ...existing, ...updates });
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'master_hr_employees', existing.id), {
      ...base,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Master HR Employee Updated',
      module: 'Master HR Record',
      recordId: existing.id,
      recordRef: clampStr(
        base.name || base.badgeNo || `Emp #${base.srNo || base.rowOrder}`,
        160
      ),
      previousValue: clampStr(
        `Dept: ${existing.department || '—'}, Badge: ${existing.badgeNo || '—'}`,
        1000
      ),
      updatedValue: clampStr(
        `Dept: ${base.department || '—'}, Badge: ${base.badgeNo || '—'}`,
        1000
      ),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `master_hr_employees/${existing.id}`);
  }
}

export async function deleteMasterHREmployeeRecord(
  actor: UserProfile,
  record: MasterHREmployeeRecord
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'master_hr_employees', record.id));
    await recordActivityLog(actor, {
      action: 'Master HR Employee Deleted',
      module: 'Master HR Record',
      recordId: record.id,
      recordRef: record.name || record.badgeNo || `Emp #${record.srNo || record.rowOrder}`,
      previousValue: `Dept: ${record.department || '—'}, Badge: ${record.badgeNo || '—'}`,
      updatedValue: 'Deleted by Administrator',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `master_hr_employees/${record.id}`);
  }
}

export async function markMasterHRProbationSentBatch(
  actor: UserProfile,
  records: MasterHREmployeeRecord[],
  meta: {
    departmentLabel: string;
    toAddr: string;
    ccAddr?: string;
    channelLabel: string;
  }
): Promise<string> {
  if (records.length === 0) return '';
  const sentAtIso = new Date().toISOString();
  const sentBy = clampStr(actor.email || actor.displayName || actor.uid, 160);
  try {
    for (let i = 0; i < records.length; i += 200) {
      const slice = records.slice(i, i + 200);
      const batch = writeBatch(db);
      for (const rec of slice) {
        batch.update(doc(db, 'master_hr_employees', rec.id), {
          probation15DaySentAt: clampStr(sentAtIso, 60),
          probation15DaySentBy: sentBy,
          updatedBy: actor.uid,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    await recordActivityLog(actor, {
      action: 'Probation 15-Day Reminder Sent',
      module: 'Master HR Record',
      recordId: records.length === 1 ? records[0].id : 'probation_batch',
      recordRef: clampStr(
        `${meta.departmentLabel} (${records.length} employee${records.length === 1 ? '' : 's'})`,
        160
      ),
      previousValue: 'Pending 15-Day Alert',
      updatedValue: clampStr(
        `${meta.channelLabel} | To: ${meta.toAddr || '—'}${meta.ccAddr ? ` | CC: ${meta.ccAddr}` : ''} | Employees: ${records
          .map((r) => r.name || r.badgeNo || r.srNo)
          .slice(0, 12)
          .join(', ')}`,
        1000
      ),
    });

    return sentAtIso;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, 'master_hr_employees');
  }
}

export async function updateMasterHRProbationRenewed(
  actor: UserProfile,
  record: MasterHREmployeeRecord,
  renewedStatus: string
): Promise<void> {
  const cleanStatus = clampStr(renewedStatus, 120);
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'master_hr_employees', record.id), {
      probationRenewed: cleanStatus,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: cleanStatus ? 'Probation Marked Renewed' : 'Probation Renewal Cleared',
      module: 'Master HR Record',
      recordId: record.id,
      recordRef: clampStr(
        record.name || record.badgeNo || `Emp #${record.srNo || record.rowOrder}`,
        160
      ),
      previousValue: clampStr(record.probationRenewed || 'Pending', 1000),
      updatedValue: clampStr(cleanStatus || 'Pending', 1000),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `master_hr_employees/${record.id}`);
  }
}

export async function seedMasterHREmployeesBaseline(
  actor: UserProfile,
  rows: MasterHREmployeeBaseFields[]
): Promise<number> {
  if (rows.length === 0) return 0;
  try {
    for (let i = 0; i < rows.length; i += 200) {
      const slice = rows.slice(i, i + 200);
      const batch = writeBatch(db);
      for (const row of slice) {
        const docId = `mhemp_${String(row.rowOrder).padStart(5, '0')}`;
        const base = sanitizeMasterHREmployeeBase(row);
        batch.set(doc(db, 'master_hr_employees', docId), {
          ...base,
          createdBy: actor.uid,
          updatedBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    await recordActivityLog(actor, {
      action: 'Master HR All Employees Synced',
      module: 'Master HR Record',
      recordRef: `${rows.length} employee rows`,
      updatedValue: 'Saved Master HR All Employees roster to Cloud Firestore',
    });

    return rows.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'master_hr_employees');
  }
}

function sanitizeMasterHRTempIdBase(
  input: Partial<MasterHRTempIdBaseFields>
): MasterHRTempIdBaseFields {
  const m = { ...EMPTY_MASTER_HR_TEMP_ID_FIELDS, ...input };
  return {
    rowOrder: clampNum(m.rowOrder, 0, 1000000),
    srNo: clampStr(m.srNo, 20),
    name: clampStr(m.name, 160),
    department: clampStr(m.department, 120),
    position: clampStr(m.position, 200),
    badgeNo: clampStr(m.badgeNo, 60),
    project: clampStr(m.project, 160),
    dojArrivalDate: clampStr(m.dojArrivalDate, 60),
    nationality: clampStr(m.nationality, 80),
    contractor: clampStr(m.contractor, 120),
    contactNumber: clampStr(m.contactNumber, 120),
    email: clampStr(m.email, 160),
    companyEmail: clampStr(m.companyEmail, 160),
    temporaryPassword: clampStr(m.temporaryPassword, 100),
    manager: clampStr(m.manager, 120),
    costCenter: clampStr(m.costCenter, 60),
    managerEmail: clampStr(m.managerEmail, 160),
  };
}

export function mapMasterHRTempIdDoc(
  id: string,
  data: Record<string, unknown>
): MasterHRTempIdRecord {
  const base = sanitizeMasterHRTempIdBase(data as Partial<MasterHRTempIdBaseFields>);
  return {
    id,
    ...base,
    createdBy: String(data.createdBy ?? ''),
    updatedBy: String(data.updatedBy ?? ''),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export async function createMasterHRTempIdRecord(
  actor: UserProfile,
  input: Partial<MasterHRTempIdBaseFields>
): Promise<string> {
  const id = generateDocId('mhtemp');
  const base = sanitizeMasterHRTempIdBase(input);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'master_hr_temp_ids', id), {
      ...base,
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Master HR Temporary ID Added',
      module: 'Master HR Record',
      recordId: id,
      recordRef: clampStr(
        base.name || base.badgeNo || `Temp #${base.srNo || base.rowOrder}`,
        160
      ),
      previousValue: '',
      updatedValue: clampStr(
        `Dept: ${base.department || '—'}, Temp Badge: ${base.badgeNo || '—'}, Project: ${base.project || '—'}`,
        1000
      ),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `master_hr_temp_ids/${id}`);
  }
}

export async function updateMasterHRTempIdRecord(
  actor: UserProfile,
  existing: MasterHRTempIdRecord,
  updates: Partial<MasterHRTempIdBaseFields>
): Promise<void> {
  const base = sanitizeMasterHRTempIdBase({ ...existing, ...updates });
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'master_hr_temp_ids', existing.id), {
      ...base,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Master HR Temporary ID Updated',
      module: 'Master HR Record',
      recordId: existing.id,
      recordRef: clampStr(
        base.name || base.badgeNo || `Temp #${base.srNo || base.rowOrder}`,
        160
      ),
      previousValue: clampStr(
        `Dept: ${existing.department || '—'}, Badge: ${existing.badgeNo || '—'}`,
        1000
      ),
      updatedValue: clampStr(
        `Dept: ${base.department || '—'}, Badge: ${base.badgeNo || '—'}`,
        1000
      ),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `master_hr_temp_ids/${existing.id}`);
  }
}

export async function deleteMasterHRTempIdRecord(
  actor: UserProfile,
  record: MasterHRTempIdRecord
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'master_hr_temp_ids', record.id));
    await recordActivityLog(actor, {
      action: 'Master HR Temporary ID Deleted',
      module: 'Master HR Record',
      recordId: record.id,
      recordRef: record.name || record.badgeNo || `Temp #${record.srNo || record.rowOrder}`,
      previousValue: `Dept: ${record.department || '—'}, Badge: ${record.badgeNo || '—'}`,
      updatedValue: 'Deleted by Administrator',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `master_hr_temp_ids/${record.id}`);
  }
}

export async function seedMasterHRTempIdsBaseline(
  actor: UserProfile,
  rows: MasterHRTempIdBaseFields[]
): Promise<number> {
  if (rows.length === 0) return 0;
  try {
    for (let i = 0; i < rows.length; i += 200) {
      const slice = rows.slice(i, i + 200);
      const batch = writeBatch(db);
      for (const row of slice) {
        const docId = `mhtemp_${String(row.rowOrder).padStart(5, '0')}`;
        const base = sanitizeMasterHRTempIdBase(row);
        batch.set(doc(db, 'master_hr_temp_ids', docId), {
          ...base,
          createdBy: actor.uid,
          updatedBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    await recordActivityLog(actor, {
      action: 'Master HR Temporary ID Synced',
      module: 'Master HR Record',
      recordRef: `${rows.length} temporary ID rows`,
      updatedValue: 'Saved Master HR Temporary ID roster to Cloud Firestore',
    });

    return rows.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'master_hr_temp_ids');
  }
}

function sanitizeDepartmentDirectoryBase(
  input: Partial<DepartmentDirectoryBaseFields>
): DepartmentDirectoryBaseFields {
  const m = { ...EMPTY_DEPARTMENT_DIRECTORY_FIELDS, ...input };
  const rawRole = String(m.role ?? '').trim() as DepartmentMemberRole;
  const role: DepartmentMemberRole = DEPARTMENT_MEMBER_ROLES.includes(rawRole)
    ? rawRole
    : 'Member';
  return {
    rowOrder: clampNum(m.rowOrder, 0, 1000000),
    srNo: clampStr(m.srNo, 20),
    department: clampStr(m.department, 120),
    role,
    name: clampStr(m.name, 160),
    email: clampStr(m.email, 160),
    notes: clampStr(m.notes, 500),
  };
}

export function mapDepartmentDirectoryDoc(
  id: string,
  data: Record<string, unknown>
): DepartmentDirectoryRecord {
  const base = sanitizeDepartmentDirectoryBase(
    data as Partial<DepartmentDirectoryBaseFields>
  );
  return {
    id,
    ...base,
    createdBy: String(data.createdBy ?? ''),
    updatedBy: String(data.updatedBy ?? ''),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export async function createDepartmentDirectoryRecord(
  actor: UserProfile,
  input: Partial<DepartmentDirectoryBaseFields>
): Promise<string> {
  const id = generateDocId('dept');
  const base = sanitizeDepartmentDirectoryBase(input);
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'department_directory', id), {
      ...base,
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Department Contact Added',
      module: 'Department',
      recordId: id,
      recordRef: clampStr(`${base.department} · ${base.name}`, 160),
      previousValue: '',
      updatedValue: clampStr(
        `Role: ${base.role}, Email: ${base.email || '—'}`,
        1000
      ),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `department_directory/${id}`);
  }
}

export async function updateDepartmentDirectoryRecord(
  actor: UserProfile,
  existing: DepartmentDirectoryRecord,
  updates: Partial<DepartmentDirectoryBaseFields>
): Promise<void> {
  const base = sanitizeDepartmentDirectoryBase({ ...existing, ...updates });
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'department_directory', existing.id), {
      ...base,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Department Contact Updated',
      module: 'Department',
      recordId: existing.id,
      recordRef: clampStr(`${base.department} · ${base.name}`, 160),
      previousValue: clampStr(
        `Dept: ${existing.department}, Role: ${existing.role}, Email: ${existing.email}`,
        1000
      ),
      updatedValue: clampStr(
        `Dept: ${base.department}, Role: ${base.role}, Email: ${base.email}`,
        1000
      ),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.UPDATE,
      `department_directory/${existing.id}`
    );
  }
}

export async function deleteDepartmentDirectoryRecord(
  actor: UserProfile,
  record: DepartmentDirectoryRecord
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'department_directory', record.id));
    await recordActivityLog(actor, {
      action: 'Department Contact Deleted',
      module: 'Department',
      recordId: record.id,
      recordRef: `${record.department} · ${record.name}`,
      previousValue: `Role: ${record.role}, Email: ${record.email}`,
      updatedValue: `Deleted by ${actor.role}`,
    });
  } catch (error) {
    handleFirestoreError(
      error,
      OperationType.DELETE,
      `department_directory/${record.id}`
    );
  }
}

export async function seedDepartmentDirectoryBaseline(
  actor: UserProfile,
  rows: DepartmentDirectoryBaseFields[]
): Promise<number> {
  if (rows.length === 0) return 0;
  try {
    for (let i = 0; i < rows.length; i += 200) {
      const slice = rows.slice(i, i + 200);
      const batch = writeBatch(db);
      for (const row of slice) {
        const docId = `dept_${String(row.rowOrder).padStart(4, '0')}`;
        const base = sanitizeDepartmentDirectoryBase(row);
        batch.set(doc(db, 'department_directory', docId), {
          ...base,
          createdBy: actor.uid,
          updatedBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
    }

    await recordActivityLog(actor, {
      action: 'Department Directory Seeded',
      module: 'Department',
      recordRef: `${rows.length} contacts`,
      updatedValue: 'Saved initial Department stakeholder directory to Cloud Firestore',
    });

    return rows.length;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'department_directory');
  }
}

// =========================================================================
// SAMPLE DYNAMIC TABLES MODULE SERVICES
// =========================================================================

const VALID_SAMPLE_COL_TYPES = new Set<SampleColumnType>([
  'text',
  'number',
  'date',
  'link',
  'lookup',
]);

function sanitizeSampleColumns(rawCols: unknown): SampleColumnDef[] {
  const list = Array.isArray(rawCols) ? rawCols : [];
  const cleaned: SampleColumnDef[] = [];
  const seenIds = new Set<string>();

  for (let i = 0; i < list.length && cleaned.length < 30; i++) {
    const item = list[i] as Partial<SampleColumnDef> | undefined;
    if (!item || typeof item !== 'object') continue;
    const rawId = clampStr(item.id || `col_${i + 1}`, 64).replace(/[^a-zA-Z0-9_-]/g, '_');
    const id = rawId && !seenIds.has(rawId) ? rawId : `col_${i + 1}_${cleaned.length}`;
    seenIds.add(id);

    const label = clampStr(item.label || `Column ${cleaned.length + 1}`, 100);
    const type: SampleColumnType = VALID_SAMPLE_COL_TYPES.has(item.type as SampleColumnType)
      ? (item.type as SampleColumnType)
      : 'text';

    const col: SampleColumnDef = { id, label, type };
    if (item.sourceTableId) col.sourceTableId = clampStr(item.sourceTableId, 128);
    if (item.sourceColId) col.sourceColId = clampStr(item.sourceColId, 64);
    if (item.localMatchColId) col.localMatchColId = clampStr(item.localMatchColId, 64);
    if (item.sourceMatchColId) col.sourceMatchColId = clampStr(item.sourceMatchColId, 64);
    if (item.sourceReturnColId) col.sourceReturnColId = clampStr(item.sourceReturnColId, 64);

    cleaned.push(col);
  }

  if (cleaned.length === 0) {
    cleaned.push({ id: 'col_a', label: 'Name', type: 'text' });
  }
  return cleaned;
}

function sanitizeSampleTableBase(
  input: Partial<SampleTableBaseFields>
): SampleTableBaseFields {
  const tableKind: SampleTableKind = input.tableKind === 'sub' ? 'sub' : 'main';
  return {
    name: clampStr(input.name || 'Untitled Table', 120),
    tableKind,
    parentTableId: tableKind === 'sub' ? clampStr(input.parentTableId ?? '', 128) : '',
    description: clampStr(input.description ?? '', 400),
    department: clampStr(input.department ?? '', 120),
    columns: sanitizeSampleColumns(input.columns),
  };
}

function sanitizeSampleCells(rawCells: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!rawCells || typeof rawCells !== 'object') return out;
  const entries = Object.entries(rawCells as Record<string, unknown>);
  for (const [k, v] of entries) {
    if (Object.keys(out).length >= 30) break;
    const key = clampStr(k, 64);
    if (!key) continue;
    out[key] = clampStr(v ?? '', 500);
  }
  return out;
}

export function mapSampleTableDoc(
  id: string,
  data: Record<string, unknown>
): SampleTableRecord {
  const base = sanitizeSampleTableBase(data as Partial<SampleTableBaseFields>);
  return {
    id,
    ...base,
    createdBy: String(data.createdBy ?? ''),
    updatedBy: String(data.updatedBy ?? ''),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export function mapSampleRowDoc(
  id: string,
  data: Record<string, unknown>
): SampleTableRowRecord {
  return {
    id,
    tableId: clampStr(data.tableId, 128),
    rowOrder: clampNum(data.rowOrder, 0, 1000000),
    cells: sanitizeSampleCells(data.cells),
    createdBy: String(data.createdBy ?? ''),
    updatedBy: String(data.updatedBy ?? ''),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export async function createSampleTable(
  actor: UserProfile,
  input: Partial<SampleTableBaseFields>
): Promise<string> {
  const id = generateDocId('stbl');
  const ownerDept = clampStr(
    input.department?.trim() || actor.department?.trim() || 'Recruitment',
    120
  );
  const base = sanitizeSampleTableBase({ ...input, department: ownerDept });
  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'sample_tables', id), {
      ...base,
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Sample Table Created',
      module: 'Sample',
      recordId: id,
      recordRef: clampStr(base.name, 160),
      previousValue: '',
      updatedValue: clampStr(
        `${base.tableKind === 'main' ? 'Main Table' : 'Sub Table'} (${base.columns.length} columns)`,
        1000
      ),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `sample_tables/${id}`);
  }
}

export async function updateSampleTable(
  actor: UserProfile,
  existing: SampleTableRecord,
  updates: Partial<SampleTableBaseFields>
): Promise<void> {
  const preservedDept = clampStr(
    updates.department?.trim() || existing.department?.trim() || actor.department?.trim() || 'Recruitment',
    120
  );
  const base = sanitizeSampleTableBase({ ...existing, ...updates, department: preservedDept });
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'sample_tables', existing.id), {
      ...base,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Sample Table Updated',
      module: 'Sample',
      recordId: existing.id,
      recordRef: clampStr(base.name, 160),
      previousValue: clampStr(
        `${existing.name} (${existing.columns.length} cols)`,
        1000
      ),
      updatedValue: clampStr(
        `${base.name} (${base.columns.length} cols)`,
        1000
      ),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `sample_tables/${existing.id}`);
  }
}

export async function deleteSampleTable(
  actor: UserProfile,
  table: SampleTableRecord,
  tableRows: SampleTableRowRecord[]
): Promise<void> {
  try {
    const rowIds = tableRows.map((r) => r.id);
    for (let i = 0; i < rowIds.length; i += 350) {
      const slice = rowIds.slice(i, i + 350);
      const batch = writeBatch(db);
      for (const rowId of slice) {
        batch.delete(doc(db, 'sample_rows', rowId));
      }
      await batch.commit();
    }

    await deleteDoc(doc(db, 'sample_tables', table.id));
    await recordActivityLog(actor, {
      action: 'Sample Table Deleted',
      module: 'Sample',
      recordId: table.id,
      recordRef: table.name,
      previousValue: `${table.tableKind === 'main' ? 'Main Table' : 'Sub Table'} with ${rowIds.length} rows`,
      updatedValue: `Deleted by ${actor.role}`,
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `sample_tables/${table.id}`);
  }
}

export async function createSampleRow(
  actor: UserProfile,
  input: SampleTableRowBaseFields
): Promise<string> {
  const id = generateDocId('srow');
  const payload = {
    tableId: clampStr(input.tableId, 128),
    rowOrder: clampNum(input.rowOrder, 0, 1000000),
    cells: sanitizeSampleCells(input.cells),
    createdBy: actor.uid,
    updatedBy: actor.uid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  try {
    await setDoc(doc(db, 'sample_rows', id), payload);
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `sample_rows/${id}`);
  }
}

export async function bulkImportSampleRows(
  actor: UserProfile,
  tableId: string,
  rows: Array<{ rowOrder: number; cells: Record<string, string> }>,
  existingRowsToReplace: SampleTableRowRecord[] = []
): Promise<number> {
  const cleanTableId = clampStr(tableId, 128);
  try {
    // Delete previous rows in batches when replacing existing table data
    if (existingRowsToReplace.length > 0) {
      for (let i = 0; i < existingRowsToReplace.length; i += 350) {
        const slice = existingRowsToReplace.slice(i, i + 350);
        const batch = writeBatch(db);
        for (const oldRow of slice) {
          batch.delete(doc(db, 'sample_rows', oldRow.id));
        }
        await batch.commit();
      }
    }

    // Create all imported rows in fast batches of 350
    let createdCount = 0;
    for (let i = 0; i < rows.length; i += 350) {
      const slice = rows.slice(i, i + 350);
      const batch = writeBatch(db);
      for (let j = 0; j < slice.length; j++) {
        const row = slice[j];
        const id = `${generateDocId('srow')}_${i + j}`;
        batch.set(doc(db, 'sample_rows', id), {
          tableId: cleanTableId,
          rowOrder: clampNum(row.rowOrder, 0, 1000000),
          cells: sanitizeSampleCells(row.cells),
          createdBy: actor.uid,
          updatedBy: actor.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        createdCount++;
      }
      await batch.commit();
    }
    return createdCount;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `sample_rows (table ${cleanTableId})`);
  }
}

export async function updateSampleRow(
  actor: UserProfile,
  existing: SampleTableRowRecord,
  updates: Partial<Pick<SampleTableRowBaseFields, 'rowOrder' | 'cells'>>
): Promise<void> {
  const rowOrder =
    updates.rowOrder !== undefined
      ? clampNum(updates.rowOrder, 0, 1000000)
      : existing.rowOrder;
  const cells = sanitizeSampleCells(updates.cells ?? existing.cells);
  try {
    await updateDoc(doc(db, 'sample_rows', existing.id), {
      rowOrder,
      cells,
      updatedBy: actor.uid,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `sample_rows/${existing.id}`);
  }
}

export async function deleteSampleRow(
  actor: UserProfile,
  row: SampleTableRowRecord,
  tableName: string
): Promise<void> {
  try {
    await deleteDoc(doc(db, 'sample_rows', row.id));
    await recordActivityLog(actor, {
      action: 'Sample Row Deleted',
      module: 'Sample',
      recordId: row.id,
      recordRef: tableName,
      previousValue: clampStr(Object.values(row.cells).filter(Boolean).join(' · '), 1000),
      updatedValue: 'Row deleted',
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `sample_rows/${row.id}`);
  }
}

export async function createSampleStarterExample(actor: UserProfile): Promise<{
  mainTableId: string;
  subTableId: string;
}> {
  const mainTableId = generateDocId('stbl');
  const subTableId = generateDocId('stbl');

  const mainCols: SampleColumnDef[] = [
    { id: 'col_name', label: 'Name', type: 'text' },
    { id: 'col_dept', label: 'Department', type: 'text' },
    { id: 'col_number', label: 'Number', type: 'number' },
    { id: 'col_date', label: 'Date', type: 'date' },
  ];

  const subCols: SampleColumnDef[] = [
    {
      id: 'sub_name',
      label: 'Name',
      type: 'link',
      sourceTableId: mainTableId,
      sourceColId: 'col_name',
    },
    {
      id: 'sub_number',
      label: 'Number (Auto from Main)',
      type: 'lookup',
      sourceTableId: mainTableId,
      localMatchColId: 'sub_name',
      sourceMatchColId: 'col_name',
      sourceReturnColId: 'col_number',
    },
    {
      id: 'sub_date',
      label: 'Date (Auto from Main)',
      type: 'lookup',
      sourceTableId: mainTableId,
      localMatchColId: 'sub_name',
      sourceMatchColId: 'col_name',
      sourceReturnColId: 'col_date',
    },
    { id: 'sub_notes', label: 'Remarks', type: 'text' },
  ];

  const ownerDept = clampStr(actor.department?.trim() || 'Recruitment', 120);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'sample_tables', mainTableId), {
      name: 'Main Table (Sample)',
      tableKind: 'main',
      parentTableId: '',
      description: 'Master table with Name (Col A), Department (Col B), Number (Col C), and Date.',
      department: ownerDept,
      columns: mainCols,
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const mainSampleRows = [
      { col_name: 'Ahmed Al-Rashid', col_dept: ownerDept, col_number: '1001', col_date: '2026-12-01' },
      { col_name: 'Carlos Mendoza', col_dept: ownerDept, col_number: '1002', col_date: '2026-12-03' },
      { col_name: 'Tariq Mahmood', col_dept: ownerDept, col_number: '1003', col_date: '2026-12-05' },
    ];
    mainSampleRows.forEach((cells, idx) => {
      batch.set(doc(db, 'sample_rows', generateDocId('srow')), {
        tableId: mainTableId,
        rowOrder: idx + 1,
        cells,
        createdBy: actor.uid,
        updatedBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    await batch.commit();

    // Create Sub-table after mainTableId exists so Firestore exists(parentTableId) rule passes
    const subBatch = writeBatch(db);
    subBatch.set(doc(db, 'sample_tables', subTableId), {
      name: 'Sub Table (Lookup Sample)',
      tableKind: 'sub',
      parentTableId: mainTableId,
      description: 'Select Name to automatically pull Number and Date from Main Table.',
      department: ownerDept,
      columns: subCols,
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const subSampleRows = [
      { sub_name: 'Ahmed Al-Rashid', sub_number: '1001', sub_date: '2026-12-01', sub_notes: 'Verified' },
      { sub_name: 'Carlos Mendoza', sub_number: '1002', sub_date: '2026-12-03', sub_notes: 'Pending review' },
    ];
    subSampleRows.forEach((cells, idx) => {
      subBatch.set(doc(db, 'sample_rows', generateDocId('srow')), {
        tableId: subTableId,
        rowOrder: idx + 1,
        cells,
        createdBy: actor.uid,
        updatedBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    await subBatch.commit();
    return { mainTableId, subTableId };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'sample_tables');
    throw error;
  }
}

export async function saveSampleDocumentTemplate(
  actor: UserProfile,
  payload: {
    name: string;
    content: string;
    docxBase64?: string;
    fileName?: string;
    department?: string;
  },
  templateId?: string
): Promise<string> {
  const id = templateId || generateDocId('tmpl');
  const ref = doc(db, 'sample_document_templates', id);
  const ownerDept = clampStr(
    payload.department?.trim() || actor.department?.trim() || 'Recruitment',
    120
  );
  try {
    const snap = await getDoc(ref);
    const now = serverTimestamp();
    const docFields: Record<string, unknown> = {
      name: clampStr(payload.name, 160),
      content: clampStr(payload.content, 20000),
      department: ownerDept,
      updatedBy: actor.uid,
      updatedAt: now,
    };
    if (payload.docxBase64 && payload.docxBase64.length <= 900000) {
      docFields.docxBase64 = payload.docxBase64;
    }
    if (payload.fileName) {
      docFields.fileName = clampStr(payload.fileName, 200);
    }

    if (snap.exists()) {
      await updateDoc(ref, docFields);
    } else {
      await setDoc(ref, {
        ...docFields,
        createdBy: actor.uid,
        createdAt: now,
      });
    }
    return id;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'sample_document_templates');
    throw error;
  }
}

export async function deleteSampleDocumentTemplate(
  _actor: UserProfile,
  templateId: string
): Promise<void> {
  const ref = doc(db, 'sample_document_templates', templateId);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, 'sample_document_templates');
    throw error;
  }
}

export function mapSampleDocumentTemplateDoc(id: string, data: Record<string, unknown>): SampleDocumentTemplateRecord {
  return {
    id,
    name: String(data.name ?? ''),
    content: String(data.content ?? ''),
    docxBase64: typeof data.docxBase64 === 'string' ? data.docxBase64 : undefined,
    fileName: typeof data.fileName === 'string' ? data.fileName : undefined,
    department: typeof data.department === 'string' ? data.department : '',
    createdBy: String(data.createdBy ?? ''),
    updatedBy: String(data.updatedBy ?? ''),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

// =========================================================================
// ONLINE EMPLOYEE REQUEST FORMS (VACATION, ACCOMMODATION, VEHICLE)
// =========================================================================

const VALID_REQUEST_TYPES: EmployeeRequestType[] = ['Vacation', 'Accommodation', 'Vehicle', 'Custom'];

const VALID_FIELD_TYPES: RequestFormFieldType[] = [
  'text',
  'textarea',
  'date',
  'number',
  'select',
  'checkbox',
];

function sanitizeCustomFields(raw: unknown): EmployeeRequestCustomFieldEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 25)
    .map((item) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      return {
        label: clampStr(obj.label, 120),
        value: clampStr(obj.value, 500),
      };
    })
    .filter((entry) => entry.label.length > 0);
}

function sanitizeFollowUpHistory(raw: unknown): EmployeeRequestFollowUpEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(-20)
    .map((item, idx) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      return {
        id: clampStr(obj.id, 60) || `fu_${idx + 1}`,
        sentBy: clampStr(obj.sentBy, 120),
        fromDepartment: clampStr(obj.fromDepartment, 120),
        toDepartment: clampStr(obj.toDepartment, 120),
        message: clampStr(obj.message, 500),
        sentAt: clampStr(obj.sentAt, 60),
      };
    })
    .filter((entry) => entry.message.length > 0 || entry.sentAt.length > 0);
}

function sanitizeStatusComments(raw: unknown): EmployeeRequestCommentEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(-30)
    .map((item, idx) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const rawSt = String(obj.actionStatus ?? 'Sent to Concerned Department') as EmployeeRequestStatus;
      return {
        id: clampStr(obj.id, 60) || `cmt_${idx + 1}`,
        authorName: clampStr(obj.authorName, 120),
        department: clampStr(obj.department, 120),
        actionStatus: VALID_REQUEST_STATUSES.includes(rawSt)
          ? rawSt
          : 'Sent to Concerned Department',
        comment: clampStr(obj.comment, 1000),
        createdAt: clampStr(obj.createdAt, 60),
      };
    })
    .filter((entry) => entry.comment.length > 0 || entry.createdAt.length > 0);
}

const VALID_REQUEST_STATUSES: EmployeeRequestStatus[] = [
  'Pending Department Review',
  'Sent to Concerned Department',
  'Revise Requested',
  'In Progress',
  'Returned to Department (Done)',
  'Completed',
  'Rejected',
];

const VALID_REQUEST_URGENCIES: RequestUrgency[] = ['Normal', 'Urgent', 'Emergency'];

const VALID_ACCOMMODATION_TYPES: AccommodationType[] = [
  '',
  'Single Room',
  'Shared Room',
  'Camp Accommodation',
  'Family Unit',
  'Temporary Hotel',
];

const VALID_LEAVE_TYPES: VacationLeaveType[] = [
  '',
  'Annual Leave',
  'Emergency Leave',
  'Sick Leave',
  'Unpaid Leave',
  'Compassionate Leave',
];

const VALID_VEHICLE_TYPES: VehicleRequestType[] = [
  '',
  'Sedan',
  'SUV / 4x4',
  'Pickup Truck',
  'Crew Van / Bus',
  'Pool Car / Driver Dispatch',
];

const VALID_DRIVER_REQS: DriverRequirement[] = ['', 'Self-Drive', 'With Company Driver'];

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const APPLUS_EMAIL_PATTERN = /^[^\s@]+@([a-z0-9-]+\.)*applus(global)?\.(com|[a-z]{2})$/i;

export function mapEmployeeRequestDoc(
  id: string,
  data: Record<string, unknown>
): EmployeeRequestRecord {
  const rawType = String(data.requestType ?? 'Accommodation') as EmployeeRequestType;
  const rawStatus = String(data.status ?? 'Pending Department Review') as EmployeeRequestStatus;
  const rawUrgency = String(data.urgency ?? 'Normal') as RequestUrgency;
  const rawAccType = String(data.accommodationType ?? '') as AccommodationType;
  const rawLeaveType = String(data.leaveType ?? '') as VacationLeaveType;
  const rawVehicleType = String(data.vehicleType ?? '') as VehicleRequestType;
  const rawDriverReq = String(data.driverRequired ?? '') as DriverRequirement;
  const rawTicket = String(data.flightTicketRequired ?? '');

  return {
    id,
    requestCode: String(data.requestCode ?? ''),
    requestType: VALID_REQUEST_TYPES.includes(rawType) ? rawType : 'Accommodation',
    status: VALID_REQUEST_STATUSES.includes(rawStatus) ? rawStatus : 'Pending Department Review',
    urgency: VALID_REQUEST_URGENCIES.includes(rawUrgency) ? rawUrgency : 'Normal',
    emailVerified: Boolean(data.emailVerified),
    employeeName: String(data.employeeName ?? ''),
    badgeNo: String(data.badgeNo ?? ''),
    position: String(data.position ?? ''),
    nationality: String(data.nationality ?? ''),
    contactNumber: String(data.contactNumber ?? ''),
    email: String(data.email ?? ''),
    employeeDepartment: String(data.employeeDepartment ?? ''),
    projectName: String(data.projectName ?? ''),
    accommodationType: VALID_ACCOMMODATION_TYPES.includes(rawAccType) ? rawAccType : '',
    preferredLocation: String(data.preferredLocation ?? ''),
    checkInDate: String(data.checkInDate ?? ''),
    checkOutDate: String(data.checkOutDate ?? ''),
    durationNotes: String(data.durationNotes ?? ''),
    occupantsCount: clampNum(data.occupantsCount ?? 0, 0, 20),
    leaveType: VALID_LEAVE_TYPES.includes(rawLeaveType) ? rawLeaveType : '',
    startDate: String(data.startDate ?? ''),
    endDate: String(data.endDate ?? ''),
    returnToWorkDate: String(data.returnToWorkDate ?? ''),
    totalDays: clampNum(data.totalDays ?? 0, 0, 365),
    flightTicketRequired: rawTicket === 'Yes' || rawTicket === 'No' ? rawTicket : '',
    destinationCountry: String(data.destinationCountry ?? ''),
    relieverName: String(data.relieverName ?? ''),
    emergencyContact: String(data.emergencyContact ?? ''),
    vehicleType: VALID_VEHICLE_TYPES.includes(rawVehicleType) ? rawVehicleType : '',
    pickupLocation: String(data.pickupLocation ?? ''),
    dropOffLocation: String(data.dropOffLocation ?? ''),
    driverRequired: VALID_DRIVER_REQS.includes(rawDriverReq) ? rawDriverReq : '',
    passengersCount: clampNum(data.passengersCount ?? 0, 0, 50),
    drivingLicenseNo: String(data.drivingLicenseNo ?? ''),
    reason: String(data.reason ?? ''),
    departmentHODName: String(data.departmentHODName ?? ''),
    departmentHODEmail: String(data.departmentHODEmail ?? ''),
    departmentReviewerName: String(data.departmentReviewerName ?? ''),
    departmentReviewedAt: String(data.departmentReviewedAt ?? ''),
    departmentRemarks: String(data.departmentRemarks ?? ''),
    concernedDepartment: String(data.concernedDepartment ?? ''),
    assignedTo: String(data.assignedTo ?? ''),
    concernedDeptStartedAt: String(data.concernedDeptStartedAt ?? ''),
    concernedDeptCompletedAt: String(data.concernedDeptCompletedAt ?? ''),
    accommodationAssigned: String(data.accommodationAssigned ?? ''),
    concernedDeptRemarks: String(data.concernedDeptRemarks ?? ''),
    formTemplateId: String(data.formTemplateId ?? ''),
    formTitle: String(data.formTitle ?? ''),
    requestedServiceDepartment: String(data.requestedServiceDepartment ?? ''),
    customFields: sanitizeCustomFields(data.customFields),
    followUpCount: clampNum(data.followUpCount ?? 0, 0, 50),
    lastFollowUpAt: String(data.lastFollowUpAt ?? ''),
    lastFollowUpBy: String(data.lastFollowUpBy ?? ''),
    lastFollowUpNote: String(data.lastFollowUpNote ?? ''),
    followUpHistory: sanitizeFollowUpHistory(data.followUpHistory),
    deptAcknowledgedBy: String(data.deptAcknowledgedBy ?? ''),
    deptAcknowledgedAt: String(data.deptAcknowledgedAt ?? ''),
    deptAcknowledgmentNotes: String(data.deptAcknowledgmentNotes ?? ''),
    rejectionReason: String(data.rejectionReason ?? ''),
    revisionNotes: String(data.revisionNotes ?? ''),
    statusComments: sanitizeStatusComments(data.statusComments),
    createdBy: String(data.createdBy ?? ''),
    updatedBy: String(data.updatedBy ?? ''),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

function generateRequestCode(
  requestType: EmployeeRequestType,
  existingCount: number,
  serviceDept?: string
): string {
  const deptPrefix = (serviceDept || '')
    .replace(/[^a-zA-Z]/g, '')
    .slice(0, 3)
    .toUpperCase();
  const prefix =
    requestType === 'Vacation'
      ? 'VAC'
      : requestType === 'Vehicle'
      ? 'VEH'
      : requestType === 'Accommodation'
      ? 'ACC'
      : deptPrefix.length >= 2
      ? deptPrefix
      : 'REQ';
  const year = new Date().getFullYear();
  const seq = String(existingCount + 1).padStart(4, '0');
  const suffix = Math.random().toString(36).slice(2, 4).toUpperCase();
  return `${prefix}-${year}-${seq}-${suffix}`;
}

export async function createEmployeeRequest(
  actor: UserProfile,
  fields: Omit<EmployeeRequestBaseFields, 'requestCode' | 'status'>,
  existingCount = 0
): Promise<{ id: string; requestCode: string }> {
  const requestType: EmployeeRequestType = VALID_REQUEST_TYPES.includes(fields.requestType)
    ? fields.requestType
    : 'Custom';
  const id = generateDocId('req');
  const requestedServiceDepartment = clampStr(fields.requestedServiceDepartment || '', 120);
  const requestCode = clampStr(
    generateRequestCode(requestType, existingCount, requestedServiceDepartment),
    40
  );
  const employeeName = clampStr(fields.employeeName, 160);
  const employeeDepartment = clampStr(fields.employeeDepartment, 120);
  const email = clampStr(fields.email, 160).trim();
  const concernedDepartment = clampStr(fields.concernedDepartment || '', 120);
  const customFields = sanitizeCustomFields(fields.customFields);

  if (!employeeName) throw new Error('Employee Name is required.');
  if (!employeeDepartment) throw new Error('Employee Department is required.');
  if (!email || !EMAIL_PATTERN.test(email)) {
    throw new Error('A valid Employee Email Address is mandatory before submitting.');
  }
  if (!APPLUS_EMAIL_PATTERN.test(email)) {
    throw new Error(
      'Only official Applus email addresses (@applus.com, @e.applus.com, or @applusglobal.com) are accepted.'
    );
  }
  if (!fields.emailVerified) {
    throw new Error('Employee Email must be confirmed before submitting.');
  }

  if (customFields.length === 0) {
    if (requestType === 'Accommodation' && !clampStr(fields.checkInDate, 40)) {
      throw new Error('Check-In / Required Date is required for Accommodation requests.');
    }
    if (requestType === 'Vacation' && !clampStr(fields.startDate, 40)) {
      throw new Error('Leave Start Date is required for Vacation requests.');
    }
    if (requestType === 'Vehicle' && !clampStr(fields.startDate, 40)) {
      throw new Error('Required Date is required for Vehicle requests.');
    }
  }

  const actorUid = clampStr(auth.currentUser?.uid || actor.uid || 'employee_portal', 128) || 'employee_portal';
  const actorDisplayName = clampStr(actor.displayName || employeeName, 120) || 'Employee';

  const payload = {
    requestCode,
    requestType,
    status: 'Pending Department Review' as const,
    urgency: VALID_REQUEST_URGENCIES.includes(fields.urgency) ? fields.urgency : 'Normal',
    emailVerified: true,
    employeeName,
    badgeNo: clampStr(fields.badgeNo, 60),
    position: clampStr(fields.position, 120),
    nationality: clampStr(fields.nationality, 80),
    contactNumber: clampStr(fields.contactNumber, 60),
    email,
    employeeDepartment,
    projectName: clampStr(fields.projectName, 160),
    accommodationType:
      requestType === 'Accommodation' && VALID_ACCOMMODATION_TYPES.includes(fields.accommodationType)
        ? fields.accommodationType
        : '',
    preferredLocation: requestType === 'Accommodation' ? clampStr(fields.preferredLocation, 160) : '',
    checkInDate: requestType === 'Accommodation' ? clampStr(fields.checkInDate, 40) : '',
    checkOutDate: requestType === 'Accommodation' ? clampStr(fields.checkOutDate, 40) : '',
    durationNotes: requestType === 'Accommodation' ? clampStr(fields.durationNotes, 120) : '',
    occupantsCount: requestType === 'Accommodation' ? clampNum(fields.occupantsCount || 1, 0, 20) : 0,
    leaveType:
      requestType === 'Vacation' && VALID_LEAVE_TYPES.includes(fields.leaveType)
        ? fields.leaveType
        : '',
    startDate:
      requestType === 'Vacation' || requestType === 'Vehicle'
        ? clampStr(fields.startDate, 40)
        : '',
    endDate:
      requestType === 'Vacation' || requestType === 'Vehicle'
        ? clampStr(fields.endDate, 40)
        : '',
    returnToWorkDate: requestType === 'Vacation' ? clampStr(fields.returnToWorkDate, 40) : '',
    totalDays: requestType === 'Vacation' ? clampNum(fields.totalDays || 0, 0, 365) : 0,
    flightTicketRequired:
      requestType === 'Vacation' && (fields.flightTicketRequired === 'Yes' || fields.flightTicketRequired === 'No')
        ? fields.flightTicketRequired
        : '',
    destinationCountry: requestType === 'Vacation' ? clampStr(fields.destinationCountry, 120) : '',
    relieverName: requestType === 'Vacation' ? clampStr(fields.relieverName, 160) : '',
    emergencyContact: requestType === 'Vacation' ? clampStr(fields.emergencyContact, 160) : '',
    vehicleType:
      requestType === 'Vehicle' && VALID_VEHICLE_TYPES.includes(fields.vehicleType)
        ? fields.vehicleType
        : '',
    pickupLocation: requestType === 'Vehicle' ? clampStr(fields.pickupLocation, 160) : '',
    dropOffLocation: requestType === 'Vehicle' ? clampStr(fields.dropOffLocation, 160) : '',
    driverRequired:
      requestType === 'Vehicle' && VALID_DRIVER_REQS.includes(fields.driverRequired)
        ? fields.driverRequired
        : '',
    passengersCount: requestType === 'Vehicle' ? clampNum(fields.passengersCount || 1, 0, 50) : 0,
    drivingLicenseNo: requestType === 'Vehicle' ? clampStr(fields.drivingLicenseNo, 80) : '',
    reason: clampStr(fields.reason, 1000),
    departmentHODName: clampStr(fields.departmentHODName, 160),
    departmentHODEmail: clampStr(fields.departmentHODEmail, 160),
    departmentReviewerName: '',
    departmentReviewedAt: '',
    departmentRemarks: '',
    concernedDepartment,
    assignedTo: '',
    concernedDeptStartedAt: '',
    concernedDeptCompletedAt: '',
    accommodationAssigned: '',
    concernedDeptRemarks: '',
    formTemplateId: clampStr(fields.formTemplateId || '', 128),
    formTitle: clampStr(fields.formTitle || `${requestType} Request Form`, 160),
    requestedServiceDepartment,
    customFields,
    followUpCount: 0,
    lastFollowUpAt: '',
    lastFollowUpBy: '',
    lastFollowUpNote: '',
    followUpHistory: [],
    deptAcknowledgedBy: '',
    deptAcknowledgedAt: '',
    deptAcknowledgmentNotes: '',
    rejectionReason: '',
    revisionNotes: '',
    statusComments: [],
    createdBy: actorUid,
    updatedBy: actorUid,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'employee_requests', id), payload);
    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actorUid,
      userName: actorDisplayName,
      userEmail: clampStr(actor.email || email, 160),
      userRole: clampStr(actor.role, 60),
      action: clampStr(`${payload.formTitle} Submitted`, 80) || 'Request Submitted',
      module: 'Request Form',
      recordId: id,
      recordRef: clampStr(`${requestCode} · ${employeeName}`, 160) || requestCode,
      previousValue: '',
      updatedValue: clampStr(
        `Verified email (${email}) · Sent to ${employeeDepartment} for approval${
          requestedServiceDepartment ? ` (Target: ${requestedServiceDepartment})` : ''
        }`,
        1000
      ),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return { id, requestCode };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `employee_requests/${id}`);
    throw error;
  }
}

export async function updateEmployeeRequest(
  actor: UserProfile,
  existing: EmployeeRequestRecord,
  patch: Partial<Omit<EmployeeRequestBaseFields, 'requestCode' | 'requestType'>>,
  auditAction = 'Request Updated',
  auditNote = ''
): Promise<void> {
  const mergedStatus =
    patch.status && VALID_REQUEST_STATUSES.includes(patch.status)
      ? patch.status
      : existing.status;

  const updatePayload: Record<string, unknown> = {
    status: mergedStatus,
    urgency:
      patch.urgency && VALID_REQUEST_URGENCIES.includes(patch.urgency)
        ? patch.urgency
        : existing.urgency,
    emailVerified:
      typeof patch.emailVerified === 'boolean' ? patch.emailVerified : existing.emailVerified,
    employeeName: clampStr(patch.employeeName ?? existing.employeeName, 160),
    badgeNo: clampStr(patch.badgeNo ?? existing.badgeNo, 60),
    position: clampStr(patch.position ?? existing.position, 120),
    nationality: clampStr(patch.nationality ?? existing.nationality, 80),
    contactNumber: clampStr(patch.contactNumber ?? existing.contactNumber, 60),
    email: clampStr(patch.email ?? existing.email, 160),
    employeeDepartment: clampStr(patch.employeeDepartment ?? existing.employeeDepartment, 120),
    projectName: clampStr(patch.projectName ?? existing.projectName, 160),
    accommodationType:
      patch.accommodationType !== undefined && VALID_ACCOMMODATION_TYPES.includes(patch.accommodationType)
        ? patch.accommodationType
        : existing.accommodationType,
    preferredLocation: clampStr(patch.preferredLocation ?? existing.preferredLocation, 160),
    checkInDate: clampStr(patch.checkInDate ?? existing.checkInDate, 40),
    checkOutDate: clampStr(patch.checkOutDate ?? existing.checkOutDate, 40),
    durationNotes: clampStr(patch.durationNotes ?? existing.durationNotes, 120),
    occupantsCount: clampNum(patch.occupantsCount ?? existing.occupantsCount, 0, 20),
    leaveType:
      patch.leaveType !== undefined && VALID_LEAVE_TYPES.includes(patch.leaveType)
        ? patch.leaveType
        : existing.leaveType,
    startDate: clampStr(patch.startDate ?? existing.startDate, 40),
    endDate: clampStr(patch.endDate ?? existing.endDate, 40),
    returnToWorkDate: clampStr(patch.returnToWorkDate ?? existing.returnToWorkDate, 40),
    totalDays: clampNum(patch.totalDays ?? existing.totalDays, 0, 365),
    flightTicketRequired:
      patch.flightTicketRequired !== undefined
        ? patch.flightTicketRequired
        : existing.flightTicketRequired,
    destinationCountry: clampStr(patch.destinationCountry ?? existing.destinationCountry, 120),
    relieverName: clampStr(patch.relieverName ?? existing.relieverName, 160),
    emergencyContact: clampStr(patch.emergencyContact ?? existing.emergencyContact, 160),
    vehicleType:
      patch.vehicleType !== undefined && VALID_VEHICLE_TYPES.includes(patch.vehicleType)
        ? patch.vehicleType
        : existing.vehicleType,
    pickupLocation: clampStr(patch.pickupLocation ?? existing.pickupLocation, 160),
    dropOffLocation: clampStr(patch.dropOffLocation ?? existing.dropOffLocation, 160),
    driverRequired:
      patch.driverRequired !== undefined && VALID_DRIVER_REQS.includes(patch.driverRequired)
        ? patch.driverRequired
        : existing.driverRequired,
    passengersCount: clampNum(patch.passengersCount ?? existing.passengersCount, 0, 50),
    drivingLicenseNo: clampStr(patch.drivingLicenseNo ?? existing.drivingLicenseNo, 80),
    reason: clampStr(patch.reason ?? existing.reason, 1000),
    departmentHODName: clampStr(patch.departmentHODName ?? existing.departmentHODName, 160),
    departmentHODEmail: clampStr(patch.departmentHODEmail ?? existing.departmentHODEmail, 160),
    departmentReviewerName: clampStr(
      patch.departmentReviewerName ?? existing.departmentReviewerName,
      160
    ),
    departmentReviewedAt: clampStr(patch.departmentReviewedAt ?? existing.departmentReviewedAt, 60),
    departmentRemarks: clampStr(patch.departmentRemarks ?? existing.departmentRemarks, 1000),
    concernedDepartment: clampStr(
      patch.concernedDepartment ?? existing.concernedDepartment,
      120
    ),
    assignedTo: clampStr(patch.assignedTo ?? existing.assignedTo, 160),
    concernedDeptStartedAt: clampStr(
      patch.concernedDeptStartedAt ?? existing.concernedDeptStartedAt,
      60
    ),
    concernedDeptCompletedAt: clampStr(
      patch.concernedDeptCompletedAt ?? existing.concernedDeptCompletedAt,
      60
    ),
    accommodationAssigned: clampStr(
      patch.accommodationAssigned ?? existing.accommodationAssigned,
      240
    ),
    concernedDeptRemarks: clampStr(
      patch.concernedDeptRemarks ?? existing.concernedDeptRemarks,
      1000
    ),
    formTemplateId: clampStr(patch.formTemplateId ?? existing.formTemplateId, 128),
    formTitle: clampStr(patch.formTitle ?? existing.formTitle, 160),
    requestedServiceDepartment: clampStr(
      patch.requestedServiceDepartment ?? existing.requestedServiceDepartment,
      120
    ),
    customFields: sanitizeCustomFields(patch.customFields ?? existing.customFields),
    followUpCount: clampNum(patch.followUpCount ?? existing.followUpCount, 0, 50),
    lastFollowUpAt: clampStr(patch.lastFollowUpAt ?? existing.lastFollowUpAt, 60),
    lastFollowUpBy: clampStr(patch.lastFollowUpBy ?? existing.lastFollowUpBy, 160),
    lastFollowUpNote: clampStr(patch.lastFollowUpNote ?? existing.lastFollowUpNote, 500),
    followUpHistory: sanitizeFollowUpHistory(patch.followUpHistory ?? existing.followUpHistory),
    deptAcknowledgedBy: clampStr(
      patch.deptAcknowledgedBy ?? existing.deptAcknowledgedBy,
      160
    ),
    deptAcknowledgedAt: clampStr(
      patch.deptAcknowledgedAt ?? existing.deptAcknowledgedAt,
      60
    ),
    deptAcknowledgmentNotes: clampStr(
      patch.deptAcknowledgmentNotes ?? existing.deptAcknowledgmentNotes,
      1000
    ),
    rejectionReason: clampStr(patch.rejectionReason ?? existing.rejectionReason, 1000),
    revisionNotes: clampStr(patch.revisionNotes ?? existing.revisionNotes, 1000),
    statusComments: sanitizeStatusComments(patch.statusComments ?? existing.statusComments),
    updatedBy: clampStr(auth.currentUser?.uid || actor.uid || 'open_super_admin', 128) || 'open_super_admin',
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'employee_requests', existing.id), updatePayload);
    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: clampStr(auth.currentUser?.uid || actor.uid || 'open_super_admin', 128) || 'open_super_admin',
      userName: clampStr(actor.displayName, 120) || 'Department User',
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: clampStr(auditAction, 80) || 'Request Updated',
      module: 'Request Form',
      recordId: existing.id,
      recordRef: clampStr(`${existing.requestCode} · ${existing.employeeName}`, 160) || existing.requestCode,
      previousValue: clampStr(existing.status, 1000),
      updatedValue: clampStr(auditNote || mergedStatus, 1000),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `employee_requests/${existing.id}`);
    throw error;
  }
}

export async function deleteEmployeeRequest(
  actor: UserProfile,
  record: EmployeeRequestRecord
): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'employee_requests', record.id));
    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Employee Request Deleted',
      module: 'Request Form',
      recordId: record.id,
      recordRef: clampStr(`${record.requestCode} · ${record.employeeName}`, 160),
      previousValue: clampStr(`${record.requestType} (${record.status})`, 1000),
      updatedValue: 'Deleted',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `employee_requests/${record.id}`);
    throw error;
  }
}

export async function sendEmployeeRequestFollowUp(
  actor: UserProfile,
  existing: EmployeeRequestRecord,
  message: string,
  senderName?: string,
  followUpAtIso?: string
): Promise<void> {
  const cleanMsg = clampStr(message, 500);
  if (!cleanMsg) {
    throw new Error('Please enter a follow-up note before sending.');
  }
  const parsedCustom = followUpAtIso ? new Date(followUpAtIso) : null;
  const recordedIso =
    parsedCustom && !Number.isNaN(parsedCustom.getTime())
      ? parsedCustom.toISOString()
      : new Date().toISOString();
  const sentBy = clampStr(senderName || actor.displayName || existing.employeeDepartment, 120);
  const fromDept = clampStr(existing.employeeDepartment || actor.department || 'Department', 120);
  const toDept = clampStr(
    existing.concernedDepartment || existing.requestedServiceDepartment || 'Concerned Department',
    120
  );
  const nextEntry: EmployeeRequestFollowUpEntry = {
    id: generateDocId('fu'),
    sentBy,
    fromDepartment: fromDept,
    toDepartment: toDept,
    message: cleanMsg,
    sentAt: recordedIso,
  };
  const nextHistory = [...(existing.followUpHistory || []), nextEntry].slice(-20);
  const nextCount = Math.min(50, (existing.followUpCount || 0) + 1);

  await updateEmployeeRequest(
    actor,
    existing,
    {
      followUpCount: nextCount,
      lastFollowUpAt: recordedIso,
      lastFollowUpBy: sentBy,
      lastFollowUpNote: cleanMsg,
      followUpHistory: nextHistory,
    },
    `Follow-Up #${nextCount} Sent to ${toDept}`,
    `${fromDept} followed up with ${toDept}: "${cleanMsg}"`
  );
}

export async function addEmployeeRequestComment(
  actor: UserProfile,
  existing: EmployeeRequestRecord,
  comment: string,
  actionStatus?: EmployeeRequestStatus,
  departmentLabel?: string
): Promise<void> {
  const cleanComment = clampStr(comment, 1000);
  if (!cleanComment) {
    throw new Error('Please enter a comment before posting.');
  }
  const resolvedStatus =
    actionStatus && VALID_REQUEST_STATUSES.includes(actionStatus) ? actionStatus : existing.status;
  const resolvedDept = clampStr(
    departmentLabel ||
      actor.department ||
      existing.concernedDepartment ||
      existing.employeeDepartment ||
      'Department',
    120
  );
  const entry: EmployeeRequestCommentEntry = {
    id: generateDocId('cmt'),
    authorName: clampStr(actor.displayName || actor.email || 'Staff', 120),
    department: resolvedDept,
    actionStatus: resolvedStatus,
    comment: cleanComment,
    createdAt: new Date().toISOString(),
  };
  const nextComments = [...(existing.statusComments || []), entry].slice(-30);
  await updateEmployeeRequest(
    actor,
    existing,
    {
      statusComments: nextComments,
    },
    `Comment Added (${resolvedDept})`,
    `${entry.authorName} (${resolvedDept}): "${cleanComment}"`
  );
}

// =========================================================================
// DEPARTMENT-AUTHORED DYNAMIC REQUEST FORM TEMPLATES
// =========================================================================

function sanitizeTemplateFields(raw: unknown): RequestFormFieldDef[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .slice(0, 25)
    .map((item, idx) => {
      const obj = (item && typeof item === 'object' ? item : {}) as Record<string, unknown>;
      const rawType = String(obj.type ?? 'text') as RequestFormFieldType;
      const options = Array.isArray(obj.options)
        ? obj.options
            .slice(0, 20)
            .map((opt) => clampStr(opt, 120))
            .filter(Boolean)
        : [];
      return {
        id: clampStr(obj.id, 60) || `field_${idx + 1}`,
        label: clampStr(obj.label, 120),
        type: VALID_FIELD_TYPES.includes(rawType) ? rawType : 'text',
        required: Boolean(obj.required),
        placeholder: clampStr(obj.placeholder, 160),
        options,
      };
    })
    .filter((f) => f.label.length > 0);
}

export function mapRequestFormTemplateDoc(
  id: string,
  data: Record<string, unknown>
): RequestFormTemplateRecord {
  const rawCategory = String(data.category ?? 'Custom') as EmployeeRequestType;
  return {
    id,
    formCode: String(data.formCode ?? ''),
    title: String(data.title ?? ''),
    description: String(data.description ?? ''),
    ownerDepartment: String(data.ownerDepartment ?? ''),
    category: VALID_REQUEST_TYPES.includes(rawCategory) ? rawCategory : 'Custom',
    routingFlow: data.routingFlow === 'internal' ? 'internal' : 'standard',
    active: data.active !== false,
    isBuiltIn: false,
    fields: sanitizeTemplateFields(data.fields),
    createdBy: String(data.createdBy ?? ''),
    updatedBy: String(data.updatedBy ?? ''),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export async function saveRequestFormTemplate(
  actor: UserProfile,
  fields: RequestFormTemplateBaseFields,
  existingId?: string
): Promise<{ id: string }> {
  const formCode = clampStr(fields.formCode, 40).toUpperCase();
  const title = clampStr(fields.title, 120);
  const ownerDepartment = clampStr(fields.ownerDepartment, 120);
  const description = clampStr(fields.description, 500);
  const category: EmployeeRequestType = VALID_REQUEST_TYPES.includes(fields.category)
    ? fields.category
    : 'Custom';
  const routingFlow = fields.routingFlow === 'internal' ? 'internal' : 'standard';
  const sanitizedFields = sanitizeTemplateFields(fields.fields);

  if (formCode.length < 2) throw new Error('Form Code must be at least 2 characters.');
  if (title.length < 2) throw new Error('Form Title is required.');
  if (!ownerDepartment) throw new Error('Owner Department is required.');
  if (sanitizedFields.length === 0) {
    throw new Error('Please add at least one form field.');
  }

  const targetId = existingId && /^[a-zA-Z0-9_-]{1,128}$/.test(existingId)
    ? existingId
    : generateDocId('tpl');
  const docRef = doc(db, 'request_form_templates', targetId);

  try {
    const existingSnap = await getDoc(docRef);
    const batch = writeBatch(db);

    if (existingSnap.exists()) {
      batch.update(docRef, {
        formCode,
        title,
        description,
        ownerDepartment,
        category,
        routingFlow,
        active: Boolean(fields.active),
        fields: sanitizedFields,
        updatedBy: actor.uid,
        updatedAt: serverTimestamp(),
      });
    } else {
      batch.set(docRef, {
        formCode,
        title,
        description,
        ownerDepartment,
        category,
        routingFlow,
        active: Boolean(fields.active),
        fields: sanitizedFields,
        createdBy: actor.uid,
        updatedBy: actor.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: existingSnap.exists() ? 'Department Form Updated' : 'Department Form Created',
      module: 'Request Form',
      recordId: targetId,
      recordRef: clampStr(`${formCode} · ${title}`, 160),
      previousValue: '',
      updatedValue: clampStr(
        `${ownerDepartment} · ${routingFlow === 'internal' ? 'Internal (Direct to Dept)' : 'Standard Routing'} · ${sanitizedFields.length} field(s) · ${fields.active ? 'Active' : 'Hidden'}`,
        1000
      ),
      createdAt: serverTimestamp(),
    });

    await batch.commit();
    return { id: targetId };
  } catch (error) {
    handleFirestoreError(
      error,
      existingId ? OperationType.UPDATE : OperationType.CREATE,
      `request_form_templates/${targetId}`
    );
    throw error;
  }
}

export async function deleteRequestFormTemplate(
  actor: UserProfile,
  template: RequestFormTemplateRecord
): Promise<void> {
  const docRef = doc(db, 'request_form_templates', template.id);
  try {
    const snap = await getDoc(docRef);
    if (!snap.exists()) {
      // Built-in starter template not yet persisted: store a hidden override so it stays removed
      await saveRequestFormTemplate(
        actor,
        {
          formCode: template.formCode,
          title: template.title,
          description: template.description,
          ownerDepartment: template.ownerDepartment,
          category: template.category,
          routingFlow: template.routingFlow || 'standard',
          active: false,
          fields: template.fields,
        },
        template.id
      );
      return;
    }

    const batch = writeBatch(db);
    batch.delete(docRef);
    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Department Form Deleted',
      module: 'Request Form',
      recordId: template.id,
      recordRef: clampStr(`${template.formCode} · ${template.title}`, 160),
      previousValue: clampStr(template.ownerDepartment, 1000),
      updatedValue: 'Deleted',
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `request_form_templates/${template.id}`);
    throw error;
  }
}

// =========================================================================
// MANPOWER REQUESTS (Department Requisitions -> Critical Position Handoff)
// =========================================================================

const VALID_MANPOWER_APPROVAL_STATUSES: ReadonlyArray<ManpowerRequestApprovalStatus> = [
  'Pending Review',
  'Approved',
  'Rejected',
];

const VALID_MANPOWER_RECRUITMENT_STATUSES: ReadonlyArray<ManpowerRequestRecruitmentStatus> = [
  'Pending Approval',
  'Ongoing',
  'Completed',
  'Rejected',
];

export function mapManpowerRequestDoc(
  id: string,
  data: Record<string, unknown>
): ManpowerRequestRecord {
  const rawApproval = String(data.approvalStatus ?? 'Pending Review');
  const approvalStatus: ManpowerRequestApprovalStatus = VALID_MANPOWER_APPROVAL_STATUSES.includes(
    rawApproval as ManpowerRequestApprovalStatus
  )
    ? (rawApproval as ManpowerRequestApprovalStatus)
    : 'Pending Review';

  const rawRecStatus = String(data.recruitmentStatus ?? 'Pending Approval');
  const recruitmentStatus: ManpowerRequestRecruitmentStatus =
    VALID_MANPOWER_RECRUITMENT_STATUSES.includes(rawRecStatus as ManpowerRequestRecruitmentStatus)
      ? (rawRecStatus as ManpowerRequestRecruitmentStatus)
      : approvalStatus === 'Approved'
        ? 'Ongoing'
        : approvalStatus === 'Rejected'
          ? 'Rejected'
          : 'Pending Approval';

  return {
    id,
    requestCode: String(data.requestCode ?? ''),
    department: String(data.department ?? ''),
    position: String(data.position ?? ''),
    nationality: String(data.nationality ?? ''),
    project: String(data.project ?? ''),
    numberOfOpenings: clampNum(data.numberOfOpenings, 1, 500),
    saltNumber: String(data.saltNumber ?? ''),
    saltFileName: String(data.saltFileName ?? ''),
    saltFileMimeType: String(data.saltFileMimeType ?? ''),
    saltFileSize: clampNum(data.saltFileSize, 0, 700000),
    saltFileBase64: String(data.saltFileBase64 ?? ''),
    remarks: String(data.remarks ?? ''),
    requestedByName: String(data.requestedByName ?? ''),
    approvalStatus,
    recruitmentStatus,
    reviewedByName: String(data.reviewedByName ?? ''),
    reviewedAt: String(data.reviewedAt ?? ''),
    reviewNotes: String(data.reviewNotes ?? ''),
    rejectionReason: String(data.rejectionReason ?? ''),
    linkedCriticalPositionId: String(data.linkedCriticalPositionId ?? ''),
    createdBy: String(data.createdBy ?? ''),
    updatedBy: String(data.updatedBy ?? ''),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export async function createManpowerRequest(
  actor: UserProfile,
  input: Pick<
    ManpowerRequestBaseFields,
    | 'department'
    | 'position'
    | 'nationality'
    | 'project'
    | 'numberOfOpenings'
    | 'saltNumber'
    | 'saltFileName'
    | 'saltFileMimeType'
    | 'saltFileSize'
    | 'saltFileBase64'
    | 'remarks'
  >
): Promise<{ id: string; requestCode: string }> {
  const id = generateDocId('mpr');
  const year = new Date().getFullYear();
  const suffix = String(Math.floor(1000 + Math.random() * 9000));
  const requestCode = `MPR-${year}-${suffix}`;

  const department = clampStr(input.department, 120);
  const position = clampStr(input.position, 160);
  const nationality = clampStr(input.nationality, 100);
  const project = clampStr(input.project, 160);
  const saltNumber = clampStr(input.saltNumber, 120);
  const numberOfOpenings = clampNum(input.numberOfOpenings, 1, 500);

  if (!department || !position || !nationality || !project || !saltNumber) {
    throw new Error('Department, Position, Nationality, Project, and SALT Number are required.');
  }

  const saltFileBase64 =
    input.saltFileBase64 && input.saltFileBase64.length <= 900000 ? input.saltFileBase64 : '';

  try {
    const batch = writeBatch(db);
    const now = serverTimestamp();
    batch.set(doc(db, 'manpower_requests', id), {
      requestCode,
      department,
      position,
      nationality,
      project,
      numberOfOpenings,
      saltNumber,
      saltFileName: clampStr(input.saltFileName, 200),
      saltFileMimeType: clampStr(input.saltFileMimeType, 120),
      saltFileSize: clampNum(input.saltFileSize, 0, 700000),
      saltFileBase64,
      remarks: clampStr(input.remarks, 1000),
      requestedByName: clampStr(actor.displayName || actor.email || 'Department User', 120),
      approvalStatus: 'Pending Review',
      recruitmentStatus: 'Pending Approval',
      reviewedByName: '',
      reviewedAt: '',
      reviewNotes: '',
      rejectionReason: '',
      linkedCriticalPositionId: '',
      createdBy: actor.uid,
      updatedBy: actor.uid,
      createdAt: now,
      updatedAt: now,
    });

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Manpower Request Raised',
      module: 'Manpower Request',
      recordId: id,
      recordRef: clampStr(`${requestCode} · ${position} (${department})`, 160),
      previousValue: '',
      updatedValue: clampStr(
        `${numberOfOpenings} opening(s) · SALT ${saltNumber} · Project: ${project}`,
        1000
      ),
      createdAt: now,
    });

    await batch.commit();
    return { id, requestCode };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `manpower_requests/${id}`);
    throw error;
  }
}

export async function approveManpowerRequestAndCopyToCritical(
  actor: UserProfile,
  request: ManpowerRequestRecord,
  options: { reviewNotes?: string; nextCriticalSrNo: number }
): Promise<{ criticalPositionId: string }> {
  const criticalPositionId = request.linkedCriticalPositionId || generateDocId('cpos');
  const reviewedAtIso = new Date().toISOString();
  const reviewNotes = clampStr(options.reviewNotes ?? '', 1000);
  const now = serverTimestamp();

  try {
    const batch = writeBatch(db);

    if (!request.linkedCriticalPositionId) {
      batch.set(doc(db, 'critical_positions', criticalPositionId), {
        srNo: clampNum(options.nextCriticalSrNo, 0, 1000000),
        position: clampStr(request.position, 160),
        department: clampStr(request.department, 120),
        project: clampStr(request.project, 140),
        requiredProcess: clampStr(`${request.nationality} · SALT ${request.saltNumber}`, 100),
        required: clampNum(request.numberOfOpenings, 0, 100000),
        balance: clampNum(request.numberOfOpenings, -10000, 100000),
        cvDevelop: 0,
        cvSuitable: 0,
        cvPending: 0,
        cvShortlisted: 0,
        pendingForInterview: 0,
        cvRejected: 0,
        startHiring: 0,
        forClientInterview: 0,
        pendingForInterviewByClient: 0,
        rejected: 0,
        recommendedToHire: 0,
        underHiring: 0,
        arrivedJoined: 0,
        droppedBackout: 0,
        status: 'Open',
        allowNegativeBalance: false,
        nationalityRequirement: clampStr(request.nationality, 80),
        yearsOfExperience: '',
        genderPreference: '',
        jobDescription: clampStr(request.remarks, 4000),
        educationRequirement: '',
        trainingCertificates: '',
        createdBy: actor.uid,
        updatedBy: actor.uid,
        createdAt: now,
        updatedAt: now,
      });
    }

    batch.update(doc(db, 'manpower_requests', request.id), {
      approvalStatus: 'Approved',
      recruitmentStatus: 'Ongoing',
      reviewedByName: clampStr(actor.displayName || actor.email || 'Recruitment', 120),
      reviewedAt: reviewedAtIso,
      reviewNotes,
      rejectionReason: '',
      linkedCriticalPositionId: criticalPositionId,
      updatedBy: actor.uid,
      updatedAt: now,
    });

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Manpower Request Approved & Copied to Critical Position',
      module: 'Manpower Request',
      recordId: request.id,
      recordRef: clampStr(`${request.requestCode} · ${request.position} (${request.department})`, 160),
      previousValue: clampStr(request.approvalStatus, 1000),
      updatedValue: clampStr(
        `Approved · Ongoing · Critical Position ${criticalPositionId} · ${request.numberOfOpenings} opening(s)`,
        1000
      ),
      createdAt: now,
    });

    await batch.commit();
    return { criticalPositionId };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `manpower_requests/${request.id}`);
    throw error;
  }
}

export async function rejectManpowerRequest(
  actor: UserProfile,
  request: ManpowerRequestRecord,
  rejectionReason: string
): Promise<void> {
  const cleanReason = clampStr(rejectionReason, 1000);
  if (!cleanReason) {
    throw new Error('Please provide a reason for rejecting this manpower request.');
  }
  const now = serverTimestamp();
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'manpower_requests', request.id), {
      approvalStatus: 'Rejected',
      recruitmentStatus: 'Rejected',
      reviewedByName: clampStr(actor.displayName || actor.email || 'Recruitment', 120),
      reviewedAt: new Date().toISOString(),
      rejectionReason: cleanReason,
      updatedBy: actor.uid,
      updatedAt: now,
    });

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Manpower Request Rejected',
      module: 'Manpower Request',
      recordId: request.id,
      recordRef: clampStr(`${request.requestCode} · ${request.position} (${request.department})`, 160),
      previousValue: clampStr(request.approvalStatus, 1000),
      updatedValue: clampStr(`Rejected · ${cleanReason}`, 1000),
      createdAt: now,
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `manpower_requests/${request.id}`);
    throw error;
  }
}

export async function updateManpowerRequestRecruitmentStatus(
  actor: UserProfile,
  request: ManpowerRequestRecord,
  recruitmentStatus: 'Ongoing' | 'Completed',
  reviewNotes?: string
): Promise<void> {
  const now = serverTimestamp();
  try {
    const batch = writeBatch(db);
    const updates: Record<string, unknown> = {
      recruitmentStatus,
      updatedBy: actor.uid,
      updatedAt: now,
    };
    if (reviewNotes !== undefined) {
      updates.reviewNotes = clampStr(reviewNotes, 1000);
    }
    batch.update(doc(db, 'manpower_requests', request.id), updates);

    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Manpower Request Status Updated',
      module: 'Manpower Request',
      recordId: request.id,
      recordRef: clampStr(`${request.requestCode} · ${request.position} (${request.department})`, 160),
      previousValue: clampStr(request.recruitmentStatus, 1000),
      updatedValue: clampStr(recruitmentStatus, 1000),
      createdAt: now,
    });

    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `manpower_requests/${request.id}`);
    throw error;
  }
}

export async function deleteManpowerRequest(
  actor: UserProfile,
  request: ManpowerRequestRecord
): Promise<void> {
  const now = serverTimestamp();
  try {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'manpower_requests', request.id));
    batch.set(doc(db, 'activity_logs', generateDocId('log')), {
      userId: actor.uid,
      userName: clampStr(actor.displayName, 120),
      userEmail: clampStr(actor.email, 160),
      userRole: clampStr(actor.role, 60),
      action: 'Manpower Request Deleted',
      module: 'Manpower Request',
      recordId: request.id,
      recordRef: clampStr(`${request.requestCode} · ${request.position} (${request.department})`, 160),
      previousValue: clampStr(`${request.approvalStatus} / ${request.recruitmentStatus}`, 1000),
      updatedValue: 'Deleted',
      createdAt: now,
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `manpower_requests/${request.id}`);
    throw error;
  }
}

// =========================================================================
// SHARED RECRUITMENT FOLDERS & QUICK LINKS
// =========================================================================

const SHARED_LINK_OWNER_STORAGE_KEY = 'applus_shared_link_owner_v1';

export function getSharedLinkOwnerKey(firebaseUid?: string | null): string {
  if (firebaseUid && firebaseUid.trim()) {
    return clampStr(firebaseUid.trim(), 128);
  }
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const existing = window.localStorage.getItem(SHARED_LINK_OWNER_STORAGE_KEY);
      if (existing && /^[a-zA-Z0-9_-]{4,120}$/.test(existing)) {
        return existing;
      }
      const created = `rec_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
      window.localStorage.setItem(SHARED_LINK_OWNER_STORAGE_KEY, created);
      return created;
    } catch {
      return 'open_super_admin';
    }
  }
  return 'open_super_admin';
}

export function inferSharedLinkType(rawPath: string): SharedLinkType {
  const trimmed = rawPath.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    return 'web';
  }
  return 'network';
}

export function mapSharedLinkDoc(id: string, data: Record<string, unknown>): SharedLinkRecord {
  const linkPath = String(data.linkPath ?? '');
  const rawType = String(data.linkType ?? '');
  const linkType: SharedLinkType =
    rawType === 'web' || rawType === 'network' ? rawType : inferSharedLinkType(linkPath);
  return {
    id,
    title: String(data.title ?? ''),
    linkPath,
    linkType,
    category: String(data.category ?? ''),
    notes: String(data.notes ?? ''),
    ownerKey: String(data.ownerKey ?? ''),
    createdByName: String(data.createdByName ?? ''),
    createdBy: String(data.createdBy ?? ''),
    updatedBy: String(data.updatedBy ?? ''),
    createdAt: tsToIso(data.createdAt),
    updatedAt: tsToIso(data.updatedAt),
  };
}

export async function saveSharedLink(
  actor: UserProfile,
  input: {
    title: string;
    linkPath: string;
    category?: string;
    notes?: string;
    createdByName?: string;
  },
  ownerKey: string,
  existing?: SharedLinkRecord | null
): Promise<string> {
  const title = clampStr(input.title, 120);
  const unquotedPath = input.linkPath.trim().replace(/^"+|"+$/g, '').trim();
  const linkPath = clampStr(unquotedPath, 500);
  const category = clampStr(input.category || '', 80);
  const notes = clampStr(input.notes || '', 400);
  const createdByName = clampStr(input.createdByName || actor.displayName || 'Recruitment', 120);

  if (!title) {
    throw new Error('Folder or link title is required.');
  }
  if (linkPath.length < 2) {
    throw new Error('Please enter a valid network folder path or SharePoint/web link.');
  }
  if (/^(javascript|data|vbscript):/i.test(linkPath)) {
    throw new Error('Unsupported link protocol. Use a network folder path (\\\\...) or https:// URL.');
  }

  const linkType = inferSharedLinkType(linkPath);
  const safeOwnerKey = clampStr(ownerKey || getSharedLinkOwnerKey(), 128);
  const actorId = clampStr(actor.uid || 'open_super_admin', 128);
  const now = serverTimestamp();

  if (existing) {
    try {
      await updateDoc(doc(db, 'shared_links', existing.id), {
        title,
        linkPath,
        linkType,
        category,
        notes,
        createdByName,
        updatedBy: actorId,
        updatedAt: now,
      });
      return existing.id;
    } catch (error) {
      handleFirestoreError(error, OperationType.UPDATE, `shared_links/${existing.id}`);
      throw error;
    }
  }

  const newId = generateDocId('slink');
  try {
    await setDoc(doc(db, 'shared_links', newId), {
      title,
      linkPath,
      linkType,
      category,
      notes,
      ownerKey: safeOwnerKey,
      createdByName,
      createdBy: actorId,
      updatedBy: actorId,
      createdAt: now,
      updatedAt: now,
    });
    return newId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `shared_links/${newId}`);
    throw error;
  }
}

export async function deleteSharedLink(id: string): Promise<void> {
  try {
    await deleteDoc(doc(db, 'shared_links', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `shared_links/${id}`);
    throw error;
  }
}






