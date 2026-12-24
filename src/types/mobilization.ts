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
  | 'candidate_interview'
  | 'recruitment_plan'
  | 'manpower_request'
  | 'underprocess'
  | 'newly_joined'
  | 'closed_applicant'
  | 'critical_position'
  | 'master_hr_record'
  | 'department_directory'
  | 'sample'
  | 'request_forms'
  | 'pdf_tools'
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
  ticketStatus: string;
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
  nationalityRequirement: string;
  yearsOfExperience: string;
  genderPreference: string;
  jobDescription: string;
  educationRequirement: string;
  trainingCertificates: string;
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
  | 'ticket_status'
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
  { key: 'process_methods', label: 'Mode of Hiring / Process Methods' },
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
  { key: 'ticket_status', label: 'Ticket Status' },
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
  navAccessJson?: string;
  updatedBy?: string;
  updatedAt?: string;
}

export const DEFAULT_SYSTEM_SETTINGS: SystemSettings = {
  organizationName: 'Applus+ Recruitment & Mobilization Operations',
  overdueDaysThreshold: 30,
  duplicateMatchRule: 'name_and_salt',
  balanceFormula: 'required_minus_joined_and_under_hiring',
  allowNegativeBalanceDefault: false,
  navAccessJson: '',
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
  ticketStatus: '',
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
  | 'name'
  | 'department'
  | 'positionDisc'
  | 'nationality'
  | 'projectProposed'
  | 'drivingLicense'
  | 'processMethod'
  | 'tentativeTravelDate'
  | 'salt'
  | 'biStatus'
  | 'medicalStatus'
  | 'biometric'
  | 'visaStatus'
  | 'ticketStatus'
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

export const RECRUITMENT_REQUIRED_PROFILE_FIELDS: TransferMandatoryField[] = [
  { field: 'name', label: 'Name', tab: 'basic' },
  { field: 'department', label: 'Department', tab: 'basic' },
  { field: 'positionDisc', label: 'Position Applied', tab: 'basic' },
  { field: 'nationality', label: 'Nationality', tab: 'basic' },
  { field: 'projectProposed', label: 'Project', tab: 'basic' },
  { field: 'drivingLicense', label: 'Driver License', tab: 'basic' },
  {
    field: 'processMethod',
    label: 'Mode of Hiring',
    tab: 'basic',
    requirementText: 'Overseas or Local Transfer',
  },
  { field: 'tentativeTravelDate', label: 'ETA', tab: 'basic' },
];

export const TRANSFER_MANDATORY_FIELDS: TransferMandatoryField[] = [
  { field: 'biStatus', label: 'BI Status', tab: 'bi_medical', requirementText: 'Not Empty' },
  {
    field: 'medicalStatus',
    label: 'Medical Status',
    tab: 'bi_medical',
    requirementText: 'Fit to Work',
  },
  {
    field: 'visaStatus',
    label: 'Visa Status',
    tab: 'visa_passport',
    requirementText: 'Visa Stamped',
  },
  {
    field: 'ticketStatus',
    label: 'Ticket Status',
    tab: 'elearning_tentative',
    requirementText: 'Ticket Issued',
  },
];

export const LOCAL_TRANSFER_MANDATORY_FIELDS: TransferMandatoryField[] = [
  {
    field: 'biStatus',
    label: 'BI Status',
    tab: 'bi_medical',
    requirementText: 'Not Empty',
  },
  {
    field: 'medicalStatus',
    label: 'Medical Status',
    tab: 'bi_medical',
    requirementText: 'Fit to Work',
  },
  {
    field: 'eLearningDone',
    label: 'E-Learning Done',
    tab: 'elearning_tentative',
    requirementText: 'Completed',
  },
];

export type HiringMode = 'Overseas' | 'Local Transfer';

export function isLocalTransferCandidate(
  c: Pick<CandidateBaseFields, 'processMethod'>
): boolean {
  return (c.processMethod || '').trim().toLowerCase().includes('local');
}

export function getCandidateHiringMode(
  c: Pick<CandidateBaseFields, 'processMethod'>
): HiringMode {
  return isLocalTransferCandidate(c) ? 'Local Transfer' : 'Overseas';
}

export function isBiStatusProvided(biStatus: string): boolean {
  return Boolean((biStatus || '').trim());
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

export function isMedicalFitToWork(
  c: Pick<CandidateBaseFields, 'medicalStatus' | 'medicalResult'>
): boolean {
  const status = (c.medicalStatus || '').trim().toLowerCase();
  const result = (c.medicalResult || '').trim().toLowerCase();
  const statusFit = Boolean(status) && !status.includes('unfit') && status.includes('fit');
  const resultFit = Boolean(result) && !result.includes('unfit') && result.includes('fit');
  return statusFit || resultFit;
}

export function isVisaStamped(
  c: Pick<CandidateBaseFields, 'visaStatus' | 'visaStampedDate'>
): boolean {
  const status = (c.visaStatus || '').trim().toLowerCase();
  return Boolean((c.visaStampedDate || '').trim()) || status.includes('stamp');
}

export function isTicketIssued(
  c: Pick<CandidateBaseFields, 'ticketStatus'>
): boolean {
  const v = (c.ticketStatus || '').trim().toLowerCase();
  if (!v) return false;
  if (v.includes('not issued') || v.includes('pending') || v.includes('cancel') || v === 'no') {
    return false;
  }
  return (
    v.includes('issued') ||
    v.includes('booked') ||
    v.includes('confirmed') ||
    v.includes('done') ||
    v.includes('complete') ||
    v === 'yes'
  );
}

export function isELearningCompleted(
  c: Pick<CandidateBaseFields, 'eLearningDone'>
): boolean {
  const v = (c.eLearningDone || '').trim().toLowerCase();
  if (!v) return false;
  if (v.includes('not') || v.includes('pending') || v.includes('in progress') || v === 'sent') {
    return false;
  }
  return v.includes('complete') || v.includes('done') || v === 'yes';
}

export function isCandidateJoined(
  c: Pick<CandidateBaseFields, 'joinedDate' | 'finalStatus'> & {
    recordStatus?: CandidateRecord['recordStatus'];
  }
): boolean {
  if (c.recordStatus === 'Transferred') return true;
  if ((c.joinedDate || '').trim()) return true;
  const fs = (c.finalStatus || '').trim().toLowerCase();
  return fs === 'joined' || fs === 'hired' || fs === 'completed';
}

export interface HiringProgressStep {
  key: 'bi' | 'medical' | 'visa' | 'ticket' | 'elearning' | 'joining';
  label: string;
  shortLabel: string;
  requirementText: string;
  satisfied: boolean;
  field: keyof CandidateBaseFields;
  tab: CandidateModalTabKey;
  currentValue: string;
}

export interface HiringProgressSummary {
  mode: HiringMode;
  steps: HiringProgressStep[];
  completedCount: number;
  totalCount: number;
  percent: number;
  isCompleted: boolean;
}

export function computeHiringProgress(
  c: Pick<
    CandidateBaseFields,
    | 'processMethod'
    | 'biStatus'
    | 'medicalStatus'
    | 'medicalResult'
    | 'visaStatus'
    | 'visaStampedDate'
    | 'ticketStatus'
    | 'eLearningDone'
    | 'joinedDate'
    | 'finalStatus'
  > & { recordStatus?: CandidateRecord['recordStatus'] }
): HiringProgressSummary {
  const mode = getCandidateHiringMode(c);
  const biDone = isBiStatusProvided(c.biStatus);
  const medicalDone = isMedicalFitToWork(c);
  const joinedDone = isCandidateJoined(c);

  const steps: HiringProgressStep[] =
    mode === 'Local Transfer'
      ? [
          {
            key: 'bi',
            label: 'Background Check (BI)',
            shortLabel: 'BI',
            requirementText: 'Not empty',
            satisfied: biDone,
            field: 'biStatus',
            tab: 'bi_medical',
            currentValue: c.biStatus || 'Pending',
          },
          {
            key: 'medical',
            label: 'Medical',
            shortLabel: 'Medical',
            requirementText: 'Fit to Work',
            satisfied: medicalDone,
            field: 'medicalStatus',
            tab: 'bi_medical',
            currentValue: c.medicalStatus || c.medicalResult || 'Pending',
          },
          {
            key: 'elearning',
            label: 'E-Learning',
            shortLabel: 'E-Learning',
            requirementText: 'Completed',
            satisfied: isELearningCompleted(c),
            field: 'eLearningDone',
            tab: 'elearning_tentative',
            currentValue: c.eLearningDone || 'Pending',
          },
          {
            key: 'joining',
            label: 'Joining',
            shortLabel: 'Joining',
            requirementText: 'Joined',
            satisfied: joinedDone,
            field: 'joinedDate',
            tab: 'final_status',
            currentValue: c.joinedDate || (joinedDone ? 'Joined' : 'Pending'),
          },
        ]
      : [
          {
            key: 'bi',
            label: 'Background Check (BI)',
            shortLabel: 'BI',
            requirementText: 'Not empty',
            satisfied: biDone,
            field: 'biStatus',
            tab: 'bi_medical',
            currentValue: c.biStatus || 'Pending',
          },
          {
            key: 'medical',
            label: 'Medical',
            shortLabel: 'Medical',
            requirementText: 'Fit to Work',
            satisfied: medicalDone,
            field: 'medicalStatus',
            tab: 'bi_medical',
            currentValue: c.medicalStatus || c.medicalResult || 'Pending',
          },
          {
            key: 'visa',
            label: 'Visa Status',
            shortLabel: 'Visa',
            requirementText: 'Stamped',
            satisfied: isVisaStamped(c),
            field: 'visaStatus',
            tab: 'visa_passport',
            currentValue: c.visaStatus || (c.visaStampedDate ? `Stamped (${c.visaStampedDate})` : 'Pending'),
          },
          {
            key: 'ticket',
            label: 'Ticket Issued',
            shortLabel: 'Ticket',
            requirementText: 'Issued',
            satisfied: isTicketIssued(c),
            field: 'ticketStatus',
            tab: 'elearning_tentative',
            currentValue: c.ticketStatus || 'Pending',
          },
          {
            key: 'joining',
            label: 'Joining',
            shortLabel: 'Joining',
            requirementText: 'Joined',
            satisfied: joinedDone,
            field: 'joinedDate',
            tab: 'final_status',
            currentValue: c.joinedDate || (joinedDone ? 'Joined' : 'Pending'),
          },
        ];

  const completedCount = steps.filter((s) => s.satisfied).length;
  const totalCount = steps.length;
  const percent = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  return {
    mode,
    steps,
    completedCount,
    totalCount,
    percent,
    isCompleted: completedCount === totalCount,
  };
}

/**
 * Mobilization ETA timeline baselines:
 * - Local Transfer: 4 weeks (28 days) = 1w BI + 1w Medical + 1w E-Learning + 1w Joining Formalities
 * - Overseas: ~2 months (60 days) = 1w BI + 1w Medical + ~4w Attestation/Biometrics/Visa + 1w Ticket + 1w Joining
 */
export const LOCAL_TRANSFER_ETA_DAYS = 28; // 4 weeks (1w BI + 1w Medical + 1w E-Learning + 1w Joining)
export const OVERSEAS_ETA_DAYS = 56; // 8 weeks / ~2 months (1w BI + 1w Medical + 4w Visa/Other + 1w Ticket + 1w Joining)

export const ETA_REVISION_REASON_PRESETS = [
  'Notice Period',
  'Medical Re-test / Follow-up',
  'Visa / Embassy Delay',
  'Iqama Transfer Delay',
  'BI Verification Delay',
  'Ticket / Flight Rescheduled',
  'Early Mobilization',
] as const;

function parseYmdDate(input: string): Date | null {
  const s = (input || '').trim();
  if (!s) return null;
  const isoMatch = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]) - 1;
    const d = Number(isoMatch[3]);
    const dt = new Date(Date.UTC(y, m, d));
    return Number.isNaN(dt.getTime()) ? null : dt;
  }
  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate()));
}

