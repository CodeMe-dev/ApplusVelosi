export type UserRole =
  | 'Super Admin'
  | 'Administrator'
  | 'Recruitment Manager'
  | 'Recruitment Coordinator'
  | 'Mobilization Officer'
  | 'Viewer';

export type UserStatus = 'Active' | 'Pending' | 'Suspended';

export const USER_ROLES: UserRole[] = [
  'Super Admin',
  'Administrator',
  'Recruitment Manager',
  'Recruitment Coordinator',
  'Mobilization Officer',
  'Viewer',
];

export type ModuleKey =
  | 'dashboard'
  | 'cv_tracker'
  | 'recruitment_plan'
  | 'underprocess'
  | 'newly_joined'
  | 'closed_applicant'
  | 'critical_position'
  | 'master_hr_record'
  | 'department_directory'
  | 'sample'
  | 'reports'
  | 'users'
  | 'master_data'
  | 'activity_logs'
  | 'settings';

export interface UserProfile {
  id: string;
  uid: string;
  email: string;
  displayName: string;
  role: UserRole;
  status: UserStatus;
  department: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface RolePermissions {
  canViewAllModules: boolean;
  canCreateCandidate: boolean;
  canEditCandidate: boolean;
  canTransferCandidate: boolean;
  canCloseCandidate: boolean;
  canReopenCandidate: boolean;
  canManageCriticalPositions: boolean;
  canAllowNegativeBalance: boolean;
  canManageMasterData: boolean;
  canImportExcel: boolean;
  canExportExcel: boolean;
  canManageUsers: boolean;
  canAssignSuperAdmin: boolean;
  canViewActivityLogs: boolean;
  canEditSettings: boolean;
  canDeleteRecords: boolean;
  canManageDepartmentDirectory: boolean;
}

export function getRolePermissions(role: UserRole | undefined): RolePermissions {
  switch (role) {
    case 'Super Admin':
      return {
        canViewAllModules: true,
        canCreateCandidate: true,
        canEditCandidate: true,
        canTransferCandidate: true,
        canCloseCandidate: true,
        canReopenCandidate: true,
        canManageCriticalPositions: true,
        canAllowNegativeBalance: true,
        canManageMasterData: true,
        canImportExcel: true,
        canExportExcel: true,
        canManageUsers: true,
        canAssignSuperAdmin: true,
        canViewActivityLogs: true,
        canEditSettings: true,
        canDeleteRecords: true,
        canManageDepartmentDirectory: true,
      };
    case 'Administrator':
      return {
        canViewAllModules: true,
        canCreateCandidate: true,
        canEditCandidate: true,
        canTransferCandidate: true,
        canCloseCandidate: true,
        canReopenCandidate: true,
        canManageCriticalPositions: true,
        canAllowNegativeBalance: true,
        canManageMasterData: true,
        canImportExcel: true,
        canExportExcel: true,
        canManageUsers: true,
        canAssignSuperAdmin: false,
        canViewActivityLogs: true,
        canEditSettings: true,
        canDeleteRecords: true,
        canManageDepartmentDirectory: true,
      };
    case 'Recruitment Manager':
      return {
        canViewAllModules: true,
        canCreateCandidate: true,
        canEditCandidate: true,
        canTransferCandidate: true,
        canCloseCandidate: true,
        canReopenCandidate: true,
        canManageCriticalPositions: true,
        canAllowNegativeBalance: true,
        canManageMasterData: false,
        canImportExcel: true,
        canExportExcel: true,
        canManageUsers: false,
        canAssignSuperAdmin: false,
        canViewActivityLogs: true,
        canEditSettings: false,
        canDeleteRecords: false,
        canManageDepartmentDirectory: true,
      };
    case 'Recruitment Coordinator':
      return {
        canViewAllModules: true,
        canCreateCandidate: true,
        canEditCandidate: true,
        canTransferCandidate: true,
        canCloseCandidate: true,
        canReopenCandidate: false,
        canManageCriticalPositions: true,
        canAllowNegativeBalance: false,
        canManageMasterData: false,
        canImportExcel: false,
        canExportExcel: true,
        canManageUsers: false,
        canAssignSuperAdmin: false,
        canViewActivityLogs: false,
        canEditSettings: false,
        canDeleteRecords: false,
        canManageDepartmentDirectory: true,
      };
    case 'Mobilization Officer':
      return {
        canViewAllModules: true,
        canCreateCandidate: true,
        canEditCandidate: true,
        canTransferCandidate: true,
        canCloseCandidate: true,
        canReopenCandidate: false,
        canManageCriticalPositions: false,
        canAllowNegativeBalance: false,
        canManageMasterData: false,
        canImportExcel: false,
        canExportExcel: true,
        canManageUsers: false,
        canAssignSuperAdmin: false,
        canViewActivityLogs: false,
        canEditSettings: false,
        canDeleteRecords: false,
        canManageDepartmentDirectory: true,
      };
    default:
      return {
        canViewAllModules: true,
        canCreateCandidate: false,
        canEditCandidate: false,
        canTransferCandidate: false,
        canCloseCandidate: false,
        canReopenCandidate: false,
        canManageCriticalPositions: false,
        canAllowNegativeBalance: false,
        canManageMasterData: false,
        canImportExcel: false,
        canExportExcel: true,
        canManageUsers: false,
        canAssignSuperAdmin: false,
        canViewActivityLogs: false,
        canEditSettings: false,
        canDeleteRecords: false,
        canManageDepartmentDirectory: false,
      };
  }
}

export interface CandidateBaseFields {
  srNo: number;
  name: string;
  nationality: string;
  discipline: string;
  department: string;
  positionDisc: string;
  salt: string;
  currentLocation: string;
  source: string;
  processMethod: string;
  processingAgent: string;
  interviewResultSentDate: string;
  daysPassed: number;
  biStatus: string;
  biDatePaid: string;
  medicalTestDate: string;
  medicalStatus: string;
  medicalResult: string;
  jobOfferAttestation: string;
  degreeAttestation: string;
  biometric: string;
  biometricDate: string;
  biometricDone: string;
  skillTest: string;
  passportSubmittedConsulate: string;
  visaStatus: string;
  visaStampedDate: string;
  oecClearance: string;
  immigrationClearance: string;
  passportDispatchDate: string;
  tentativeTravelDate: string;
  finalRemarks: string;
  eLearningSentDate: string;
  eLearningDone: string;
  joinedDate: string;
  drivingLicense: string;
  projectProposed: string;
  currentStage: string;
  status: string;
  finalStatus: string;
  criticalPositionId: string;
}

export interface CandidateRecord extends CandidateBaseFields {
  id: string;
  recordStatus: 'Underprocess' | 'Transferred' | 'Closed';
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface NewlyJoinedRecord extends CandidateBaseFields {
  id: string;
  sourceCandidateId: string;
  outstandingDocs: string;
  transferredBy: string;
  transferredByName: string;
  transferredAt: string;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface ClosedApplicantRecord extends CandidateBaseFields {
  id: string;
  sourceCandidateId: string;
  closureReason: string;
  closedBy: string;
  closedByName: string;
  closedAt: string;
  isReopened: boolean;
  reopenedAt?: string;
  reopenedBy?: string;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CriticalPositionRecord {
  id: string;
  srNo: number;
  position: string;
  department: string;
  project: string;
  requiredProcess: string;
  required: number;
  balance: number;
  cvDevelop: number;
  cvSuitable: number;
  cvPending: number;
  cvShortlisted: number;
  pendingForInterview: number;
  cvRejected: number;
  startHiring: number;
  forClientInterview: number;
  pendingForInterviewByClient: number;
  rejected: number;
  recommendedToHire: number;
  underHiring: number;
  arrivedJoined: number;
  droppedBackout: number;
  status: string;
  allowNegativeBalance: boolean;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export type MasterDataCategory =
  | 'departments'
  | 'positions'
  | 'disciplines'
  | 'nationalities'
  | 'sources'
  | 'process_methods'
  | 'processing_agents'
  | 'bi_status'
  | 'medical_status'
  | 'medical_result'
  | 'job_offer_attestation'
  | 'apostille_status'
  | 'biometric_status'
  | 'skill_test'
  | 'visa_status'
  | 'oec_clearance'
  | 'immigration_clearance'
  | 'elearning_status'
  | 'driving_license'
  | 'final_status'
  | 'projects'
  | 'critical_position_status';

export const MASTER_DATA_CATEGORIES: Array<{ key: MasterDataCategory; label: string }> = [
  { key: 'departments', label: 'Departments' },
  { key: 'positions', label: 'Positions / Position Disc' },
  { key: 'disciplines', label: 'Disciplines' },
  { key: 'nationalities', label: 'Nationalities' },
  { key: 'projects', label: 'Project Names' },
  { key: 'sources', label: 'Recruitment Sources' },
  { key: 'process_methods', label: 'Process Methods' },
  { key: 'processing_agents', label: 'Processing Agents' },
  { key: 'bi_status', label: 'BI Status' },
  { key: 'medical_status', label: 'Medical Status' },
  { key: 'medical_result', label: 'Medical Result' },
  { key: 'job_offer_attestation', label: 'Job Offer Attestation' },
  { key: 'apostille_status', label: 'Degree / Apostille Status' },
  { key: 'biometric_status', label: 'Biometric Status' },
  { key: 'skill_test', label: 'Skill Test' },
  { key: 'visa_status', label: 'Visa Status' },
  { key: 'oec_clearance', label: 'OEC Clearance' },
  { key: 'immigration_clearance', label: 'Immigration Clearance' },
  { key: 'elearning_status', label: 'E-Learning Status' },
  { key: 'driving_license', label: 'Driving License' },
  { key: 'final_status', label: 'Final Status' },
  { key: 'critical_position_status', label: 'Critical Position Status' },
];

export interface MasterDataItem {
  id: string;
  category: MasterDataCategory;
  value: string;
  code: string;
  active: boolean;
  sortOrder: number;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface CandidateHistoryEntry {
  id: string;
  candidateId: string;
  candidateName: string;
  eventType: string;
  fromModule: string;
  toModule: string;
  summary: string;
  performedBy: string;
  performedByName: string;
  createdAt: string;
}

export interface ActivityLogEntry {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  userRole: string;
  action: string;
  module: string;
  recordId: string;
  recordRef: string;
  previousValue: string;
  updatedValue: string;
  createdAt: string;
}

export interface ImportJobRecord {
  id: string;
  fileName: string;
  importedCount: number;
  skippedDuplicates: number;
  errorCount: number;
  summary: string;
  importedBy: string;
  importedByName: string;
  createdAt: string;
}

export interface SystemSettings {
  organizationName: string;
  overdueDaysThreshold: number;
  duplicateMatchRule: 'name_and_salt' | 'name_and_position' | 'salt_only';
  balanceFormula: 'required_minus_joined' | 'required_minus_joined_and_under_hiring';
  allowNegativeBalanceDefault: boolean;
  updatedBy?: string;
  updatedAt?: string;
}

export const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  organizationName: 'Applus+ Recruitment & Mobilization Operations',
  overdueDaysThreshold: 30,
  duplicateMatchRule: 'name_and_salt',
  balanceFormula: 'required_minus_joined_and_under_hiring',
  allowNegativeBalanceDefault: false,
};

export const EMPTY_CANDIDATE_FIELDS: CandidateBaseFields = {
  srNo: 0,
  name: '',
  nationality: '',
  discipline: '',
  department: '',
  positionDisc: '',
  salt: '',
  currentLocation: '',
  source: '',
  processMethod: '',
  processingAgent: '',
  interviewResultSentDate: '',
  daysPassed: 0,
  biStatus: '',
  biDatePaid: '',
  medicalTestDate: '',
  medicalStatus: '',
  medicalResult: '',
  jobOfferAttestation: '',
  degreeAttestation: '',
  biometric: '',
  biometricDate: '',
  biometricDone: '',
  skillTest: '',
  passportSubmittedConsulate: '',
  visaStatus: '',
  visaStampedDate: '',
  oecClearance: '',
  immigrationClearance: '',
  passportDispatchDate: '',
  tentativeTravelDate: '',
  finalRemarks: '',
  eLearningSentDate: '',
  eLearningDone: '',
  joinedDate: '',
  drivingLicense: '',
  projectProposed: '',
  currentStage: 'Initial Documentation',
  status: 'Active',
  finalStatus: 'Underprocess',
  criticalPositionId: '',
};

export const MOBILIZATION_STAGES = [
  'Initial Documentation',
  'BI & Attestation',
  'Medical Processing',
  'Biometric & Skill Test',
  'Visa Processing',
  'OEC & Immigration Clearance',
  'Ready for Travel',
  'Awaiting Joining Confirmation',
] as const;

export function computeDaysPassed(interviewDateStr: string, fallback = 0): number {
  if (!interviewDateStr) return fallback;
  const parsed = new Date(interviewDateStr);
  if (Number.isNaN(parsed.getTime())) return fallback;
  const diffMs = Date.now() - parsed.getTime();
  return Math.max(0, Math.floor(diffMs / 86400_000));
}

export function deriveMobilizationStage(c: CandidateBaseFields): string {
  const lower = (v: string) => (v || '').trim().toLowerCase();
  if (c.joinedDate && lower(c.finalStatus).includes('join')) {
    return 'Awaiting Joining Confirmation';
  }
  if (c.tentativeTravelDate || lower(c.passportDispatchDate) !== '' || lower(c.immigrationClearance).includes('clear') || lower(c.immigrationClearance).includes('done')) {
    return 'Ready for Travel';
  }
  if (c.visaStampedDate || lower(c.visaStatus).includes('stamp') || lower(c.visaStatus).includes('issued')) {
    return 'OEC & Immigration Clearance';
  }
  if (lower(c.passportSubmittedConsulate) !== '' || lower(c.visaStatus).includes('process') || lower(c.visaStatus).includes('submit')) {
    return 'Visa Processing';
  }
  if (lower(c.biometricDone).includes('done') || lower(c.biometricDone).includes('yes') || lower(c.biometric).includes('done') || lower(c.biometric).includes('sched')) {
    return 'Biometric & Skill Test';
  }
  if (lower(c.medicalStatus) !== '' || c.medicalTestDate !== '') {
    return 'Medical Processing';
  }
  if (lower(c.biStatus) !== '' || lower(c.degreeAttestation) !== '' || lower(c.jobOfferAttestation) !== '') {
    return 'BI & Attestation';
  }
  return c.currentStage || 'Initial Documentation';
}

export function isCandidateAwaitingMedical(c: CandidateBaseFields): boolean {
  const s = (c.medicalStatus || '').toLowerCase();
  const r = (c.medicalResult || '').toLowerCase();
  if (r.includes('fit') || s.includes('done') || s.includes('complete') || s.includes('fit')) return false;
  return true;
}

export function isCandidateAwaitingBiometric(c: CandidateBaseFields): boolean {
  const done = (c.biometricDone || '').toLowerCase();
  const bio = (c.biometric || '').toLowerCase();
  if (done === 'yes' || done === 'done' || done === 'completed' || bio.includes('done') || bio.includes('complete')) {
    return false;
  }
  return true;
}

export function isCandidateUnderVisa(c: CandidateBaseFields): boolean {
  const v = (c.visaStatus || '').toLowerCase();
  const p = (c.passportSubmittedConsulate || '').toLowerCase();
  if (c.visaStampedDate || v.includes('stamp') || v.includes('issued')) return false;
  return v.includes('process') || v.includes('submit') || v.includes('apply') || v.includes('pending') || p.includes('yes') || p.includes('submit');
}

export function isCandidateAwaitingTravel(c: CandidateBaseFields): boolean {
  const v = (c.visaStatus || '').toLowerCase();
  const stamped = Boolean(c.visaStampedDate) || v.includes('stamp') || v.includes('issued');
  return stamped && !c.joinedDate;
}

export function getCandidateOverdueAlerts(
  c: CandidateBaseFields,
  thresholdDays: number
): string[] {
  return getCandidateOverdueActionItems(c, thresholdDays).map((item) => item.label);
}

export type CandidateModalTabKey =
  | 'basic'
  | 'bi_medical'
  | 'biometric_other'
  | 'visa_passport'
  | 'elearning_tentative'
  | 'final_status'
  | 'history';

export interface CandidateOverdueAction {
  label: string;
  tab: CandidateModalTabKey;
  highlightFields: Array<keyof CandidateBaseFields>;
  priority: number;
}

export type TransferMandatoryFieldKey =
  | 'salt'
  | 'biStatus'
  | 'medicalStatus'
  | 'biometric'
  | 'visaStatus'
  | 'eLearningDone';

export interface TransferMandatoryField {
  field: TransferMandatoryFieldKey;
  label: string;
  tab: CandidateModalTabKey;
  requirementText?: string;
}

export interface TransferChecklistItem extends TransferMandatoryField {
  satisfied: boolean;
}

export const TRANSFER_MANDATORY_FIELDS: TransferMandatoryField[] = [
  { field: 'salt', label: 'SALT', tab: 'basic' },
  { field: 'biStatus', label: 'BI Status', tab: 'bi_medical' },
  { field: 'medicalStatus', label: 'Medical Status', tab: 'bi_medical' },
  { field: 'biometric', label: 'Biometric', tab: 'biometric_other' },
  { field: 'visaStatus', label: 'Visa Status', tab: 'visa_passport' },
  { field: 'eLearningDone', label: 'E-Learning Done', tab: 'elearning_tentative' },
];

export const LOCAL_TRANSFER_MANDATORY_FIELDS: TransferMandatoryField[] = [
  {
    field: 'biStatus',
    label: 'BI Status',
    tab: 'bi_medical',
    requirementText: 'Finished (Cleared / Completed)',
  },
  {
    field: 'medicalStatus',
    label: 'Medical Status',
    tab: 'bi_medical',
    requirementText: 'Medically Fit',
  },
  {
    field: 'eLearningDone',
    label: 'E-Learning Done',
    tab: 'elearning_tentative',
    requirementText: 'Completed',
  },
];

export function isLocalTransferCandidate(
  c: Pick<CandidateBaseFields, 'processMethod'>
): boolean {
  return (c.processMethod || '').trim().toLowerCase().includes('local transfer');
}

export function isBiStatusFinished(biStatus: string): boolean {
  const v = (biStatus || '').trim().toLowerCase();
  if (!v) return false;
  const unfinished = new Set([
    'not started',
    'pending',
    'submitted',
    'in progress',
    'hold',
    'on hold',
    'waiting',
    'incomplete',
    'no',
    'failed',
    'rejected',
    'cancelled',
    'canceled',
  ]);
  return !unfinished.has(v);
}

export function getTransferMandatoryChecklist(
  c: Pick<CandidateBaseFields, TransferMandatoryFieldKey | 'processMethod'>
): TransferChecklistItem[] {
  if (isLocalTransferCandidate(c)) {
    return LOCAL_TRANSFER_MANDATORY_FIELDS.map((item) => {
      let satisfied = false;
      if (item.field === 'biStatus') {
        satisfied = isBiStatusFinished(c.biStatus);
      } else if (item.field === 'medicalStatus') {
        satisfied = (c.medicalStatus || '').trim().toLowerCase() === 'medically fit';
      } else if (item.field === 'eLearningDone') {
        satisfied = (c.eLearningDone || '').trim().toLowerCase() === 'completed';
      }
      return { ...item, satisfied };
    });
  }

  return TRANSFER_MANDATORY_FIELDS.map((item) => ({
    ...item,
    satisfied: Boolean(String(c[item.field] ?? '').trim()),
  }));
}

export function getMissingTransferMandatoryFields(
  c: Pick<CandidateBaseFields, TransferMandatoryFieldKey | 'processMethod'>
): TransferMandatoryField[] {
  return getTransferMandatoryChecklist(c).filter((item) => !item.satisfied);
}

export function getCandidateOverdueActionItems(
  c: CandidateBaseFields,
  thresholdDays: number
): CandidateOverdueAction[] {
  const actions: CandidateOverdueAction[] = [];
  const days = computeDaysPassed(c.interviewResultSentDate, c.daysPassed);

  if (days >= thresholdDays) {
    if (isCandidateAwaitingMedical(c)) {
      actions.push({
        label: `${days} days elapsed (threshold ${thresholdDays}d)`,
        tab: 'bi_medical',
        highlightFields: ['medicalTestDate', 'medicalStatus', 'medicalResult'],
        priority: 4,
      });
    } else if (isCandidateAwaitingBiometric(c)) {
      actions.push({
        label: `${days} days elapsed (threshold ${thresholdDays}d)`,
        tab: 'biometric_other',
        highlightFields: ['biometric', 'biometricDate', 'biometricDone'],
        priority: 4,
      });
    } else if (isCandidateUnderVisa(c)) {
      actions.push({
        label: `${days} days elapsed (threshold ${thresholdDays}d)`,
        tab: 'visa_passport',
        highlightFields: ['visaStatus', 'visaStampedDate', 'passportSubmittedConsulate'],
        priority: 4,
      });
    } else {
      actions.push({
        label: `${days} days elapsed (threshold ${thresholdDays}d)`,
        tab: 'final_status',
        highlightFields: ['finalStatus', 'joinedDate'],
        priority: 5,
      });
    }
  }

  if (!c.salt) {
    actions.push({
      label: 'Missing SALT',
      tab: 'basic',
      highlightFields: ['salt'],
      priority: 2,
    });
  }
  if (!c.processingAgent) {
    actions.push({
      label: 'No Processing Agent',
      tab: 'basic',
      highlightFields: ['processingAgent'],
      priority: 2,
    });
  }
  if (days >= 14 && isCandidateAwaitingMedical(c)) {
    actions.push({
      label: 'Medical Pending',
      tab: 'bi_medical',
      highlightFields: ['medicalTestDate', 'medicalStatus', 'medicalResult'],
      priority: 1,
    });
  }
  if (days >= 21 && isCandidateAwaitingBiometric(c)) {
    actions.push({
      label: 'Biometric Pending',
      tab: 'biometric_other',
      highlightFields: ['biometric', 'biometricDate', 'biometricDone'],
      priority: 1,
    });
  }
  if (c.tentativeTravelDate) {
    const travel = new Date(c.tentativeTravelDate);
    if (!Number.isNaN(travel.getTime()) && travel.getTime() < Date.now() && !c.joinedDate) {
      actions.push({
        label: 'Tentative travel date passed',
        tab: 'elearning_tentative',
        highlightFields: ['tentativeTravelDate', 'joinedDate'],
        priority: 1,
      });
    }
  }

  return actions;
}

export function getPrimaryOverdueAction(
  c: CandidateBaseFields,
  thresholdDays: number
): {
  tab: CandidateModalTabKey;
  highlightFields: Array<keyof CandidateBaseFields>;
} {
  const actions = getCandidateOverdueActionItems(c, thresholdDays);
  if (actions.length === 0) {
    return { tab: 'basic', highlightFields: [] };
  }
  const sorted = [...actions].sort((a, b) => a.priority - b.priority);
  const primary = sorted[0];
  const allFields = Array.from(
    new Set(actions.flatMap((action) => action.highlightFields))
  );
  return {
    tab: primary.tab,
    highlightFields: allFields,
  };
}

// =========================================================================
// CV TRACKER MODULE TYPES (47 EXACT WORKSHEET COLUMNS)
// =========================================================================

export interface CVTrackerBaseFields {
  srNo: number;
  submissionDate: string;
  saltNumber: string;
  candidateName: string;
  positionApplied: string;
  positionLevel: string;
  departments: string;
  priority: string;
  nationality: string;
  age: string;
  totalYearsExperience: string;
  education: string;
  email: string;
  contactNumber: string;
  driverLicense: string;
  recruiter: string;
  sourceAgent: string;
  recruitmentCvReviewResult: string;
  coordinator: string;
  recruitmentCvReviewRemarks: string;
  offerAcceptance: string;
  statusOfHiringProcess: string;
  eta: string;
  recruitmentInterviewResult: string;
  recruitmentInterviewSendCvTo: string;
  recruitmentInterviewRemarks: string;
  departmentEvaluationResult: string;
  departmentShortlistingDate: string;
  deptInterviewDate: string;
  timeStart: string;
  timeEnd: string;
  interviewStatusDept: string;
  interviewResultDateDept: string;
  interviewScheduledDate: string;
  interviewStatusClient: string;
  interviewFeedbackDate: string;
  candidateResultProvidedDate: string;
  jobOfferIssuedDate: string;
  offerStatus: string;
  offerFeedback: string;
  proceedToMobilization: string;
  processingAgent: string;
  processDate: string;
  candidateFinalStatus: string;
  finalStatusDate: string;
  basicSalary: string;
  housing: string;
  transportation: string;
  food: string;
  otherAllowance: string;
  mobilizedCandidateId: string;
}

export interface CVTrackerRecord extends CVTrackerBaseFields {
  id: string;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export const EMPTY_CV_TRACKER_FIELDS: CVTrackerBaseFields = {
  srNo: 0,
  submissionDate: '',
  saltNumber: '',
  candidateName: '',
  positionApplied: '',
  positionLevel: '',
  departments: '',
  priority: '',
  nationality: '',
  age: '',
  totalYearsExperience: '',
  education: '',
  email: '',
  contactNumber: '',
  driverLicense: '',
  recruiter: '',
  sourceAgent: '',
  recruitmentCvReviewResult: '',
  coordinator: '',
  recruitmentCvReviewRemarks: '',
  offerAcceptance: '',
  statusOfHiringProcess: '',
  eta: '',
  recruitmentInterviewResult: '',
  recruitmentInterviewSendCvTo: '',
  recruitmentInterviewRemarks: '',
  departmentEvaluationResult: '',
  departmentShortlistingDate: '',
  deptInterviewDate: '',
  timeStart: '',
  timeEnd: '',
  interviewStatusDept: '',
  interviewResultDateDept: '',
  interviewScheduledDate: '',
  interviewStatusClient: '',
  interviewFeedbackDate: '',
  candidateResultProvidedDate: '',
  jobOfferIssuedDate: '',
  offerStatus: '',
  offerFeedback: '',
  proceedToMobilization: '',
  processingAgent: '',
  processDate: '',
  candidateFinalStatus: '',
  finalStatusDate: '',
  basicSalary: '',
  housing: '',
  transportation: '',
  food: '',
  otherAllowance: '',
  mobilizedCandidateId: '',
};

export type CVTrackerEditSection =
  | 'Edit Candidate Info'
  | 'CV Review Status'
  | 'Offer Acceptance'
  | 'Recruitment Interview Status'
  | 'Department Status'
  | 'Client Status'
  | 'Final Offer'
  | 'Offer Status'
  | 'Mobilization Status';

export const CV_TRACKER_EDIT_SECTIONS: CVTrackerEditSection[] = [
  'Edit Candidate Info',
  'CV Review Status',
  'Offer Acceptance',
  'Recruitment Interview Status',
  'Department Status',
  'Client Status',
  'Final Offer',
  'Offer Status',
  'Mobilization Status',
];

export const CV_TRACKER_COLUMNS: Array<{
  key: keyof CVTrackerBaseFields;
  header: string;
  section: CVTrackerEditSection;
  defaultVisible: boolean;
}> = [
  { key: 'srNo', header: 'SR No', section: 'Edit Candidate Info', defaultVisible: true },
  { key: 'submissionDate', header: 'Submission Date', section: 'Edit Candidate Info', defaultVisible: true },
  { key: 'saltNumber', header: 'SALT Number', section: 'Edit Candidate Info', defaultVisible: true },
  { key: 'candidateName', header: 'Candidate Name', section: 'Edit Candidate Info', defaultVisible: true },
  { key: 'positionApplied', header: 'Position Applied', section: 'Edit Candidate Info', defaultVisible: true },
  { key: 'positionLevel', header: 'Position Level', section: 'Edit Candidate Info', defaultVisible: false },
  { key: 'departments', header: 'Departments', section: 'Edit Candidate Info', defaultVisible: true },
  { key: 'priority', header: 'Priority', section: 'Edit Candidate Info', defaultVisible: true },
  { key: 'nationality', header: 'Nationality', section: 'Edit Candidate Info', defaultVisible: true },
  { key: 'age', header: 'Age', section: 'Edit Candidate Info', defaultVisible: false },
  { key: 'totalYearsExperience', header: 'Total Years Experience', section: 'Edit Candidate Info', defaultVisible: false },
  { key: 'education', header: 'Education', section: 'Edit Candidate Info', defaultVisible: false },
  { key: 'email', header: 'Email', section: 'Edit Candidate Info', defaultVisible: false },
  { key: 'contactNumber', header: 'Contact Number', section: 'Edit Candidate Info', defaultVisible: false },
  { key: 'driverLicense', header: 'Driver License', section: 'Edit Candidate Info', defaultVisible: false },
  { key: 'recruiter', header: 'Recruiter', section: 'Edit Candidate Info', defaultVisible: true },
  { key: 'sourceAgent', header: 'Source/ Agent', section: 'Edit Candidate Info', defaultVisible: false },
  { key: 'recruitmentCvReviewResult', header: 'Recruitment CV review result', section: 'CV Review Status', defaultVisible: true },
  { key: 'coordinator', header: 'Coordinator', section: 'CV Review Status', defaultVisible: false },
  { key: 'recruitmentCvReviewRemarks', header: 'Recruitment CV Review Remarks', section: 'CV Review Status', defaultVisible: false },
  { key: 'offerAcceptance', header: 'Offer acceptance', section: 'Offer Acceptance', defaultVisible: false },
  { key: 'statusOfHiringProcess', header: 'Status of Hiring Process', section: 'Offer Acceptance', defaultVisible: true },
  { key: 'eta', header: 'ETA', section: 'Offer Acceptance', defaultVisible: false },
  { key: 'recruitmentInterviewResult', header: 'Recruitment interview result', section: 'Recruitment Interview Status', defaultVisible: false },
  { key: 'recruitmentInterviewSendCvTo', header: 'Recruitment Interview Result (send CV to ..)', section: 'Recruitment Interview Status', defaultVisible: false },
  { key: 'recruitmentInterviewRemarks', header: 'Recruitment Interview Remarks', section: 'Recruitment Interview Status', defaultVisible: false },
  { key: 'departmentEvaluationResult', header: 'Department Evaluation Result', section: 'Department Status', defaultVisible: false },
  { key: 'departmentShortlistingDate', header: 'Department Shortlisting Date', section: 'Department Status', defaultVisible: false },
  { key: 'deptInterviewDate', header: 'Dept Interview Date', section: 'Department Status', defaultVisible: false },
  { key: 'timeStart', header: 'Time Start', section: 'Department Status', defaultVisible: false },
  { key: 'timeEnd', header: 'Time End', section: 'Department Status', defaultVisible: false },
  { key: 'interviewStatusDept', header: 'Interview Status (Dept)', section: 'Department Status', defaultVisible: true },
  { key: 'interviewResultDateDept', header: 'Interview Result Date (Dept)', section: 'Department Status', defaultVisible: false },
  { key: 'interviewScheduledDate', header: 'Interview Scheduled Date', section: 'Client Status', defaultVisible: false },
  { key: 'interviewStatusClient', header: 'Interview Status (Client)', section: 'Client Status', defaultVisible: true },
  { key: 'interviewFeedbackDate', header: 'Interview Feedback Date', section: 'Client Status', defaultVisible: false },
  { key: 'candidateResultProvidedDate', header: 'Candidate Result Provided Date', section: 'Client Status', defaultVisible: false },
  { key: 'jobOfferIssuedDate', header: 'Job Offer Issued Date', section: 'Offer Status', defaultVisible: false },
  { key: 'offerStatus', header: 'Offer Status', section: 'Offer Status', defaultVisible: true },
  { key: 'offerFeedback', header: 'Offer Feedback', section: 'Offer Status', defaultVisible: false },
  { key: 'proceedToMobilization', header: 'Proceed to Mobilization', section: 'Mobilization Status', defaultVisible: true },
  { key: 'processingAgent', header: 'Processing Agent', section: 'Mobilization Status', defaultVisible: false },
  { key: 'processDate', header: 'Process Date', section: 'Mobilization Status', defaultVisible: false },
  { key: 'candidateFinalStatus', header: 'Candidate Final Status', section: 'Mobilization Status', defaultVisible: true },
  { key: 'finalStatusDate', header: 'Date', section: 'Mobilization Status', defaultVisible: false },
  { key: 'basicSalary', header: 'Basic Salary', section: 'Final Offer', defaultVisible: false },
  { key: 'housing', header: 'Housing', section: 'Final Offer', defaultVisible: false },
  { key: 'transportation', header: 'Transportation', section: 'Final Offer', defaultVisible: false },
  { key: 'food', header: 'Food', section: 'Final Offer', defaultVisible: false },
  { key: 'otherAllowance', header: 'Other Allowance', section: 'Final Offer', defaultVisible: false },
];

export type CVLineupOutcome =
  | 'Lined Up'
  | 'Shortlisted'
  | 'Interview Scheduled'
  | 'Selected'
  | 'Rejected'
  | 'On Hold'
  | 'Backed Out';

export const CV_LINEUP_OUTCOMES: CVLineupOutcome[] = [
  'Lined Up',
  'Shortlisted',
  'Interview Scheduled',
  'Selected',
  'Rejected',
  'On Hold',
  'Backed Out',
];

export interface CVLineupHistoryEntry {
  id: string;
  cvTrackerId: string;
  candidateName: string;
  saltNumber: string;
  department: string;
  clientName: string;
  positionApplied: string;
  lineupDate: string;
  outcome: CVLineupOutcome;
  rejectionReason: string;
  remarks: string;
  linedUpByName: string;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

// =========================================================================
// RECRUITMENT PLAN MODULE TYPES
// =========================================================================

export const RECRUITMENT_PLAN_STATUS_OPTIONS = [
  'Joined',
  'Underprocess',
  'Removed from mobilization',
] as const;

export interface RecruitmentPlanBaseFields {
  rowOrder: number;
  srNo: string;
  saltNo: string;
  dateReqRaised: string;
  department: string;
  saltPosition: string;
  actualPosition: string;
  contractNo: string;
  name: string;
  status: string;
  joiningDate: string;
  badgeNo: string;
  remarks: string;
}

export interface RecruitmentPlanRecord extends RecruitmentPlanBaseFields {
  id: string;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export const EMPTY_RECRUITMENT_PLAN_FIELDS: RecruitmentPlanBaseFields = {
  rowOrder: 0,
  srNo: '',
  saltNo: '',
  dateReqRaised: '',
  department: '',
  saltPosition: '',
  actualPosition: '',
  contractNo: '',
  name: '',
  status: '',
  joiningDate: '',
  badgeNo: '',
  remarks: '',
};

// =========================================================================
// MASTER HR RECORD MODULE TYPES (ALL EMPLOYEES & TEMPORARY ID)
// =========================================================================

export interface MasterHREmployeeBaseFields {
  rowOrder: number;
  srNo: string;
  name: string;
  department: string;
  position: string;
  badgeNo: string;
  location: string;
  doj: string;
  nationality: string;
  saltNumber: string;
  agent: string;
  visa: string;
  visaNumber: string;
  contractor: string;
  contractorDesc: string;
  mobileNumber: string;
  countryNumber: string;
  ksaNumber: string;
  email: string;
  companyEmail: string;
  temporaryPassword: string;
  manager: string;
  costCenter: string;
  managerEmail: string;
  iqamaNumber: string;
  iqamaProfession: string;
  iqamaExpiryDate: string;
  address: string;
  shortAddress: string;
  remarks: string;
}

export interface MasterHREmployeeRecord extends MasterHREmployeeBaseFields {
  id: string;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export const EMPTY_MASTER_HR_EMPLOYEE_FIELDS: MasterHREmployeeBaseFields = {
  rowOrder: 0,
  srNo: '',
  name: '',
  department: '',
  position: '',
  badgeNo: '',
  location: '',
  doj: '',
  nationality: '',
  saltNumber: '',
  agent: '',
  visa: '',
  visaNumber: '',
  contractor: '',
  contractorDesc: '',
  mobileNumber: '',
  countryNumber: '',
  ksaNumber: '',
  email: '',
  companyEmail: '',
  temporaryPassword: '',
  manager: '',
  costCenter: '',
  managerEmail: '',
  iqamaNumber: '',
  iqamaProfession: '',
  iqamaExpiryDate: '',
  address: '',
  shortAddress: '',
  remarks: '',
};

export interface MasterHRTempIdBaseFields {
  rowOrder: number;
  srNo: string;
  name: string;
  department: string;
  position: string;
  badgeNo: string;
  project: string;
  dojArrivalDate: string;
  nationality: string;
  contractor: string;
  contactNumber: string;
  email: string;
  companyEmail: string;
  temporaryPassword: string;
  manager: string;
  costCenter: string;
  managerEmail: string;
}

export interface MasterHRTempIdRecord extends MasterHRTempIdBaseFields {
  id: string;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export const EMPTY_MASTER_HR_TEMP_ID_FIELDS: MasterHRTempIdBaseFields = {
  rowOrder: 0,
  srNo: '',
  name: '',
  department: '',
  position: '',
  badgeNo: '',
  project: '',
  dojArrivalDate: '',
  nationality: '',
  contractor: '',
  contactNumber: '',
  email: '',
  companyEmail: '',
  temporaryPassword: '',
  manager: '',
  costCenter: '',
  managerEmail: '',
};

export function deriveMasterHRAgentFromVisa(visa: string, currentAgent = ''): string {
  const v = (visa || '').trim().toLowerCase();
  if (v.includes('sraco')) return 'SRACO';
  if (v.includes('mawrd')) return 'MAWRD';
  if (v.includes('velosi')) return 'Velosi';
  return (currentAgent || '').trim();
}

// =========================================================================
// DEPARTMENT DIRECTORY MODULE TYPES (HOD, MANAGER, MEMBER)
// =========================================================================

export type DepartmentMemberRole = 'HOD' | 'Manager' | 'Member';

export const DEPARTMENT_MEMBER_ROLES: DepartmentMemberRole[] = [
  'HOD',
  'Manager',
  'Member',
];

export interface DepartmentDirectoryBaseFields {
  rowOrder: number;
  srNo: string;
  department: string;
  role: DepartmentMemberRole;
  name: string;
  email: string;
  notes: string;
}

export interface DepartmentDirectoryRecord extends DepartmentDirectoryBaseFields {
  id: string;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export const EMPTY_DEPARTMENT_DIRECTORY_FIELDS: DepartmentDirectoryBaseFields = {
  rowOrder: 0,
  srNo: '',
  department: '',
  role: 'Member',
  name: '',
  email: '',
  notes: '',
};

// =========================================================================
// SAMPLE DYNAMIC TABLES MODULE (MAIN TABLES + LINKED SUB-TABLES)
// =========================================================================

export type SampleTableKind = 'main' | 'sub';

export type SampleColumnType = 'text' | 'number' | 'date' | 'link' | 'lookup';

export interface SampleColumnDef {
  id: string;
  label: string;
  type: SampleColumnType;
  /** For 'link' and 'lookup': Main table ID to reference */
  sourceTableId?: string;
  /** For 'link': Column ID in the Main table whose values can be picked */
  sourceColId?: string;
  /** For 'lookup': Column ID in THIS sub-table whose value is matched against the Main table */
  localMatchColId?: string;
  /** For 'lookup': Key column ID in the Main table to match against */
  sourceMatchColId?: string;
  /** For 'lookup': Value column ID in the Main table to pull into this column */
  sourceReturnColId?: string;
}

export interface SampleTableBaseFields {
  name: string;
  tableKind: SampleTableKind;
  parentTableId: string;
  description: string;
  columns: SampleColumnDef[];
}

export interface SampleTableRecord extends SampleTableBaseFields {
  id: string;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface SampleTableRowBaseFields {
  tableId: string;
  rowOrder: number;
  cells: Record<string, string>;
}

export interface SampleTableRowRecord extends SampleTableRowBaseFields {
  id: string;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export interface SampleDocumentTemplateRecord {
  id: string;
  name: string;
  content: string;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}