function formatUtcYmd(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getTodayIsoDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysToIsoDate(isoDate: string, days: number): string {
  const base = parseYmdDate(isoDate) ?? parseYmdDate(getTodayIsoDate())!;
  const next = new Date(base.getTime() + days * 24 * 60 * 60 * 1000);
  return formatUtcYmd(next);
}

export interface BaselineEtaInfo {
  mode: HiringMode;
  anchorDate: string;
  durationDays: number;
  durationLabel: string;
  etaDate: string;
}

export function computeBaselineEta(
  c: Pick<CandidateBaseFields, 'processMethod' | 'interviewResultSentDate'>,
  fallbackAnchorIso?: string
): BaselineEtaInfo {
  const mode = getCandidateHiringMode(c);
  const parsedInterview = parseYmdDate(c.interviewResultSentDate);
  const anchorDate = parsedInterview
    ? formatUtcYmd(parsedInterview)
    : fallbackAnchorIso && parseYmdDate(fallbackAnchorIso)
      ? formatUtcYmd(parseYmdDate(fallbackAnchorIso)!)
      : getTodayIsoDate();
  const durationDays = mode === 'Local Transfer' ? LOCAL_TRANSFER_ETA_DAYS : OVERSEAS_ETA_DAYS;
  const durationLabel =
    mode === 'Local Transfer' ? '4 wks (1m)' : '8 wks (~2m)';
  return {
    mode,
    anchorDate,
    durationDays,
    durationLabel,
    etaDate: addDaysToIsoDate(anchorDate, durationDays),
  };
}

export interface RemainingEtaStepItem {
  label: string;
  weeks: number;
}

export interface RemainingEtaSuggestion {
  mode: HiringMode;
  remainingDays: number;
  remainingWeeks: number;
  suggestedDate: string;
  pendingLabels: string[];
  remainingSteps: RemainingEtaStepItem[];
  isReportInOfficeReady: boolean;
  isCompleted: boolean;
}

export function computeRemainingSuggestedEta(
  c: Pick<
    CandidateBaseFields,
    | 'processMethod'
    | 'biStatus'
    | 'medicalStatus'
    | 'medicalResult'
    | 'visaStatus'
    | 'visaStampedDate'
    | 'ticketStatus'
    | 'eLearningDone'
    | 'joinedDate'
    | 'finalStatus'
  > & { recordStatus?: CandidateRecord['recordStatus'] },
  todayIso = getTodayIsoDate()
): RemainingEtaSuggestion {
  const progress = computeHiringProgress(c);
  const joinedDone = isCandidateJoined(c);
  if (joinedDone || progress.isCompleted) {
    return {
      mode: progress.mode,
      remainingDays: 0,
      remainingWeeks: 0,
      suggestedDate: c.joinedDate || todayIso,
      pendingLabels: [],
      remainingSteps: [],
      isReportInOfficeReady: false,
      isCompleted: true,
    };
  }

  let remainingWeeks = 0;
  const pendingLabels: string[] = [];
  const remainingSteps: RemainingEtaStepItem[] = [];
  for (const step of progress.steps) {
    if (step.satisfied) continue;
    const weeks =
      progress.mode === 'Overseas' && step.key === 'visa'
        ? 4 // Attestation, biometrics & embassy visa stamping (~4 weeks)
        : 1; // 1w per remaining milestone (BI, Medical, E-Learning, Ticket, Joining)
    remainingWeeks += weeks;
    pendingLabels.push(step.shortLabel);
    remainingSteps.push({ label: step.shortLabel, weeks });
  }

  const preJoiningSteps = progress.steps.filter((s) => s.key !== 'joining');
  const allPreJoiningDone = preJoiningSteps.every((s) => s.satisfied);
  const isReportInOfficeReady =
    progress.mode === 'Overseas'
      ? isTicketIssued(c) || allPreJoiningDone
      : allPreJoiningDone;

  // Once Ticket is Issued (Overseas) or BI+Medical+E-Learning are done (Local), only Report in Office / Joining remains (1w default)
  const effectiveWeeks = isReportInOfficeReady ? 1 : Math.max(1, remainingWeeks);
  const remainingDays = effectiveWeeks * 7;

  return {
    mode: progress.mode,
    remainingDays,
    remainingWeeks: effectiveWeeks,
    suggestedDate: addDaysToIsoDate(todayIso, remainingDays),
    pendingLabels,
    remainingSteps,
    isReportInOfficeReady,
    isCompleted: false,
  };
}

export interface EtaHealthStatus {
  state: 'completed' | 'missing' | 'overdue' | 'due_soon' | 'on_track';
  daysRemaining: number | null;
  label: string;
}

export function getEtaHealthStatus(
  c: Pick<CandidateBaseFields, 'tentativeTravelDate' | 'joinedDate' | 'finalStatus'> & {
    recordStatus?: CandidateRecord['recordStatus'];
  },
  todayIso = getTodayIsoDate()
): EtaHealthStatus {
  if (isCandidateJoined(c)) {
    return { state: 'completed', daysRemaining: 0, label: 'Completed' };
  }
  const etaDt = parseYmdDate(c.tentativeTravelDate);
  if (!etaDt) {
    return { state: 'missing', daysRemaining: null, label: 'No ETA' };
  }
  const todayDt = parseYmdDate(todayIso)!;
  const diffDays = Math.round((etaDt.getTime() - todayDt.getTime()) / (24 * 60 * 60 * 1000));
  if (diffDays < 0) {
    return {
      state: 'overdue',
      daysRemaining: diffDays,
      label: `Overdue ${Math.abs(diffDays)}d`,
    };
  }
  if (diffDays === 0) {
    return { state: 'due_soon', daysRemaining: 0, label: 'Due Today' };
  }
  if (diffDays <= 7) {
    return { state: 'due_soon', daysRemaining: diffDays, label: `In ${diffDays}d` };
  }
  return { state: 'on_track', daysRemaining: diffDays, label: `In ${diffDays}d` };
}

export interface PositionAppliedLookup {
  byMobilizedId: Map<string, string>;
  byNameAndDept: Map<string, string>;
  byName: Map<string, string>;
}

function normPositionMatchKey(val: string): string {
  return (val || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function buildPositionAppliedLookup(
  cvRows: Array<
    Pick<CVTrackerRecord, 'mobilizedCandidateId' | 'candidateName' | 'departments' | 'positionApplied'>
  >
): PositionAppliedLookup {
  const byMobilizedId = new Map<string, string>();
  const byNameAndDept = new Map<string, string>();
  const byName = new Map<string, string>();

  for (const row of cvRows) {
    const pos = (row.positionApplied || '').trim();
    if (!pos) continue;
    if (row.mobilizedCandidateId) {
      byMobilizedId.set(row.mobilizedCandidateId, pos);
    }
    const nameKey = normPositionMatchKey(row.candidateName);
    if (!nameKey) continue;
    if (!byName.has(nameKey)) {
      byName.set(nameKey, pos);
    }
    const deptTokens = (row.departments || '')
      .split(/[,;/|]+/)
      .map((d) => normPositionMatchKey(d))
      .filter(Boolean);
    for (const d of deptTokens) {
      const key = `${nameKey}::${d}`;
      if (!byNameAndDept.has(key)) {
        byNameAndDept.set(key, pos);
      }
    }
  }

  return { byMobilizedId, byNameAndDept, byName };
}

export function resolveCandidatePositionApplied(
  candidate: { id?: string; name: string; department?: string; positionDisc?: string },
  lookup: PositionAppliedLookup
): string {
  if (candidate.id) {
    const linked = lookup.byMobilizedId.get(candidate.id);
    if (linked) return linked;
  }
  const nameKey = normPositionMatchKey(candidate.name);
  if (nameKey) {
    const deptKey = normPositionMatchKey(candidate.department || '');
    if (deptKey) {
      const exactDept = lookup.byNameAndDept.get(`${nameKey}::${deptKey}`);
      if (exactDept) return exactDept;
    }
    const matchedByName = lookup.byName.get(nameKey);
    if (matchedByName) return matchedByName;
  }
  return (candidate.positionDisc || '').trim();
}

export interface DepartmentPipelineExclusionSets {
  unavailableCandidateIds: Set<string>;
  unavailableCandidateNames: Set<string>;
}

export function buildDepartmentPipelineExclusionSets(sources: {
  candidates: Array<Pick<CandidateRecord, 'id' | 'name'>>;
  newlyJoined: Array<Pick<NewlyJoinedRecord, 'id' | 'name'>>;
  closedApplicants: Array<Pick<ClosedApplicantRecord, 'id' | 'name'>>;
}): DepartmentPipelineExclusionSets {
  const unavailableCandidateIds = new Set<string>();
  const unavailableCandidateNames = new Set<string>();

  for (const c of sources.candidates) {
    if (c.id) unavailableCandidateIds.add(c.id);
    const n = normPositionMatchKey(c.name);
    if (n) unavailableCandidateNames.add(n);
  }
  for (const nj of sources.newlyJoined) {
    if (nj.id) unavailableCandidateIds.add(nj.id);
    const n = normPositionMatchKey(nj.name);
    if (n) unavailableCandidateNames.add(n);
  }
  for (const cl of sources.closedApplicants) {
    if (cl.id) unavailableCandidateIds.add(cl.id);
    const n = normPositionMatchKey(cl.name);
    if (n) unavailableCandidateNames.add(n);
  }

  return { unavailableCandidateIds, unavailableCandidateNames };
}

export type InterviewQueueStatus =
  | ''
  | 'Pending Arrangement'
  | 'Confirmed'
  | 'Completed';

export type InterviewStageType = '' | 'Internal Interview' | 'Client Interview';

export type InterviewDeliveryMode = '' | 'Online' | 'Face-to-Face';

export function isCandidateInInterviewQueue(r: CVTrackerRecord): boolean {
  if (r.mobilizedCandidateId) return false;
  const qStatus = (r.interviewQueueStatus || '').trim();
  if (
    qStatus === 'Pending Arrangement' ||
    qStatus === 'Confirmed' ||
    qStatus === 'Completed'
  ) {
    return true;
  }
  // Backward compatibility for records lined up before interviewQueueStatus existed
  const deptStatus = (r.interviewStatusDept || '').trim().toLowerCase();
  if (
    deptStatus.startsWith('interview requested by dept') ||
    deptStatus.startsWith('scheduled (')
  ) {
    return true;
  }
  return false;
}

export function resolveCandidateInterviewQueueStatus(
  r: CVTrackerRecord
): Exclude<InterviewQueueStatus, ''> {
  const qStatus = (r.interviewQueueStatus || '').trim();
  if (
    qStatus === 'Pending Arrangement' ||
    qStatus === 'Confirmed' ||
    qStatus === 'Completed'
  ) {
    return qStatus;
  }
  const deptStatus = (r.interviewStatusDept || '').trim().toLowerCase();
  if (deptStatus.startsWith('scheduled (')) {
    return 'Confirmed';
  }
  return 'Pending Arrangement';
}

export function resolveCandidateInterviewType(
  r: CVTrackerRecord
): Exclude<InterviewStageType, ''> {
  const explicit = (r.interviewType || '').trim();
  if (explicit === 'Internal Interview' || explicit === 'Client Interview') {
    return explicit;
  }
  const clientStatus = (r.interviewStatusClient || '').trim().toLowerCase();
  if (clientStatus && !clientStatus.includes('reject') && !clientStatus.includes('fail')) {
    return 'Client Interview';
  }
  return 'Internal Interview';
}

export function resolveCandidateInterviewMode(
  r: CVTrackerRecord
): Exclude<InterviewDeliveryMode, ''> {
  const explicit = (r.interviewMode || '').trim();
  if (explicit === 'Online' || explicit === 'Face-to-Face') {
    return explicit;
  }
  const combined = `${r.interviewStatusDept || ''} ${r.interviewStatusClient || ''}`.toLowerCase();
  return combined.includes('face') ? 'Face-to-Face' : 'Online';
}

export function isRecruitmentCvReviewPending(
  r: Pick<CVTrackerRecord, 'recruitmentCvReviewResult'>
): boolean {
  const val = (r.recruitmentCvReviewResult || '').trim().toLowerCase();
  if (!val) return true;
  return (
    val === 'pending' ||
    val === 'pending review' ||
    val === 'on hold' ||
    val === 'hold' ||
    val === 'not set' ||
    val === 'tbd' ||
    val === 'n/a' ||
    val === 'na' ||
    val.startsWith('pending ')
  );
}

export function isRecruitmentCvReviewRejected(
  r: Pick<CVTrackerRecord, 'recruitmentCvReviewResult'>
): boolean {
  const val = (r.recruitmentCvReviewResult || '').trim().toLowerCase();
  if (!val) return false;
  return (
    val.includes('reject') ||
    val.includes('not suitable') ||
    val.includes('unsuitable') ||
    val.includes('not selected') ||
    val.includes('failed') ||
    val.includes('disqualif') ||
    val.includes('unfit') ||
    val.includes('declin') ||
    val.includes('cancel')
  );
}

export function hasClearedRecruitmentCvReview(
  r: Pick<CVTrackerRecord, 'recruitmentCvReviewResult'>
): boolean {
  return !isRecruitmentCvReviewPending(r) && !isRecruitmentCvReviewRejected(r);
}

export function isCVTrackerAvailableForDepartmentPipeline(
  r: CVTrackerRecord,
  exclusionSets: DepartmentPipelineExclusionSets,
  deptLineups?: Array<Pick<CVLineupHistoryEntry, 'outcome'>>,
  options?: { skipCvReviewGate?: boolean }
): boolean {
  // 0a. Hide candidates from department pipelines until Recruitment completes CV Review Status
  if (!options?.skipCvReviewGate && !hasClearedRecruitmentCvReview(r)) {
    return false;
  }

  // 0b. Exclude anyone actively queued in Candidate for Interview
  if (isCandidateInInterviewQueue(r)) return false;

  // 1. Exclude anyone mobilized to Underprocess or present in Underprocess / Newly Joined / Closed Applicants
  if (r.mobilizedCandidateId) return false;
  const normName = normPositionMatchKey(r.candidateName);
  if (normName && exclusionSets.unavailableCandidateNames.has(normName)) return false;

  // 2. Exclude anyone marked as proceeding to mobilization / already added to Underprocess
  const proceed = (r.proceedToMobilization || '').trim().toLowerCase();
  if (
    proceed === 'yes' ||
    proceed.includes('proceed') ||
    proceed.includes('mobiliz') ||
    proceed.includes('underprocess') ||
    proceed.includes('under process')
  ) {
    return false;
  }

  const processDate = (r.processDate || '').trim().toLowerCase();
  if (
    processDate.includes('underprocess') ||
    processDate.includes('under process') ||
    processDate.includes('mobiliz')
  ) {
    return false;
  }

  // 3. Exclude anyone rejected, not suitable, declined, backed out, failed, or withdrawn across any review/interview/offer field
  const rejectionFields = [
    r.recruitmentCvReviewResult,
    r.recruitmentInterviewResult,
    r.departmentEvaluationResult,
    r.interviewStatusDept,
    r.interviewStatusClient,
    r.statusOfHiringProcess,
    r.offerStatus,
    r.offerAcceptance,
    r.candidateFinalStatus,
  ]
    .map((v) => (v || '').trim().toLowerCase())
    .filter(Boolean);

  for (const val of rejectionFields) {
    if (
      val.includes('reject') ||
      val.includes('not suitable') ||
      val.includes('unsuitable') ||
      val.includes('not selected') ||
      val.includes('failed') ||
      val.includes('no show') ||
      val.includes('noshow') ||
      val.includes('disqualif') ||
      val.includes('blacklist') ||
      val.includes('declin') ||
      val.includes('backed out') ||
      val.includes('backout') ||
      val.includes('back out') ||
      val.includes('withdr') ||
      val.includes('cancel') ||
      val.includes('unfit')
    ) {
      return false;
    }
  }

  // 4. Exclude anyone whose hiring/offer/final status is Underprocess, Mobilized, Joined, Hired, Onboarded, or Closed
  const finalAndHiringFields = [
    r.statusOfHiringProcess,
    r.candidateFinalStatus,
    r.offerStatus,
    r.offerAcceptance,
  ]
    .map((v) => (v || '').trim().toLowerCase())
    .filter(Boolean);

  for (const val of finalAndHiringFields) {
    if (
      val.includes('underprocess') ||
      val.includes('under process') ||
      val.includes('in process') ||
      val.includes('in-process') ||
      val.includes('mobiliz') ||
      val.includes('joined') ||
      val.includes('hired') ||
      val.includes('onboard') ||
      val.includes('completed') ||
      val.includes('closed')
    ) {
      return false;
    }
  }

  // 5. Exclude if any lineup entry for this department resulted in Rejected
  if (deptLineups && deptLineups.some((e) => e.outcome === 'Rejected')) {
    return false;
  }

  return true;
}

export function getMissingRecruitmentProfileFields(
  c: Pick<
    CandidateBaseFields,
    | 'name'
    | 'department'
    | 'positionDisc'
    | 'nationality'
    | 'projectProposed'
    | 'drivingLicense'
    | 'processMethod'
    | 'tentativeTravelDate'
  >
): TransferMandatoryField[] {
  return RECRUITMENT_REQUIRED_PROFILE_FIELDS.filter(
    (item) => !String(c[item.field as keyof typeof c] ?? '').trim()
  );
}

export function getTransferMandatoryChecklist(
  c: Pick<
    CandidateBaseFields,
    | 'name'
    | 'department'
    | 'positionDisc'
    | 'nationality'
    | 'projectProposed'
    | 'drivingLicense'
    | 'processMethod'
    | 'tentativeTravelDate'
    | 'biStatus'
    | 'medicalStatus'
    | 'medicalResult'
    | 'visaStatus'
    | 'visaStampedDate'
    | 'ticketStatus'
    | 'eLearningDone'
  >
): TransferChecklistItem[] {
  const milestoneFields = isLocalTransferCandidate(c)
    ? LOCAL_TRANSFER_MANDATORY_FIELDS
    : TRANSFER_MANDATORY_FIELDS;

  const milestoneItems: TransferChecklistItem[] = milestoneFields.map((item) => {
    let satisfied = false;
    if (item.field === 'biStatus') {
      satisfied = isBiStatusProvided(c.biStatus);
    } else if (item.field === 'medicalStatus') {
      satisfied = isMedicalFitToWork(c);
    } else if (item.field === 'visaStatus') {
      satisfied = isVisaStamped(c);
    } else if (item.field === 'ticketStatus') {
      satisfied = isTicketIssued(c);
    } else if (item.field === 'eLearningDone') {
      satisfied = isELearningCompleted(c);
    }
    return { ...item, satisfied };
  });

  const profileItems: TransferChecklistItem[] = RECRUITMENT_REQUIRED_PROFILE_FIELDS.filter(
    (item) => item.field !== 'name' && item.field !== 'department'
  ).map((item) => ({
    ...item,
    satisfied: Boolean(String(c[item.field as keyof typeof c] ?? '').trim()),
  }));

  return [...milestoneItems, ...profileItems];
}

export function getMissingTransferMandatoryFields(
  c: Pick<
    CandidateBaseFields,
    | 'name'
    | 'department'
    | 'positionDisc'
    | 'nationality'
    | 'projectProposed'
    | 'drivingLicense'
    | 'processMethod'
    | 'tentativeTravelDate'
    | 'biStatus'
    | 'medicalStatus'
    | 'medicalResult'
    | 'visaStatus'
    | 'visaStampedDate'
    | 'ticketStatus'
    | 'eLearningDone'
  >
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

export interface OnlineApplicationWorkEntry {
  companyName: string;
  position: string;
  country: string;
  startDate: string;
  endDate: string;
}

export interface OnlineApplicationCertificationEntry {
  certificateType: string;
  certificateNo: string;
  issuedDate: string;
  expiryDate: string;
  yearsAfterCertification: string;
}

export interface OnlineApplicationDetails {
  formStartedAt: string;
  formCompletedAt: string;
  preferredLanguage: string;
  currentLocation: string;
  homeCountryMobile: string;
  gccKsaMobile: string;
  whatsappImoNumber: string;
  highestQualification: string;
  majorIn: string;
  graduationDate: string;
  schoolName: string;
  heightCm: string;
  weightKg: string;
  iqamaStatus: string;
  needVisaForHiring: string;
  noticePeriod: string;
  sceRegistered: string;
  sceDetails: string;
  certificationsAndTrainings: string;
  certificationsList: OnlineApplicationCertificationEntry[];
  clientApprovals: string;
  workHistory: OnlineApplicationWorkEntry[];
  aramcoQaQcYears: string;
  nonAramcoQaQcYears: string;
  currentBasicSalary: string;
  currentAccommodation: string;
  currentTransportation: string;
  currentOtherAllowance: string;
  totalCurrentPackage: string;
  expectedBasicSalary: string;
  expectedHousingAllowance: string;
  expectedOtherAllowance: string;
  totalExpectedPackage: string;
  englishRating: string;
  aramcoSapStatus: string;
  aramcoSapNumber: string;
  aramcoCbtStatus: string;
  aramcoCbtDetails: string;
  aramcoBlockedStatus: string;
  aramcoBlockedDetails: string;
  exVelosiEmployee: string;
  exVelosiBadgeNumber: string;
  reasonLeavingVelosi: string;
  submittedFileNames: string;
  externalCvUrl: string;
  storageStatus: string;
}

export const EMPTY_ONLINE_APPLICATION_DETAILS: OnlineApplicationDetails = {
  formStartedAt: '',
  formCompletedAt: '',
  preferredLanguage: 'English',
  currentLocation: '',
  homeCountryMobile: '',
  gccKsaMobile: '',
  whatsappImoNumber: '',
  highestQualification: '',
  majorIn: '',
  graduationDate: '',
  schoolName: '',
  heightCm: '',
  weightKg: '',
  iqamaStatus: '',
  needVisaForHiring: '',
  noticePeriod: '',
  sceRegistered: '',
  sceDetails: '',
  certificationsAndTrainings: '',
  certificationsList: [],
  clientApprovals: '',
  workHistory: [],
  aramcoQaQcYears: '',
  nonAramcoQaQcYears: '',
  currentBasicSalary: '',
  currentAccommodation: '',
  currentTransportation: '',
  currentOtherAllowance: '',
  totalCurrentPackage: '',
  expectedBasicSalary: '',
  expectedHousingAllowance: '',
  expectedOtherAllowance: '',
  totalExpectedPackage: '',
  englishRating: '',
  aramcoSapStatus: '',
  aramcoSapNumber: '',
  aramcoCbtStatus: '',
  aramcoCbtDetails: '',
  aramcoBlockedStatus: '',
  aramcoBlockedDetails: '',
  exVelosiEmployee: '',
  exVelosiBadgeNumber: '',
  reasonLeavingVelosi: '',
  submittedFileNames: '',
  externalCvUrl: '',
  storageStatus: 'Pending External Storage',
};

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
  birthday: string;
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
  interviewQueueStatus: InterviewQueueStatus;
  interviewType: InterviewStageType;
  interviewMode: InterviewDeliveryMode;
  interviewLinkOrVenue: string;
  interviewClientName: string;
  interviewArrangedBy: string;
  interviewArrangedAt: string;
  interviewRequestedBy: string;
  interviewNotes: string;
  interviewReminder2hSentAt?: string;
  interviewReminder2hSentBy?: string;
  interviewReminder2hSlotKey?: string;
  onlineApplication?: OnlineApplicationDetails;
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
  birthday: '',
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
  interviewQueueStatus: '',
  interviewType: '',
  interviewMode: '',
  interviewLinkOrVenue: '',
  interviewClientName: '',
  interviewArrangedBy: '',
  interviewArrangedAt: '',
  interviewRequestedBy: '',
  interviewNotes: '',
  interviewReminder2hSentAt: '',
  interviewReminder2hSentBy: '',
  interviewReminder2hSlotKey: '',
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
  { key: 'birthday', header: 'Birthday', section: 'Edit Candidate Info', defaultVisible: false },
  { key: 'age', header: 'Age', section: 'Edit Candidate Info', defaultVisible: false },
  { key: 'totalYearsExperience', header: 'Total Years Experience', section: 'Edit Candidate Info', defaultVisible: false },
  { key: 'education', header: 'Education', section: 'Edit Candidate Info', defaultVisible: false },
  { key: 'email', header: 'Email', section: 'Edit Candidate Info', defaultVisible: false },
  { key: 'contactNumber', header: 'Contact Number', section: 'Edit Candidate Info', defaultVisible: false },
  { key: 'driverLicense', header: 'Driver License', section: 'Edit Candidate Info', defaultVisible: false },
  { key: 'recruiter', header: 'Recruiter', section: 'Edit Candidate Info', defaultVisible: true },
  { key: 'sourceAgent', header: 'Source/ Agent', section: 'Edit Candidate Info', defaultVisible: false },
  { key: 'recruitmentCvReviewResult', header: 'Recruitment CV review result', section: 'CV Review Status', defaultVisible: true },
  { key: 'coordinator', header: 'Coordinator', section: 'CV Review Status', defaultVisible: true },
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
  probationRenewed?: string;
  probation15DaySentAt?: string;
  probation15DaySentBy?: string;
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
  probationRenewed: '',
  probation15DaySentAt: '',
  probation15DaySentBy: '',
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
  department?: string;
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
  docxBase64?: string;
  fileName?: string;
  department?: string;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

// =========================================================================
// ONLINE EMPLOYEE REQUEST FORMS (VACATION, ACCOMMODATION, VEHICLE)
// =========================================================================

export type EmployeeRequestType = 'Vacation' | 'Accommodation' | 'Vehicle' | 'Custom';

export const EMPLOYEE_REQUEST_TYPES: EmployeeRequestType[] = [
  'Vacation',
  'Accommodation',
  'Vehicle',
  'Custom',
];

export type EmployeeRequestStatus =
  | 'Pending Department Review'
  | 'Sent to Concerned Department'
  | 'Revise Requested'
  | 'In Progress'
  | 'Returned to Department (Done)'
  | 'Completed'
  | 'Rejected';

export const EMPLOYEE_REQUEST_STATUSES: EmployeeRequestStatus[] = [
  'Pending Department Review',
  'Sent to Concerned Department',
  'Revise Requested',
  'In Progress',
  'Returned to Department (Done)',
  'Completed',
  'Rejected',
];

export type RequestUrgency = 'Normal' | 'Urgent' | 'Emergency';

export const REQUEST_URGENCIES: RequestUrgency[] = ['Normal', 'Urgent', 'Emergency'];

export type AccommodationType =
  | ''
  | 'Single Room'
  | 'Shared Room'
  | 'Camp Accommodation'
  | 'Family Unit'
  | 'Temporary Hotel';

export const ACCOMMODATION_TYPES: Exclude<AccommodationType, ''>[] = [
  'Single Room',
  'Shared Room',
  'Camp Accommodation',
  'Family Unit',
  'Temporary Hotel',
];

export type VacationLeaveType =
  | ''
  | 'Annual Leave'
  | 'Emergency Leave'
  | 'Sick Leave'
  | 'Unpaid Leave'
  | 'Compassionate Leave';

export const VACATION_LEAVE_TYPES: Exclude<VacationLeaveType, ''>[] = [
  'Annual Leave',
  'Emergency Leave',
  'Sick Leave',
  'Unpaid Leave',
  'Compassionate Leave',
];

export type VehicleRequestType =
  | ''
  | 'Sedan'
  | 'SUV / 4x4'
  | 'Pickup Truck'
  | 'Crew Van / Bus'
  | 'Pool Car / Driver Dispatch';

export const VEHICLE_REQUEST_TYPES: Exclude<VehicleRequestType, ''>[] = [
  'Sedan',
  'SUV / 4x4',
  'Pickup Truck',
  'Crew Van / Bus',
  'Pool Car / Driver Dispatch',
];

export type DriverRequirement = '' | 'Self-Drive' | 'With Company Driver';

export const DRIVER_REQUIREMENTS: Exclude<DriverRequirement, ''>[] = [
  'Self-Drive',
  'With Company Driver',
];

export const CONCERNED_DEPARTMENTS: string[] = [
  'HR',
  'Admin',
  'IT',
  'Finance',
  'HSE',
  'HR Operations',
  'Accommodation & Camp Services',
  'Logistics & Transport',
  'Admin & Facilities',
  'HSE & Welfare',
  'Finance & Procurement',
];

export const DEFAULT_CONCERNED_DEPT_BY_TYPE: Record<EmployeeRequestType, string> = {
  Vacation: 'HR',
  Accommodation: 'Admin',
  Vehicle: 'Admin',
  Custom: 'Admin',
};

export type RequestFormFieldType =
  | 'text'
  | 'textarea'
  | 'date'
  | 'number'
  | 'select'
  | 'checkbox';

export const REQUEST_FORM_FIELD_TYPES: Array<{ value: RequestFormFieldType; label: string }> = [
  { value: 'text', label: 'Short Text' },
  { value: 'textarea', label: 'Long Text / Notes' },
  { value: 'date', label: 'Date Picker' },
  { value: 'number', label: 'Number' },
  { value: 'select', label: 'Dropdown List' },
  { value: 'checkbox', label: 'Yes / No Checkbox' },
];

export interface RequestFormFieldDef {
  id: string;
  label: string;
  type: RequestFormFieldType;
  required: boolean;
  placeholder: string;
  options: string[];
}

export type RequestFormRoutingFlow = 'standard' | 'internal';

export interface RequestFormTemplateBaseFields {
  formCode: string;
  title: string;
  description: string;
  ownerDepartment: string;
  category: EmployeeRequestType;
  routingFlow?: RequestFormRoutingFlow;
  active: boolean;
  fields: RequestFormFieldDef[];
}

export interface RequestFormTemplateRecord extends RequestFormTemplateBaseFields {
  id: string;
  isBuiltIn?: boolean;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export const DEFAULT_REQUEST_FORM_TEMPLATES: RequestFormTemplateRecord[] = [
  {
    id: 'tpl_hr_leave',
    formCode: 'HR-LV-01',
    title: 'Leave / Vacation Form',
    description: 'Annual, emergency, sick, or unpaid leave application & flight ticket coordination.',
    ownerDepartment: 'HR',
    category: 'Vacation',
    active: true,
    isBuiltIn: true,
    fields: [
      {
        id: 'leave_type',
        label: 'Leave Type',
        type: 'select',
        required: true,
        placeholder: '',
        options: ['Annual Leave', 'Emergency Leave', 'Sick Leave', 'Unpaid Leave', 'Compassionate Leave'],
      },
      {
        id: 'start_date',
        label: 'Leave Start Date',
        type: 'date',
        required: true,
        placeholder: '',
        options: [],
      },
      {
        id: 'end_date',
        label: 'Leave End Date',
        type: 'date',
        required: true,
        placeholder: '',
        options: [],
      },
      {
        id: 'total_days',
        label: 'Total Leave Days',
        type: 'number',
        required: false,
        placeholder: 'e.g. 21',
        options: [],
      },
      {
        id: 'return_date',
        label: 'Expected Return to Work Date',
        type: 'date',
        required: false,
        placeholder: '',
        options: [],
      },
      {
        id: 'flight_ticket',
        label: 'Flight Ticket Required',
        type: 'select',
        required: true,
        placeholder: '',
        options: ['No', 'Yes · Company Ticket / Exit Re-Entry'],
      },
      {
        id: 'destination',
        label: 'Destination Country / City',
        type: 'text',
        required: false,
        placeholder: 'e.g. Manila, Philippines',
        options: [],
      },
      {
        id: 'reliever',
        label: 'Handover / Reliever Name',
        type: 'text',
        required: false,
        placeholder: 'Colleague covering duties',
        options: [],
      },
      {
        id: 'emergency_contact',
        label: 'Emergency Contact During Leave',
        type: 'text',
        required: false,
        placeholder: 'Phone number / family contact',
        options: [],
      },
    ],
    createdBy: 'system',
    updatedBy: 'system',
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'tpl_hr_request',
    formCode: 'HR-REQ-01',
    title: 'HR Request / Certificate Form',
    description: 'Salary certificate, employment letter, bank introduction, Iqama or HR document request.',
    ownerDepartment: 'HR',
    category: 'Custom',
    active: true,
    isBuiltIn: true,
    fields: [
      {
        id: 'hr_req_type',
        label: 'Document / Service Type',
        type: 'select',
        required: true,
        placeholder: '',
        options: [
          'Salary Certificate',
          'Employment Verification Letter',
          'Bank Introduction Letter',
          'Iqama / Visa Renewal Inquiry',
          'Contract / GOSI Copy',
          'Other HR Request',
        ],
      },
      {
        id: 'addressed_to',
        label: 'Addressed To (Bank / Embassy / Entity)',
        type: 'text',
        required: true,
        placeholder: 'e.g. Al Rajhi Bank / To Whom It May Concern',
        options: [],
      },
      {
        id: 'required_by',
        label: 'Required By Date',
        type: 'date',
        required: true,
        placeholder: '',
        options: [],
      },
      {
        id: 'delivery_mode',
        label: 'Delivery Preference',
        type: 'select',
        required: false,
        placeholder: '',
        options: ['Soft Copy (Email PDF)', 'Printed & Stamped Original', 'Both Soft & Hard Copy'],
      },
      {
        id: 'hr_details',
        label: 'Specific Details / Special Wording',
        type: 'textarea',
        required: false,
        placeholder: 'Include salary breakdown requirement, chamber attestation, or Arabic/English preference...',
        options: [],
      },
    ],
    createdBy: 'system',
    updatedBy: 'system',
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'tpl_admin_accommodation',
    formCode: 'ADM-ACC-01',
    title: 'Accommodation Request Form',
    description: 'Single/shared room, camp allocation, family housing unit, or temporary hotel booking.',
    ownerDepartment: 'Admin',
    category: 'Accommodation',
    active: true,
    isBuiltIn: true,
    fields: [
      {
        id: 'accommodation_type',
        label: 'Accommodation Type',
        type: 'select',
        required: true,
        placeholder: '',
        options: ['Single Room', 'Shared Room', 'Camp Accommodation', 'Family Unit', 'Temporary Hotel'],
      },
      {
        id: 'preferred_location',
        label: 'Preferred Location / Camp / City',
        type: 'text',
        required: true,
        placeholder: 'e.g. Jubail Camp, Al-Khobar, Yanbu',
        options: [],
      },
      {
        id: 'checkin_date',
        label: 'Check-In / Required Date',
        type: 'date',
        required: true,
        placeholder: '',
        options: [],
      },
      {
        id: 'checkout_date',
        label: 'Check-Out Date (Optional)',
        type: 'date',
        required: false,
        placeholder: '',
        options: [],
      },
      {
        id: 'occupants_count',
        label: 'Number of Occupants',
        type: 'number',
        required: false,
        placeholder: '1',
        options: [],
      },
      {
        id: 'duration_notes',
        label: 'Duration / Stay Notes',
        type: 'text',
        required: false,
        placeholder: 'e.g. Project duration, 14 nights',
        options: [],
      },
    ],
    createdBy: 'system',
    updatedBy: 'system',
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'tpl_admin_car',
    formCode: 'ADM-CAR-01',
    title: 'Car / Vehicle Request Form',
    description: 'Company sedan, SUV/4x4, pickup truck, crew van, or pool car with driver dispatch.',
    ownerDepartment: 'Admin',
    category: 'Vehicle',
    active: true,
    isBuiltIn: true,
    fields: [
      {
        id: 'vehicle_type',
        label: 'Vehicle Type',
        type: 'select',
        required: true,
        placeholder: '',
        options: ['Sedan', 'SUV / 4x4', 'Pickup Truck', 'Crew Van / Bus', 'Pool Car / Driver Dispatch'],
      },
      {
        id: 'driver_option',
        label: 'Driver Option',
        type: 'select',
        required: true,
        placeholder: '',
        options: ['Self-Drive', 'With Company Driver'],
      },
      {
        id: 'required_date',
        label: 'Required Date',
        type: 'date',
        required: true,
        placeholder: '',
        options: [],
      },
      {
        id: 'return_date',
        label: 'Return Date (Optional)',
        type: 'date',
        required: false,
        placeholder: '',
        options: [],
      },
      {
        id: 'pickup_location',
        label: 'Pickup Location',
        type: 'text',
        required: true,
        placeholder: 'e.g. Khobar Head Office, Jubail Camp',
        options: [],
      },
      {
        id: 'dropoff_location',
        label: 'Destination / Project Site',
        type: 'text',
        required: true,
        placeholder: 'e.g. Ras Tanura Plant, Dammam Airport',
        options: [],
      },
      {
        id: 'passengers_count',
        label: 'Passengers Count',
        type: 'number',
        required: false,
        placeholder: '1',
        options: [],
      },
      {
        id: 'license_no',
        label: 'Driving License No. (If Self-Drive)',
        type: 'text',
        required: false,
        placeholder: 'Saudi / GCC License No.',
        options: [],
      },
    ],
    createdBy: 'system',
    updatedBy: 'system',
    createdAt: '',
    updatedAt: '',
  },
  {
    id: 'tpl_it_equipment',
    formCode: 'IT-EQP-01',
    title: 'IT Equipment & Access Form',
    description: 'Laptop/desktop issue, corporate email setup, VPN/system access, or SIM card request.',
    ownerDepartment: 'IT',
    category: 'Custom',
    active: true,
    isBuiltIn: true,
    fields: [
      {
        id: 'it_service_type',
        label: 'IT Service / Equipment Needed',
        type: 'select',
        required: true,
        placeholder: '',
        options: [
          'New Laptop / Workstation',
          'Corporate Email Account',
          'Software License / Installation',
          'VPN / Project System Access',
          'Company SIM / Mobile Phone',
          'Hardware Replacement / Repair',
        ],
      },
      {
        id: 'it_required_date',
        label: 'Required By Date',
        type: 'date',
        required: true,
        placeholder: '',
        options: [],
      },
      {
        id: 'it_specs',
        label: 'Specifications / Access Details',
        type: 'textarea',
        required: true,
        placeholder: 'Describe required software, access level, or hardware specs...',
        options: [],
      },
    ],
    createdBy: 'system',
    updatedBy: 'system',
    createdAt: '',
    updatedAt: '',
  },
];

export interface EmployeeRequestCustomFieldEntry {
  label: string;
  value: string;
}

export interface EmployeeRequestFollowUpEntry {
  id: string;
  sentBy: string;
  fromDepartment: string;
  toDepartment: string;
  message: string;
  sentAt: string;
}

export interface EmployeeRequestCommentEntry {
  id: string;
  authorName: string;
  department: string;
  actionStatus: EmployeeRequestStatus;
  comment: string;
  createdAt: string;
}

export interface EmployeeRequestBaseFields {
  requestCode: string;
  requestType: EmployeeRequestType;
  status: EmployeeRequestStatus;
  urgency: RequestUrgency;
  emailVerified: boolean;
  // Step 1: Verified Employee Details
  employeeName: string;
  badgeNo: string;
  position: string;
  nationality: string;
  contactNumber: string;
  email: string;
  employeeDepartment: string;
  projectName: string;
  // Accommodation Specifics
  accommodationType: AccommodationType;
  preferredLocation: string;
  checkInDate: string;
  checkOutDate: string;
  durationNotes: string;
  occupantsCount: number;
  // Vacation Specifics
  leaveType: VacationLeaveType;
  startDate: string;
  endDate: string;
  returnToWorkDate: string;
  totalDays: number;
  flightTicketRequired: '' | 'Yes' | 'No';
  destinationCountry: string;
  relieverName: string;
  emergencyContact: string;
  // Vehicle Specifics
  vehicleType: VehicleRequestType;
  pickupLocation: string;
  dropOffLocation: string;
  driverRequired: DriverRequirement;
  passengersCount: number;
  drivingLicenseNo: string;
  // Common Notes
  reason: string;
  // Step 2: Employee's Department Approval
  departmentHODName: string;
  departmentHODEmail: string;
  departmentReviewerName: string;
  departmentReviewedAt: string;
  departmentRemarks: string;
  // Step 3: Concerned Department Fulfillment
  concernedDepartment: string;
  assignedTo: string;
  concernedDeptStartedAt: string;
  concernedDeptCompletedAt: string;
  accommodationAssigned: string;
  concernedDeptRemarks: string;
  // Dynamic Form Template & Custom Answers
  formTemplateId: string;
  formTitle: string;
  requestedServiceDepartment: string;
  customFields: EmployeeRequestCustomFieldEntry[];
  // Department Follow-Up Tracker (Employee Dept -> Concerned Dept)
  followUpCount: number;
  lastFollowUpAt: string;
  lastFollowUpBy: string;
  lastFollowUpNote: string;
  followUpHistory: EmployeeRequestFollowUpEntry[];
  // Step 4: Returned to Department (Done) & Acknowledgment
  deptAcknowledgedBy: string;
  deptAcknowledgedAt: string;
  deptAcknowledgmentNotes: string;
  rejectionReason: string;
  revisionNotes: string;
  statusComments: EmployeeRequestCommentEntry[];
}

export interface EmployeeRequestRecord extends EmployeeRequestBaseFields {
  id: string;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export const EMPTY_EMPLOYEE_REQUEST_FIELDS: EmployeeRequestBaseFields = {
  requestCode: '',
  requestType: 'Accommodation',
  status: 'Pending Department Review',
  urgency: 'Normal',
  emailVerified: false,
  employeeName: '',
  badgeNo: '',
  position: '',
  nationality: '',
  contactNumber: '',
  email: '',
  employeeDepartment: '',
  projectName: '',
  accommodationType: 'Single Room',
  preferredLocation: '',
  checkInDate: '',
  checkOutDate: '',
  durationNotes: '',
  occupantsCount: 1,
  leaveType: 'Annual Leave',
  startDate: '',
  endDate: '',
  returnToWorkDate: '',
  totalDays: 0,
  flightTicketRequired: 'No',
  destinationCountry: '',
  relieverName: '',
  emergencyContact: '',
  vehicleType: 'Sedan',
  pickupLocation: '',
  dropOffLocation: '',
  driverRequired: 'Self-Drive',
  passengersCount: 1,
  drivingLicenseNo: '',
  reason: '',
  departmentHODName: '',
  departmentHODEmail: '',
  departmentReviewerName: '',
  departmentReviewedAt: '',
  departmentRemarks: '',
  concernedDepartment: '',
  assignedTo: '',
  concernedDeptStartedAt: '',
  concernedDeptCompletedAt: '',
  accommodationAssigned: '',
  concernedDeptRemarks: '',
  formTemplateId: '',
  formTitle: '',
  requestedServiceDepartment: '',
  customFields: [],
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
};

export const EMPTY_ACCOMMODATION_REQUEST_FIELDS = EMPTY_EMPLOYEE_REQUEST_FIELDS;

// =========================================================================
// MANPOWER REQUEST MODULE
// =========================================================================

export type ManpowerRequestApprovalStatus = 'Pending Review' | 'Approved' | 'Rejected';

export type ManpowerRequestRecruitmentStatus =
  | 'Pending Approval'
  | 'Ongoing'
  | 'Completed'
  | 'Rejected';

export interface ManpowerRequestBaseFields {
  requestCode: string;
  department: string;
  position: string;
  nationality: string;
  project: string;
  numberOfOpenings: number;
  saltNumber: string;
  saltFileName: string;
  saltFileMimeType: string;
  saltFileSize: number;
  saltFileBase64: string;
  remarks: string;
  requestedByName: string;
  approvalStatus: ManpowerRequestApprovalStatus;
  recruitmentStatus: ManpowerRequestRecruitmentStatus;
  reviewedByName: string;
  reviewedAt: string;
  reviewNotes: string;
  rejectionReason: string;
  linkedCriticalPositionId: string;
}

export interface ManpowerRequestRecord extends ManpowerRequestBaseFields {
  id: string;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}

export const EMPTY_MANPOWER_REQUEST_FIELDS: ManpowerRequestBaseFields = {
  requestCode: '',
  department: '',
  position: '',
  nationality: '',
  project: '',
  numberOfOpenings: 1,
  saltNumber: '',
  saltFileName: '',
  saltFileMimeType: '',
  saltFileSize: 0,
  saltFileBase64: '',
  remarks: '',
  requestedByName: '',
  approvalStatus: 'Pending Review',
  recruitmentStatus: 'Pending Approval',
  reviewedByName: '',
  reviewedAt: '',
  reviewNotes: '',
  rejectionReason: '',
  linkedCriticalPositionId: '',
};

// =========================================================================
// SHARED RECRUITMENT FOLDERS & QUICK LINKS
// =========================================================================

export type SharedLinkType = 'network' | 'web';

export interface SharedLinkRecord {
  id: string;
  title: string;
  linkPath: string;
  linkType: SharedLinkType;
  category: string;
  notes: string;
  ownerKey: string;
  createdByName: string;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
}



