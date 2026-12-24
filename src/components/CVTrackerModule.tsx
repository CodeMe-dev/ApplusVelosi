import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowRightCircle,
  Ban,
  Building2,
  Calendar,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Columns3,
  Copy,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FilePlus2,
  FileText,
  FileUp,
  Filter,
  FolderOpen,
  HardDriveDownload,
  History,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Video,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { formatFriendlyFirestoreError } from '../firebase';
import {
  CV_PIPELINE_BASE_UNC,
  UNDERPROCESS_CANDIDATE_SUBFOLDERS,
  buildCVPipelineFolderPath,
  buildCandidateFolderPath,
  sanitizeFolderSegment,
  sanitizeLocalFileName,
} from '../utils/candidateFolder';
import {
  addOrReplaceResumeLocalFile,
  appendCandidateLocalDocuments,
  copyCandidateLocalFiles,
  deleteCandidateLocalFiles,
  deleteSingleCandidateLocalDoc,
  ensureDirPermission,
  getCandidateDocSummaryMap,
  getCandidateLocalFiles,
  isCrossOriginPickerError,
  isEmbeddedInIframe,
  loadCVPipelineBaseDirHandle,
  readStructuredCandidateFilesFromLocalDir,
  replaceCandidateLocalFiles,
  resolveConnectedStageBaseHandle,
  resolveStageDirFromHandle,
  saveCVPipelineBaseDirHandle,
  setCandidateDocAsResume,
  storedDocToFile,
  transferCandidateStageFolder,
  writeCVPipelineDocsToLocalDir,
  type CandidateDocSummary,
  type LocalDirHandleLike,
  type StoredCandidateDoc,
} from '../utils/localCandidateDocs';
import { CandidateFolderModal } from './CandidateFolderModal';
import { ClientProjectSelectInput } from './ClientProjectSelectInput';
import { CVFitEvaluatorModal } from './CVFitEvaluatorModal';
import { CVTrackerCandidateModal } from './CVTrackerCandidateModal';
import { MultiResumeUploadModal } from './MultiResumeUploadModal';
import { ResumePreviewModal } from './ResumePreviewModal';
import { exportCVTrackerToExcel } from '../services/excelService';
import {
  PENDING_RECRUITMENT_MOBILIZATION_STATUS,
  STANDARD_MASTER_DATA_CATALOG,
  addClientProjectOption,
  createCVLineupHistoryEntry,
  createCVTrackerRecord,
  declineCVTrackerMobilizationRequest,
  deleteCVLineupHistoryEntry,
  deleteCVTrackerRecord,
  isPendingDeptInterviewArrangement,
  markDeptInterviewArranged,
  mobilizeCVTrackerToUnderprocess,
  normalizeClientProjectKey,
  parseDeptInterviewRequestMode,
  recordActivityLog,
  requestCVTrackerMobilization,
  requestDepartmentInterviewLineup,
  updateCVLineupHistoryEntry,
  updateCVTrackerRecord,
  type CandidateInterviewType,
  type DeptInterviewMode,
} from '../services/firestoreService';
import {
  buildDepartmentPipelineExclusionSets,
  CV_LINEUP_OUTCOMES,
  CV_TRACKER_COLUMNS,
  CV_TRACKER_EDIT_SECTIONS,
  EMPTY_CV_TRACKER_FIELDS,
  isCandidateInInterviewQueue,
  isCVTrackerAvailableForDepartmentPipeline,
  isRecruitmentCvReviewPending,
  resolveCandidateInterviewMode,
  resolveCandidateInterviewType,
  type CVLineupHistoryEntry,
  type CVLineupOutcome,
  type CVTrackerBaseFields,
  type CVTrackerEditSection,
  type CVTrackerRecord,
} from '../types/mobilization';
import { DEPARTMENT_DIRECTORY_SEED } from '../data/departmentDirectorySeed';
import { ScrollableTableWrapper } from './ScrollableTableWrapper';
import {
  calculateAgeFromBirthday,
  capitalizeUserTextOnCommit,
  formatDepartmentList,
  getPrimaryDepartment,
  HIRING_PROCESS_STATUS_OPTIONS,
  isSaudiNationality,
  matchesDepartmentListScope,
  matchesDepartmentScope,
  mergeUniqueDropdownOptions,
  normalizeBirthdayToIso,
  parseDepartmentList,
} from '../utils/textFormat';
import { prepareResumePayload } from '../utils/resumePayloadPrep';
import {
  addMinutesToHm,
  getLocalCurrentHm,
  getLocalTodayYmd,
  toInputDateYmd,
  toInputTimeHm,
} from '../utils/interviewReminders';
import { CandidateAttachmentQuickBar } from './CandidateAttachmentQuickBar';

interface CVTrackerModuleProps {
  initialSelectedId?: string | null;
  onClearInitialSelection?: () => void;
  onNavigateToUnderprocess?: (candidateId: string) => void;
  onNavigateToCandidateInterview?: (recordId?: string) => void;
}

const CUSTOM_OPTION_SENTINEL = '__custom_entry__';

const NON_CAPITALIZED_CV_FIELDS = new Set<keyof CVTrackerBaseFields>([
  'srNo',
  'saltNumber',
  'email',
  'contactNumber',
  'age',
  'timeStart',
  'timeEnd',
]);

function mergeUniqueOptions(
  ...sources: Array<ReadonlyArray<string | undefined | null> | undefined>
): string[] {
  return mergeUniqueDropdownOptions(...sources);
}

interface FieldFilterOption {
  value: string;
  count: number;
}

interface FieldFilterSummary {
  options: FieldFilterOption[];
  blankCount: number;
}

function buildFieldFilterSummary(
  rows: ReadonlyArray<CVTrackerRecord>,
  getter: (r: CVTrackerRecord) => string | undefined | null,
  sortMode: 'count' | 'alpha' = 'count'
): FieldFilterSummary {
  const buckets = new Map<string, FieldFilterOption>();
  let blankCount = 0;

  for (const r of rows) {
    const val = (getter(r) || '').trim();
    if (!val) {
      blankCount += 1;
      continue;
    }
    const key = val.toLowerCase();
    const existing = buckets.get(key);
    if (existing) {
      existing.count += 1;
    } else {
      buckets.set(key, { value: val, count: 1 });
    }
  }

  const options = Array.from(buckets.values()).sort((a, b) =>
    sortMode === 'alpha'
      ? a.value.localeCompare(b.value)
      : b.count - a.count || a.value.localeCompare(b.value)
  );

  return { options, blankCount };
}

const DATE_FIELDS = new Set<keyof CVTrackerBaseFields>([
  'submissionDate',
  'birthday',
  'departmentShortlistingDate',
  'deptInterviewDate',
  'interviewResultDateDept',
  'interviewScheduledDate',
  'interviewFeedbackDate',
  'candidateResultProvidedDate',
  'jobOfferIssuedDate',
  'processDate',
  'finalStatusDate',
]);

const TEXTAREA_FIELDS = new Set<keyof CVTrackerBaseFields>([
  'recruitmentCvReviewRemarks',
  'recruitmentInterviewRemarks',
  'offerFeedback',
]);

const SALARY_FIELDS: Array<keyof CVTrackerBaseFields> = [
  'basicSalary',
  'housing',
  'transportation',
  'food',
  'otherAllowance',
];

const PAGE_SIZE = 25;

interface ParsedResumeResponse {
  candidateName: string;
  nationality: string;
  birthday: string;
  age: string;
  totalYearsExperience: string;
  education: string;
  email: string;
  contactNumber: string;
  driverLicense: string;
  recruitmentCvReviewRemarks: string;
  currentLocation: string;
  yearsExperience: string;
  certifications: string[];
  fileName: string;
}

type LocalDirectoryHandle = LocalDirHandleLike;

interface CandidateLocalDoc {
  id: string;
  file: File;
  role: 'resume' | 'document';
  savedLocation?: string;
}

const PARSEABLE_RESUME_EXTS = new Set(['.pdf', '.docx', '.txt', '.png', '.jpg', '.jpeg', '.webp']);

function getFileExtension(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx).toLowerCase() : '';
}

function isParseableResumeFile(file: File): boolean {
  return PARSEABLE_RESUME_EXTS.has(getFileExtension(file.name));
}

function pickBestResumeFile(files: File[]): File | null {
  const parseable = files.filter(isParseableResumeFile);
  if (parseable.length === 0) return null;
  const resumeKeywordRegex = /(^|[\s._-])(cv|resume|curriculum|biodata|profile)([\s._-]|$)/i;
  return parseable.find((f) => resumeKeywordRegex.test(f.name)) || parseable[0];
}

function formatFileSizeKb(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function parseNumericAmount(raw: string): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[^0-9.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function getStatusBadgeClass(value: string): string {
  const v = (value || '').trim().toLowerCase();
  if (!v) return '';
  if (
    v.includes('accept') ||
    v.includes('shortlist') ||
    v.includes('pass') ||
    v.includes('select') ||
    v.includes('mobiliz') ||
    v.includes('yes') ||
    v.includes('hired') ||
    v.includes('approv')
  ) {
    return 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]';
  }
  if (
    v.includes('reject') ||
    v.includes('declin') ||
    v.includes('drop') ||
    v.includes('cancel') ||
    v.includes('backout') ||
    v.includes('fail') ||
    v === 'no'
  ) {
    return 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]';
  }
  if (
    v.includes('urgent') ||
    v.includes('high') ||
    v.includes('critical') ||
    v.includes('hold') ||
    v.includes('pending')
  ) {
    return 'bg-[#FFFBEB] text-[#B45309] border-[#FDE68A]';
  }
  return 'bg-[#FFF4ED] text-[#C84D00] border-[#FFD2B3]';
}

type CVTrackerModalTab = CVTrackerEditSection | 'Lineup History';

function getLineupOutcomeLabelColor(outcome: CVLineupOutcome): string {
  switch (outcome) {
    case 'Selected':
      return 'text-[#15803D]';
    case 'Rejected':
    case 'Backed Out':
      return 'text-[#B91C1C]';
    case 'On Hold':
      return 'text-[#B45309]';
    case 'Shortlisted':
    case 'Interview Scheduled':
      return 'text-[#C84D00]';
    default:
      return 'text-[#323233]';
  }
}

function inferLineupOutcomeFromForm(form: CVTrackerBaseFields): CVLineupOutcome {
  const combined = [
    form.interviewStatusClient,
    form.interviewStatusDept,
    form.departmentEvaluationResult,
    form.statusOfHiringProcess,
  ]
    .join(' ')
    .toLowerCase();

  if (combined.includes('reject') || combined.includes('fail') || combined.includes('not suitable')) {
    return 'Rejected';
  }
  if (combined.includes('backout') || combined.includes('backed out') || combined.includes('declin')) {
    return 'Backed Out';
  }
  if (combined.includes('select') || combined.includes('pass') || combined.includes('hired')) {
    return 'Selected';
  }
  if (combined.includes('hold')) {
    return 'On Hold';
  }
  if (combined.includes('sched') || combined.includes('interview')) {
    return 'Interview Scheduled';
  }
  if (combined.includes('shortlist')) {
    return 'Shortlisted';
  }
  return 'Lined Up';
}

export function CVTrackerModule({
  initialSelectedId,
  onClearInitialSelection,
  onNavigateToUnderprocess,
  onNavigateToCandidateInterview,
}: CVTrackerModuleProps) {
  const {
    cvTracker,
    cvLineupHistory,
    criticalPositions,
    departmentDirectory,
    candidates,
    newlyJoined,
    closedApplicants,
    profile,
    permissions,
    cvTrackerSyncing,
    notify,
    getDropdownOptions,
    resolveAssignedSalt,
  } = useAppData();

  const onlineApplyUrl = useMemo(() => {
    if (typeof window === 'undefined') return '?portal=apply';
    const url = new URL(window.location.href);
    url.search = '';
    url.hash = '';
    url.searchParams.set('portal', 'apply');
    return url.toString();
  }, []);

  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [priorityFilter, setPriorityFilter] = useState('');
  const [hiringStatusFilter, setHiringStatusFilter] = useState('');
  const [interviewStatusDeptFilter, setInterviewStatusDeptFilter] = useState('');
  const [interviewStatusClientFilter, setInterviewStatusClientFilter] = useState('');
  const [offerStatusFilter, setOfferStatusFilter] = useState('');
  const [mobilizationFilter, setMobilizationFilter] = useState('');
  const [lineupFilter, setLineupFilter] = useState('');
  const [reviewStatusFilter, setReviewStatusFilter] = useState<'all' | 'pending_review'>('all');
  const [onlineAppsOnlyFilter, setOnlineAppsOnlyFilter] = useState(false);
  const [copiedApplyLink, setCopiedApplyLink] = useState(false);
  const [page, setPage] = useState(1);

  const userDept = (profile?.department || '').trim().toLowerCase();
  const isDepartmentOnlyUser =
    userDept &&
    userDept !== 'recruitment' &&
    profile?.role !== 'Super Admin';

  const [hiddenCandidateIds, setHiddenCandidateIds] = useState<string[]>(() => {
    if (typeof window === 'undefined') return [];
    try {
      const key = `hidden_candidates_${userDept || 'general'}`;
      const saved = localStorage.getItem(key);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [hideModalRecord, setHideModalRecord] = useState<CVTrackerRecord | null>(null);
  const [hideModalMode, setHideModalMode] = useState<'hide' | 'reject'>('reject');
  const [hideReasonInput, setHideReasonInput] = useState('');
  const [hidingRecord, setHidingRecord] = useState(false);

  const [mobilizeRequestRecord, setMobilizeRequestRecord] = useState<CVTrackerRecord | null>(null);
  const [mobilizeRequestNotes, setMobilizeRequestNotes] = useState('');
  const [submittingMobilizeRequest, setSubmittingMobilizeRequest] = useState(false);
  const [processingApprovalId, setProcessingApprovalId] = useState<string | null>(null);

  const [interviewLineupRecord, setInterviewLineupRecord] = useState<CVTrackerRecord | null>(null);
  const [interviewLineupType, setInterviewLineupType] =
    useState<CandidateInterviewType>('Internal Interview');
  const [interviewLineupClientName, setInterviewLineupClientName] = useState('');
  const [interviewLineupDate, setInterviewLineupDate] = useState('');
  const [interviewLineupTimeStart, setInterviewLineupTimeStart] = useState('10:00');
  const [interviewLineupTimeEnd, setInterviewLineupTimeEnd] = useState('');
  const [interviewLineupMode, setInterviewLineupMode] = useState<DeptInterviewMode>('Online');
  const [interviewLineupLinkOrVenue, setInterviewLineupLinkOrVenue] = useState('');
  const [interviewLineupNotes, setInterviewLineupNotes] = useState('');
  const [submittingInterviewLineup, setSubmittingInterviewLineup] = useState(false);
  const [arrangingInterviewId, setArrangingInterviewId] = useState<string | null>(null);

  const isPendingMobilizationApproval = (record: CVTrackerRecord) =>
    !record.mobilizedCandidateId &&
    (record.proceedToMobilization || '').trim().toLowerCase() ===
      PENDING_RECRUITMENT_MOBILIZATION_STATUS.toLowerCase();

  const pendingMobilizationApprovals = useMemo(
    () => cvTracker.filter((r) => isPendingMobilizationApproval(r)),
    [cvTracker]
  );

  const pendingDeptInterviewRequests = useMemo(
    () => cvTracker.filter((r) => isPendingDeptInterviewArrangement(r)),
    [cvTracker]
  );

  const openDeptInterviewLineupModal = (record: CVTrackerRecord) => {
    const existingDate = toInputDateYmd(
      record.deptInterviewDate || record.interviewScheduledDate
    );
    const existingStart = toInputTimeHm(record.timeStart);
    const existingEnd = toInputTimeHm(record.timeEnd);
    const resolvedDate = existingDate || getLocalTodayYmd();
    const resolvedStart = existingDate
      ? existingStart || getLocalCurrentHm()
      : getLocalCurrentHm();
    const resolvedEnd = existingDate
      ? existingEnd || addMinutesToHm(resolvedStart, 30)
      : addMinutesToHm(resolvedStart, 30);

    setInterviewLineupRecord(record);
    setInterviewLineupType(resolveCandidateInterviewType(record) || 'Internal Interview');
    setInterviewLineupClientName(record.interviewClientName || '');
    setInterviewLineupDate(resolvedDate);
    setInterviewLineupTimeStart(resolvedStart);
    setInterviewLineupTimeEnd(resolvedEnd);
    setInterviewLineupMode(
      resolveCandidateInterviewMode(record) ||
        (isPendingDeptInterviewArrangement(record)
          ? parseDeptInterviewRequestMode(record.interviewStatusDept)
          : 'Online')
    );
    setInterviewLineupLinkOrVenue(record.interviewLinkOrVenue || '');
    setInterviewLineupNotes(record.interviewNotes || '');
  };

  const handleSubmitInterviewLineup = async () => {
    if (!interviewLineupRecord || !profile) return;
    if (!interviewLineupDate.trim() || !interviewLineupTimeStart.trim()) {
      notify('error', 'Please confirm both the interview date and start time.');
      return;
    }
    setSubmittingInterviewLineup(true);
    try {
      const rawClient =
        interviewLineupType === 'Client Interview'
          ? interviewLineupClientName.trim().replace(/\s+/g, ' ').toUpperCase()
          : '';
      const matchedExistingClient = rawClient
        ? clientProjectOptions.find(
            (opt) => normalizeClientProjectKey(opt) === normalizeClientProjectKey(rawClient)
          )
        : undefined;
      const targetClient = matchedExistingClient
        ? matchedExistingClient.trim().replace(/\s+/g, ' ').toUpperCase()
        : rawClient;

      await requestDepartmentInterviewLineup(profile, interviewLineupRecord, {
        interviewType: interviewLineupType,
        clientName: targetClient,
        interviewDate: interviewLineupDate,
        timeStart: interviewLineupTimeStart,
        timeEnd: interviewLineupTimeEnd,
        interviewMode: interviewLineupMode,
        linkOrVenue: !isDepartmentOnlyUser ? interviewLineupLinkOrVenue : '',
        notes: interviewLineupNotes,
        initiatedByRecruitment: !isDepartmentOnlyUser,
      });
      if (targetClient && !matchedExistingClient) {
        void addClientProjectOption(profile, targetClient).catch(() => {
          // Non-blocking: interview lineup already saved
        });
      }
      const timeLabel = interviewLineupTimeEnd.trim()
        ? `${interviewLineupTimeStart} - ${interviewLineupTimeEnd}`
        : interviewLineupTimeStart;
      notify(
        'success',
        !isDepartmentOnlyUser
          ? `${interviewLineupRecord.candidateName} moved to Candidate for Interview (${interviewLineupType} · ${interviewLineupMode}, ${interviewLineupDate} ${timeLabel}).`
          : `${interviewLineupRecord.candidateName} moved to Candidate for Interview (${interviewLineupType} · ${interviewLineupMode}, ${interviewLineupDate} ${timeLabel}). Recruitment has been notified to arrange the interview.`
      );
      setInterviewLineupRecord(null);
      setInterviewLineupClientName('');
      setInterviewLineupLinkOrVenue('');
      setInterviewLineupNotes('');
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSubmittingInterviewLineup(false);
    }
  };

  const handleMarkInterviewArranged = async (record: CVTrackerRecord) => {
    if (!profile || isDepartmentOnlyUser) return;
    setArrangingInterviewId(record.id);
    try {
      await markDeptInterviewArranged(profile, record);
      notify(
        'success',
        `Interview for ${record.candidateName} marked as arranged and scheduled.`
      );
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setArrangingInterviewId(null);
    }
  };

  const handleHideCandidateId = (candidateId: string) => {
    const next = [...hiddenCandidateIds, candidateId];
    setHiddenCandidateIds(next);
    try {
      const key = `hidden_candidates_${userDept || 'general'}`;
      localStorage.setItem(key, JSON.stringify(next));
    } catch {
      // ignore
    }
  };

  const handleConfirmHideCandidate = async () => {
    if (!hideModalRecord || !profile) return;
    const reason = hideReasonInput.trim();
    if (!reason) {
      notify('error', 'Please enter remarks before saving.');
      return;
    }
    setHidingRecord(true);
    try {
      if (isDepartmentOnlyUser && hideModalMode === 'hide') {
        const deptTag = profile.department || 'Department';
        const noteEntry = `Hidden by ${deptTag}: ${capitalizeUserTextOnCommit(reason)}`;
        const existingFeedback = (hideModalRecord.offerFeedback || '').trim();
        await updateCVTrackerRecord(profile, hideModalRecord, {
          offerFeedback: existingFeedback ? `${existingFeedback} | ${noteEntry}` : noteEntry,
        });
        handleHideCandidateId(hideModalRecord.id);
        notify('success', 'Remarks saved and profile hidden from your active list.');
      } else {
        if (isDepartmentOnlyUser && profile.department) {
          await createCVLineupHistoryEntry(profile, hideModalRecord, {
            department: profile.department,
            clientName: hideModalRecord.recruitmentInterviewSendCvTo || '',
            positionApplied: hideModalRecord.positionApplied || '',
            lineupDate: new Date().toISOString().slice(0, 10),
            outcome: 'Rejected',
            rejectionReason: capitalizeUserTextOnCommit(reason),
            remarks: 'Rejected by Department from CV Tracker',
            updateActiveTracker: false,
          });
        }
        await updateCVTrackerRecord(profile, hideModalRecord, {
          offerFeedback: `Not Suitable / Rejection Reason: ${reason}`,
          interviewStatusDept: 'Rejected',
        });
        handleHideCandidateId(hideModalRecord.id);
        notify(
          'success',
          isDepartmentOnlyUser
            ? 'Candidate rejected, remarks logged to Lineup History, and removed from your active pipeline.'
            : 'Candidate marked Not Suitable, reason recorded in Final Remarks, and profile hidden.'
        );
      }
      setHideModalRecord(null);
      setHideReasonInput('');
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setHidingRecord(false);
    }
  };

  const handleSubmitMobilizeRequest = async () => {
    if (!mobilizeRequestRecord || !profile) return;
    setSubmittingMobilizeRequest(true);
    try {
      await requestCVTrackerMobilization(
        profile,
        mobilizeRequestRecord,
        mobilizeRequestNotes.trim()
      );
      notify(
        'success',
        `Mobilization request submitted for ${mobilizeRequestRecord.candidateName}. Waiting for Recruitment approval before entering Underprocess.`
      );
      setMobilizeRequestRecord(null);
      setMobilizeRequestNotes('');
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSubmittingMobilizeRequest(false);
    }
  };

  const handleDeclineMobilizeRequest = async (record: CVTrackerRecord) => {
    if (!profile || isDepartmentOnlyUser) return;
    setProcessingApprovalId(record.id);
    try {
      await declineCVTrackerMobilizationRequest(profile, record);
      notify(
        'info',
        `Declined mobilization request for ${record.candidateName}. Candidate remains in CV Tracker.`
      );
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setProcessingApprovalId(null);
    }
  };

  const deptExcludedColumns = useMemo(
    () =>
      new Set<keyof CVTrackerBaseFields>([
        'interviewStatusDept',
        'interviewStatusClient',
        'recruitmentCvReviewResult',
        'offerStatus',
        'proceedToMobilization',
        'candidateFinalStatus',
      ]),
    []
  );

  const availableColumns = useMemo(
    () =>
      isDepartmentOnlyUser
        ? CV_TRACKER_COLUMNS.filter((c) => !deptExcludedColumns.has(c.key))
        : CV_TRACKER_COLUMNS,
    [isDepartmentOnlyUser, deptExcludedColumns]
  );

  const [visibleKeys, setVisibleKeys] = useState<Set<keyof CVTrackerBaseFields>>(() => {
    if (isDepartmentOnlyUser) {
      return new Set<keyof CVTrackerBaseFields>([
        'srNo',
        'candidateName',
        'positionApplied',
        'departments',
        'totalYearsExperience',
        'education',
        'nationality',
        'priority',
      ]);
    }
    return new Set(CV_TRACKER_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.key));
  });

  useEffect(() => {
    if (isDepartmentOnlyUser) {
      setInterviewStatusDeptFilter('');
      setInterviewStatusClientFilter('');
      setOfferStatusFilter('');
      setMobilizationFilter('');
      setDeptFilter('');
      setVisibleKeys(
        new Set<keyof CVTrackerBaseFields>([
          'srNo',
          'candidateName',
          'positionApplied',
          'departments',
          'totalYearsExperience',
          'education',
          'nationality',
          'priority',
        ])
      );
      return;
    }
    setVisibleKeys(new Set(CV_TRACKER_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.key)));
  }, [isDepartmentOnlyUser]);

  const deptPipelineExclusionSets = useMemo(
    () =>
      buildDepartmentPipelineExclusionSets({
        candidates,
        newlyJoined,
        closedApplicants,
      }),
    [candidates, newlyJoined, closedApplicants]
  );
  const [columnMenuOpen, setColumnMenuOpen] = useState(false);
  const columnMenuRef = useRef<HTMLDivElement>(null);

  // Modal state
  const [viewingRecordId, setViewingRecordId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editingRecord, setEditingRecord] = useState<CVTrackerRecord | null>(null);
  const [activeSection, setActiveSection] = useState<CVTrackerModalTab>('Edit Candidate Info');
  const [showAllSections, setShowAllSections] = useState(false);
  const [formState, setFormState] = useState<CVTrackerBaseFields>(EMPTY_CV_TRACKER_FIELDS);
  const [saving, setSaving] = useState(false);
  const [promptDocsBeforeSave, setPromptDocsBeforeSave] = useState(false);
  const [deptPickerOpen, setDeptPickerOpen] = useState(false);
  const deptPickerRef = useRef<HTMLDivElement>(null);
  const [confirmMobilize, setConfirmMobilize] = useState(false);
  const [mobilizing, setMobilizing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [customInputFields, setCustomInputFields] = useState<Set<string>>(() => new Set());

  const resolvedFormSalt = useMemo(() => {
    const matched = resolveAssignedSalt(formState.candidateName);
    if (matched) return matched;
    const sameOriginal =
      editingRecord &&
      formState.candidateName.trim().toLowerCase() ===
        editingRecord.candidateName.trim().toLowerCase();
    return sameOriginal ? editingRecord.saltNumber : '';
  }, [resolveAssignedSalt, formState.candidateName, editingRecord]);

  function enableCustomInput(fieldKey: string) {
    setCustomInputFields((prev) => {
      const next = new Set(prev);
      next.add(fieldKey);
      return next;
    });
  }

  function disableCustomInput(fieldKey: string) {
    setCustomInputFields((prev) => {
      if (!prev.has(fieldKey)) return prev;
      const next = new Set(prev);
      next.delete(fieldKey);
      return next;
    });
  }

  // Lineup History form state
  const [lineupFormOpen, setLineupFormOpen] = useState(false);
  const [editingLineupId, setEditingLineupId] = useState<string | null>(null);
  const [lineupDepartment, setLineupDepartment] = useState('');
  const [lineupClientName, setLineupClientName] = useState('');
  const [lineupPosition, setLineupPosition] = useState('');
  const [lineupDate, setLineupDate] = useState('');
  const [lineupOutcome, setLineupOutcome] = useState<CVLineupOutcome>('Lined Up');
  const [lineupRejectionReason, setLineupRejectionReason] = useState('');
  const [lineupRemarks, setLineupRemarks] = useState('');
  const [lineupUpdateActiveDept, setLineupUpdateActiveDept] = useState(false);
  const [savingLineup, setSavingLineup] = useState(false);
  const [confirmDeleteLineupId, setConfirmDeleteLineupId] = useState<string | null>(null);
  const [deletingLineupId, setDeletingLineupId] = useState<string | null>(null);
  const [liningUpRowId, setLiningUpRowId] = useState<string | null>(null);

  // Resume upload auto-fill & local-drive save state (zero server file storage)
  const [resumeParsing, setResumeParsing] = useState(false);
  const [resumeDragOver, setResumeDragOver] = useState(false);
  const [resumeParseError, setResumeParseError] = useState<string | null>(null);
  const [resumeParseSummary, setResumeParseSummary] = useState<{
    fileName: string;
    filledFields: string[];
    currentLocation: string;
    yearsExperience: string;
    certifications: string[];
  } | null>(null);
  const [candidateLocalDocs, setCandidateLocalDocs] = useState<CandidateLocalDoc[]>([]);
  const [localBaseDirHandle, setLocalBaseDirHandle] = useState<LocalDirectoryHandle | null>(null);
  const [organizeLocalSubfolders, setOrganizeLocalSubfolders] = useState(true);
  const [savingToLocalDrive, setSavingToLocalDrive] = useState(false);
  const [localSaveNotice, setLocalSaveNotice] = useState<string | null>(null);
  const [copiedUncPath, setCopiedUncPath] = useState(false);
  const [docSummaryMap, setDocSummaryMap] = useState<Record<string, CandidateDocSummary>>({});
  const [previewTarget, setPreviewTarget] = useState<{
    record: CVTrackerRecord | null;
    candidateName: string;
    positionApplied: string;
    department: string;
    saltNumber: string;
    mode: 'resume' | 'document';
    file: Blob | File | null;
    fileName: string;
    loading: boolean;
  } | null>(null);
  const [folderTarget, setFolderTarget] = useState<CVTrackerRecord | null>(null);
  const [folderDocs, setFolderDocs] = useState<StoredCandidateDoc[]>([]);
  const [folderLoading, setFolderLoading] = useState(false);
  const [localDocsReady, setLocalDocsReady] = useState(true);
  const [multiCvModalOpen, setMultiCvModalOpen] = useState(false);
  const [multiCvSeedFiles, setMultiCvSeedFiles] = useState<File[] | undefined>(undefined);
  const [multiCvPromptFiles, setMultiCvPromptFiles] = useState<File[]>([]);
  const [evaluatorState, setEvaluatorState] = useState<{
    open: boolean;
    initialTab: 'evaluate' | 'criteria';
    record?: CVTrackerRecord;
    file?: Blob | File | null;
    fileName?: string;
    candidateName?: string;
    positionApplied?: string;
    department?: string;
  } | null>(null);
  const resumeInputRef = useRef<HTMLInputElement>(null);
  const extraDocsInputRef = useRef<HTMLInputElement>(null);

  async function refreshDocSummaryMap() {
    const map = await getCandidateDocSummaryMap();
    setDocSummaryMap(map);
  }

  useEffect(() => {
    void refreshDocSummaryMap();
    void loadCVPipelineBaseDirHandle().then((handle) => {
      if (handle) setLocalBaseDirHandle(handle);
    });
  }, []);

  // Close columns / multi-department popovers on outside click
  useEffect(() => {
    function handleClickOutside(e: MouseEvent) {
      if (columnMenuRef.current && !columnMenuRef.current.contains(e.target as Node)) {
        setColumnMenuOpen(false);
      }
      if (deptPickerRef.current && !deptPickerRef.current.contains(e.target as Node)) {
        setDeptPickerOpen(false);
      }
    }
    if (columnMenuOpen || deptPickerOpen) {
      document.addEventListener('mousedown', handleClickOutside);
      return () => document.removeEventListener('mousedown', handleClickOutside);
    }
  }, [columnMenuOpen, deptPickerOpen]);

  const viewingRecord = useMemo(
    () => (viewingRecordId ? cvTracker.find((r) => r.id === viewingRecordId) ?? null : null),
    [viewingRecordId, cvTracker]
  );

  // Handle cross-module search deep-link selection
  useEffect(() => {
    if (!initialSelectedId) return;
    const found = cvTracker.find((r) => r.id === initialSelectedId);
    if (found) {
      if (isDepartmentOnlyUser) {
        const userDept = (profile?.department || '').trim();
        const deptLineups = cvLineupHistory.filter(
          (e) => e.cvTrackerId === found.id && matchesDepartmentScope(e.department, userDept)
        );
        const isAvailable = isCVTrackerAvailableForDepartmentPipeline(
          found,
          deptPipelineExclusionSets,
          deptLineups
        );
        if (!isAvailable) {
          onClearInitialSelection?.();
          return;
        }
      }
      setViewingRecordId(found.id);
      onClearInitialSelection?.();
    }
  }, [
    initialSelectedId,
    cvTracker,
    cvLineupHistory,
    isDepartmentOnlyUser,
    profile?.department,
    deptPipelineExclusionSets,
    onClearInitialSelection,
  ]);

  // Reset pagination when filters change
  useEffect(() => {
    setPage(1);
  }, [
    searchQuery,
    deptFilter,
    priorityFilter,
    hiringStatusFilter,
    interviewStatusDeptFilter,
    interviewStatusClientFilter,
    offerStatusFilter,
    mobilizationFilter,
    lineupFilter,
    reviewStatusFilter,
  ]);

  const directoryDepartmentNames = useMemo(() => {
    const source =
      departmentDirectory.length > 0 ? departmentDirectory : DEPARTMENT_DIRECTORY_SEED;
    return source.map((d) => d.department);
  }, [departmentDirectory]);

  // Dynamic filter summaries derived strictly from live cvTracker records
  const departmentFilterSummary = useMemo(() => {
    const buckets = new Map<string, FieldFilterOption>();
    let blankCount = 0;

    for (const r of cvTracker) {
      const depts = parseDepartmentList(r.departments);
      if (depts.length === 0) {
        blankCount += 1;
        continue;
      }
      const seenInRow = new Set<string>();
      for (const rawDept of depts) {
        const val = rawDept.trim();
        if (!val) continue;
        const key = val.toLowerCase();
        if (seenInRow.has(key)) continue;
        seenInRow.add(key);
        const existing = buckets.get(key);
        if (existing) {
          existing.count += 1;
        } else {
          buckets.set(key, { value: val, count: 1 });
        }
      }
    }

    const options = Array.from(buckets.values()).sort((a, b) =>
      a.value.localeCompare(b.value)
    );
    return { options, blankCount };
  }, [cvTracker]);

  const prioritySummary = useMemo(
    () => buildFieldFilterSummary(cvTracker, (r) => r.priority, 'count'),
    [cvTracker]
  );

  const hiringStatusSummary = useMemo(
    () => buildFieldFilterSummary(cvTracker, (r) => r.statusOfHiringProcess, 'count'),
    [cvTracker]
  );

  const offerStatusSummary = useMemo(
    () => buildFieldFilterSummary(cvTracker, (r) => r.offerStatus, 'count'),
    [cvTracker]
  );

  const mobilizationSummary = useMemo(() => {
    const base = buildFieldFilterSummary(cvTracker, (r) => r.proceedToMobilization, 'count');
    let alreadyMobilizedCount = 0;
    let readyToMobilizeCount = 0;

    for (const r of cvTracker) {
      if (r.mobilizedCandidateId) {
        alreadyMobilizedCount += 1;
      } else {
        const p = (r.proceedToMobilization || '').trim().toLowerCase();
        if (p === 'yes' || p.includes('proceed') || p.includes('ready')) {
          readyToMobilizeCount += 1;
        }
      }
    }

    return {
      ...base,
      alreadyMobilizedCount,
      readyToMobilizeCount,
    };
  }, [cvTracker]);

  const interviewStatusDeptSummary = useMemo(
    () => buildFieldFilterSummary(cvTracker, (r) => r.interviewStatusDept, 'count'),
    [cvTracker]
  );

  const interviewStatusClientSummary = useMemo(
    () => buildFieldFilterSummary(cvTracker, (r) => r.interviewStatusClient, 'count'),
    [cvTracker]
  );

  // Clear stale filter selections when live dataset changes
  useEffect(() => {
    if (cvTracker.length === 0) return;

    const isInvalidSelection = (
      current: string,
      summary: FieldFilterSummary,
      specialValues: string[] = []
    ) => {
      if (!current) return false;
      if (specialValues.includes(current)) return false;
      if (current === '__blank__') return summary.blankCount === 0;
      const norm = current.trim().toLowerCase();
      return !summary.options.some((opt) => opt.value.toLowerCase() === norm);
    };

    if (isInvalidSelection(deptFilter, departmentFilterSummary)) {
      setDeptFilter('');
    }
    if (isInvalidSelection(priorityFilter, prioritySummary)) {
      setPriorityFilter('');
    }
    if (isInvalidSelection(hiringStatusFilter, hiringStatusSummary)) {
      setHiringStatusFilter('');
    }
    if (isInvalidSelection(interviewStatusDeptFilter, interviewStatusDeptSummary)) {
      setInterviewStatusDeptFilter('');
    }
    if (isInvalidSelection(interviewStatusClientFilter, interviewStatusClientSummary)) {
      setInterviewStatusClientFilter('');
    }
    if (isInvalidSelection(offerStatusFilter, offerStatusSummary)) {
      setOfferStatusFilter('');
    }
    if (
      isInvalidSelection(mobilizationFilter, mobilizationSummary, [
        '__mobilized__',
        '__ready__',
      ])
    ) {
      setMobilizationFilter('');
    }
  }, [
    cvTracker.length,
    deptFilter,
    priorityFilter,
    hiringStatusFilter,
    interviewStatusDeptFilter,
    interviewStatusClientFilter,
    offerStatusFilter,
    mobilizationFilter,
    departmentFilterSummary,
    prioritySummary,
    hiringStatusSummary,
    interviewStatusDeptSummary,
    interviewStatusClientSummary,
    offerStatusSummary,
    mobilizationSummary,
  ]);

  // Map lineup history entries by CV Tracker candidate ID (newest first)
  const lineupByCandidateId = useMemo(() => {
    const map = new Map<string, CVLineupHistoryEntry[]>();
    for (const entry of cvLineupHistory) {
      const list = map.get(entry.cvTrackerId);
      if (list) {
        list.push(entry);
      } else {
        map.set(entry.cvTrackerId, [entry]);
      }
    }
    for (const list of map.values()) {
      list.sort(
        (a, b) =>
          (b.lineupDate || '').localeCompare(a.lineupDate || '') ||
          (b.createdAt || '').localeCompare(a.createdAt || '')
      );
    }
    return map;
  }, [cvLineupHistory]);

  // KPI metrics derived strictly from department-filtered cvTracker records
  const kpiBaseRows = useMemo(() => {
    const userDept = (profile?.department || '').trim().toLowerCase();
    const isSuperAdminOrRecruitment =
      !userDept ||
      userDept === 'recruitment' ||
      profile?.role === 'Super Admin';

    return cvTracker.filter((r) => {
      if (hiddenCandidateIds.includes(r.id)) return false;
      // Candidates lined up for interview move out of active CV Tracker into Candidate for Interview
      if (isCandidateInInterviewQueue(r)) return false;

      const deptSt = (r.interviewStatusDept || '').trim().toLowerCase();
      const clientSt = (r.interviewStatusClient || '').trim().toLowerCase();
      if (deptSt.includes('reject') || clientSt.includes('reject')) {
        return false;
      }

      if (!isSuperAdminOrRecruitment && userDept) {
        const rowLineups = lineupByCandidateId.get(r.id) ?? [];
        const deptLineups = rowLineups.filter((e) => matchesDepartmentScope(e.department, userDept));
        const matchedLineup = deptLineups.length > 0;
        const matchedDept = matchesDepartmentListScope(r.departments, userDept);
        if (!matchedDept && !matchedLineup) {
          return false;
        }
        if (
          !isCVTrackerAvailableForDepartmentPipeline(r, deptPipelineExclusionSets, deptLineups)
        ) {
          return false;
        }
      }
      if (deptFilter) {
        const depts = parseDepartmentList(r.departments);
        if (deptFilter === '__blank__') {
          if (depts.length > 0) return false;
        } else {
          const deptNorm = deptFilter.trim().toLowerCase();
          if (!depts.some((d) => d.trim().toLowerCase() === deptNorm)) {
            return false;
          }
        }
      }
      return true;
    });
  }, [
    cvTracker,
    lineupByCandidateId,
    deptFilter,
    profile?.department,
    profile?.role,
    permissions,
    hiddenCandidateIds,
    deptPipelineExclusionSets,
  ]);

  const kpis = useMemo(() => {
    let interviewing = 0;
    let offers = 0;
    let mobilized = 0;

    for (const r of kpiBaseRows) {
      const review = (r.recruitmentCvReviewResult || '').toLowerCase();
      const deptEval = (r.departmentEvaluationResult || '').toLowerCase();
      const deptInt = (r.interviewStatusDept || '').toLowerCase();
      const clientInt = (r.interviewStatusClient || '').toLowerCase();
      const hiring = (r.statusOfHiringProcess || '').toLowerCase();
      const offerSt = (r.offerStatus || '').toLowerCase();
      const offerAcc = (r.offerAcceptance || '').toLowerCase();
      const proceed = (r.proceedToMobilization || '').toLowerCase();

      if (
        r.mobilizedCandidateId ||
        proceed === 'yes' ||
        proceed.includes('proceed') ||
        proceed.includes('mobiliz')
      ) {
        mobilized++;
      }

      if (
        r.jobOfferIssuedDate ||
        offerSt.includes('issued') ||
        offerSt.includes('accept') ||
        offerSt.includes('sent') ||
        offerAcc.includes('accept') ||
        offerAcc === 'yes'
      ) {
        offers++;
      }

      if (
        review.includes('shortlist') ||
        review.includes('suit') ||
        deptEval.includes('shortlist') ||
        deptInt.includes('sched') ||
        deptInt.includes('shortlist') ||
        deptInt.includes('pass') ||
        clientInt.includes('sched') ||
        clientInt.includes('shortlist') ||
        hiring.includes('interview') ||
        hiring.includes('shortlist')
      ) {
        interviewing++;
      }
    }

    return {
      total: kpiBaseRows.length,
      interviewing,
      offers,
      mobilized,
    };
  }, [kpiBaseRows]);

  const pendingCvReviewCount = useMemo(() => {
    if (isDepartmentOnlyUser) return 0;
    return kpiBaseRows.filter(
      (r) => !r.mobilizedCandidateId && isRecruitmentCvReviewPending(r)
    ).length;
  }, [isDepartmentOnlyUser, kpiBaseRows]);

  const onlineApplicationCount = useMemo(() => {
    if (isDepartmentOnlyUser) return 0;
    return kpiBaseRows.filter(
      (r) => Boolean(r.onlineApplication) || r.sourceAgent === 'Online Application Form'
    ).length;
  }, [isDepartmentOnlyUser, kpiBaseRows]);



  const activeCandidateLineups = useMemo(
    () => (editingRecord ? lineupByCandidateId.get(editingRecord.id) ?? [] : []),
    [editingRecord, lineupByCandidateId]
  );

  const clientProjectOptions = useMemo(
    () =>
      mergeUniqueOptions(
        getDropdownOptions('projects'),
        criticalPositions.map((p) => p.project),
        cvLineupHistory.map((h) => h.clientName),
        STANDARD_MASTER_DATA_CATALOG.projects
      ),
    [criticalPositions, cvLineupHistory, getDropdownOptions]
  );

  // Filtered & sorted rows
  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const userDept = (profile?.department || '').trim().toLowerCase();
    const isSuperAdminOrRecruitment =
      !userDept ||
      userDept === 'recruitment' ||
      profile?.role === 'Super Admin';

    return cvTracker
      .filter((r) => {
        if (hiddenCandidateIds.includes(r.id)) return false;
        // Candidates lined up for interview move out of active CV Tracker into Candidate for Interview
        if (isCandidateInInterviewQueue(r)) return false;

        const deptSt = (r.interviewStatusDept || '').trim().toLowerCase();
        const clientSt = (r.interviewStatusClient || '').trim().toLowerCase();
        if (deptSt.includes('reject') || clientSt.includes('reject')) {
          return false;
        }

        if (!isSuperAdminOrRecruitment && userDept) {
          const rowLineups = lineupByCandidateId.get(r.id) ?? [];
          const deptLineups = rowLineups.filter((e) =>
            matchesDepartmentScope(e.department, userDept)
          );
          const matchedLineup = deptLineups.length > 0;
          const matchedDept = matchesDepartmentListScope(r.departments, userDept);
          if (!matchedDept && !matchedLineup) {
            return false;
          }
          if (
            !isCVTrackerAvailableForDepartmentPipeline(r, deptPipelineExclusionSets, deptLineups)
          ) {
            return false;
          }
        }
        if (deptFilter) {
          const depts = parseDepartmentList(r.departments);
          if (deptFilter === '__blank__') {
            if (depts.length > 0) return false;
          } else {
            const deptNorm = deptFilter.trim().toLowerCase();
            if (!depts.some((d) => d.trim().toLowerCase() === deptNorm)) {
              return false;
            }
          }
        }
        if (priorityFilter) {
          const val = (r.priority || '').trim();
          if (priorityFilter === '__blank__') {
            if (val) return false;
          } else if (val.toLowerCase() !== priorityFilter.trim().toLowerCase()) {
            return false;
          }
        }
        if (hiringStatusFilter) {
          const val = (r.statusOfHiringProcess || '').trim();
          if (hiringStatusFilter === '__blank__') {
            if (val) return false;
          } else if (val.toLowerCase() !== hiringStatusFilter.trim().toLowerCase()) {
            return false;
          }
        }
        if (interviewStatusDeptFilter) {
          const val = (r.interviewStatusDept || '').trim();
          if (interviewStatusDeptFilter === '__blank__') {
            if (val) return false;
          } else if (val.toLowerCase() !== interviewStatusDeptFilter.trim().toLowerCase()) {
            return false;
          }
        }
        if (interviewStatusClientFilter) {
          const val = (r.interviewStatusClient || '').trim();
          if (interviewStatusClientFilter === '__blank__') {
            if (val) return false;
          } else if (val.toLowerCase() !== interviewStatusClientFilter.trim().toLowerCase()) {
            return false;
          }
        }
        if (offerStatusFilter) {
          const val = (r.offerStatus || '').trim();
          if (offerStatusFilter === '__blank__') {
            if (val) return false;
          } else if (val.toLowerCase() !== offerStatusFilter.trim().toLowerCase()) {
            return false;
          }
        }
        if (mobilizationFilter) {
          const val = (r.proceedToMobilization || '').trim();
          if (mobilizationFilter === '__mobilized__') {
            if (!r.mobilizedCandidateId) return false;
          } else if (mobilizationFilter === '__ready__') {
            const p = val.toLowerCase();
            if (r.mobilizedCandidateId || !(p === 'yes' || p.includes('proceed') || p.includes('ready'))) {
              return false;
            }
          } else if (mobilizationFilter === '__blank__') {
            if (val) return false;
          } else if (val.toLowerCase() !== mobilizationFilter.trim().toLowerCase()) {
            return false;
          }
        }
        if (reviewStatusFilter === 'pending_review') {
          if (r.mobilizedCandidateId || !isRecruitmentCvReviewPending(r)) return false;
        }
        if (onlineAppsOnlyFilter) {
          if (!r.onlineApplication && r.sourceAgent !== 'Online Application Form') return false;
        }
        const rowLineups = lineupByCandidateId.get(r.id) ?? [];
        if (lineupFilter) {
          if (lineupFilter === '__has_lineups__' && rowLineups.length === 0) return false;
          if (
            lineupFilter === '__rejected__' &&
            !rowLineups.some((e) => e.outcome === 'Rejected')
          ) {
            return false;
          }
          if (lineupFilter === '__no_lineups__' && rowLineups.length > 0) return false;
        }
        if (q) {
          const lineupHay = rowLineups
            .map((e) =>
              [e.department, e.clientName, e.positionApplied, e.outcome, e.rejectionReason, e.remarks].join(' ')
            )
            .join(' ');
          const hay = [
            String(r.srNo || ''),
            r.saltNumber,
            r.candidateName,
            r.positionApplied,
            r.departments,
            r.nationality,
            r.email,
            r.contactNumber,
            r.recruiter,
            r.sourceAgent,
            r.coordinator,
            r.processingAgent,
            ...(isDepartmentOnlyUser ? [] : [r.candidateFinalStatus]),
            lineupHay,
          ]
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => (b.srNo || 0) - (a.srNo || 0));
  }, [
    cvTracker,
    lineupByCandidateId,
    searchQuery,
    deptFilter,
    priorityFilter,
    hiringStatusFilter,
    interviewStatusDeptFilter,
    interviewStatusClientFilter,
    offerStatusFilter,
    mobilizationFilter,
    lineupFilter,
    reviewStatusFilter,
    onlineAppsOnlyFilter,
    profile?.department,
    profile?.role,
    isDepartmentOnlyUser,
    permissions,
    hiddenCandidateIds,
    deptPipelineExclusionSets,
  ]);

  const totalPages = Math.max(1, Math.ceil(filteredRows.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedRows = useMemo(
    () => filteredRows.slice((safePage - 1) * PAGE_SIZE, safePage * PAGE_SIZE),
    [filteredRows, safePage]
  );

  const visibleColumns = useMemo(
    () => availableColumns.filter((c) => visibleKeys.has(c.key)),
    [availableColumns, visibleKeys]
  );

  const hasActiveFilters = Boolean(
    searchQuery ||
      deptFilter ||
      priorityFilter ||
      hiringStatusFilter ||
      interviewStatusDeptFilter ||
      interviewStatusClientFilter ||
      offerStatusFilter ||
      mobilizationFilter ||
      lineupFilter ||
      reviewStatusFilter !== 'all' ||
      onlineAppsOnlyFilter
  );

  function clearFilters() {
    setSearchQuery('');
    setDeptFilter('');
    setPriorityFilter('');
    setHiringStatusFilter('');
    setInterviewStatusDeptFilter('');
    setInterviewStatusClientFilter('');
    setOfferStatusFilter('');
    setMobilizationFilter('');
    setLineupFilter('');
    setReviewStatusFilter('all');
    setOnlineAppsOnlyFilter(false);
  }

  function toggleColumn(key: keyof CVTrackerBaseFields) {
    setVisibleKeys((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        if (next.size > 1) next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  function toggleSectionColumns(section: CVTrackerEditSection) {
    const sectionKeys = availableColumns.filter((c) => c.section === section).map((c) => c.key);
    setVisibleKeys((prev) => {
      const next = new Set(prev);
      const allSelected = sectionKeys.every((k) => next.has(k));
      if (allSelected) {
        sectionKeys.forEach((k) => {
          if (next.size > 1) next.delete(k);
        });
      } else {
        sectionKeys.forEach((k) => next.add(k));
      }
      return next;
    });
  }

  function resetResumeParserState() {
    setResumeParsing(false);
    setResumeDragOver(false);
    setResumeParseError(null);
    setResumeParseSummary(null);
    setCandidateLocalDocs([]);
    setMultiCvPromptFiles([]);
    setSavingToLocalDrive(false);
    setLocalSaveNotice(null);
    setCopiedUncPath(false);
    if (resumeInputRef.current) {
      resumeInputRef.current.value = '';
    }
    if (extraDocsInputRef.current) {
      extraDocsInputRef.current.value = '';
    }
  }

  function resetLineupFormState() {
    setLineupFormOpen(false);
    setEditingLineupId(null);
    setLineupDepartment('');
    setLineupClientName('');
    setLineupPosition('');
    setLineupDate(new Date().toISOString().slice(0, 10));
    setLineupOutcome('Lined Up');
    setLineupRejectionReason('');
    setLineupRemarks('');
    setLineupUpdateActiveDept(false);
    setSavingLineup(false);
    setConfirmDeleteLineupId(null);
    setDeletingLineupId(null);
    setCustomInputFields((prev) => {
      const next = new Set(prev);
      next.delete('lineup_department');
      next.delete('lineup_client');
      next.delete('lineup_position');
      return next;
    });
  }

  function openAddModal() {
    if (isDepartmentOnlyUser) return;
    const nextSr =
      cvTracker.reduce((max, r) => (r.srNo > max ? r.srNo : max), 0) + 1;
    setEditingRecord(null);
    setFormState({
      ...EMPTY_CV_TRACKER_FIELDS,
      srNo: nextSr,
      submissionDate: new Date().toISOString().slice(0, 10),
    });
    setActiveSection('Edit Candidate Info');
    setShowAllSections(false);
    setConfirmMobilize(false);
    setConfirmDelete(false);
    setPromptDocsBeforeSave(false);
    setDeptPickerOpen(false);
    setCustomInputFields(new Set());
    setLocalDocsReady(true);
    resetResumeParserState();
    resetLineupFormState();
    setModalOpen(true);
  }

  function openEditModal(record: CVTrackerRecord, initialSection?: CVTrackerModalTab) {
    if (isDepartmentOnlyUser && initialSection !== 'Lineup History') return;
    setEditingRecord(record);
    const { id: _id, createdBy: _cb, updatedBy: _ub, createdAt: _ca, updatedAt: _ua, ...base } =
      record;
    setFormState(base);
    setActiveSection(isDepartmentOnlyUser ? 'Lineup History' : initialSection || 'Edit Candidate Info');
    setShowAllSections(false);
    setConfirmMobilize(false);
    setConfirmDelete(false);
    setPromptDocsBeforeSave(false);
    setDeptPickerOpen(false);
    setCustomInputFields(new Set());
    setLocalDocsReady(false);
    resetResumeParserState();
    resetLineupFormState();
    setModalOpen(true);

    void getCandidateLocalFiles(record.id)
      .then((savedDocs) => {
        if (savedDocs.length > 0) {
          setCandidateLocalDocs((prev) =>
            prev.length > 0
              ? prev
              : savedDocs.map((d) => ({
                  id: d.id,
                  file: storedDocToFile(d),
                  role: d.role,
                  savedLocation: d.savedLocation || 'Saved locally on this browser',
                }))
          );
        }
      })
      .finally(() => {
        setLocalDocsReady(true);
      });
  }

  function closeModal() {
    if (
      saving ||
      mobilizing ||
      deleting ||
      resumeParsing ||
      savingToLocalDrive ||
      savingLineup ||
      Boolean(deletingLineupId)
    ) {
      return;
    }
    setModalOpen(false);
    setEditingRecord(null);
    setConfirmMobilize(false);
    setConfirmDelete(false);
    setPromptDocsBeforeSave(false);
    setDeptPickerOpen(false);
    setCustomInputFields(new Set());
    resetResumeParserState();
    resetLineupFormState();
  }

  function openNewLineupForm(prefillFromForm: boolean) {
    setEditingLineupId(null);
    setConfirmDeleteLineupId(null);
    if (isDepartmentOnlyUser && profile?.department) {
      setLineupDepartment(profile.department);
      setLineupClientName(formState.recruitmentInterviewSendCvTo || '');
      setLineupPosition(formState.positionApplied || '');
      setLineupDate(new Date().toISOString().slice(0, 10));
      setLineupOutcome('Lined Up');
      setLineupRejectionReason('');
      setLineupRemarks('');
      setLineupUpdateActiveDept(false);
    } else if (prefillFromForm) {
      const inferred = inferLineupOutcomeFromForm(formState);
      setLineupDepartment(getPrimaryDepartment(formState.departments) || '');
      setLineupClientName(formState.recruitmentInterviewSendCvTo || '');
      setLineupPosition(formState.positionApplied || '');
      setLineupDate(
        formState.interviewFeedbackDate ||
          formState.interviewScheduledDate ||
          formState.deptInterviewDate ||
          formState.submissionDate ||
          new Date().toISOString().slice(0, 10)
      );
      setLineupOutcome(inferred);
      const feedbackNote = [formState.offerFeedback, formState.recruitmentInterviewRemarks]
        .filter((s) => Boolean(s && s.trim()))
        .join(' | ');
      setLineupRejectionReason(inferred === 'Rejected' ? feedbackNote : '');
      setLineupRemarks(inferred === 'Rejected' ? '' : feedbackNote);
      setLineupUpdateActiveDept(false);
    } else {
      setLineupDepartment('');
      setLineupClientName('');
      setLineupPosition(formState.positionApplied || '');
      setLineupDate(new Date().toISOString().slice(0, 10));
      setLineupOutcome('Lined Up');
      setLineupRejectionReason('');
      setLineupRemarks('');
      setLineupUpdateActiveDept(false);
    }
    setLineupFormOpen(true);
  }

  function openEditLineupForm(entry: CVLineupHistoryEntry) {
    setEditingLineupId(entry.id);
    setConfirmDeleteLineupId(null);
    setLineupDepartment(entry.department);
    setLineupClientName(entry.clientName);
    setLineupPosition(entry.positionApplied);
    setLineupDate(entry.lineupDate);
    setLineupOutcome(entry.outcome);
    setLineupRejectionReason(entry.rejectionReason);
    setLineupRemarks(entry.remarks);
    setLineupUpdateActiveDept(false);
    setLineupFormOpen(true);
  }

  async function handleSaveLineupEntry() {
    if (!profile || !editingRecord) return;
    const effectiveDeptInput =
      isDepartmentOnlyUser && profile.department ? profile.department : lineupDepartment;
    if (!effectiveDeptInput.trim()) {
      notify('error', 'Department is required (e.g. TSS, QA/QC, NDT).');
      return;
    }
    if (lineupOutcome === 'Rejected' && !lineupRejectionReason.trim()) {
      notify('error', 'Please enter the reason of rejection so other departments can review it.');
      return;
    }

    setSavingLineup(true);
    try {
      const normalizedDepartment = capitalizeUserTextOnCommit(effectiveDeptInput);
      const normalizedClientName = capitalizeUserTextOnCommit(lineupClientName);
      const normalizedPosition = capitalizeUserTextOnCommit(lineupPosition);
      const normalizedRejectionReason = capitalizeUserTextOnCommit(lineupRejectionReason);
      const normalizedRemarks = capitalizeUserTextOnCommit(lineupRemarks);
      const effectiveUpdateActiveTracker = isDepartmentOnlyUser ? false : lineupUpdateActiveDept;

      if (editingLineupId) {
        const target = activeCandidateLineups.find((e) => e.id === editingLineupId);
        if (!target) {
          throw new Error('Lineup entry not found.');
        }
        await updateCVLineupHistoryEntry(profile, target, {
          department: normalizedDepartment,
          clientName: normalizedClientName,
          positionApplied: normalizedPosition,
          lineupDate,
          outcome: lineupOutcome,
          rejectionReason: normalizedRejectionReason,
          remarks: normalizedRemarks,
        });
        notify('success', `Updated lineup entry for ${normalizedDepartment}.`);
      } else {
        await createCVLineupHistoryEntry(profile, editingRecord, {
          department: normalizedDepartment,
          clientName: normalizedClientName,
          positionApplied: normalizedPosition,
          lineupDate,
          outcome: lineupOutcome,
          rejectionReason: normalizedRejectionReason,
          remarks: normalizedRemarks,
          updateActiveTracker: effectiveUpdateActiveTracker,
        });
        if (effectiveUpdateActiveTracker) {
          setFormState((prev) => ({
            ...prev,
            departments:
              formatDepartmentList([
                ...parseDepartmentList(prev.departments),
                normalizedDepartment,
              ]) || normalizedDepartment,
            positionApplied: normalizedPosition || prev.positionApplied,
          }));
          setEditingRecord((prev) =>
            prev
              ? {
                  ...prev,
                  departments:
                    formatDepartmentList([
                      ...parseDepartmentList(prev.departments),
                      normalizedDepartment,
                    ]) || normalizedDepartment,
                  positionApplied: normalizedPosition || prev.positionApplied,
                }
              : prev
          );
        }
        notify('success', `Logged ${normalizedDepartment} lineup history for ${editingRecord.candidateName}.`);
      }
      resetLineupFormState();
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSavingLineup(false);
    }
  }

  async function handleDeleteLineupEntry(entry: CVLineupHistoryEntry) {
    if (!profile) return;
    setDeletingLineupId(entry.id);
    try {
      await deleteCVLineupHistoryEntry(profile, entry);
      notify('success', `Removed ${entry.department} lineup entry.`);
      setConfirmDeleteLineupId(null);
      if (editingLineupId === entry.id) {
        resetLineupFormState();
      }
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setDeletingLineupId(null);
    }
  }

  async function handleQuickLineDepartment(row: CVTrackerRecord, nextDepartment: string) {
    if (!profile || !permissions.canEditCandidate) return;
    const trimmedDept = nextDepartment.trim();
    if (!trimmedDept) return;

    setLiningUpRowId(row.id);
    try {
      await updateCVTrackerRecord(profile, row, {
        recruitmentCvReviewResult: 'Suitable',
        interviewStatusDept: 'Pending Interview',
      });

      await createCVLineupHistoryEntry(profile, row, {
        department: trimmedDept,
        clientName: row.recruitmentInterviewSendCvTo || '',
        positionApplied: row.positionApplied || '',
        lineupDate: new Date().toISOString().slice(0, 10),
        outcome: 'Lined Up',
        rejectionReason: '',
        remarks: 'Resume Review: Suitable — Interview Status Dept: Pending Interview',
        updateActiveTracker: true,
      });
      notify('success', `Lined up ${row.candidateName} to ${trimmedDept}. Status set to Pending Interview.`);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setLiningUpRowId(null);
    }
  }

  async function syncCandidateDocsFromConnectedFolder(
    row: CVTrackerRecord
  ): Promise<StoredCandidateDoc[]> {
    if (!localBaseDirHandle) return getCandidateLocalFiles(row.id);
    const diskEntries = await readStructuredCandidateFilesFromLocalDir(
      localBaseDirHandle,
      getPrimaryDepartment(row.departments),
      row.candidateName
    );
    if (diskEntries.length === 0) {
      return getCandidateLocalFiles(row.id);
    }

    const existing = await getCandidateLocalFiles(row.id);
    const hasResumeAlready = existing.some((d) => d.role === 'resume');
    const merged: Array<{
      id: string;
      file: File;
      role: 'resume' | 'document';
      savedLocation?: string;
    }> = existing.map((d) => ({
      id: d.id,
      file: storedDocToFile(d),
      role: d.role,
      savedLocation: d.savedLocation,
    }));

    const rootParseable = !hasResumeAlready
      ? pickBestResumeFile(
          diskEntries.filter((e) => e.role === 'resume').map((e) => e.file)
        )
      : null;

    for (const entry of diskEntries) {
      const f = entry.file;
      const idx = merged.findIndex((m) => m.file.name === f.name && m.file.size === f.size);
      const role: 'resume' | 'document' =
        entry.role === 'document'
          ? 'document'
          : rootParseable && f === rootParseable
            ? 'resume'
            : !hasResumeAlready && diskEntries.filter((e) => e.role === 'resume').length === 1
              ? 'resume'
              : 'document';
      const loc =
        role === 'document'
          ? `Local folder (${localBaseDirHandle.name}\\...\\Documents)`
          : `Local folder (${localBaseDirHandle.name})`;
      if (idx >= 0) {
        merged[idx] = { ...merged[idx], file: f, role, savedLocation: loc };
      } else {
        merged.push({
          id: `${row.id}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          file: f,
          role,
          savedLocation: loc,
        });
      }
    }

    await replaceCandidateLocalFiles(row.id, merged);
    await refreshDocSummaryMap();
    return getCandidateLocalFiles(row.id);
  }

  async function openReviewResumeForRecord(row: CVTrackerRecord) {
    if (isDepartmentOnlyUser) {
      let docs = await getCandidateLocalFiles(row.id);
      let resumeDoc =
        docs.find((d) => d.role === 'resume') ||
        docs.find((d) => isParseableResumeFile(storedDocToFile(d))) ||
        null;

      if (!resumeDoc && localBaseDirHandle) {
        docs = await syncCandidateDocsFromConnectedFolder(row);
        resumeDoc =
          docs.find((d) => d.role === 'resume') ||
          docs.find((d) => isParseableResumeFile(storedDocToFile(d))) ||
          null;
      }

      if (!resumeDoc) return;

      setPreviewTarget({
        record: row,
        candidateName: row.candidateName,
        positionApplied: row.positionApplied,
        department: row.departments,
        saltNumber: row.saltNumber,
        mode: 'resume',
        file: resumeDoc.blob,
        fileName: resumeDoc.fileName,
        loading: false,
      });
      return;
    }

    setPreviewTarget({
      record: row,
      candidateName: row.candidateName,
      positionApplied: row.positionApplied,
      department: row.departments,
      saltNumber: row.saltNumber,
      mode: 'resume',
      file: null,
      fileName: '',
      loading: true,
    });

    let docs = await getCandidateLocalFiles(row.id);
    let resumeDoc =
      docs.find((d) => d.role === 'resume') ||
      docs.find((d) => isParseableResumeFile(storedDocToFile(d))) ||
      null;

    if (!resumeDoc && localBaseDirHandle) {
      docs = await syncCandidateDocsFromConnectedFolder(row);
      resumeDoc =
        docs.find((d) => d.role === 'resume') ||
        docs.find((d) => isParseableResumeFile(storedDocToFile(d))) ||
        null;
    }

    setPreviewTarget((prev) =>
      prev && prev.record?.id === row.id
        ? {
            ...prev,
            file: resumeDoc ? resumeDoc.blob : null,
            fileName: resumeDoc ? resumeDoc.fileName : '',
            loading: false,
          }
        : prev
    );
  }

  async function openCandidateFolderForRecord(
    row: CVTrackerRecord,
    options?: { allowWithoutLocalResume?: boolean }
  ) {
    if (
      isDepartmentOnlyUser &&
      !options?.allowWithoutLocalResume &&
      !docSummaryMap[row.id]?.hasResume
    ) {
      return;
    }
    setFolderTarget(row);
    setFolderLoading(true);
    try {
      const docs = await getCandidateLocalFiles(row.id);
      setFolderDocs(docs);
    } finally {
      setFolderLoading(false);
    }
  }

  function openQueuedDocPreview(docItem: CandidateLocalDoc) {
    setPreviewTarget({
      record: editingRecord,
      candidateName: formState.candidateName || editingRecord?.candidateName || 'Candidate',
      positionApplied: formState.positionApplied,
      department: formState.departments,
      saltNumber: formState.saltNumber,
      mode: docItem.role,
      file: docItem.file,
      fileName: docItem.file.name,
      loading: false,
    });
  }

  function handleFieldChange(key: keyof CVTrackerBaseFields, value: string) {
    setFormState((prev) => {
      if (key === 'srNo') {
        return { ...prev, srNo: Math.max(0, Number(value) || 0) };
      }
      if (key === 'birthday') {
        const nextAge = calculateAgeFromBirthday(value);
        return {
          ...prev,
          birthday: value,
          age: nextAge,
        };
      }
      if (key === 'nationality' && isSaudiNationality(value)) {
        return {
          ...prev,
          nationality: value,
          statusOfHiringProcess: 'Saudi',
        };
      }
      return {
        ...prev,
        [key]: value,
      };
    });
  }

  function appendCandidateLocalFiles(incoming: FileList | File[] | null | undefined, resumeFile?: File | null) {
    if (!incoming) return;
    const list = Array.from(incoming);
    if (list.length === 0) return;

    setCandidateLocalDocs((prev) => {
      const next = [...prev];
      for (const f of list) {
        const isResume = Boolean(resumeFile && f === resumeFile);
        const existingIdx = next.findIndex(
          (item) => item.file.name === f.name && item.file.size === f.size
        );
        if (existingIdx >= 0) {
          next[existingIdx] = {
            ...next[existingIdx],
            file: f,
            role: isResume ? 'resume' : next[existingIdx].role,
          };
        } else {
          next.push({
            id: `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
            file: f,
            role: isResume ? 'resume' : 'document',
          });
        }
      }
      if (resumeFile) {
        for (let i = 0; i < next.length; i++) {
          if (next[i].file !== resumeFile && next[i].role === 'resume') {
            next[i] = { ...next[i], role: 'document' };
          }
        }
      }
      return next;
    });
  }

  async function parseSingleResumeFile(file: File) {
    setResumeParseError(null);
    setResumeParseSummary(null);
    setResumeParsing(true);

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 45000);
    try {
      const prepared = await prepareResumePayload(file, file.name);
      let response: Response;
      if (prepared.mode === 'extracted') {
        response = await fetch('/api/cv-tracker/parse-resume', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'X-Requested-With': 'XMLHttpRequest',
          },
          body: JSON.stringify({
            fileName: prepared.fileName,
            extractedText: prepared.extractedText || '',
            pageImages: prepared.pageImages || [],
          }),
          signal: controller.signal,
        });
      } else {
        const body = new FormData();
        body.append('resume', file);

        response = await fetch('/api/cv-tracker/parse-resume', {
          method: 'POST',
          headers: {
            'X-Requested-With': 'XMLHttpRequest',
          },
          body,
          signal: controller.signal,
        });
      }

      const payload = (await response.json().catch(() => ({}))) as {
        data?: ParsedResumeResponse;
        error?: string;
      };

      if (!response.ok || !payload.data) {
        throw new Error(
          payload.error ||
            (response.status === 413
              ? 'File is too large to parse directly.'
              : response.status >= 502
                ? 'Resume parsing took too long on this file. Please try again.'
                : 'Could not extract details from the uploaded resume.')
        );
      }

      const extracted = payload.data;

      // Normalize nationality and driver license against droplist options when there is a case-insensitive match
      const matchedNationality =
        datalistMap.nationality?.find(
          (opt) => opt.toLowerCase() === extracted.nationality.toLowerCase()
        ) || extracted.nationality;
      const matchedDriverLicense =
        datalistMap.driverLicense?.find(
          (opt) => opt.toLowerCase() === extracted.driverLicense.toLowerCase()
        ) || extracted.driverLicense;

      const filledFields: string[] = [];

      // Explicitly exclude SALT Number, Departments, Position Applied, Position Level, and Priority so HR enters them manually
      setFormState((prev) => {
        const next = { ...prev };
        const shouldFill = (currentVal: string, newVal: string) =>
          Boolean(newVal) && (!editingRecord || !currentVal.trim());

        if (shouldFill(prev.candidateName, extracted.candidateName)) {
          next.candidateName = extracted.candidateName;
          filledFields.push('Candidate Name');
        }
        if (shouldFill(prev.nationality, matchedNationality)) {
          next.nationality = matchedNationality;
          filledFields.push('Nationality');
        }
        if (isSaudiNationality(next.nationality || prev.nationality)) {
          next.statusOfHiringProcess = 'Saudi';
          filledFields.push('Status of Hiring Process');
        }
        const parsedBirthday = normalizeBirthdayToIso(extracted.birthday);
        if (shouldFill(prev.birthday, parsedBirthday)) {
          next.birthday = parsedBirthday;
          filledFields.push('Birthday');
        }
        const activeBirthday = next.birthday || prev.birthday;
        const derivedAge = calculateAgeFromBirthday(activeBirthday) || extracted.age;
        if (activeBirthday && calculateAgeFromBirthday(activeBirthday)) {
          next.age = calculateAgeFromBirthday(activeBirthday);
          filledFields.push('Age');
        } else if (shouldFill(prev.age, derivedAge)) {
          next.age = derivedAge;
          filledFields.push('Age');
        }
        const parsedExp = extracted.totalYearsExperience || extracted.yearsExperience;
        if (shouldFill(prev.totalYearsExperience, parsedExp)) {
          next.totalYearsExperience = parsedExp;
          filledFields.push('Total Years Experience');
        }
        if (shouldFill(prev.education, extracted.education)) {
          next.education = extracted.education;
          filledFields.push('Education');
        }
        if (shouldFill(prev.email, extracted.email)) {
          next.email = extracted.email;
          filledFields.push('Email');
        }
        if (shouldFill(prev.contactNumber, extracted.contactNumber)) {
          next.contactNumber = extracted.contactNumber;
          filledFields.push('Contact Number');
        }
        if (shouldFill(prev.driverLicense, matchedDriverLicense)) {
          next.driverLicense = matchedDriverLicense;
          filledFields.push('Driver License');
        }
        if (
          extracted.recruitmentCvReviewRemarks &&
          !prev.recruitmentCvReviewRemarks.trim()
        ) {
          next.recruitmentCvReviewRemarks = extracted.recruitmentCvReviewRemarks;
          filledFields.push('CV Review Remarks');
        }

        return next;
      });

      setResumeParseSummary({
        fileName: extracted.fileName || file.name,
        filledFields,
        currentLocation: extracted.currentLocation,
        yearsExperience: extracted.yearsExperience,
        certifications: extracted.certifications || [],
      });

      if (filledFields.length > 0) {
        notify(
          'success',
          `Auto-filled ${filledFields.length} field${filledFields.length === 1 ? '' : 's'} from ${file.name}. Recruiter to fill: Position Applied, Position Level, Departments & Priority.`
        );
      } else {
        notify(
          'info',
          `Parsed ${file.name}. Existing values were kept; fill Position Applied, Position Level, Departments & Priority manually.`
        );
      }
    } catch (err) {
      const raw = err instanceof Error ? err.message : 'Failed to parse resume.';
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const msg = isAbort
        ? 'Resume parsing timed out. Please try again or enter details manually.'
        : /failed to fetch|networkerror|load failed/i.test(raw)
          ? 'Connection to the resume parser was interrupted. Please try again.'
          : raw;
      setResumeParseError(msg);
      notify('error', msg);
    } finally {
      clearTimeout(timeoutId);
      setResumeParsing(false);
    }
  }

  async function handleResumeFilesSelected(fileList: FileList | File[] | null | undefined) {
    if (!fileList) return;
    const files = Array.from(fileList);
    if (files.length === 0) return;

    const parseableResumes = files.filter(isParseableResumeFile);
    if (!editingRecord && parseableResumes.length >= 2) {
      setMultiCvPromptFiles(parseableResumes);
    } else {
      setMultiCvPromptFiles([]);
    }

    const resumeFile = pickBestResumeFile(files);
    appendCandidateLocalFiles(files, resumeFile);

    if (resumeInputRef.current) {
      resumeInputRef.current.value = '';
    }

    if (!resumeFile) {
      const msg =
        'Added files to local save queue, but none were PDF, DOCX, TXT, or image resumes to parse.';
      setResumeParseError(msg);
      notify('info', msg);
      return;
    }

    await parseSingleResumeFile(resumeFile);
  }

  function handleAddSupportingDocs(fileList: FileList | File[] | null | undefined) {
    if (!fileList || fileList.length === 0) return;
    appendCandidateLocalFiles(fileList, null);
    if (extraDocsInputRef.current) {
      extraDocsInputRef.current.value = '';
    }
    notify(
      'info',
      `Added ${fileList.length} candidate document${fileList.length === 1 ? '' : 's'} to the local-drive save queue.`
    );
  }

  function triggerBrowserDownloadFallback(file: File, prefixCandidate: boolean) {
    const cleanName = sanitizeLocalFileName(file.name);
    const cleanCand = sanitizeFolderSegment(formState.candidateName || '');
    const downloadName =
      prefixCandidate && cleanCand && !cleanName.toLowerCase().includes(cleanCand.toLowerCase())
        ? `${cleanCand} - ${cleanName}`
        : cleanName;

    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = downloadName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  async function saveSingleDocToLocal(docItem: CandidateLocalDoc) {
    const savePicker = (
      window as unknown as {
        showSaveFilePicker?: (opts?: { suggestedName?: string }) => Promise<{
          createWritable: () => Promise<{
            write: (data: Blob) => Promise<void>;
            close: () => Promise<void>;
          }>;
        }>;
      }
    ).showSaveFilePicker;

    const cleanName = sanitizeLocalFileName(docItem.file.name);
    if (typeof savePicker === 'function') {
      try {
        const fileHandle = await savePicker({ suggestedName: cleanName });
        const writable = await fileHandle.createWritable();
        await writable.write(docItem.file);
        await writable.close();
        setCandidateLocalDocs((prev) =>
          prev.map((d) =>
            d.id === docItem.id ? { ...d, savedLocation: 'Saved to local drive' } : d
          )
        );
        notify('success', `Saved "${cleanName}" directly to your local drive.`);
        return;
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        if (name === 'AbortError') return;
        // Fall through to browser download when blocked in embedded frame
      }
    }

    triggerBrowserDownloadFallback(docItem.file, true);
    setCandidateLocalDocs((prev) =>
      prev.map((d) =>
        d.id === docItem.id ? { ...d, savedLocation: 'Downloaded to local Downloads' } : d
      )
    );
    notify('success', `Saved "${cleanName}" via browser local download (zero server storage).`);
  }

  async function saveAllDocsToLocalFolder(
    forcePickNewFolder = false,
    overrideDocs?: CandidateLocalDoc[],
    overrideDepartment?: string,
    overrideCandidateName?: string
  ) {
    const docsToSave = overrideDocs ?? candidateLocalDocs;
    if (docsToSave.length === 0) return;
    setLocalSaveNotice(null);

    const dirPicker = (
      window as unknown as {
        showDirectoryPicker?: (opts?: {
          mode?: 'read' | 'readwrite';
        }) => Promise<LocalDirectoryHandle>;
      }
    ).showDirectoryPicker;

    if (typeof dirPicker !== 'function' || isEmbeddedInIframe()) {
      for (const docItem of docsToSave) {
        triggerBrowserDownloadFallback(docItem.file, true);
      }
      if (!overrideDocs) {
        setCandidateLocalDocs((prev) =>
          prev.map((d) => ({ ...d, savedLocation: 'Downloaded to local PC' }))
        );
      }
      const targetUnc = buildCVPipelineFolderPath(
        getPrimaryDepartment(overrideDepartment ?? formState.departments),
        overrideCandidateName ?? formState.candidateName
      );
      setLocalSaveNotice(
        isEmbeddedInIframe()
          ? `Direct folder writing is blocked inside the preview frame, so files were downloaded locally instead. Open the app in a full Chrome/Edge tab to save straight into ${targetUnc}.`
          : 'Direct folder picking requires Chrome or Edge — files were saved using your browser Downloads instead (nothing saved on server).'
      );
      notify(
        'info',
        isEmbeddedInIframe()
          ? 'Files downloaded locally (open in a full Chrome/Edge tab for direct folder saving).'
          : 'Files downloaded locally.'
      );
      return;
    }

    setSavingToLocalDrive(true);
    try {
      let baseHandle = forcePickNewFolder ? null : localBaseDirHandle || (await loadCVPipelineBaseDirHandle());
      if (!baseHandle) {
        baseHandle = await dirPicker({ mode: 'readwrite' });
        setLocalBaseDirHandle(baseHandle);
        void saveCVPipelineBaseDirHandle(baseHandle);
      } else if (!localBaseDirHandle) {
        setLocalBaseDirHandle(baseHandle);
      }

      if (typeof baseHandle.queryPermission === 'function') {
        let perm = await baseHandle.queryPermission({ mode: 'readwrite' });
        if (perm !== 'granted' && typeof baseHandle.requestPermission === 'function') {
          perm = await baseHandle.requestPermission({ mode: 'readwrite' });
        }
        if (perm !== 'granted') {
          throw new Error('Folder write permission was not granted.');
        }
      }

      const targetDept =
        getPrimaryDepartment(overrideDepartment ?? formState.departments ?? '') || '';
      const targetCand = overrideCandidateName ?? formState.candidateName ?? '';
      const { folderLabel, documentsLabel, resumeCount, docCount } =
        await writeCVPipelineDocsToLocalDir({
          baseHandle,
          department: targetDept,
          candidateName: targetCand,
          organizeSubfolders: organizeLocalSubfolders,
          docs: docsToSave,
        });

      const updatedWithLocation = docsToSave.map((d) => ({
        ...d,
        savedLocation:
          d.role === 'document'
            ? `Saved in ${documentsLabel}`
            : `Saved in ${folderLabel}`,
      }));

      if (!overrideDocs) {
        setCandidateLocalDocs(updatedWithLocation);
      } else if (folderTarget) {
        await replaceCandidateLocalFiles(folderTarget.id, updatedWithLocation);
        setFolderDocs(await getCandidateLocalFiles(folderTarget.id));
      }
      setLocalSaveNotice(
        `Saved ${resumeCount} Resume${resumeCount === 1 ? '' : 's'} to "${folderLabel}" and ${docCount} Document${docCount === 1 ? '' : 's'} inside "${documentsLabel}".`
      );
      notify(
        'success',
        `Saved ${docsToSave.length} candidate file${docsToSave.length === 1 ? '' : 's'} to ${folderLabel} (Documents folder + Resume).`
      );
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'AbortError') return;
      // Fallback gracefully when embedded preview iframe blocks showDirectoryPicker
      for (const docItem of docsToSave) {
        triggerBrowserDownloadFallback(docItem.file, true);
      }
      if (!overrideDocs) {
        setCandidateLocalDocs((prev) =>
          prev.map((d) => ({ ...d, savedLocation: 'Downloaded to local PC' }))
        );
      }
      const targetUnc = buildCVPipelineFolderPath(
        getPrimaryDepartment(overrideDepartment ?? formState.departments),
        overrideCandidateName ?? formState.candidateName
      );
      setLocalSaveNotice(
        isCrossOriginPickerError(err)
          ? `Direct folder writing is blocked inside the preview frame, so files were downloaded locally instead. Open in a full Chrome/Edge tab to save straight into ${targetUnc}.`
          : `Could not write directly to the folder, so files were downloaded locally instead. Move them into ${targetUnc} (Documents subfolder + Resume file).`
      );
      notify('info', 'Files saved to local Downloads (open in full browser tab for 1-click folder writing).');
    } finally {
      setSavingToLocalDrive(false);
    }
  }

  async function handleSave(skipDocsPrompt = false) {
    if (!profile) return;
    if (!formState.candidateName.trim()) {
      notify('error', 'Candidate Name is required.');
      return;
    }

    if (!editingRecord && !skipDocsPrompt && candidateLocalDocs.length === 0) {
      setPromptDocsBeforeSave(true);
      notify('info', 'Please add the candidate Resume and Documents before saving, or confirm Save Without Files.');
      return;
    }

    setPromptDocsBeforeSave(false);
    setSaving(true);
    try {
      const normalizedForm: CVTrackerBaseFields = {
        ...formState,
        saltNumber: resolvedFormSalt,
      };
      for (const col of CV_TRACKER_COLUMNS) {
        const k = col.key;
        if (
          k === 'srNo' ||
          DATE_FIELDS.has(k) ||
          SALARY_FIELDS.includes(k) ||
          NON_CAPITALIZED_CV_FIELDS.has(k)
        ) {
          continue;
        }
        const raw = normalizedForm[k];
        if (typeof raw === 'string' && raw.trim()) {
          (normalizedForm as unknown as Record<string, unknown>)[k] =
            capitalizeUserTextOnCommit(raw);
        }
      }

      let docsToPersist = candidateLocalDocs;
      let savedDocsToDisk = false;
      let diskWriteError = '';
      if (candidateLocalDocs.length > 0) {
        const activeDir = localBaseDirHandle || (await loadCVPipelineBaseDirHandle());
        if (activeDir) {
          if (!localBaseDirHandle) setLocalBaseDirHandle(activeDir);
          try {
            const granted = await ensureDirPermission(activeDir, 'readwrite', true);
            if (granted) {
              const { folderLabel, documentsLabel } = await writeCVPipelineDocsToLocalDir({
                baseHandle: activeDir,
                department: getPrimaryDepartment(normalizedForm.departments),
                candidateName: normalizedForm.candidateName,
                organizeSubfolders: organizeLocalSubfolders,
                docs: candidateLocalDocs,
              });
              docsToPersist = candidateLocalDocs.map((d) => ({
                ...d,
                savedLocation:
                  d.role === 'document'
                    ? `Saved in ${documentsLabel}`
                    : `Saved in ${folderLabel}`,
              }));
              savedDocsToDisk = true;
            } else {
              diskWriteError = 'Write permission was not granted for the connected folder.';
            }
          } catch (writeErr) {
            diskWriteError =
              writeErr instanceof Error ? writeErr.message : 'Could not write files to folder.';
          }
        }
      }
      if (candidateLocalDocs.length > 0 && !savedDocsToDisk) {
        notify(
          diskWriteError ? 'error' : 'info',
          diskWriteError
            ? `Candidate saved, but CV was NOT written to folder: ${diskWriteError}`
            : 'CV cached in browser only — open in a full Chrome/Edge tab and click "Select \\"CV Pipeline\\" Folder & Save" once to save into Recruitment Team - Documents\\CV Pipeline.'
        );
      }

      let targetRecordId = editingRecord?.id ?? '';
      if (editingRecord) {
        await updateCVTrackerRecord(
          profile,
          editingRecord,
          { ...normalizedForm, srNo: editingRecord.srNo },
          showAllSections ? 'All Sections' : activeSection
        );
        notify('success', `Updated CV Tracker record for ${normalizedForm.candidateName}.`);
      } else {
        const nextSrNo =
          cvTracker.reduce((max, r) => (r.srNo > max ? r.srNo : max), 0) + 1;
        targetRecordId = await createCVTrackerRecord(profile, { ...normalizedForm, srNo: nextSrNo });
        notify(
          'success',
          `Added ${normalizedForm.candidateName} to CV Tracker (SR #${nextSrNo}).`
        );
      }

      if (targetRecordId && (localDocsReady || docsToPersist.length > 0)) {
        await replaceCandidateLocalFiles(targetRecordId, docsToPersist);
        await refreshDocSummaryMap();
      }

      setModalOpen(false);
      setEditingRecord(null);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleMobilize(
    record: CVTrackerRecord,
    options?: { stayInTracker?: boolean }
  ) {
    if (!profile || isDepartmentOnlyUser) return;
    if (record.mobilizedCandidateId) {
      onNavigateToUnderprocess?.(record.mobilizedCandidateId);
      return;
    }
    setMobilizing(true);
    setProcessingApprovalId(record.id);
    try {
      const nextCandSrNo =
        candidates.reduce((max, c) => (c.srNo > max ? c.srNo : max), 0) + 1;
      const newCandId = await mobilizeCVTrackerToUnderprocess(profile, record, nextCandSrNo);

      const targetDept = getPrimaryDepartment(record.departments) || 'General';
      const targetCandFolderUnc = buildCandidateFolderPath(targetDept, record.candidateName);

      // Copy browser-cached Resume & Documents to the new Underprocess candidate record
      await copyCandidateLocalFiles(record.id, newCandId, targetCandFolderUnc).catch(() => 0);

      // If File System directory handles are connected with readwrite access, transfer folder + create 9 subfolders
      let folderTransferSummary = '';
      try {
        const cvHandle =
          (localBaseDirHandle
            ? await resolveStageDirFromHandle(localBaseDirHandle, 'cv_pipeline', false)
            : null) || (await resolveConnectedStageBaseHandle('cv_pipeline', false));
        const underprocessHandle = await resolveConnectedStageBaseHandle('underprocess', true);

        if (
          underprocessHandle &&
          (await ensureDirPermission(underprocessHandle, 'readwrite', false))
        ) {
          if (cvHandle) {
            await ensureDirPermission(cvHandle, 'readwrite', false);
          }
          const fallbackDocs = await getCandidateLocalFiles(record.id);
          const transferRes = await transferCandidateStageFolder({
            sourceBaseHandle: cvHandle,
            destBaseHandle: underprocessHandle,
            department: targetDept,
            candidateName: record.candidateName,
            requiredSubfolders: UNDERPROCESS_CANDIDATE_SUBFOLDERS,
            fallbackDocs,
            removeSourceAfterCopy: true,
          });
          folderTransferSummary =
            transferRes.status === 'transferred'
              ? ` Folder transferred (${transferRes.movedFilesCount} file(s)) + 9 Underprocess subfolders created.`
              : ` Created Underprocess folder + 9 subfolders (${transferRes.movedFilesCount} cached file(s)).`;
        }
      } catch {
        // Non-blocking: Firestore mobilization succeeded; user can also run 1-Click Transfer in Underprocess
      }

      notify(
        'success',
        `${record.candidateName} approved and mobilized to Underprocess (SR #${nextCandSrNo}).${folderTransferSummary}`
      );
      setModalOpen(false);
      setEditingRecord(null);
      setConfirmMobilize(false);
      if (!options?.stayInTracker) {
        onNavigateToUnderprocess?.(newCandId);
      }
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setMobilizing(false);
      setProcessingApprovalId(null);
    }
  }

  async function handleDeleteRecord(record: CVTrackerRecord) {
    if (!profile || profile.role !== 'Super Admin') {
      notify('error', 'Only Super Admin can delete candidate profiles from this modal.');
      return;
    }
    try {
      await deleteCVTrackerRecord(profile, record);
      await deleteCandidateLocalFiles(record.id);
      await refreshDocSummaryMap();
      notify('success', `Deleted candidate profile for ${record.candidateName}.`);
      if (viewingRecordId === record.id) {
        setViewingRecordId(null);
      }
      if (editingRecord?.id === record.id) {
        setModalOpen(false);
        setEditingRecord(null);
        setConfirmDelete(false);
      }
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    }
  }

  async function handleDelete() {
    if (!profile || !editingRecord) return;
    setDeleting(true);
    try {
      await deleteCVTrackerRecord(profile, editingRecord);
      await deleteCandidateLocalFiles(editingRecord.id);
      await refreshDocSummaryMap();
      notify('success', `Deleted CV Tracker record for ${editingRecord.candidateName}.`);
      setModalOpen(false);
      setEditingRecord(null);
      setConfirmDelete(false);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setDeleting(false);
    }
  }

  async function handleExport() {
    if (!profile) return;
    const exportedIds = new Set(filteredRows.map((r) => r.id));
    const matchingLineups = cvLineupHistory.filter((h) => exportedIds.has(h.cvTrackerId));
    exportCVTrackerToExcel(filteredRows, 'cv-tracker-export', matchingLineups);
    try {
      await recordActivityLog(profile, {
        action: 'CV Tracker Exported',
        module: 'CV Tracker',
        recordId: 'export',
        recordRef: `${filteredRows.length} rows`,
        previousValue: '',
        updatedValue: `Exported ${CV_TRACKER_COLUMNS.length}-column CV Tracker Excel sheet${
          matchingLineups.length > 0 ? ` + ${matchingLineups.length} lineup history rows` : ''
        }`,
      });
    } catch {
      // Non-blocking audit log on client download
    }
    notify('success', `Exported ${filteredRows.length} CV Tracker records (.xlsx).`);
  }

  // Computed package total for Final Offer section
  const totalMonthlyPackage = useMemo(
    () => SALARY_FIELDS.reduce((sum, key) => sum + parseNumericAmount(String(formState[key] || '')), 0),
    [formState]
  );

  // Departments sourced strictly from the Departments directory to prevent typo/duplicate entries;
  // other fields sync with Master Data, Critical Positions, standard catalog, and live CV Tracker entries.
  const datalistMap = useMemo(() => {
    const deptList = mergeUniqueOptions(directoryDepartmentNames);
    const positionList = mergeUniqueOptions(
      getDropdownOptions('positions'),
      criticalPositions.map((p) => p.position),
      cvTracker.map((r) => r.positionApplied),
      cvLineupHistory.map((h) => h.positionApplied),
      STANDARD_MASTER_DATA_CATALOG.positions
    );
    const projectList = mergeUniqueOptions(
      getDropdownOptions('projects'),
      criticalPositions.map((p) => p.project),
      cvLineupHistory.map((h) => h.clientName),
      STANDARD_MASTER_DATA_CATALOG.projects
    );

    return {
      departments: deptList,
      positionApplied: positionList,
      positionLevel: mergeUniqueOptions(
        ['Not Applicable'],
        criticalPositions.map((p) => p.position)
      ),
      priority: mergeUniqueOptions(
        ['Top', 'Urgent', 'High', 'Medium', 'Low'],
        cvTracker.map((r) => r.priority)
      ),
      nationality: mergeUniqueOptions(
        getDropdownOptions('nationalities'),
        cvTracker.map((r) => r.nationality),
        STANDARD_MASTER_DATA_CATALOG.nationalities
      ),
      driverLicense: mergeUniqueOptions(
        getDropdownOptions('driving_license'),
        ['Valid KSA', 'Valid GCC', 'Valid UAE', 'Home Country', 'International', 'None'],
        cvTracker.map((r) => r.driverLicense),
        STANDARD_MASTER_DATA_CATALOG.driving_license
      ),
      recruiter: mergeUniqueOptions(
        cvTracker.map((r) => r.recruiter),
        profile?.displayName ? [profile.displayName] : []
      ),
      sourceAgent: mergeUniqueOptions(
        getDropdownOptions('sources'),
        cvTracker.map((r) => r.sourceAgent),
        STANDARD_MASTER_DATA_CATALOG.sources
      ),
      recruitmentCvReviewResult: mergeUniqueOptions(
        [
          'CV is Suitable',
          'Shortlisted',
          'Suitable',
          'Pending Review',
          'On Hold',
          'Rejected',
          'CV Not Suitable',
        ],
        cvTracker.map((r) => r.recruitmentCvReviewResult)
      ),
      coordinator: mergeUniqueOptions(
        cvTracker.map((r) => r.coordinator),
        profile?.displayName ? [profile.displayName] : []
      ),
      offerAcceptance: mergeUniqueOptions(
        ['Accepted', 'Pending', 'Declined', 'Negotiating', 'Yes', 'No'],
        cvTracker.map((r) => r.offerAcceptance)
      ),
      statusOfHiringProcess: [...HIRING_PROCESS_STATUS_OPTIONS],
      recruitmentInterviewResult: mergeUniqueOptions(
        ['Recommended', 'Shortlisted', 'Suitable', 'Pending', 'On Hold', 'Not Suitable', 'Rejected'],
        cvTracker.map((r) => r.recruitmentInterviewResult)
      ),
      recruitmentInterviewSendCvTo: mergeUniqueOptions(
        deptList,
        projectList,
        cvTracker.map((r) => r.recruitmentInterviewSendCvTo)
      ),
      departmentEvaluationResult: mergeUniqueOptions(
        [
          'Department Evaluation - Accepted',
          'Department Evaluation - Pending',
          'Department Evaluation - Rejected',
          'Shortlisted',
          'Selected',
          'On Hold',
          'Rejected',
        ],
        cvTracker.map((r) => r.departmentEvaluationResult)
      ),
      interviewStatusDept: mergeUniqueOptions(
        [
          'Pending for Interview',
          'Accepted for Mobilization',
          'Accepted for Client Interview',
          'Rejected',
          'Scheduled',
          'Completed - Passed',
          'Completed - Failed',
          'No Show',
          'Rescheduled',
          'On Hold',
        ],
        cvTracker.map((r) => r.interviewStatusDept)
      ),
      interviewStatusClient: mergeUniqueOptions(
        [
          'Pending for Interview',
          'Scheduled',
          'Recommended to Hire',
          'Selected',
          'Pending Feedback',
          'On Hold',
          'Rejected',
          'No Show',
          'Rescheduled',
        ],
        cvTracker.map((r) => r.interviewStatusClient)
      ),
      offerStatus: mergeUniqueOptions(
        ['Issued', 'Accepted', 'Declined', 'Revised', 'Pending Approval', 'Negotiating'],
        cvTracker.map((r) => r.offerStatus)
      ),
      proceedToMobilization: mergeUniqueOptions(
        ['Yes', 'No', 'Pending', 'On Hold'],
        cvTracker.map((r) => r.proceedToMobilization)
      ),
      processingAgent: mergeUniqueOptions(
        getDropdownOptions('processing_agents'),
        cvTracker.map((r) => r.processingAgent),
        STANDARD_MASTER_DATA_CATALOG.processing_agents
      ),
      candidateFinalStatus: mergeUniqueOptions(
        getDropdownOptions('final_status'),
        [
          'In Process',
          'Offer Accepted',
          'Mobilizing',
          'Underprocess',
          'Ready to Travel',
          'Joined',
          'On Hold',
          'Backed Out',
          'Rejected',
          'Closed',
        ],
        cvTracker.map((r) => r.candidateFinalStatus),
        STANDARD_MASTER_DATA_CATALOG.final_status
      ),
      ...(mergeUniqueOptions(cvTracker.map((r) => r.education)).length >= 2
        ? { education: mergeUniqueOptions(cvTracker.map((r) => r.education)) }
        : {}),
      ...(mergeUniqueOptions(cvTracker.map((r) => r.eta)).length >= 2
        ? { eta: mergeUniqueOptions(cvTracker.map((r) => r.eta)) }
        : {}),
    } as Partial<Record<keyof CVTrackerBaseFields, string[]>>;
  }, [criticalPositions, cvLineupHistory, cvTracker, directoryDepartmentNames, getDropdownOptions, profile?.displayName]);

  function renderDroplistControl(params: {
    id: string;
    fieldKey: string;
    value: string;
    options: string[];
    placeholder: string;
    customPlaceholder?: string;
    disabled?: boolean;
    allowCustom?: boolean;
    onChange: (nextVal: string) => void;
  }) {
    const {
      id,
      fieldKey,
      value,
      options,
      placeholder,
      customPlaceholder,
      disabled = false,
      allowCustom = true,
      onChange,
    } = params;

    const isCustomMode = allowCustom && customInputFields.has(fieldKey);
    const trimmedVal = value.trim();
    const hasExactOption = trimmedVal !== '' && options.includes(value);

    if (isCustomMode) {
      return (
        <div className="flex items-center gap-1.5">
          <input
            id={id}
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onBlur={(e) => {
              const formatted = capitalizeUserTextOnCommit(e.target.value);
              if (formatted !== e.target.value) onChange(formatted);
            }}
            disabled={disabled}
            placeholder={customPlaceholder || placeholder}
            autoFocus
            className="flex-1 min-w-0 px-3 py-2 text-xs bg-white border border-[#FF6900] rounded-lg capitalize focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900] disabled:bg-[#F6F6F6]"
          />
          <button
            type="button"
            onClick={() => disableCustomInput(fieldKey)}
            disabled={disabled}
            title="Switch back to dropdown list"
            className="px-2.5 py-2 text-[11px] font-semibold text-[#2C2C31] bg-[#F6F6F6] hover:bg-[#EAEAEA] border border-[#E3E3E3] rounded-lg whitespace-nowrap shrink-0 cursor-pointer disabled:opacity-50"
          >
            List
          </button>
        </div>
      );
    }

    return (
      <select
        id={id}
        value={value}
        onChange={(e) => {
          if (allowCustom && e.target.value === CUSTOM_OPTION_SENTINEL) {
            enableCustomInput(fieldKey);
          } else {
            onChange(e.target.value);
          }
        }}
        disabled={disabled}
        className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900] disabled:bg-[#F6F6F6]"
      >
        <option value="">{placeholder}</option>
        {trimmedVal !== '' && !hasExactOption && <option value={value}>{value}</option>}
        {options.map((opt) => (
          <option key={opt} value={opt}>
            {opt}
          </option>
        ))}
        {allowCustom && <option value={CUSTOM_OPTION_SENTINEL}>+ Enter new option...</option>}
      </select>
    );
  }

  function renderFieldInput(col: (typeof CV_TRACKER_COLUMNS)[number]) {
    const val = formState[col.key];
    const dropdownOptions = datalistMap[col.key];
    const isRequired = col.key === 'candidateName';
    const isDisabled = !permissions.canEditCandidate && Boolean(editingRecord);

    if (TEXTAREA_FIELDS.has(col.key)) {
      return (
        <div key={col.key} className="sm:col-span-2">
          <label
            htmlFor={`cvt-field-${col.key}`}
            className="block text-[11px] font-semibold text-[#334155] mb-1"
          >
            {col.header}
          </label>
          <textarea
            id={`cvt-field-${col.key}`}
            rows={3}
            value={String(val ?? '')}
            onChange={(e) => handleFieldChange(col.key, e.target.value)}
            onBlur={(e) => {
              const formatted = capitalizeUserTextOnCommit(e.target.value);
              if (formatted !== e.target.value) handleFieldChange(col.key, formatted);
            }}
            disabled={isDisabled}
            className="w-full px-3 py-2 text-xs bg-white border border-[#D4D4D8] rounded-lg capitalize focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900] disabled:bg-[#F6F6F6]"
          />
        </div>
      );
    }

    const strVal = String(val ?? '');

    if (col.key === 'departments') {
      const selectedDepts = parseDepartmentList(strVal);
      const availableDepts = mergeUniqueOptions(
        dropdownOptions ?? [],
        selectedDepts
      );

      const toggleDept = (deptName: string) => {
        const exists = selectedDepts.some(
          (d) => d.toLowerCase() === deptName.toLowerCase()
        );
        const next = exists
          ? selectedDepts.filter((d) => d.toLowerCase() !== deptName.toLowerCase())
          : [...selectedDepts, deptName];
        handleFieldChange('departments', formatDepartmentList(next));
      };

      return (
        <div key={col.key} className="relative" ref={deptPickerRef}>
          <div className="flex items-center justify-between gap-2 mb-1">
            <label
              htmlFor="cvt-field-departments"
              className="block text-[11px] font-semibold text-[#334155]"
            >
              {col.header}
            </label>
            <span className="text-[10px] font-medium text-[#646469]">
              {selectedDepts.length > 0
                ? `${selectedDepts.length} selected`
                : 'Multi-select'}
            </span>
          </div>

          <div
            id="cvt-field-departments"
            role="button"
            tabIndex={isDisabled ? -1 : 0}
            aria-expanded={deptPickerOpen}
            onClick={() => {
              if (!isDisabled) setDeptPickerOpen((o) => !o);
            }}
            onKeyDown={(e) => {
              if (isDisabled) return;
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setDeptPickerOpen((o) => !o);
              }
            }}
            className={`w-full min-h-[36px] px-2.5 py-1.5 text-xs bg-white border rounded-lg flex items-center justify-between gap-2 ${
              isDisabled
                ? 'bg-[#F6F6F6] border-[#E3E3E3] cursor-not-allowed'
                : deptPickerOpen
                  ? 'border-[#FF6900] ring-2 ring-[#FF6900]/20 cursor-pointer'
                  : 'border-[#E3E3E3] hover:border-[#D4D4D8] cursor-pointer'
            }`}
          >
            <div className="flex flex-wrap items-center gap-1 min-w-0 flex-1">
              {selectedDepts.length === 0 ? (
                <span className="text-[#94A3B8] text-xs">
                  Assign 1 or more Departments...
                </span>
              ) : (
                selectedDepts.map((dept) => (
                  <span
                    key={dept}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-semibold bg-[#FFF4ED] text-[#C84D00] border border-[#FFD2B3] rounded"
                  >
                    <span>{dept}</span>
                    {!isDisabled && (
                      <button
                        type="button"
                        aria-label={`Remove ${dept}`}
                        onClick={(e) => {
                          e.stopPropagation();
                          toggleDept(dept);
                        }}
                        className="text-[#C84D00] hover:text-[#9A3412] cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    )}
                  </span>
                ))
              )}
            </div>
            <ChevronDown
              className={`w-3.5 h-3.5 text-[#646469] shrink-0 transition-transform ${
                deptPickerOpen ? 'rotate-180' : ''
              }`}
            />
          </div>

          {deptPickerOpen && !isDisabled && (
            <div
              onClick={(e) => e.stopPropagation()}
              className="absolute left-0 right-0 mt-1.5 bg-white border border-[#E3E3E3] rounded-xl shadow-xl z-40 p-2.5 space-y-2"
            >
              <div className="max-h-48 overflow-y-auto space-y-0.5 pr-1">
                {availableDepts.map((dept) => {
                  const isChecked = selectedDepts.some(
                    (d) => d.toLowerCase() === dept.toLowerCase()
                  );
                  return (
                    <label
                      key={dept}
                      className={`flex items-center gap-2 px-2 py-1.5 rounded-md text-xs cursor-pointer transition-colors ${
                        isChecked
                          ? 'bg-[#FFF4ED] text-[#111111] font-semibold'
                          : 'text-[#323233] hover:bg-[#F6F6F6]'
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleDept(dept)}
                        className="rounded border-[#D4D4D8] accent-[#FF6900]"
                      />
                      <span className="truncate">{dept}</span>
                    </label>
                  );
                })}
              </div>

              <div className="pt-2 border-t border-[#F0F0F0] text-[10px] text-[#646469]">
                Options synced from Departments directory.
              </div>

              <div className="flex items-center justify-between pt-1 text-[11px]">
                {selectedDepts.length > 0 ? (
                  <button
                    type="button"
                    onClick={() => handleFieldChange('departments', '')}
                    className="text-[#646469] hover:text-[#B91C1C] font-medium cursor-pointer"
                  >
                    Clear all
                  </button>
                ) : (
                  <span className="text-[#646469]">Select 1 or more</span>
                )}
                <button
                  type="button"
                  onClick={() => setDeptPickerOpen(false)}
                  className="px-2.5 py-1 font-semibold text-white bg-[#2C2C31] hover:bg-[#1E1E22] rounded-md cursor-pointer"
                >
                  Done
                </button>
              </div>
            </div>
          )}
        </div>
      );
    }

    if (col.key === 'positionLevel' || (dropdownOptions && dropdownOptions.length > 0)) {
      const isPositionLevel = col.key === 'positionLevel';
      const isStrictList = isPositionLevel || col.key === 'statusOfHiringProcess';
      const isCvReviewFieldPending =
        col.key === 'recruitmentCvReviewResult' &&
        !editingRecord?.mobilizedCandidateId &&
        isRecruitmentCvReviewPending({ recruitmentCvReviewResult: strVal });
      const isCoordinatorMissing =
        col.key === 'coordinator' &&
        !editingRecord?.mobilizedCandidateId &&
        !strVal.trim();
      return (
        <div
          key={col.key}
          className={
            isCvReviewFieldPending
              ? 'sm:col-span-2 p-3 bg-[#FFFBEB] border border-[#F59E0B] rounded-xl'
              : isCoordinatorMissing
                ? 'p-2.5 bg-[#FFFBEB] border border-[#F59E0B] rounded-xl'
                : undefined
          }
        >
          <label
            htmlFor={`cvt-field-${col.key}`}
            className={`block text-[11px] font-semibold mb-1 ${
              isCvReviewFieldPending || isCoordinatorMissing ? 'text-[#92400E]' : 'text-[#334155]'
            }`}
          >
            {col.header}
            {isRequired && <span className="text-[#DC2626] ml-0.5">*</span>}
            {col.key === 'statusOfHiringProcess' &&
              isSaudiNationality(formState.nationality) &&
              formState.statusOfHiringProcess === 'Saudi' && (
                <span className="ml-1.5 text-[10px] font-medium text-[#15803D]">
                  (Auto: Saudi)
                </span>
              )}
            {isCvReviewFieldPending && (
              <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 text-[10px] font-bold bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B] rounded">
                Required to release to Dept CV Tracker
              </span>
            )}
            {isCoordinatorMissing && (
              <span className="ml-1.5 inline-flex items-center px-1.5 py-0.5 text-[10px] font-bold bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B] rounded">
                Not Set
              </span>
            )}
          </label>
          {renderDroplistControl({
            id: `cvt-field-${col.key}`,
            fieldKey: col.key,
            value: strVal,
            options: dropdownOptions ?? [],
            placeholder: isPositionLevel
              ? 'Select from Critical Positions...'
              : `Select ${col.header}...`,
            customPlaceholder: `Enter new ${col.header}...`,
            disabled: isDisabled,
            allowCustom: !isStrictList,
            onChange: (nextVal) => handleFieldChange(col.key, nextVal),
          })}
          {isCvReviewFieldPending && (
            <p className="text-[11px] text-[#B45309] mt-1.5">
              Candidates stay hidden from their assigned Department CV Tracker until Recruitment sets a completed CV review result (e.g. CV is Suitable or Shortlisted).
            </p>
          )}
        </div>
      );
    }

    if (col.key === 'srNo') {
      const nextAutoSr =
        cvTracker.reduce((max, r) => (r.srNo > max ? r.srNo : max), 0) + 1;
      const displaySr = editingRecord ? editingRecord.srNo || formState.srNo : nextAutoSr;
      return (
        <div key={col.key}>
          <label
            htmlFor="cvt-field-srNo"
            className="block text-[11px] font-semibold text-[#334155] mb-1"
          >
            {col.header}
          </label>
          <div
            id="cvt-field-srNo"
            className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg flex items-center justify-between gap-2 text-[#2C2C31]"
          >
            <span className="font-mono tabular-nums font-semibold">
              {displaySr || '—'}
            </span>
            <span className="text-[10px] font-semibold uppercase tracking-wide text-[#646469]">
              {editingRecord ? 'Recorded' : 'Auto'}
            </span>
          </div>
        </div>
      );
    }

    const isIsoDateOrEmpty = strVal === '' || /^\d{4}-\d{2}-\d{2}$/.test(strVal);
    const inputType =
      DATE_FIELDS.has(col.key) && isIsoDateOrEmpty
        ? 'date'
        : col.key === 'email'
          ? 'email'
          : 'text';
    const shouldCapitalize =
      inputType === 'text' &&
      !DATE_FIELDS.has(col.key) &&
      !SALARY_FIELDS.includes(col.key) &&
      !NON_CAPITALIZED_CV_FIELDS.has(col.key);

    const isSaltField = col.key === 'saltNumber';
    const isAgeLockedByBirthday = col.key === 'age' && Boolean(calculateAgeFromBirthday(formState.birthday));
    const isSubmissionDateLocked = col.key === 'submissionDate';
    const displayInputValue = isSaltField
      ? resolvedFormSalt
      : isAgeLockedByBirthday
        ? calculateAgeFromBirthday(formState.birthday)
        : strVal;

    return (
      <div key={col.key}>
        <label
          htmlFor={`cvt-field-${col.key}`}
          className="block text-[11px] font-semibold text-[#334155] mb-1"
        >
          {col.header}
          {isRequired && <span className="text-[#DC2626] ml-0.5">*</span>}
          {isAgeLockedByBirthday && (
            <span className="ml-1.5 text-[10px] font-medium text-[#15803D]">(From Birthday)</span>
          )}
          {isSubmissionDateLocked && (
            <span className="ml-1.5 text-[10px] font-medium text-[#15803D]">
              ({editingRecord ? 'Locked' : 'Today'})
            </span>
          )}
        </label>
        <input
          id={`cvt-field-${col.key}`}
          type={inputType}
          value={displayInputValue}
          onChange={(e) => {
            if (isSaltField || isAgeLockedByBirthday || isSubmissionDateLocked) return;
            handleFieldChange(col.key, e.target.value);
          }}
          onBlur={(e) => {
            if (!shouldCapitalize) return;
            const formatted = capitalizeUserTextOnCommit(e.target.value);
            if (formatted !== e.target.value) handleFieldChange(col.key, formatted);
          }}
          disabled={isDisabled || isSaltField || isAgeLockedByBirthday || isSubmissionDateLocked}
          placeholder={
            isSaltField
              ? 'Assigned in Recruitment Plan'
              : col.key === 'timeStart'
                ? 'e.g. 09:00 AM'
                : col.key === 'timeEnd'
                  ? 'e.g. 10:00 AM'
                  : col.key === 'age'
                    ? 'Auto from Birthday or enter age'
                    : col.key === 'totalYearsExperience'
                      ? 'e.g. 8 years'
                      : col.key === 'education'
                        ? 'e.g. B.E. Mechanical Engineering'
                        : SALARY_FIELDS.includes(col.key)
                          ? '0.00'
                          : ''
          }
          className={`w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900] disabled:bg-[#F6F6F6] ${
            isSaltField || isAgeLockedByBirthday || isSubmissionDateLocked
              ? 'font-mono text-[#475569] cursor-not-allowed'
              : ''
          } ${
            SALARY_FIELDS.includes(col.key) ? 'font-mono tabular-nums' : ''
          } ${shouldCapitalize ? 'capitalize' : ''}`}
        />
        {isSaltField && (
          <p className="mt-1 text-[10px] text-[#646469]">
            {resolvedFormSalt
              ? 'Matched from Recruitment Plan by candidate name.'
              : 'Assigned only in Recruitment Plan (auto-fills when name matches).'}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Module Header */}
      <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-extrabold text-[#111111] tracking-tight">
            CV Tracker
          </h2>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Column Visibility Selector */}
          <div className="relative" ref={columnMenuRef}>
            <button
              type="button"
              onClick={() => setColumnMenuOpen((o) => !o)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#323233] bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
            >
              <Columns3 className="w-3.5 h-3.5 text-[#C84D00]" />
              Columns ({visibleColumns.length}/{availableColumns.length})
            </button>

            {columnMenuOpen && (
              <div className="absolute right-0 mt-1.5 w-80 sm:w-96 bg-white border border-[#E3E3E3] rounded-xl shadow-xl z-40 overflow-hidden">
                <div className="px-4 py-3 bg-[#F6F6F6] border-b border-[#E3E3E3] flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-[#111111]">
                    Visible Columns ({visibleColumns.length} / {availableColumns.length})
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() =>
                        setVisibleKeys(
                          isDepartmentOnlyUser
                            ? new Set<keyof CVTrackerBaseFields>([
                                'srNo',
                                'candidateName',
                                'positionApplied',
                                'departments',
                                'totalYearsExperience',
                                'education',
                                'nationality',
                                'priority',
                              ])
                            : new Set(
                                availableColumns.filter((c) => c.defaultVisible).map((c) => c.key)
                              )
                        )
                      }
                      className="text-[11px] font-semibold text-[#646469] hover:text-[#111111] cursor-pointer"
                    >
                      Default
                    </button>
                    <span className="text-[#CBD5E1]">|</span>
                    <button
                      type="button"
                      onClick={() =>
                        setVisibleKeys(new Set(availableColumns.map((c) => c.key)))
                      }
                      className="text-[11px] font-semibold text-[#C84D00] hover:underline cursor-pointer"
                    >
                      Show All {availableColumns.length}
                    </button>
                  </div>
                </div>

                <div className="max-h-96 overflow-y-auto p-3 space-y-3">
                  {CV_TRACKER_EDIT_SECTIONS.map((section) => {
                    const secCols = availableColumns.filter((c) => c.section === section);
                    if (secCols.length === 0) return null;
                    const allChecked = secCols.every((c) => visibleKeys.has(c.key));
                    return (
                      <div key={section} className="border-b border-[#F0F0F0] pb-2.5 last:border-b-0">
                        <div className="flex items-center justify-between mb-1.5">
                          <span className="text-[11px] font-bold uppercase tracking-wider text-[#646469]">
                            {section}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleSectionColumns(section)}
                            className="text-[10px] font-semibold text-[#C84D00] hover:underline cursor-pointer"
                          >
                            {allChecked ? 'Hide group' : 'Show group'}
                          </button>
                        </div>
                        <div className="grid grid-cols-1 gap-1">
                          {secCols.map((col) => {
                            const checked = visibleKeys.has(col.key);
                            return (
                              <label
                                key={col.key}
                                className="flex items-center gap-2 px-2 py-1 rounded hover:bg-[#F6F6F6] cursor-pointer text-xs text-[#323233]"
                              >
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleColumn(col.key)}
                                  className="rounded border-[#E3E3E3] accent-[#FF6900]"
                                />
                                <span className="truncate">{col.header}</span>
                              </label>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {!isDepartmentOnlyUser && permissions.canExportExcel && (
            <button
              type="button"
              onClick={() => void handleExport()}
              disabled={filteredRows.length === 0}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#323233] bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer disabled:opacity-50"
            >
              <Download className="w-3.5 h-3.5" />
              Export Excel
            </button>
          )}

          {!isDepartmentOnlyUser && (
            <div className="inline-flex items-center rounded-lg border border-[#E3E3E3] bg-white overflow-hidden">
              <a
                href={onlineApplyUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#111111] hover:bg-[#FFFBF7] cursor-pointer"
                title="Open Candidate Online Application Form in a new tab (?portal=apply)"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#FF6900]" />
                Online Apply Form
              </a>
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard?.writeText(onlineApplyUrl);
                  setCopiedApplyLink(true);
                  setTimeout(() => setCopiedApplyLink(false), 2200);
                  notify('success', 'Candidate Online Application link copied to clipboard.');
                }}
                className="inline-flex items-center gap-1 px-2.5 py-2 text-xs font-semibold text-[#475569] hover:text-[#111111] hover:bg-[#F6F6F6] border-l border-[#E3E3E3] cursor-pointer"
                title="Copy shareable candidate application URL (?portal=apply)"
              >
                {copiedApplyLink ? (
                  <Check className="w-3.5 h-3.5 text-[#15803D]" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span className="hidden sm:inline">{copiedApplyLink ? 'Copied' : 'Copy Link'}</span>
              </button>
            </div>
          )}

          {!isDepartmentOnlyUser && (
            <button
              type="button"
              onClick={() =>
                setEvaluatorState({
                  open: true,
                  initialTab: 'evaluate',
                })
              }
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#111111] bg-white border border-[#E3E3E3] hover:border-[#FF6900] hover:bg-[#FFFBF7] rounded-lg cursor-pointer"
              title="Evaluate a CV against your saved role criteria or manage saved criteria"
            >
              <Sparkles className="w-3.5 h-3.5 text-[#FF6900]" />
              CV Fit &amp; Criteria
            </button>
          )}

          {!isDepartmentOnlyUser && permissions.canCreateCandidate && (
            <>
              <button
                type="button"
                onClick={() => {
                  setMultiCvSeedFiles(undefined);
                  setMultiCvModalOpen(true);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] rounded-lg cursor-pointer"
              >
                <FileUp className="w-3.5 h-3.5" />
                Upload Multiple CVs
              </button>
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add New Candidate
              </button>
            </>
          )}
        </div>
      </div>

      {/* Department Interview Line-Up Requests Notification Queue (Recruitment / Admin) */}
      {!isDepartmentOnlyUser && pendingDeptInterviewRequests.length > 0 && (
        <div className="bg-[#FFF4ED] border border-[#FFD2B3] rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Calendar className="w-4 h-4 text-[#C84D00] shrink-0" />
              <h3 className="font-display text-sm font-bold text-[#9A3412]">
                Pending Interview Arrangements ({pendingDeptInterviewRequests.length})
              </h3>
            </div>
            <div className="flex items-center gap-3">
              <span className="text-[11px] font-medium text-[#9A3412] hidden sm:inline">
                Moved to Candidate for Interview — confirm link/venue to schedule
              </span>
              {onNavigateToCandidateInterview && (
                <button
                  type="button"
                  onClick={() => onNavigateToCandidateInterview()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-md cursor-pointer whitespace-nowrap"
                >
                  Open Candidate for Interview
                </button>
              )}
            </div>
          </div>

          <div className="divide-y divide-[#FFE6D5] bg-white border border-[#FFD2B3] rounded-lg overflow-hidden">
            {pendingDeptInterviewRequests.slice(0, 5).map((req) => {
              const mode = resolveCandidateInterviewMode(req);
              const stageType = resolveCandidateInterviewType(req);
              const timeWindow = [req.timeStart, req.timeEnd].filter(Boolean).join(' – ');
              const isBusy = arrangingInterviewId === req.id;
              return (
                <div
                  key={req.id}
                  className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() =>
                          onNavigateToCandidateInterview
                            ? onNavigateToCandidateInterview(req.id)
                            : setViewingRecordId(req.id)
                        }
                        className="font-bold text-[#111111] hover:text-[#C84D00] hover:underline cursor-pointer"
                      >
                        {req.candidateName}
                      </button>
                      {req.departments && (
                        <span className="text-[11px] font-semibold text-[#C84D00]">
                          {req.departments}
                        </span>
                      )}
                      {req.positionApplied && (
                        <>
                          <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                          <span className="text-[#646469]">{req.positionApplied}</span>
                        </>
                      )}
                      <span className="text-[11px] font-semibold text-[#334155]">
                        · {stageType}
                        {stageType === 'Client Interview' && req.interviewClientName
                          ? ` (${req.interviewClientName})`
                          : ''}
                      </span>
                      <span
                        className={`inline-flex items-center gap-1 text-[11px] font-semibold ${
                          mode === 'Online' ? 'text-[#1D4ED8]' : 'text-[#15803D]'
                        }`}
                      >
                        {mode === 'Online' ? (
                          <Video className="w-3 h-3" />
                        ) : (
                          <MapPin className="w-3 h-3" />
                        )}
                        {mode}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#334155] font-mono mt-0.5 tabular-nums">
                      Date: <strong>{req.deptInterviewDate || req.interviewScheduledDate || '—'}</strong>
                      {timeWindow ? (
                        <>
                          {' '}· Time: <strong>{timeWindow}</strong>
                        </>
                      ) : null}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {onNavigateToCandidateInterview && (
                      <button
                        type="button"
                        onClick={() => onNavigateToCandidateInterview(req.id)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#FFF4ED] hover:text-[#C84D00] border border-[#E3E3E3] rounded-md cursor-pointer"
                      >
                        Arrange
                      </button>
                    )}
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleMarkInterviewArranged(req)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-white bg-[#15803D] hover:bg-[#166534] rounded-md cursor-pointer disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3 h-3 animate-spin" />
                      ) : (
                        <CheckCircle2 className="w-3.5 h-3.5" />
                      )}
                      {isBusy ? 'Updating...' : 'Mark Arranged'}
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Pending Mobilization Approvals Queue (Recruitment / Admin) */}
      {!isDepartmentOnlyUser && pendingMobilizationApprovals.length > 0 && (
        <div className="bg-[#FFFBEB] border border-[#FCD34D] rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Clock className="w-4 h-4 text-[#B45309] shrink-0" />
              <h3 className="font-display text-sm font-bold text-[#92400E]">
                Pending Mobilization Approvals ({pendingMobilizationApprovals.length})
              </h3>
            </div>
            <span className="text-[11px] font-medium text-[#92400E]">
              Requested by Department — approve to transfer candidate into Underprocess
            </span>
          </div>

          <div className="divide-y divide-[#FDE68A] bg-white border border-[#FDE68A] rounded-lg overflow-hidden">
            {pendingMobilizationApprovals.map((req) => {
              const isBusy = processingApprovalId === req.id;
              return (
                <div
                  key={req.id}
                  className="px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <button
                        type="button"
                        onClick={() => setViewingRecordId(req.id)}
                        className="font-bold text-[#111111] hover:text-[#C84D00] hover:underline cursor-pointer"
                      >
                        {req.candidateName}
                      </button>
                      {req.departments && (
                        <span className="text-[11px] font-semibold text-[#B45309]">
                          {req.departments}
                        </span>
                      )}
                      {req.positionApplied && (
                        <>
                          <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                          <span className="text-[#646469]">{req.positionApplied}</span>
                        </>
                      )}
                      {req.processDate && (
                        <>
                          <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                          <span className="font-mono text-[11px] text-[#646469]">
                            Requested {req.processDate}
                          </span>
                        </>
                      )}
                    </div>
                    {req.offerFeedback && (
                      <p className="text-[11px] text-[#646469] truncate mt-0.5 max-w-2xl">
                        {req.offerFeedback}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy || mobilizing}
                      onClick={() => void handleDeclineMobilizeRequest(req)}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-semibold text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-md cursor-pointer disabled:opacity-50"
                    >
                      <X className="w-3 h-3" />
                      Decline
                    </button>
                    {permissions.canTransferCandidate && (
                      <button
                        type="button"
                        disabled={isBusy || mobilizing}
                        onClick={() => void handleMobilize(req, { stayInTracker: true })}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-white bg-[#15803D] hover:bg-[#166534] rounded-md cursor-pointer disabled:opacity-50"
                      >
                        {isBusy ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        {isBusy ? 'Approving...' : 'Approve & Mobilize'}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Pending Recruitment CV Review Notice (Recruitment / Admin) */}
      {!isDepartmentOnlyUser && pendingCvReviewCount > 0 && (
        <div className="bg-[#FFFBEB] border border-[#F59E0B] rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start sm:items-center gap-2.5 min-w-0">
            <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5 sm:mt-0" />
            <div className="min-w-0">
              <p className="text-xs font-bold text-[#92400E]">
                {pendingCvReviewCount} CV{pendingCvReviewCount === 1 ? '' : 's'} Waiting for CV Review Status
              </p>
              <p className="text-[11px] text-[#B45309]">
                Highlighted below in amber and hidden from Department CV Trackers until Recruitment updates Recruitment CV review result.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() =>
              setReviewStatusFilter((prev) => (prev === 'pending_review' ? 'all' : 'pending_review'))
            }
            className={`px-3 py-1.5 text-xs font-bold rounded-lg cursor-pointer shrink-0 border transition-colors ${
              reviewStatusFilter === 'pending_review'
                ? 'bg-[#92400E] text-white border-[#92400E]'
                : 'bg-[#F59E0B] hover:bg-[#D97706] text-[#18181B] border-[#D97706]'
            }`}
          >
            {reviewStatusFilter === 'pending_review'
              ? 'Showing Pending Only (Show All)'
              : `Highlight Pending (${pendingCvReviewCount})`}
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div
        className={`grid ${
          isDepartmentOnlyUser ? 'grid-cols-1 sm:grid-cols-3' : 'grid-cols-2 lg:grid-cols-4'
        } gap-3.5`}
      >
        <div className="bg-white border border-[#E3E3E3] rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#646469]">
            {isDepartmentOnlyUser ? 'Available in Pipeline' : 'Total CVs Tracked'}
          </p>
          <p className="mt-1.5 font-mono text-2xl font-extrabold text-[#111111] tabular-nums">
            {kpis.total}
          </p>
        </div>
        <div className="bg-white border border-[#E3E3E3] rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#646469]">
            Shortlisted / Interviewing
          </p>
          <p className="mt-1.5 font-mono text-2xl font-extrabold text-[#C84D00] tabular-nums">
            {kpis.interviewing}
          </p>
        </div>
        <div className="bg-white border border-[#E3E3E3] rounded-xl p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[#646469]">
            Offers Issued / Accepted
          </p>
          <p className="mt-1.5 font-mono text-2xl font-extrabold text-[#746661] tabular-nums">
            {kpis.offers}
          </p>
        </div>
        {!isDepartmentOnlyUser && (
          <div className="bg-white border border-[#E3E3E3] rounded-xl p-4">
            <p className="text-[11px] font-semibold uppercase tracking-wider text-[#646469]">
              Ready / Mobilized
            </p>
            <p className="mt-1.5 font-mono text-2xl font-extrabold text-[#15803D] tabular-nums">
              {kpis.mobilized}
            </p>
          </div>
        )}
      </div>

      {/* Search & Filter Bar */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 space-y-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="relative sm:col-span-2">
            <Search className="w-4 h-4 text-[#646469] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search Name, SALT Number, SR No, Position, Recruiter..."
              className="w-full pl-9 pr-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:bg-white focus:border-[#FF6900]"
            />
          </div>

          {!isDepartmentOnlyUser && (
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              aria-label="Filter by Departments"
              className="px-2.5 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg text-[#323233] focus:outline-none focus:border-[#FF6900]"
            >
              <option value="">All Departments</option>
              {departmentFilterSummary.options.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.value} ({opt.count})
                </option>
              ))}
              {departmentFilterSummary.blankCount > 0 && (
                <option value="__blank__">
                  Blank / Not Set ({departmentFilterSummary.blankCount})
                </option>
              )}
            </select>
          )}

          <select
            value={priorityFilter}
            onChange={(e) => setPriorityFilter(e.target.value)}
            aria-label="Filter by Priority"
            className="px-2.5 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg text-[#323233] focus:outline-none focus:border-[#FF6900]"
          >
            <option value="">All Priorities</option>
            {prioritySummary.options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.value} ({opt.count})
              </option>
            ))}
            {prioritySummary.blankCount > 0 && (
              <option value="__blank__">
                Blank / Not Set ({prioritySummary.blankCount})
              </option>
            )}
          </select>

          {!isDepartmentOnlyUser && (
            <>
              <select
                value={interviewStatusDeptFilter}
                onChange={(e) => setInterviewStatusDeptFilter(e.target.value)}
                aria-label="Filter by Interview Status (Dept)"
                className="px-2.5 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg text-[#323233] focus:outline-none focus:border-[#FF6900]"
              >
                <option value="">All Interview Status (Dept)</option>
                {interviewStatusDeptSummary.options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.value} ({opt.count})
                  </option>
                ))}
                {interviewStatusDeptSummary.blankCount > 0 && (
                  <option value="__blank__">
                    Blank / Not Set ({interviewStatusDeptSummary.blankCount})
                  </option>
                )}
              </select>

              <select
                value={interviewStatusClientFilter}
                onChange={(e) => setInterviewStatusClientFilter(e.target.value)}
                aria-label="Filter by Interview Status (Client)"
                className="px-2.5 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg text-[#323233] focus:outline-none focus:border-[#FF6900]"
              >
                <option value="">All Interview Status (Client)</option>
                {interviewStatusClientSummary.options.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.value} ({opt.count})
                  </option>
                ))}
                {interviewStatusClientSummary.blankCount > 0 && (
                  <option value="__blank__">
                    Blank / Not Set ({interviewStatusClientSummary.blankCount})
                  </option>
                )}
              </select>
            </>
          )}

          <select
            value={hiringStatusFilter}
            onChange={(e) => setHiringStatusFilter(e.target.value)}
            aria-label="Filter by Status of Hiring Process"
            className="px-2.5 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg text-[#323233] focus:outline-none focus:border-[#FF6900]"
          >
            <option value="">All Hiring Statuses</option>
            {hiringStatusSummary.options.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.value} ({opt.count})
              </option>
            ))}
            {hiringStatusSummary.blankCount > 0 && (
              <option value="__blank__">
                Blank / Not Set ({hiringStatusSummary.blankCount})
              </option>
            )}
          </select>

          {!isDepartmentOnlyUser && (
            <select
              value={mobilizationFilter}
              onChange={(e) => setMobilizationFilter(e.target.value)}
              aria-label="Filter by Mobilization Status"
              className="px-2.5 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg text-[#323233] focus:outline-none focus:border-[#FF6900]"
            >
              <option value="">All Mobilization</option>
              <option value="__mobilized__">
                Already Mobilized ({mobilizationSummary.alreadyMobilizedCount})
              </option>
              <option value="__ready__">
                Ready to Mobilize (Pending Handoff) ({mobilizationSummary.readyToMobilizeCount})
              </option>
              {mobilizationSummary.options.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  Proceed: {opt.value} ({opt.count})
                </option>
              ))}
              {mobilizationSummary.blankCount > 0 && (
                <option value="__blank__">
                  Blank / Not Set ({mobilizationSummary.blankCount})
                </option>
              )}
            </select>
          )}
        </div>

        <div className="flex flex-col gap-2 pt-2 border-t border-[#F0F0F0] text-xs text-[#646469]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5 flex-wrap">
              <span className="inline-flex items-center gap-1.5 font-medium text-[#323233]">
                <Filter className="w-3.5 h-3.5 text-[#646469]" />
                Showing <strong className="font-mono tabular-nums">{filteredRows.length}</strong> of{' '}
                <strong className="font-mono tabular-nums">
                  {kpiBaseRows.length}
                </strong>{' '}
                {isDepartmentOnlyUser ? 'available pipeline candidates' : 'active CV records'}
              </span>

              {!isDepartmentOnlyUser &&
                (offerStatusSummary.options.length > 0 || offerStatusSummary.blankCount > 0) && (
                <select
                  value={offerStatusFilter}
                  onChange={(e) => setOfferStatusFilter(e.target.value)}
                  aria-label="Filter by Offer Status"
                  className="px-2 py-1 text-[11px] bg-[#F6F6F6] border border-[#E3E3E3] rounded text-[#323233]"
                >
                  <option value="">Offer Status: All</option>
                  {offerStatusSummary.options.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      Offer: {opt.value} ({opt.count})
                    </option>
                  ))}
                  {offerStatusSummary.blankCount > 0 && (
                    <option value="__blank__">
                      Offer: Blank / Not Set ({offerStatusSummary.blankCount})
                    </option>
                  )}
                </select>
              )}

              <select
                value={lineupFilter}
                onChange={(e) => setLineupFilter(e.target.value)}
                aria-label="Filter by Lineup History"
                className="px-2 py-1 text-[11px] bg-[#F6F6F6] border border-[#E3E3E3] rounded text-[#323233]"
              >
                <option value="">Lineup History: All</option>
                <option value="__rejected__">Previously Rejected (Re-Lineup Review)</option>
                <option value="__has_lineups__">Has Lineup History</option>
                <option value="__no_lineups__">No Lineup History Yet</option>
              </select>

              {!isDepartmentOnlyUser && (pendingCvReviewCount > 0 || reviewStatusFilter === 'pending_review') && (
                <button
                  type="button"
                  onClick={() =>
                    setReviewStatusFilter((prev) =>
                      prev === 'pending_review' ? 'all' : 'pending_review'
                    )
                  }
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold rounded border cursor-pointer transition-colors ${
                    reviewStatusFilter === 'pending_review'
                      ? 'bg-[#F59E0B] text-[#18181B] border-[#D97706]'
                      : 'bg-[#FFFBEB] text-[#92400E] border-[#F59E0B] hover:bg-[#FEF3C7]'
                  }`}
                >
                  <AlertTriangle className="w-3 h-3" />
                  Needs CV Review ({pendingCvReviewCount})
                </button>
              )}

              {!isDepartmentOnlyUser && (onlineApplicationCount > 0 || onlineAppsOnlyFilter) && (
                <button
                  type="button"
                  onClick={() => setOnlineAppsOnlyFilter((prev) => !prev)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-bold rounded border cursor-pointer transition-colors ${
                    onlineAppsOnlyFilter
                      ? 'bg-[#FF6900] text-[#18181B] border-[#E55E00]'
                      : 'bg-[#FFF4ED] text-[#9A3412] border-[#FFD2B3] hover:bg-[#FFE6D5]'
                  }`}
                >
                  <FileText className="w-3 h-3" />
                  Online Applications ({onlineApplicationCount})
                </button>
              )}
            </div>

            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="text-xs font-semibold text-[#C84D00] hover:underline cursor-pointer"
              >
                Reset Filters
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Main 47-Column Data Table */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
        {cvTrackerSyncing && filteredRows.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <Loader2 className="w-6 h-6 text-[#FF6900] animate-spin mx-auto mb-3" />
            <p className="font-display text-sm font-bold text-[#111111]">
              Updating CV Tracker dataset...
            </p>
            <p className="text-xs text-[#646469] mt-1 max-w-md mx-auto">
              Replacing previous CV Tracker entries with the updated 1,544 candidate records.
            </p>
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="py-16 px-6 text-center">
            <p className="font-display text-sm font-bold text-[#111111]">
              {cvTracker.length === 0
                ? 'No CV Tracker records yet'
                : 'No CV records match the current filters'}
            </p>
            <p className="text-xs text-[#646469] mt-1 max-w-md mx-auto">
              {cvTracker.length === 0
                ? isDepartmentOnlyUser
                  ? 'Available candidates lined up by Recruitment will appear here automatically.'
                  : 'Add a new candidate manually or use Import Excel in the top bar to migrate your CV Tracker worksheet with all 47 columns.'
                : 'Try adjusting your search keywords or resetting the active dropdown filters.'}
            </p>
            {!isDepartmentOnlyUser && cvTracker.length === 0 && permissions.canCreateCandidate && (
              <button
                type="button"
                onClick={openAddModal}
                className="mt-4 inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add First Candidate
              </button>
            )}
          </div>
        ) : (
          <>
            <ScrollableTableWrapper
              watchKey={`${visibleColumns.length}-${safePage}-${paginatedRows.length}`}
              ariaLabel="CV Tracker horizontal scrollbar"
            >
              {(() => {
                const hasSrNoCol = visibleColumns.some((c) => c.key === 'srNo');
                const nameLeftClass = hasSrNoCol ? 'left-[58px]' : 'left-0';
                return (
              <table className="w-full text-xs border-collapse">
                <thead className="sticky top-0 z-20">
                  <tr className="bg-[#F8FAFC] border-b border-[#DCE2EC] text-[#475569]">
                    {visibleColumns.map((col) => {
                      const stickyLeftHeaderClass =
                        col.key === 'srNo'
                          ? 'sticky left-0 z-30 bg-[#F8FAFC] w-[58px] min-w-[58px] max-w-[58px]'
                          : col.key === 'candidateName'
                            ? `sticky ${nameLeftClass} z-30 bg-[#F8FAFC] min-w-[185px] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.10)]`
                            : '';
                      return (
                      <th
                        key={col.key}
                        className={`text-left font-semibold px-3.5 py-2.5 whitespace-nowrap border-r border-[#EEF2F7] last:border-r-0 ${stickyLeftHeaderClass}`}
                      >
                        {col.header}
                      </th>
                      );
                    })}

                    <th className="text-left font-semibold px-3.5 py-2.5 whitespace-nowrap border-r border-[#EEF2F7]">
                      Lineup History
                    </th>
                    <th className="text-left font-semibold px-3.5 py-2.5 whitespace-nowrap border-r border-[#EEF2F7]">
                      Resume
                    </th>
                    <th className="text-left font-semibold px-3.5 py-2.5 whitespace-nowrap border-r border-[#EEF2F7]">
                      Candidate Folder
                    </th>
                    <th className="sticky right-0 z-30 bg-[#F8FAFC] text-right font-semibold px-3.5 py-2.5 whitespace-nowrap border-l border-[#DCE2EC] shadow-[-4px_0_8px_-4px_rgba(15,23,42,0.08)]">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEF2F7]">
                  {paginatedRows.map((row) => {
                    const rowLineups = lineupByCandidateId.get(row.id) ?? [];
                    const rejectedEntries = rowLineups.filter((e) => e.outcome === 'Rejected');
                    const latestLineup = rowLineups[0];
                    const latestRejection = rejectedEntries[0];
                    const needsCvReview =
                      !isDepartmentOnlyUser &&
                      !row.mobilizedCandidateId &&
                      isRecruitmentCvReviewPending(row);

                    return (
                    <tr
                      key={row.id}
                      onClick={() => setViewingRecordId(row.id)}
                      className={`cursor-pointer transition-colors group ${
                        needsCvReview
                          ? 'bg-[#FFFBEB]/85 hover:bg-[#FEF3C7]/75'
                          : 'hover:bg-[#F8FAFC]'
                      }`}
                    >
                      {visibleColumns.map((col) => {
                        const raw = row[col.key];
                        const str = raw === undefined || raw === null ? '' : String(raw);
                        const isBadgeCol =
                          col.key === 'priority' ||
                          col.key === 'offerStatus' ||
                          col.key === 'proceedToMobilization' ||
                          col.key === 'candidateFinalStatus' ||
                          col.key === 'recruitmentCvReviewResult';
                        const isMonoCol =
                          col.key === 'srNo' ||
                          col.key === 'saltNumber' ||
                          DATE_FIELDS.has(col.key) ||
                          SALARY_FIELDS.includes(col.key);
                        const stickyLeftCellClass =
                          col.key === 'srNo'
                            ? `sticky left-0 z-10 w-[58px] min-w-[58px] max-w-[58px] ${
                                needsCvReview
                                  ? 'bg-[#FFFBEB] group-hover:bg-[#FEF3C7]'
                                  : 'bg-white group-hover:bg-[#F8FAFC]'
                              }`
                            : col.key === 'candidateName'
                              ? `sticky ${nameLeftClass} z-10 min-w-[185px] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.06)] ${
                                  needsCvReview
                                    ? 'bg-[#FFFBEB] group-hover:bg-[#FEF3C7]'
                                    : 'bg-white group-hover:bg-[#F8FAFC]'
                                }`
                              : '';

                        return (
                          <td
                            key={col.key}
                            className={`px-3.5 py-2.5 whitespace-nowrap border-r border-[#F1F5F9] max-w-[240px] truncate ${
                              col.key === 'candidateName'
                                ? 'font-semibold text-[#0F172A]'
                                : isMonoCol
                                  ? 'font-mono tabular-nums text-[#334155]'
                                  : 'text-[#334155]'
                            } ${stickyLeftCellClass}`}
                            title={
                              col.key === 'recruitmentCvReviewResult' && needsCvReview
                                ? 'CV Review Status not set — update to finish and send to assigned department'
                                : str
                            }
                          >
                            {col.key === 'recruitmentCvReviewResult' && needsCvReview ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B] rounded">
                                <span className="w-1.5 h-1.5 rounded-full bg-[#D97706] shrink-0" />
                                {str ? `${str} (Pending)` : 'Not Set — Update Status'}
                              </span>
                            ) : col.key === 'coordinator' && !isDepartmentOnlyUser && !row.mobilizedCandidateId && !str.trim() ? (
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-[#FFFBEB] text-[#92400E] border border-[#FCD34D] rounded">
                                Not Set
                              </span>
                            ) : isBadgeCol && str ? (
                              <span
                                className={`inline-block px-2 py-0.5 text-[11px] font-semibold border rounded ${getStatusBadgeClass(
                                  str
                                )}`}
                              >
                                {str}
                              </span>
                            ) : col.key === 'departments' && str ? (
                              <div className="flex items-center gap-1 overflow-hidden">
                                {parseDepartmentList(str).map((dept) => (
                                  <span
                                    key={dept}
                                    className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#F6F6F6] text-[#323233] border border-[#E3E3E3] rounded shrink-0"
                                  >
                                    {dept}
                                  </span>
                                ))}
                              </div>
                            ) : col.key === 'candidateName' ? (
                              <div className="flex items-center gap-1.5 min-w-0">
                                <span className="truncate">{str || '—'}</span>
                                {row.onlineApplication && (
                                  <span
                                    className="px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider bg-[#FFF4ED] text-[#C84D00] border border-[#FFD2B3] rounded shrink-0"
                                    title="Submitted via Online Candidate Application Form"
                                  >
                                    Online
                                  </span>
                                )}
                                {row.onlineApplication?.aramcoBlockedStatus === 'Yes' && (
                                  <span
                                    className="px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-wider bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA] rounded shrink-0"
                                    title="Candidate declared Aramco system block/issue"
                                  >
                                    Blocked
                                  </span>
                                )}
                              </div>
                            ) : (
                              str || <span className="text-[#CBD5E1]">—</span>
                            )}
                          </td>
                        );
                      })}



                      <td
                        className="px-3.5 py-2 whitespace-nowrap border-r border-[#F1F5F9] max-w-[260px]"
                        onClick={(e) => e.stopPropagation()}
                        title={
                          latestRejection
                            ? `${latestRejection.department}${latestRejection.clientName ? ` / ${latestRejection.clientName}` : ''}: ${latestRejection.rejectionReason}`
                            : latestLineup
                              ? `${latestLineup.department}${latestLineup.clientName ? ` / ${latestLineup.clientName}` : ''} (${latestLineup.outcome})`
                              : 'Open Lineup History'
                        }
                      >
                        {rowLineups.length > 0 ? (
                          <button
                            type="button"
                            onClick={() =>
                              isDepartmentOnlyUser
                                ? setViewingRecordId(row.id)
                                : openEditModal(row, 'Lineup History')
                            }
                            className="text-left group cursor-pointer max-w-full"
                          >
                            <div className="flex items-center gap-1.5 text-[11px] font-semibold text-[#111111] group-hover:text-[#C84D00] tabular-nums">
                              <History className="w-3 h-3 text-[#646469] shrink-0" />
                              <span>
                                {rowLineups.length} lineup{rowLineups.length === 1 ? '' : 's'}
                              </span>
                              {rejectedEntries.length > 0 && (
                                <>
                                  <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                                  <span className="text-[#B91C1C]">
                                    {rejectedEntries.length} rejected
                                  </span>
                                </>
                              )}
                            </div>
                            <p className="text-[10px] text-[#646469] truncate max-w-[230px]">
                              {latestRejection
                                ? `${latestRejection.department}: ${latestRejection.rejectionReason}`
                                : `${latestLineup.department}${
                                    latestLineup.clientName ? ` / ${latestLineup.clientName}` : ''
                                  } — ${latestLineup.outcome}`}
                            </p>
                          </button>
                        ) : isDepartmentOnlyUser ? (
                          <span className="text-[11px] text-[#94A3B8]">—</span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => openEditModal(row, 'Lineup History')}
                            className="text-[11px] font-medium text-[#646469] hover:text-[#C84D00] cursor-pointer"
                          >
                            + Log lineup
                          </button>
                        )}
                      </td>

                      <td
                        className="px-3.5 py-2 whitespace-nowrap border-r border-[#F1F5F9]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {(() => {
                          const docInfo = docSummaryMap[row.id];
                          const hasResume = Boolean(docInfo?.hasResume);
                          if (isDepartmentOnlyUser && !hasResume) {
                            return (
                              <span className="text-[11px] text-[#94A3B8]">
                                Not available
                              </span>
                            );
                          }
                          return (
                            <button
                              type="button"
                              onClick={() => void openReviewResumeForRecord(row)}
                              title={
                                hasResume && docInfo?.resumeName
                                  ? `Review Resume: ${docInfo.resumeName}`
                                  : `Open or attach Resume for ${row.candidateName}`
                              }
                              className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold border rounded whitespace-nowrap cursor-pointer ${
                                hasResume
                                  ? 'text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE6D5] border-[#FFD2B3]'
                                  : 'text-[#323233] bg-[#F6F6F6] hover:bg-[#FFF4ED] hover:text-[#C84D00] border-[#E3E3E3]'
                              }`}
                            >
                              <Eye className="w-3 h-3 shrink-0" />
                              Review Resume
                            </button>
                          );
                        })()}
                      </td>

                      <td
                        className="px-3.5 py-2 whitespace-nowrap border-r border-[#F1F5F9]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {(() => {
                          const docInfo = docSummaryMap[row.id];
                          const hasResume = Boolean(docInfo?.hasResume);
                          const count = docInfo?.totalCount ?? 0;
                          if (isDepartmentOnlyUser && !hasResume) {
                            return (
                              <span className="text-[11px] text-[#94A3B8]">
                                Not available
                              </span>
                            );
                          }
                          return (
                            <button
                              type="button"
                              onClick={() => void openCandidateFolderForRecord(row)}
                              title={`Open Candidate Folder (${row.departments || 'General'} / ${row.candidateName})`}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#FFF4ED] hover:text-[#C84D00] border border-[#E3E3E3] rounded whitespace-nowrap cursor-pointer"
                            >
                              <FolderOpen className="w-3 h-3 text-[#C84D00] shrink-0" />
                              <span>Folder{count > 0 ? ` (${count})` : ''}</span>
                            </button>
                          );
                        })()}
                      </td>

                      <td
                        className="sticky right-0 z-10 bg-white group-hover:bg-[#F8FAFC] px-3.5 py-2 whitespace-nowrap text-right border-l border-[#E3E3E3] shadow-[-4px_0_8px_-4px_rgba(17,17,17,0.06)]"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="inline-flex items-center gap-1.5">
                          {isDepartmentOnlyUser ? (
                            <>
                              {(() => {
                                const isInterviewRequested = isPendingDeptInterviewArrangement(row);
                                const requestedMode = parseDeptInterviewRequestMode(
                                  row.interviewStatusDept
                                );
                                const requestedTime = [row.timeStart, row.timeEnd]
                                  .filter(Boolean)
                                  .join(' - ');
                                return (
                                  <button
                                    type="button"
                                    onClick={() => openDeptInterviewLineupModal(row)}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border rounded cursor-pointer ${
                                      isInterviewRequested
                                        ? 'text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] border-[#BFDBFE]'
                                        : 'text-[#18181B] bg-[#FFF4ED] hover:bg-[#FFE6D5] border-[#FFD2B3]'
                                    }`}
                                    title={
                                      isInterviewRequested
                                        ? `Interview requested (${requestedMode}) on ${row.deptInterviewDate || '—'}${requestedTime ? ` at ${requestedTime}` : ''} — click to update`
                                        : 'Line up for interview — confirm date, time & Online/Face-to-Face to notify Recruitment'
                                    }
                                  >
                                    <Calendar className="w-3 h-3 text-[#C84D00]" />
                                    {isInterviewRequested ? 'Interview Requested' : 'Line Up'}
                                  </button>
                                );
                              })()}

                              <button
                                type="button"
                                onClick={() => {
                                  setHideModalMode('hide');
                                  setHideModalRecord(row);
                                  setHideReasonInput('');
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#475569] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#CBD5E1] rounded cursor-pointer"
                                title="Hide Profile with remarks (candidate will no longer show up in your list)"
                              >
                                <EyeOff className="w-3 h-3" />
                                Hide Profile
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setHideModalMode('reject');
                                  setHideModalRecord(row);
                                  setHideReasonInput('');
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#DC2626] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded cursor-pointer"
                                title="Reject candidate with remarks and log to Lineup History"
                              >
                                <Ban className="w-3 h-3" />
                                Reject
                              </button>

                              {isPendingMobilizationApproval(row) ? (
                                <span
                                  className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded"
                                  title="Mobilization requested — waiting for Recruitment approval before entering Underprocess"
                                >
                                  <Clock className="w-3 h-3" />
                                  Pending Approval
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setMobilizeRequestRecord(row);
                                    setMobilizeRequestNotes('');
                                  }}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] rounded cursor-pointer"
                                  title="Request Mobilization (requires Recruitment approval before entering Underprocess)"
                                >
                                  <ArrowRightCircle className="w-3 h-3" />
                                  Mobilize
                                </button>
                              )}
                            </>
                          ) : (
                            <>
                              {!row.mobilizedCandidateId && (
                                <button
                                  type="button"
                                  onClick={() => openDeptInterviewLineupModal(row)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#18181B] bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] rounded cursor-pointer"
                                  title="Line up for Internal or Client Interview — moves candidate to Candidate for Interview"
                                >
                                  <Calendar className="w-3 h-3 text-[#C84D00]" />
                                  Line Up
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => openEditModal(row)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#FFF4ED] hover:text-[#C84D00] border border-[#E3E3E3] rounded cursor-pointer"
                              >
                                <Pencil className="w-3 h-3" />
                                Edit
                              </button>

                              <button
                                type="button"
                                onClick={() => {
                                  setHideModalMode('reject');
                                  setHideModalRecord(row);
                                  setHideReasonInput('');
                                }}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#DC2626] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded cursor-pointer"
                                title="Hide Profile (candidate will no longer show up in list)"
                              >
                                <Ban className="w-3 h-3" />
                                Hide Profile
                              </button>

                              {row.mobilizedCandidateId ? (
                                <button
                                  type="button"
                                  onClick={() => onNavigateToUnderprocess?.(row.mobilizedCandidateId)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#15803D] bg-[#F0FDF4] hover:bg-[#DCFCE7] border border-[#BBF7D0] rounded cursor-pointer"
                                  title="Open mobilized candidate in Underprocess"
                                >
                                  <CheckCircle2 className="w-3 h-3" />
                                  Mobilized
                                </button>
                              ) : (
                                permissions.canTransferCandidate && (
                                  <button
                                    type="button"
                                    onClick={() => openEditModal(row, 'Mobilization Status')}
                                    className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold border rounded cursor-pointer ${
                                      isPendingMobilizationApproval(row)
                                        ? 'text-[#B45309] bg-[#FFFBEB] hover:bg-[#FEF3C7] border-[#FCD34D]'
                                        : 'text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE6D5] border-[#FFD2B3]'
                                    }`}
                                    title={
                                      isPendingMobilizationApproval(row)
                                        ? 'Department requested mobilization — review and approve transfer to Underprocess'
                                        : 'Open Mobilization Status & transfer to Underprocess'
                                    }
                                  >
                                    {isPendingMobilizationApproval(row) ? (
                                      <Clock className="w-3 h-3" />
                                    ) : (
                                      <ArrowRightCircle className="w-3 h-3" />
                                    )}
                                    {isPendingMobilizationApproval(row) ? 'Approve Mobilize' : 'Mobilize'}
                                  </button>
                                )
                              )}
                            </>
                          )}
                        </div>
                      </td>
                    </tr>
                    );
                  })}
                </tbody>
              </table>
                );
              })()}
            </ScrollableTableWrapper>

            {/* Pagination Footer */}
            {totalPages > 1 && (
              <div className="px-4 py-3 border-t border-[#E3E3E3] bg-[#F6F6F6] flex items-center justify-between text-xs text-[#646469]">
                <span>
                  Page <strong className="font-mono text-[#111111]">{safePage}</strong> of{' '}
                  <strong className="font-mono text-[#111111]">{totalPages}</strong> (
                  <span className="font-mono tabular-nums">{filteredRows.length}</span> records)
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-[#E3E3E3] rounded-lg text-[#323233] hover:bg-[#F6F6F6] disabled:opacity-40 cursor-pointer"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-white border border-[#E3E3E3] rounded-lg text-[#323233] hover:bg-[#F6F6F6] disabled:opacity-40 cursor-pointer"
                  >
                    Next
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Dedicated Candidate Info Overview Modal (when clicking a candidate row) */}
      <CVTrackerCandidateModal
        record={viewingRecord}
        docInfo={viewingRecord ? docSummaryMap[viewingRecord.id] : undefined}
        lineupEntries={viewingRecord ? (lineupByCandidateId.get(viewingRecord.id) ?? []) : []}
        isDepartmentOnlyUser={Boolean(isDepartmentOnlyUser)}
        canEdit={!isDepartmentOnlyUser && permissions.canEditCandidate}
        canTransfer={!isDepartmentOnlyUser && permissions.canTransferCandidate}
        canDelete={profile?.role === 'Super Admin'}
        canManageLineups={Boolean(isDepartmentOnlyUser || permissions.canEditCandidate)}
        isSubModalOpen={Boolean(previewTarget || folderTarget)}
        cvReviewOptions={datalistMap.recruitmentCvReviewResult}
        coordinatorOptions={datalistMap.coordinator}
        onQuickUpdateCvReviewStatus={async (rec, nextStatus, nextCoordinator) => {
          if (!profile) return;
          try {
            const updates: Partial<CVTrackerBaseFields> = {};
            if (nextStatus.trim()) {
              updates.recruitmentCvReviewResult = capitalizeUserTextOnCommit(nextStatus);
            }
            if (nextCoordinator !== undefined) {
              updates.coordinator = capitalizeUserTextOnCommit(nextCoordinator);
            }
            await updateCVTrackerRecord(profile, rec, updates);
            const savedStatus = updates.recruitmentCvReviewResult ?? rec.recruitmentCvReviewResult;
            const savedCoord = updates.coordinator ?? rec.coordinator;
            if (!nextStatus.trim() && savedCoord) {
              notify('success', `Assigned Coordinator "${savedCoord}" to ${rec.candidateName}.`);
            } else {
              notify(
                'success',
                isRecruitmentCvReviewPending({ recruitmentCvReviewResult: savedStatus })
                  ? `Updated CV Review Status to "${savedStatus}" for ${rec.candidateName}.`
                  : `CV Review Status updated to "${savedStatus}"${savedCoord ? ` (Coordinator: ${savedCoord})` : ''} — ${rec.candidateName} is now visible to assigned department(s).`
              );
            }
          } catch (err) {
            notify('error', formatFriendlyFirestoreError(err));
          }
        }}
        onClose={() => setViewingRecordId(null)}
        onViewResume={(rec) => void openReviewResumeForRecord(rec)}
        onOpenFolder={(rec) => void openCandidateFolderForRecord(rec)}
        onEdit={(rec, section) => {
          setViewingRecordId(null);
          openEditModal(rec, section);
        }}
        onDelete={(rec) => handleDeleteRecord(rec)}
        onManageLineups={(rec) => {
          setViewingRecordId(null);
          openEditModal(rec, 'Lineup History');
        }}
        onHideProfile={(rec) => {
          setViewingRecordId(null);
          setHideModalMode('hide');
          setHideModalRecord(rec);
          setHideReasonInput('');
        }}
        onReject={(rec) => {
          setViewingRecordId(null);
          setHideModalMode('reject');
          setHideModalRecord(rec);
          setHideReasonInput('');
        }}
        onRequestMobilize={(rec) => {
          setViewingRecordId(null);
          setMobilizeRequestRecord(rec);
          setMobilizeRequestNotes('');
        }}
        onNavigateToUnderprocess={onNavigateToUnderprocess}
      />

      {/* Add / Edit 9-Section CV Tracker Modal */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#1E1E22]/65 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
          role="dialog"
          aria-modal="true"
          aria-labelledby="cv-tracker-modal-title"
        >
          <div className="w-full max-w-4xl bg-white border border-[#E3E3E3] rounded-xl shadow-2xl my-auto flex flex-col max-h-[92vh] overflow-hidden">
            {/* Modal Header */}
            <div className="px-6 py-4 bg-[#1E1E22] text-white flex items-center justify-between gap-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2.5 flex-wrap">
                  <h3
                    id="cv-tracker-modal-title"
                    className="font-display text-base sm:text-lg font-bold truncate"
                  >
                    {editingRecord
                      ? `${editingRecord.candidateName}`
                      : 'Add New Candidate — CV Tracker'}
                  </h3>
                  {editingRecord?.saltNumber && (
                    <span className="px-2 py-0.5 text-[11px] font-mono bg-white/10 text-[#E5E7EB] rounded">
                      SALT: {editingRecord.saltNumber}
                    </span>
                  )}
                  {editingRecord?.mobilizedCandidateId && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold bg-[#16A34A]/20 text-[#86EFAC] border border-[#16A34A]/40 rounded">
                      <Check className="w-3 h-3" />
                      Mobilized to Underprocess
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-[#A1A1AA] mt-0.5">
                  {isDepartmentOnlyUser && editingRecord
                    ? `SR #${editingRecord.srNo || '—'} · Line Up & History — log department lineups, interviews, or rejections (candidate details are read-only)`
                    : editingRecord
                      ? `SR #${editingRecord.srNo || '—'} · Select any of the 9 Control Dashboard Edit Actions below to update fields`
                      : `Enter candidate submission details across the 9 operational workflow sections (${CV_TRACKER_COLUMNS.length} fields total).`}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {(!isDepartmentOnlyUser || Boolean(editingRecord && docSummaryMap[editingRecord.id]?.hasResume)) && (
                  <button
                    type="button"
                    onClick={() => {
                      const queuedResume =
                        candidateLocalDocs.find((d) => d.role === 'resume') ||
                        candidateLocalDocs.find((d) => isParseableResumeFile(d.file));
                      if (queuedResume) {
                        openQueuedDocPreview(queuedResume);
                      } else if (editingRecord) {
                        void openReviewResumeForRecord(editingRecord);
                      } else {
                        setPreviewTarget({
                          record: null,
                          candidateName: formState.candidateName || 'New Candidate',
                          positionApplied: formState.positionApplied,
                          department: formState.departments,
                          saltNumber: formState.saltNumber,
                          mode: 'resume',
                          file: null,
                          fileName: '',
                          loading: false,
                        });
                      }
                    }}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg whitespace-nowrap cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Review Resume
                  </button>
                )}
                {editingRecord &&
                  (!isDepartmentOnlyUser || Boolean(docSummaryMap[editingRecord.id]?.hasResume)) && (
                    <button
                      type="button"
                      onClick={() => void openCandidateFolderForRecord(editingRecord)}
                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold text-white bg-white/10 hover:bg-white/20 border border-white/15 rounded-lg whitespace-nowrap cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5 text-[#FF6900]" />
                      Folder
                    </button>
                  )}
                <button
                  type="button"
                  onClick={closeModal}
                  aria-label="Close modal"
                  className="p-1.5 text-[#A1A1AA] hover:text-white hover:bg-white/10 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {/* 9 Edit Action Tabs (Exact VBA Control Dashboard Sections) */}
            <div className="px-4 py-2.5 bg-[#F6F6F6] border-b border-[#E3E3E3] flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {!isDepartmentOnlyUser &&
                  CV_TRACKER_EDIT_SECTIONS.map((sec) => {
                    const isActive = !showAllSections && activeSection === sec;
                    const showCvReviewAlert =
                      sec === 'CV Review Status' &&
                      !editingRecord?.mobilizedCandidateId &&
                      isRecruitmentCvReviewPending({
                        recruitmentCvReviewResult: formState.recruitmentCvReviewResult,
                      });
                    return (
                      <button
                        key={sec}
                        type="button"
                        onClick={() => {
                          setShowAllSections(false);
                          setActiveSection(sec);
                        }}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          isActive
                            ? 'bg-[#FF6900] text-[#18181B] font-bold'
                            : showCvReviewAlert
                              ? 'bg-[#FFFBEB] text-[#92400E] border border-[#F59E0B] hover:bg-[#FEF3C7]'
                              : 'bg-white text-[#646469] border border-[#E3E3E3] hover:bg-[#FFF4ED] hover:text-[#C84D00]'
                        }`}
                      >
                        {showCvReviewAlert && (
                          <span
                            className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                              isActive ? 'bg-[#92400E]' : 'bg-[#D97706]'
                            }`}
                          />
                        )}
                        <span>{sec}</span>
                      </button>
                    );
                  })}
                <button
                  type="button"
                  onClick={() => {
                    setShowAllSections(false);
                    setActiveSection('Lineup History');
                  }}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-[11px] font-semibold rounded-md whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    !showAllSections && activeSection === 'Lineup History'
                      ? 'bg-[#2C2C31] text-white font-bold'
                      : 'bg-white text-[#323233] border border-[#E3E3E3] hover:bg-[#FFF4ED] hover:text-[#C84D00]'
                  }`}
                >
                  <History className="w-3 h-3" />
                  <span>
                    Lineup History{editingRecord ? ` (${activeCandidateLineups.length})` : ''}
                  </span>
                </button>
              </div>

              {!isDepartmentOnlyUser && (
                <button
                  type="button"
                  onClick={() => setShowAllSections((v) => !v)}
                  className={`px-2.5 py-1.5 text-[11px] font-semibold rounded-md whitespace-nowrap shrink-0 cursor-pointer border ${
                    showAllSections
                      ? 'bg-[#2C2C31] text-white border-[#2C2C31]'
                      : 'bg-white text-[#323233] border-[#E3E3E3] hover:bg-[#EEEEEE]'
                  }`}
                >
                  {showAllSections
                    ? `Showing All ${CV_TRACKER_COLUMNS.length} Fields`
                    : `View All ${CV_TRACKER_COLUMNS.length} Fields`}
                </button>
              )}
            </div>

            {/* Modal Form Body */}
            <div className="p-6 overflow-y-auto flex-1 space-y-6">
              {(showAllSections
                ? CV_TRACKER_EDIT_SECTIONS
                : activeSection === 'Lineup History'
                  ? []
                  : [activeSection]
              ).map((section) => {
                const sectionCols = CV_TRACKER_COLUMNS.filter((c) => c.section === section);
                return (
                  <section key={section} className="space-y-3">
                    <div className="flex items-center justify-between border-b border-[#E3E3E3] pb-2">
                      <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[#111111]">
                        {section}
                      </h4>
                      <span className="text-[11px] text-[#646469] font-mono">
                        {sectionCols.length} fields
                      </span>
                    </div>

                    {/* Resume Upload Auto-Fill & Direct Local Drive Save Card inside Edit Candidate Info */}
                    {section === 'Edit Candidate Info' &&
                      (editingRecord ? permissions.canEditCandidate : permissions.canCreateCandidate) && (
                        <div className="space-y-2.5">
                          <div
                            onDragOver={(e) => {
                              e.preventDefault();
                              if (!resumeParsing) setResumeDragOver(true);
                            }}
                            onDragLeave={() => setResumeDragOver(false)}
                            onDrop={(e) => {
                              e.preventDefault();
                              setResumeDragOver(false);
                              if (resumeParsing) return;
                              void handleResumeFilesSelected(e.dataTransfer.files);
                            }}
                            className={`rounded-xl border-2 border-dashed p-3.5 transition-colors ${
                              resumeDragOver
                                ? 'border-[#FF6900] bg-[#FFF4ED]'
                                : 'border-[#FFD2B3] bg-[#FFF4ED]/55 hover:border-[#FF6900]'
                            }`}
                          >
                            <input
                              ref={resumeInputRef}
                              type="file"
                              multiple
                              accept=".pdf,.docx,.txt,.png,.jpg,.jpeg,.webp"
                              className="hidden"
                              onChange={(e) => {
                                void handleResumeFilesSelected(e.target.files);
                              }}
                            />
                            <input
                              ref={extraDocsInputRef}
                              type="file"
                              multiple
                              className="hidden"
                              onChange={(e) => {
                                handleAddSupportingDocs(e.target.files);
                              }}
                            />

                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                              <div className="flex items-center gap-3 min-w-0">
                                <div className="w-9 h-9 rounded-lg bg-[#FF6900] text-[#18181B] flex items-center justify-center shrink-0">
                                  {resumeParsing ? (
                                    <Loader2 className="w-4 h-4 animate-spin" />
                                  ) : (
                                    <FileUp className="w-4 h-4" />
                                  )}
                                </div>
                                <div className="min-w-0">
                                  <p className="text-xs font-bold text-[#111111]">
                                    {resumeParsing
                                      ? 'Reading resume section and filling candidate fields...'
                                      : 'Add Candidate Resume & Supporting Documents'}
                                  </p>
                                  <p className="text-[11px] text-[#646469] mt-0.5">
                                    Saves Resume file &amp; <span className="font-semibold text-[#111111]">Documents</span> folder inside{' '}
                                    <code className="font-mono text-[10px] text-[#C84D00]">
                                      {CV_PIPELINE_BASE_UNC}
                                      {'\\'}
                                      {sanitizeFolderSegment(getPrimaryDepartment(formState.departments)) || '<Department>'}
                                      {'\\'}
                                      {sanitizeFolderSegment(formState.candidateName) || '<Candidate Name>'}
                                    </code>
                                  </p>
                                </div>
                              </div>

                              <div className="flex flex-wrap items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  disabled={resumeParsing}
                                  onClick={() => resumeInputRef.current?.click()}
                                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-60"
                                >
                                  <FileText className="w-3.5 h-3.5" />
                                  {resumeParsing ? 'Parsing CV...' : 'Add Resume (CV)'}
                                </button>
                                {!editingRecord && (
                                  <button
                                    type="button"
                                    disabled={resumeParsing}
                                    onClick={() => {
                                      closeModal();
                                      setMultiCvSeedFiles(undefined);
                                      setMultiCvModalOpen(true);
                                    }}
                                    className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-[#C84D00] bg-white hover:bg-[#FFF4ED] border border-[#FFD2B3] rounded-lg cursor-pointer disabled:opacity-60"
                                    title="Upload and auto-fill multiple candidate CVs at once"
                                  >
                                    <FileUp className="w-3.5 h-3.5" />
                                    Batch Multiple CVs
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={resumeParsing}
                                  onClick={() => extraDocsInputRef.current?.click()}
                                  className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 text-xs font-semibold text-[#323233] bg-white hover:bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg cursor-pointer disabled:opacity-60"
                                  title="Add passport, certificates, or other supporting files into the candidate Documents folder"
                                >
                                  <FilePlus2 className="w-3.5 h-3.5 text-[#C84D00]" />
                                  + Add Documents
                                </button>
                              </div>
                            </div>
                          </div>

                          {!editingRecord && multiCvPromptFiles.length >= 2 && (
                            <div className="p-3 rounded-lg bg-[#FFF4ED] border border-[#FFD2B3] text-xs flex flex-wrap items-center justify-between gap-2.5">
                              <div className="flex items-center gap-2 text-[#9A3412]">
                                <FileUp className="w-4 h-4 shrink-0 text-[#FF6900]" />
                                <span>
                                  Detected <strong>{multiCvPromptFiles.length} resumes / CVs</strong>. Want to create separate auto-filled candidates for all {multiCvPromptFiles.length} files?
                                </span>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  const filesToSeed = [...multiCvPromptFiles];
                                  closeModal();
                                  setMultiCvSeedFiles(filesToSeed);
                                  setMultiCvModalOpen(true);
                                }}
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer shrink-0"
                              >
                                <FileUp className="w-3.5 h-3.5" />
                                Auto-Fill All {multiCvPromptFiles.length} CVs Separately
                              </button>
                            </div>
                          )}

                          {resumeParseError && (
                            <div className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B] flex items-start gap-2">
                              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                              <span>{resumeParseError}</span>
                            </div>
                          )}

                          {resumeParseSummary && (
                            <div className="p-3 rounded-lg bg-[#F0FDF4] border border-[#BBF7D0] text-xs space-y-1.5">
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="font-semibold text-[#15803D] inline-flex items-center gap-1.5">
                                  <CheckCircle2 className="w-3.5 h-3.5" />
                                  Extracted from Resume in {resumeParseSummary.fileName}
                                </span>
                                <span className="text-[11px] font-medium text-[#166534]">
                                  Recruiter to fill: Position Applied, Position Level, Departments &amp; Priority
                                </span>
                              </div>
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                {resumeParseSummary.filledFields.map((fieldLabel) => (
                                  <span
                                    key={fieldLabel}
                                    className="px-2 py-0.5 rounded bg-white border border-[#BBF7D0] text-[#166534] font-medium"
                                  >
                                    {fieldLabel}
                                  </span>
                                ))}
                                {resumeParseSummary.yearsExperience && (
                                  <span className="px-2 py-0.5 rounded bg-white border border-[#E3E3E3] text-[#323233]">
                                    Exp: {resumeParseSummary.yearsExperience}
                                  </span>
                                )}
                                {resumeParseSummary.currentLocation && (
                                  <span className="px-2 py-0.5 rounded bg-white border border-[#E3E3E3] text-[#323233]">
                                    Location: {resumeParseSummary.currentLocation}
                                  </span>
                                )}
                                {resumeParseSummary.certifications.slice(0, 3).map((cert) => (
                                  <span
                                    key={cert}
                                    className="px-2 py-0.5 rounded bg-[#FFF4ED] border border-[#FFD2B3] text-[#C84D00] font-medium"
                                  >
                                    {cert}
                                  </span>
                                ))}
                              </div>
                            </div>
                          )}

                          {/* Local Drive Queue & Folder Save Panel (Zero Server Storage) */}
                          {(candidateLocalDocs.length > 0 || formState.candidateName.trim()) && (
                            <div className="p-3 rounded-xl bg-[#F6F6F6] border border-[#E3E3E3] space-y-2.5 text-xs">
                              {candidateLocalDocs.length > 0 && (
                                <>
                                  <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                                    <div>
                                      <p className="font-bold text-[#111111] inline-flex items-center gap-1.5">
                                        <HardDriveDownload className="w-3.5 h-3.5 text-[#C84D00]" />
                                        Save Candidate Files to Your Local Drive ({candidateLocalDocs.length})
                                      </p>
                                      <p className="text-[11px] text-[#646469] mt-0.5">
                                        Files remain only on your PC/shared folder to keep your localhost/server lightweight.
                                      </p>
                                    </div>

                                    <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        disabled={savingToLocalDrive}
                                        onClick={() => void saveAllDocsToLocalFolder(false)}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-white bg-[#2C2C31] hover:bg-[#1E1E22] rounded-lg cursor-pointer disabled:opacity-60"
                                      >
                                        <FolderOpen className="w-3.5 h-3.5 text-[#FF6900]" />
                                        {savingToLocalDrive
                                          ? 'Saving...'
                                          : localBaseDirHandle
                                            ? `Save to "${localBaseDirHandle.name}"`
                                            : 'Select "CV Pipeline" Folder & Save'}
                                      </button>
                                      {localBaseDirHandle && (
                                        <button
                                          type="button"
                                          disabled={savingToLocalDrive}
                                          onClick={() => void saveAllDocsToLocalFolder(true)}
                                          className="px-2.5 py-1.5 text-[11px] font-semibold text-[#323233] bg-white hover:bg-[#EEEEEE] border border-[#E3E3E3] rounded-lg cursor-pointer"
                                        >
                                          Change Folder
                                        </button>
                                      )}
                                    </div>
                                  </div>

                                  <label className="inline-flex items-center gap-2 text-[11px] text-[#323233] cursor-pointer select-none">
                                    <input
                                      type="checkbox"
                                      checked={organizeLocalSubfolders}
                                      onChange={(e) => setOrganizeLocalSubfolders(e.target.checked)}
                                      className="rounded border-[#E3E3E3] accent-[#FF6900]"
                                    />
                                    <span>
                                      Create Department (if missing) &amp; Candidate folder:{' '}
                                      <code className="px-1 py-0.5 bg-white border border-[#E3E3E3] rounded font-mono text-[10px]">
                                        {sanitizeFolderSegment(getPrimaryDepartment(formState.departments)) || '<Department>'}
                                        {'\\'}
                                        {sanitizeFolderSegment(formState.candidateName) || '<Candidate Name>'}
                                      </code>{' '}
                                      (Resume file + <code className="font-mono text-[10px]">\Documents</code> folder)
                                    </span>
                                  </label>

                                  <div className="divide-y divide-[#E3E3E3] bg-white border border-[#E3E3E3] rounded-lg overflow-hidden">
                                    {candidateLocalDocs.map((docItem) => (
                                      <div
                                        key={docItem.id}
                                        className="px-3 py-2 flex flex-wrap items-center justify-between gap-2"
                                      >
                                        <div className="flex items-center gap-2 min-w-0">
                                          <FileText className="w-3.5 h-3.5 text-[#C84D00] shrink-0" />
                                          <span className="font-medium text-[#111111] truncate max-w-[240px]">
                                            {docItem.file.name}
                                          </span>
                                          <span className="text-[10px] font-mono text-[#646469] shrink-0">
                                            {formatFileSizeKb(docItem.file.size)}
                                          </span>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setCandidateLocalDocs((prev) =>
                                                prev.map((d) =>
                                                  d.id === docItem.id
                                                    ? {
                                                        ...d,
                                                        role: d.role === 'resume' ? 'document' : 'resume',
                                                      }
                                                    : d
                                                )
                                              )
                                            }
                                            title="Click to switch between Resume file and Documents subfolder"
                                            className={`px-1.5 py-0.5 text-[10px] font-semibold rounded border shrink-0 cursor-pointer ${
                                              docItem.role === 'resume'
                                                ? 'bg-[#FFF4ED] text-[#C84D00] border-[#FFD2B3]'
                                                : 'bg-[#F6F6F6] text-[#646469] border-[#E3E3E3]'
                                            }`}
                                          >
                                            {docItem.role === 'resume'
                                              ? 'Resume / CV (Root)'
                                              : 'Document (\\Documents)'}
                                          </button>
                                          {docItem.savedLocation && (
                                            <span className="text-[10px] font-semibold text-[#15803D] truncate max-w-[180px]">
                                              ✓ {docItem.savedLocation}
                                            </span>
                                          )}
                                        </div>

                                        <div className="flex items-center gap-1.5 shrink-0">
                                          <button
                                            type="button"
                                            onClick={() => openQueuedDocPreview(docItem)}
                                            className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold text-[#18181B] bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] rounded cursor-pointer"
                                            title={
                                              docItem.role === 'resume'
                                                ? 'Pop open resume preview'
                                                : 'Preview this file'
                                            }
                                          >
                                            <Eye className="w-3 h-3 text-[#C84D00]" />
                                            {docItem.role === 'resume' ? 'Review' : 'Preview'}
                                          </button>
                                          {isParseableResumeFile(docItem.file) &&
                                            docItem.role !== 'resume' && (
                                              <button
                                                type="button"
                                                disabled={resumeParsing}
                                                onClick={() => {
                                                  setCandidateLocalDocs((prev) =>
                                                    prev.map((d) => ({
                                                      ...d,
                                                      role: d.id === docItem.id ? 'resume' : 'document',
                                                    }))
                                                  );
                                                  void parseSingleResumeFile(docItem.file);
                                                }}
                                                className="px-2 py-1 text-[10px] font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] rounded cursor-pointer"
                                                title="Parse this file as the candidate Resume / CV"
                                              >
                                                Parse as CV
                                              </button>
                                            )}
                                          <button
                                            type="button"
                                            onClick={() => void saveSingleDocToLocal(docItem)}
                                            className="px-2 py-1 text-[10px] font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#EEEEEE] border border-[#E3E3E3] rounded cursor-pointer"
                                            title="Save this file directly to your PC"
                                          >
                                            Save File
                                          </button>
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setCandidateLocalDocs((prev) =>
                                                prev.filter((d) => d.id !== docItem.id)
                                              )
                                            }
                                            aria-label={`Remove ${docItem.file.name}`}
                                            className="p-1 text-[#646469] hover:text-[#B91C1C] cursor-pointer"
                                          >
                                            <X className="w-3.5 h-3.5" />
                                          </button>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </>
                              )}

                              {localSaveNotice && (
                                <p className="text-[11px] font-medium text-[#15803D] bg-[#F0FDF4] border border-[#BBF7D0] px-2.5 py-1.5 rounded-lg">
                                  {localSaveNotice}
                                </p>
                              )}

                              {formState.candidateName.trim() && (
                                <div className="pt-1 flex flex-wrap items-center justify-between gap-2 border-t border-[#E3E3E3]/80">
                                  <div className="flex items-center gap-1.5 min-w-0 text-[11px]">
                                    <span className="font-semibold text-[#646469] shrink-0">
                                      CV Pipeline Folder:
                                    </span>
                                    <code className="px-1.5 py-0.5 bg-white border border-[#E3E3E3] rounded font-mono text-[10px] text-[#111111] truncate max-w-[360px]">
                                      {buildCVPipelineFolderPath(
                                        getPrimaryDepartment(formState.departments),
                                        formState.candidateName
                                      )}
                                    </code>
                                  </div>
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const p = buildCVPipelineFolderPath(
                                          getPrimaryDepartment(formState.departments),
                                          formState.candidateName
                                        );
                                        navigator.clipboard?.writeText(p).then(() => {
                                          setCopiedUncPath(true);
                                          setTimeout(() => setCopiedUncPath(false), 2000);
                                        });
                                      }}
                                      className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-semibold text-[#323233] bg-white hover:bg-[#EEEEEE] border border-[#E3E3E3] rounded cursor-pointer"
                                    >
                                      {copiedUncPath ? (
                                        <Check className="w-3 h-3 text-[#15803D]" />
                                      ) : (
                                        <Copy className="w-3 h-3" />
                                      )}
                                      {copiedUncPath ? 'Copied' : 'Copy Path'}
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      )}

                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
                      {sectionCols.map((col) => renderFieldInput(col))}
                    </div>

                    {/* Auto-Summed Package Helper for Final Offer */}
                    {section === 'Final Offer' && (
                      <div className="p-3.5 bg-[#FFF4ED] border border-[#FFD2B3] rounded-lg flex items-center justify-between">
                        <div>
                          <p className="text-xs font-semibold text-[#111111]">
                            Calculated Total Monthly Package
                          </p>
                          <p className="text-[11px] text-[#746661]">
                            Basic Salary + Housing + Transportation + Food + Other Allowance
                          </p>
                        </div>
                        <p className="font-mono text-lg font-extrabold text-[#C84D00] tabular-nums">
                          {totalMonthlyPackage.toLocaleString(undefined, {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </p>
                      </div>
                    )}

                    {/* Mobilization Handoff Panel for Mobilization Status */}
                    {section === 'Mobilization Status' && editingRecord && (
                      <div
                        className={`p-4 border rounded-lg space-y-3 ${
                          isPendingMobilizationApproval(editingRecord)
                            ? 'bg-[#FFFBEB] border-[#FCD34D]'
                            : 'bg-[#F8FAFC] border-[#DCE2EC]'
                        }`}
                      >
                        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                          <div>
                            <p className="text-xs font-bold text-[#0F172A] flex items-center gap-1.5">
                              {isPendingMobilizationApproval(editingRecord) && (
                                <Clock className="w-3.5 h-3.5 text-[#B45309]" />
                              )}
                              {isPendingMobilizationApproval(editingRecord)
                                ? 'Department Mobilization Request — Pending Recruitment Approval'
                                : 'Mobilization Handoff to Underprocess'}
                            </p>
                            <p className="text-[11px] text-[#64748B] mt-0.5">
                              {editingRecord.mobilizedCandidateId
                                ? 'This candidate has already been mobilized into the Underprocess pipeline.'
                                : isPendingMobilizationApproval(editingRecord)
                                  ? 'Approve to create the linked Underprocess candidate record and move this candidate into the department Underprocess pipeline, or decline to keep in CV Tracker.'
                                  : 'Creates a linked Underprocess candidate record atomically and stamps Proceed to Mobilization + Process Date.'}
                            </p>
                          </div>

                          {editingRecord.mobilizedCandidateId ? (
                            <button
                              type="button"
                              onClick={() => {
                                setModalOpen(false);
                                onNavigateToUnderprocess?.(editingRecord.mobilizedCandidateId);
                              }}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#15803D] bg-[#F0FDF4] border border-[#BBF7D0] hover:bg-[#DCFCE7] rounded-lg cursor-pointer shrink-0"
                            >
                              Open in Underprocess
                              <ExternalLink className="w-3.5 h-3.5" />
                            </button>
                          ) : (
                            permissions.canTransferCandidate &&
                            !confirmMobilize && (
                              <div className="flex items-center gap-2 shrink-0">
                                {isPendingMobilizationApproval(editingRecord) && (
                                  <button
                                    type="button"
                                    disabled={processingApprovalId === editingRecord.id || mobilizing}
                                    onClick={() => {
                                      void handleDeclineMobilizeRequest(editingRecord);
                                      setModalOpen(false);
                                      setEditingRecord(null);
                                    }}
                                    className="inline-flex items-center gap-1 px-3 py-2 text-xs font-semibold text-[#B91C1C] bg-white border border-[#FECACA] hover:bg-[#FEF2F2] rounded-lg cursor-pointer disabled:opacity-50"
                                  >
                                    <X className="w-3.5 h-3.5" />
                                    Decline Request
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => setConfirmMobilize(true)}
                                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg cursor-pointer shrink-0"
                                >
                                  <ArrowRightCircle className="w-4 h-4" />
                                  {isPendingMobilizationApproval(editingRecord)
                                    ? 'Approve & Mobilize'
                                    : 'Mobilize to Underprocess'}
                                </button>
                              </div>
                            )
                          )}
                        </div>

                        {confirmMobilize && !editingRecord.mobilizedCandidateId && (
                          <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg space-y-2">
                            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                              <p className="text-xs text-[#92400E] font-medium">
                                Confirm mobilization of <strong>{editingRecord.candidateName}</strong>{' '}
                                into Underprocess? Folder transfers to{' '}
                                <code className="font-mono text-[11px] bg-white px-1 py-0.5 rounded border border-[#FDE68A]">
                                  4. Mobilization\{getPrimaryDepartment(editingRecord.departments) || 'General'}\{editingRecord.candidateName}
                                </code>{' '}
                                with all 9 mobilization subfolders.
                              </p>
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  disabled={mobilizing}
                                  onClick={() => setConfirmMobilize(false)}
                                  className="px-3 py-1.5 text-xs font-semibold text-[#475569] bg-white border border-[#CBD5E1] rounded-md cursor-pointer"
                                >
                                  Cancel
                                </button>
                                <button
                                  type="button"
                                  disabled={mobilizing}
                                  onClick={() => void handleMobilize(editingRecord)}
                                  className="px-3 py-1.5 text-xs font-semibold text-white bg-[#15803D] hover:bg-[#166534] rounded-md cursor-pointer disabled:opacity-60"
                                >
                                  {mobilizing ? 'Mobilizing...' : 'Confirm Mobilize'}
                                </button>
                              </div>
                            </div>
                            <div className="pt-1 border-t border-[#FDE68A]">
                              <span className="text-[10px] text-[#78350F]">
                                Subfolders: {UNDERPROCESS_CANDIDATE_SUBFOLDERS.join(', ')}
                              </span>
                            </div>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Quick bridge to log Department / Client outcome into Lineup History */}
                    {(section === 'Department Status' || section === 'Client Status') &&
                      editingRecord &&
                      permissions.canEditCandidate && (
                        <div className="p-3 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                          <p className="text-[11px] text-[#323233]">
                            Need to record this {section === 'Department Status' ? 'department' : 'client'}{' '}
                            lineup or rejection reason before assigning another department?
                          </p>
                          <button
                            type="button"
                            onClick={() => {
                              setShowAllSections(false);
                              setActiveSection('Lineup History');
                              openNewLineupForm(true);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-semibold text-[#111111] bg-white hover:bg-[#FFF4ED] hover:text-[#C84D00] border border-[#E3E3E3] rounded-md whitespace-nowrap shrink-0 cursor-pointer"
                          >
                            <History className="w-3.5 h-3.5 text-[#C84D00]" />
                            Log Outcome to Lineup History
                          </button>
                        </div>
                      )}
                  </section>
                );
              })}

              {/* Lineup History Section (Cross-Department & Client Rejection Log) */}
              {(activeSection === 'Lineup History' || showAllSections) && (
                <section className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E3E3E3] pb-2">
                    <div>
                      <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[#111111]">
                        Lineup History
                      </h4>
                      <p className="text-[11px] text-[#646469] mt-0.5">
                        Track past department and client lineups with rejection reasons so recruitment
                        and other departments can decide whether to re-lineup this candidate.
                      </p>
                    </div>
                    {editingRecord && (
                      <span className="text-[11px] text-[#646469] font-mono tabular-nums">
                        {activeCandidateLineups.length} {activeCandidateLineups.length === 1 ? 'entry' : 'entries'}
                      </span>
                    )}
                  </div>

                  {!editingRecord ? (
                    <div className="p-5 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg text-center space-y-1.5">
                      <p className="text-xs font-bold text-[#111111]">
                        Save this candidate record first to log Lineup History
                      </p>
                      <p className="text-[11px] text-[#646469] max-w-md mx-auto">
                        Once created in CV Tracker, you can record every department and client lineup,
                        interview result, and rejection reason here.
                      </p>
                    </div>
                  ) : (
                    <>
                      {/* Cross-Department Decision Summary */}
                      {(() => {
                        const rejectedList = activeCandidateLineups.filter(
                          (e) => e.outcome === 'Rejected'
                        );
                        const selectedOrActiveCount = activeCandidateLineups.filter(
                          (e) =>
                            e.outcome === 'Lined Up' ||
                            e.outcome === 'Shortlisted' ||
                            e.outcome === 'Interview Scheduled' ||
                            e.outcome === 'Selected'
                        ).length;
                        const latestRejection = rejectedList[0];

                        return (
                          <div className="p-4 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg space-y-2.5">
                            <div className="flex flex-wrap items-center justify-between gap-3">
                              <div className="flex flex-wrap items-center gap-4 text-xs">
                                <div>
                                  <span className="text-[#646469]">Total Lineups: </span>
                                  <strong className="font-mono tabular-nums text-[#111111]">
                                    {activeCandidateLineups.length}
                                  </strong>
                                </div>
                                <span aria-hidden="true" className="text-[#D4D4D8]">·</span>
                                <div>
                                  <span className="text-[#646469]">Rejected: </span>
                                  <strong
                                    className={`font-mono tabular-nums ${
                                      rejectedList.length > 0 ? 'text-[#B91C1C]' : 'text-[#111111]'
                                    }`}
                                  >
                                    {rejectedList.length}
                                  </strong>
                                </div>
                                <span aria-hidden="true" className="text-[#D4D4D8]">·</span>
                                <div>
                                  <span className="text-[#646469]">Active / Selected: </span>
                                  <strong className="font-mono tabular-nums text-[#15803D]">
                                    {selectedOrActiveCount}
                                  </strong>
                                </div>
                              </div>

                              {(permissions.canEditCandidate || isDepartmentOnlyUser) && !lineupFormOpen && (
                                <div className="flex flex-wrap items-center gap-2">
                                  {!isDepartmentOnlyUser &&
                                    (formState.departments ||
                                      formState.recruitmentInterviewSendCvTo ||
                                      formState.interviewStatusClient ||
                                      formState.interviewStatusDept) && (
                                      <button
                                        type="button"
                                        onClick={() => openNewLineupForm(true)}
                                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#323233] bg-white hover:bg-[#FFF4ED] hover:text-[#C84D00] border border-[#E3E3E3] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                                      >
                                        Capture Current ({formState.departments || 'Dept'})
                                      </button>
                                    )}
                                  <button
                                    type="button"
                                    onClick={() => openNewLineupForm(false)}
                                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg whitespace-nowrap shrink-0 cursor-pointer"
                                  >
                                    <Plus className="w-3.5 h-3.5" />
                                    Add Lineup Entry
                                  </button>
                                </div>
                              )}
                            </div>

                            {latestRejection && (
                              <div className="pt-2 border-t border-[#E3E3E3] flex items-start gap-2 text-xs text-[#7F1D1D]">
                                <Ban className="w-3.5 h-3.5 text-[#B91C1C] shrink-0 mt-0.5" />
                                <p className="leading-relaxed">
                                  <strong>Latest Rejection ({latestRejection.department}</strong>
                                  {latestRejection.clientName && (
                                    <strong> · {latestRejection.clientName}</strong>
                                  )}
                                  <strong>):</strong>{' '}
                                  {latestRejection.rejectionReason || 'No reason specified'}
                                </p>
                              </div>
                            )}
                          </div>
                        );
                      })()}

                      {/* Inline Add / Edit Lineup Form */}
                      {lineupFormOpen && (
                        <div className="p-4 bg-white border border-[#FFD2B3] rounded-lg space-y-3.5">
                          <div className="flex items-center justify-between border-b border-[#F0F0F0] pb-2">
                            <h5 className="text-xs font-bold text-[#111111]">
                              {editingLineupId ? 'Edit Lineup History Entry' : 'Log Department / Client Lineup'}
                            </h5>
                            <button
                              type="button"
                              onClick={resetLineupFormState}
                              disabled={savingLineup}
                              className="text-xs font-semibold text-[#646469] hover:text-[#111111] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                            <div>
                              <label
                                htmlFor="lineup-dept-input"
                                className="block text-[11px] font-semibold text-[#334155] mb-1"
                              >
                                Department <span className="text-[#DC2626]">*</span>
                              </label>
                              {isDepartmentOnlyUser ? (
                                <input
                                  type="text"
                                  disabled
                                  value={lineupDepartment || profile?.department || ''}
                                  className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg text-[#111111] font-semibold cursor-not-allowed"
                                />
                              ) : (
                                renderDroplistControl({
                                  id: 'lineup-dept-input',
                                  fieldKey: 'lineup_department',
                                  value: lineupDepartment,
                                  options: datalistMap.departments ?? [],
                                  placeholder: 'Select Department...',
                                  allowCustom: false,
                                  onChange: setLineupDepartment,
                                })
                              )}
                            </div>

                            <div>
                              <label
                                htmlFor="lineup-client-input"
                                className="block text-[11px] font-semibold text-[#334155] mb-1"
                              >
                                Client / Project
                              </label>
                              <ClientProjectSelectInput
                                id="lineup-client-input"
                                value={lineupClientName}
                                options={clientProjectOptions}
                                placeholder="Select Client / Project..."
                                onChange={setLineupClientName}
                              />
                            </div>

                            <div>
                              <label
                                htmlFor="lineup-position-input"
                                className="block text-[11px] font-semibold text-[#334155] mb-1"
                              >
                                Position Lined Up For
                              </label>
                              {renderDroplistControl({
                                id: 'lineup-position-input',
                                fieldKey: 'lineup_position',
                                value: lineupPosition,
                                options: datalistMap.positionApplied ?? [],
                                placeholder: 'Select Position...',
                                customPlaceholder: 'e.g. Welding Inspector',
                                onChange: setLineupPosition,
                              })}
                            </div>

                            <div>
                              <label
                                htmlFor="lineup-date-input"
                                className="block text-[11px] font-semibold text-[#334155] mb-1"
                              >
                                Lineup Date <span className="text-[#DC2626]">*</span>
                              </label>
                              <input
                                id="lineup-date-input"
                                type="date"
                                value={lineupDate}
                                onChange={(e) => setLineupDate(e.target.value)}
                                className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg font-mono focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                              />
                            </div>

                            <div>
                              <label
                                htmlFor="lineup-outcome-select"
                                className="block text-[11px] font-semibold text-[#334155] mb-1"
                              >
                                Outcome / Status <span className="text-[#DC2626]">*</span>
                              </label>
                              <select
                                id="lineup-outcome-select"
                                value={lineupOutcome}
                                onChange={(e) => setLineupOutcome(e.target.value as CVLineupOutcome)}
                                className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                              >
                                {CV_LINEUP_OUTCOMES.map((out) => (
                                  <option key={out} value={out}>
                                    {out}
                                  </option>
                                ))}
                              </select>
                            </div>
                          </div>

                          <div>
                            <label
                              htmlFor="lineup-rejection-reason"
                              className="block text-[11px] font-semibold text-[#334155] mb-1"
                            >
                              Reason of Rejection{' '}
                              {lineupOutcome === 'Rejected' && (
                                <span className="text-[#DC2626]">*</span>
                              )}
                            </label>
                            <textarea
                              id="lineup-rejection-reason"
                              rows={2}
                              value={lineupRejectionReason}
                              onChange={(e) => setLineupRejectionReason(e.target.value)}
                              onBlur={(e) => {
                                const formatted = capitalizeUserTextOnCommit(e.target.value);
                                if (formatted !== e.target.value) setLineupRejectionReason(formatted);
                              }}
                              placeholder="e.g. Rejected by TSS client due to rate expectation or missing CBT/offshore experience..."
                              className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg capitalize focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                            />
                          </div>

                          <div>
                            <label
                              htmlFor="lineup-remarks"
                              className="block text-[11px] font-semibold text-[#334155] mb-1"
                            >
                              Notes for Recruitment / Other Departments
                            </label>
                            <textarea
                              id="lineup-remarks"
                              rows={2}
                              value={lineupRemarks}
                              onChange={(e) => setLineupRemarks(e.target.value)}
                              onBlur={(e) => {
                                const formatted = capitalizeUserTextOnCommit(e.target.value);
                                if (formatted !== e.target.value) setLineupRemarks(formatted);
                              }}
                              placeholder="Optional feedback on candidate availability, salary expectation, or suitability for another client..."
                              className="w-full px-3 py-2 text-xs bg-white border border-[#E3E3E3] rounded-lg capitalize focus:outline-none focus:ring-2 focus:ring-[#FF6900]/20 focus:border-[#FF6900]"
                            />
                          </div>

                          {!editingLineupId && !isDepartmentOnlyUser && (
                            <label className="inline-flex items-center gap-2 text-xs text-[#323233] cursor-pointer select-none">
                              <input
                                type="checkbox"
                                checked={lineupUpdateActiveDept}
                                onChange={(e) => setLineupUpdateActiveDept(e.target.checked)}
                                className="rounded border-[#E3E3E3] accent-[#FF6900]"
                              />
                              <span>
                                Also update candidate&apos;s active Department &amp; Position Applied to this lineup
                              </span>
                            </label>
                          )}

                          <div className="flex items-center justify-end gap-2 pt-1">
                            <button
                              type="button"
                              disabled={savingLineup}
                              onClick={resetLineupFormState}
                              className="px-3.5 py-2 text-xs font-semibold text-[#646469] bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={savingLineup}
                              onClick={() => void handleSaveLineupEntry()}
                              className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-60"
                            >
                              {savingLineup && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                              {editingLineupId ? 'Update Entry' : 'Save Lineup Entry'}
                            </button>
                          </div>
                        </div>
                      )}

                      {/* Chronological Lineup History List */}
                      {activeCandidateLineups.length === 0 ? (
                        <div className="py-10 px-4 border border-dashed border-[#E3E3E3] rounded-lg text-center space-y-2">
                          <p className="text-xs font-semibold text-[#111111]">
                            No lineup history recorded yet for {editingRecord.candidateName}
                          </p>
                          <p className="text-[11px] text-[#646469] max-w-md mx-auto">
                            Log each department and client lineup here—along with any rejection reason—so
                            other departments know the candidate&apos;s history before lining them up.
                          </p>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {activeCandidateLineups.map((entry) => {
                            const isRejected = entry.outcome === 'Rejected' || entry.outcome === 'Backed Out';
                            const isSelected = entry.outcome === 'Selected';

                            return (
                              <div
                                key={entry.id}
                                className="p-4 bg-white border border-[#E3E3E3] rounded-lg space-y-2"
                              >
                                <div className="flex flex-wrap items-start justify-between gap-2">
                                  <div className="space-y-1 min-w-0">
                                    <div className="flex flex-wrap items-center gap-2 text-xs">
                                      <span className="font-bold text-[#111111]">
                                        {entry.department}
                                      </span>
                                      {entry.clientName && (
                                        <>
                                          <span aria-hidden="true" className="text-[#CBD5E1]">/</span>
                                          <span className="font-semibold text-[#323233]">
                                            {entry.clientName}
                                          </span>
                                        </>
                                      )}
                                      {entry.positionApplied && (
                                        <>
                                          <span aria-hidden="true" className="text-[#CBD5E1]">·</span>
                                          <span className="text-[#646469]">{entry.positionApplied}</span>
                                        </>
                                      )}
                                    </div>

                                    <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#646469]">
                                      <span className="font-mono tabular-nums">{entry.lineupDate}</span>
                                      {entry.linedUpByName && (
                                        <>
                                          <span aria-hidden="true">·</span>
                                          <span>Logged by {entry.linedUpByName}</span>
                                        </>
                                      )}
                                    </div>
                                  </div>

                                  <div className="flex items-center gap-2.5 shrink-0">
                                    <span
                                      className={`inline-flex items-center gap-1 text-xs font-bold ${getLineupOutcomeLabelColor(
                                        entry.outcome
                                      )}`}
                                    >
                                      {isRejected ? (
                                        <Ban className="w-3.5 h-3.5" />
                                      ) : isSelected ? (
                                        <CheckCircle2 className="w-3.5 h-3.5" />
                                      ) : (
                                        <AlertCircle className="w-3.5 h-3.5" />
                                      )}
                                      {entry.outcome}
                                    </span>

                                    {((!isDepartmentOnlyUser && permissions.canEditCandidate) ||
                                      (isDepartmentOnlyUser &&
                                        matchesDepartmentScope(entry.department, userDept))) && (
                                      <button
                                        type="button"
                                        onClick={() => openEditLineupForm(entry)}
                                        className="px-2 py-1 text-[11px] font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#FFF4ED] hover:text-[#C84D00] border border-[#E3E3E3] rounded cursor-pointer"
                                      >
                                        Edit
                                      </button>
                                    )}

                                    {!isDepartmentOnlyUser && permissions.canDeleteRecords && (
                                      <>
                                        {confirmDeleteLineupId === entry.id ? (
                                          <div className="inline-flex items-center gap-1.5 bg-[#FEF2F2] border border-[#FECACA] px-2 py-0.5 rounded">
                                            <button
                                              type="button"
                                              disabled={deletingLineupId === entry.id}
                                              onClick={() => void handleDeleteLineupEntry(entry)}
                                              className="text-[11px] font-semibold text-[#B91C1C] hover:underline cursor-pointer"
                                            >
                                              {deletingLineupId === entry.id ? 'Removing...' : 'Confirm'}
                                            </button>
                                            <button
                                              type="button"
                                              onClick={() => setConfirmDeleteLineupId(null)}
                                              className="text-[11px] text-[#646469] hover:text-[#111111] cursor-pointer"
                                            >
                                              Cancel
                                            </button>
                                          </div>
                                        ) : (
                                          <button
                                            type="button"
                                            onClick={() => setConfirmDeleteLineupId(entry.id)}
                                            aria-label={`Delete ${entry.department} lineup entry`}
                                            className="p-1 text-[#646469] hover:text-[#B91C1C] cursor-pointer"
                                          >
                                            <Trash2 className="w-3.5 h-3.5" />
                                          </button>
                                        )}
                                      </>
                                    )}
                                  </div>
                                </div>

                                {entry.rejectionReason && (
                                  <div className="p-2.5 bg-[#FEF2F2] border border-[#FECACA] rounded-md text-xs text-[#7F1D1D]">
                                    <span className="font-bold">Reason of Rejection: </span>
                                    <span>{entry.rejectionReason}</span>
                                  </div>
                                )}

                                {entry.remarks && (
                                  <p className="text-xs text-[#646469] leading-relaxed">
                                    <span className="font-semibold text-[#323233]">Remarks: </span>
                                    {entry.remarks}
                                  </p>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}
                </section>
              )}
            </div>

            {/* Prompt to add Resume & Documents before saving new CV record */}
            {promptDocsBeforeSave && candidateLocalDocs.length === 0 && (
              <div className="px-6 py-3 bg-[#FFF4ED] border-t border-[#FFD2B3] flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2.5">
                <div className="text-xs text-[#7C2D12]">
                  <p className="font-bold">Add Candidate Resume &amp; Supporting Documents?</p>
                  <p className="text-[11px] mt-0.5">
                    Attach the Resume file and Documents to save under{' '}
                    <code className="font-mono">
                      {buildCVPipelineFolderPath(
                        getPrimaryDepartment(formState.departments),
                        formState.candidateName
                      )}
                    </code>
                    .
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => {
                      setPromptDocsBeforeSave(false);
                      resumeInputRef.current?.click();
                    }}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5" />
                    Add Resume
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setPromptDocsBeforeSave(false);
                      extraDocsInputRef.current?.click();
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold text-[#323233] bg-white hover:bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg cursor-pointer"
                  >
                    <FilePlus2 className="w-3.5 h-3.5 text-[#C84D00]" />
                    + Documents
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleSave(true)}
                    className="px-3 py-1.5 text-xs font-semibold text-[#646469] hover:text-[#111111] bg-white border border-[#E3E3E3] rounded-lg cursor-pointer"
                  >
                    Save Without Files
                  </button>
                </div>
              </div>
            )}

            {/* Modal Footer */}
            <div className="px-6 py-3.5 bg-[#F6F6F6] border-t border-[#E3E3E3] flex flex-wrap items-center justify-between gap-3">
              <div>
                {!isDepartmentOnlyUser && editingRecord && permissions.canDeleteRecords && (
                  <>
                    {!confirmDelete ? (
                      <button
                        type="button"
                        onClick={() => setConfirmDelete(true)}
                        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#B91C1C] hover:bg-[#FEF2F2] rounded-lg cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Delete Record
                      </button>
                    ) : (
                      <div className="inline-flex items-center gap-2 bg-[#FEF2F2] border border-[#FECACA] px-3 py-1.5 rounded-lg">
                        <span className="text-xs font-semibold text-[#991B1B]">
                          Delete permanently?
                        </span>
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() => void handleDelete()}
                          className="px-2.5 py-1 text-[11px] font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded cursor-pointer disabled:opacity-60"
                        >
                          {deleting ? 'Deleting...' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          disabled={deleting}
                          onClick={() => setConfirmDelete(false)}
                          className="px-2 py-1 text-[11px] font-semibold text-[#646469] hover:text-[#111111] cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={saving || mobilizing || deleting}
                  className="px-4 py-2 text-xs font-semibold text-[#646469] bg-white border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
                >
                  {isDepartmentOnlyUser ? 'Close' : 'Cancel'}
                </button>
                {!isDepartmentOnlyUser &&
                  (editingRecord ? permissions.canEditCandidate : permissions.canCreateCandidate) && (
                    <button
                      type="button"
                      disabled={saving || mobilizing || deleting}
                      onClick={() => void handleSave()}
                      className="px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-60"
                    >
                      {saving
                        ? 'Saving...'
                        : editingRecord
                          ? 'Save Changes'
                          : 'Create CV Record'}
                    </button>
                  )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Candidate Folder Pop-up Modal (Check Supporting Documents & Windows Shared Folder) */}
      <CandidateFolderModal
        isOpen={Boolean(folderTarget)}
        candidateName={folderTarget?.candidateName || ''}
        department={getPrimaryDepartment(folderTarget?.departments)}
        positionApplied={folderTarget?.positionApplied}
        saltNumber={folderTarget?.saltNumber}
        docs={folderDocs}
        loading={folderLoading}
        canEdit={!isDepartmentOnlyUser && permissions.canEditCandidate}
        localBaseDirName={localBaseDirHandle?.name ?? null}
        savingToLocalDrive={savingToLocalDrive}
        baseMode="cv_pipeline"
        onClose={() => {
          setFolderTarget(null);
          setFolderDocs([]);
        }}
        onPreviewDoc={(docItem) => {
          if (!folderTarget) return;
          setPreviewTarget({
            record: folderTarget,
            candidateName: folderTarget.candidateName,
            positionApplied: folderTarget.positionApplied,
            department: folderTarget.departments,
            saltNumber: folderTarget.saltNumber,
            mode: docItem.role,
            file: docItem.blob,
            fileName: docItem.fileName,
            loading: false,
          });
        }}
        onUploadDocs={async (files) => {
          if (!folderTarget) return;
          const fileList = Array.from(files);
          let updated = await appendCandidateLocalDocuments(folderTarget.id, fileList);
          let diskStatus = '';
          const activeDir = localBaseDirHandle || (await loadCVPipelineBaseDirHandle());
          if (activeDir && !isEmbeddedInIframe()) {
            if (!localBaseDirHandle) setLocalBaseDirHandle(activeDir);
            try {
              const granted = await ensureDirPermission(activeDir, 'readwrite', true);
              if (granted) {
                const { documentsLabel } = await writeCVPipelineDocsToLocalDir({
                  baseHandle: activeDir,
                  department: getPrimaryDepartment(folderTarget.departments),
                  candidateName: folderTarget.candidateName,
                  organizeSubfolders: true,
                  docs: fileList.map((file) => ({ file, role: 'document' as const })),
                });
                const withLoc = updated.map((d) => ({
                  id: d.id,
                  file: storedDocToFile(d),
                  role: d.role,
                  savedLocation: fileList.some((f) => f.name === d.fileName && f.size === d.size)
                    ? `Saved in ${documentsLabel}`
                    : d.savedLocation,
                }));
                await replaceCandidateLocalFiles(folderTarget.id, withLoc);
                updated = await getCandidateLocalFiles(folderTarget.id);
                diskStatus = ` and written to ${documentsLabel}`;
              }
            } catch {
              diskStatus = ' (cached in browser — click Save to folder to retry)';
            }
          }
          setFolderDocs(updated);
          if (editingRecord?.id === folderTarget.id) {
            setCandidateLocalDocs(
              updated.map((d) => ({
                id: d.id,
                file: storedDocToFile(d),
                role: d.role,
                savedLocation: d.savedLocation || 'Saved locally on this browser',
              }))
            );
          }
          await refreshDocSummaryMap();
          notify(
            'success',
            `Added ${files.length} file${files.length === 1 ? '' : 's'} to ${folderTarget.candidateName}'s folder${diskStatus}.`
          );
        }}
        onSetAsResume={async (docId) => {
          if (!folderTarget) return;
          const updated = await setCandidateDocAsResume(folderTarget.id, docId);
          setFolderDocs(updated);
          if (editingRecord?.id === folderTarget.id) {
            setCandidateLocalDocs(
              updated.map((d) => ({
                id: d.id,
                file: storedDocToFile(d),
                role: d.role,
                savedLocation: d.savedLocation || 'Saved locally on this browser',
              }))
            );
          }
          await refreshDocSummaryMap();
          notify('success', 'Updated primary Resume / CV for this candidate.');
        }}
        onRemoveDoc={async (docId) => {
          if (!folderTarget) return;
          await deleteSingleCandidateLocalDoc(docId);
          const updated = await getCandidateLocalFiles(folderTarget.id);
          setFolderDocs(updated);
          if (editingRecord?.id === folderTarget.id) {
            setCandidateLocalDocs(
              updated.map((d) => ({
                id: d.id,
                file: storedDocToFile(d),
                role: d.role,
                savedLocation: d.savedLocation || 'Saved locally on this browser',
              }))
            );
          }
          await refreshDocSummaryMap();
        }}
        onSaveAllToLocalFolder={async (forcePickNew) => {
          if (!folderTarget) return;
          const mapped: CandidateLocalDoc[] = folderDocs.map((d) => ({
            id: d.id,
            file: storedDocToFile(d),
            role: d.role,
            savedLocation: d.savedLocation,
          }));
          await saveAllDocsToLocalFolder(
            forcePickNew,
            mapped,
            folderTarget.departments,
            folderTarget.candidateName
          );
        }}
        onScanLocalFolder={async () => {
          if (!folderTarget) return;
          const updated = await syncCandidateDocsFromConnectedFolder(folderTarget);
          setFolderDocs(updated);
          notify(
            'info',
            updated.length > 0
              ? `Synced ${updated.length} file${updated.length === 1 ? '' : 's'} from connected local folder.`
              : `No files found for ${folderTarget.candidateName} in connected local folder.`
          );
        }}
      />

      {/* Review Resume / Document Pop-up Viewer */}
      <ResumePreviewModal
        isOpen={Boolean(previewTarget)}
        candidateName={previewTarget?.candidateName || ''}
        positionApplied={previewTarget?.positionApplied}
        department={previewTarget?.department}
        saltNumber={previewTarget?.saltNumber}
        mode={previewTarget?.mode || 'resume'}
        file={previewTarget?.file ?? null}
        fileName={previewTarget?.fileName || ''}
        loading={Boolean(previewTarget?.loading)}
        canEdit={!isDepartmentOnlyUser && permissions.canEditCandidate}
        hasConnectedLocalFolder={!isDepartmentOnlyUser && Boolean(localBaseDirHandle)}
        onClose={() => setPreviewTarget(null)}
        onOpenCandidateFolder={
          previewTarget?.record
            ? () => {
                const rec = previewTarget.record!;
                setPreviewTarget(null);
                void openCandidateFolderForRecord(rec);
              }
            : undefined
        }
        onEvaluateFit={
          previewTarget?.file
            ? () => {
                setEvaluatorState({
                  open: true,
                  initialTab: 'evaluate',
                  record: previewTarget.record ?? undefined,
                  file: previewTarget.file,
                  fileName: previewTarget.fileName,
                  candidateName: previewTarget.candidateName,
                  positionApplied: previewTarget.positionApplied,
                  department: previewTarget.department,
                });
              }
            : undefined
        }
        onAttachOrReplaceFile={async (pickedFile) => {
          if (!previewTarget) return;
          if (previewTarget.record) {
            let savedLoc = 'Saved locally on this browser';
            let diskNote = '';
            const activeDir = localBaseDirHandle || (await loadCVPipelineBaseDirHandle());
            if (activeDir && !isEmbeddedInIframe()) {
              if (!localBaseDirHandle) setLocalBaseDirHandle(activeDir);
              try {
                const granted = await ensureDirPermission(activeDir, 'readwrite', true);
                if (granted) {
                  const { folderLabel } = await writeCVPipelineDocsToLocalDir({
                    baseHandle: activeDir,
                    department: getPrimaryDepartment(previewTarget.record.departments),
                    candidateName: previewTarget.record.candidateName,
                    organizeSubfolders: true,
                    docs: [{ file: pickedFile, role: 'resume' }],
                  });
                  savedLoc = `Saved in ${folderLabel}`;
                  diskNote = ` and saved into ${folderLabel}`;
                }
              } catch {
                diskNote = ' (cached in browser — open in full tab & save to folder to write on PC)';
              }
            }
            const saved = await addOrReplaceResumeLocalFile(
              previewTarget.record.id,
              pickedFile,
              savedLoc
            );
            await refreshDocSummaryMap();
            if (editingRecord?.id === previewTarget.record.id) {
              const allDocs = await getCandidateLocalFiles(previewTarget.record.id);
              setCandidateLocalDocs(
                allDocs.map((d) => ({
                  id: d.id,
                  file: storedDocToFile(d),
                  role: d.role,
                  savedLocation: d.savedLocation || 'Saved locally on this browser',
                }))
              );
            }
            if (folderTarget?.id === previewTarget.record.id) {
              setFolderDocs(await getCandidateLocalFiles(previewTarget.record.id));
            }
            setPreviewTarget((prev) =>
              prev
                ? {
                    ...prev,
                    mode: 'resume',
                    file: saved.blob,
                    fileName: saved.fileName,
                    loading: false,
                  }
                : prev
            );
            notify(
              'success',
              `Attached "${pickedFile.name}" for ${previewTarget.candidateName}${diskNote}.`
            );
          } else {
            appendCandidateLocalFiles([pickedFile], pickedFile);
            setPreviewTarget((prev) =>
              prev
                ? {
                    ...prev,
                    mode: 'resume',
                    file: pickedFile,
                    fileName: pickedFile.name,
                    loading: false,
                  }
                : prev
            );
          }
        }}
        onScanLocalFolder={
          previewTarget?.record && localBaseDirHandle
            ? async () => {
                const rec = previewTarget.record!;
                const synced = await syncCandidateDocsFromConnectedFolder(rec);
                const found =
                  synced.find((d) => d.role === 'resume') ||
                  synced.find((d) => isParseableResumeFile(storedDocToFile(d))) ||
                  null;
                if (found) {
                  setPreviewTarget((prev) =>
                    prev
                      ? {
                          ...prev,
                          file: found.blob,
                          fileName: found.fileName,
                          loading: false,
                        }
                      : prev
                  );
                  notify('success', `Loaded "${found.fileName}" from local folder.`);
                } else {
                  notify('info', `No resume file found for ${rec.candidateName} in connected folder.`);
                }
              }
            : undefined
        }
      />

      {/* Hide / Reject Candidate Reason Modal */}
      {hideModalRecord && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#111111]">
                {isDepartmentOnlyUser
                  ? hideModalMode === 'hide'
                    ? 'Hide Profile'
                    : 'Reject Candidate'
                  : 'Mark Not Suitable & Hide Profile'}
              </h3>
              <button
                type="button"
                onClick={() => setHideModalRecord(null)}
                className="p-1.5 text-[#64748B] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-[#64748B] leading-relaxed">
              {isDepartmentOnlyUser && hideModalMode === 'hide' ? (
                <>
                  Add required remarks before hiding{' '}
                  <strong className="text-[#111111]">{hideModalRecord.candidateName}</strong>.
                  Your remarks will be saved and the profile will be hidden from your active CV Tracker list.
                </>
              ) : (
                <>
                  Provide required rejection remarks for{' '}
                  <strong className="text-[#111111]">{hideModalRecord.candidateName}</strong>.{' '}
                  {isDepartmentOnlyUser
                    ? 'This rejection will be recorded in Lineup History and the candidate will be removed from your active CV Tracker.'
                    : 'This reason will be recorded in Final Remarks and the profile will be hidden from your active list.'}
                </>
              )}
            </p>
            <div>
              <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                {isDepartmentOnlyUser && hideModalMode === 'hide'
                  ? 'Remarks (Required)'
                  : 'Rejection Reason / Remarks'}{' '}
                <span className="text-[#DC2626]">*</span>
              </label>
              <textarea
                rows={3}
                value={hideReasonInput}
                onChange={(e) => setHideReasonInput(e.target.value)}
                placeholder={
                  isDepartmentOnlyUser && hideModalMode === 'hide'
                    ? 'Enter remarks explaining why this profile is being hidden...'
                    : 'Enter reason for rejection...'
                }
                className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
              />
            </div>
            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E3E3E3]">
              <button
                type="button"
                onClick={() => setHideModalRecord(null)}
                className="px-4 py-2 text-xs font-semibold text-[#323233] border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={hidingRecord || !hideReasonInput.trim()}
                onClick={() => void handleConfirmHideCandidate()}
                className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white rounded-lg cursor-pointer disabled:opacity-50 ${
                  isDepartmentOnlyUser && hideModalMode === 'hide'
                    ? 'bg-[#334155] hover:bg-[#1E293B]'
                    : 'bg-[#DC2626] hover:bg-[#B91C1C]'
                }`}
              >
                {hidingRecord && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                {isDepartmentOnlyUser
                  ? hideModalMode === 'hide'
                    ? 'Save & Hide Profile'
                    : 'Save & Reject'
                  : 'Confirm & Hide Profile'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Department Mobilization Approval Request Modal */}
      {mobilizeRequestRecord && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-bold text-[#111111]">
                Request Mobilization Approval
              </h3>
              <button
                type="button"
                onClick={() => setMobilizeRequestRecord(null)}
                className="p-1.5 text-[#64748B] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg flex items-start gap-2.5 text-xs text-[#92400E]">
              <Clock className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                Submitting a mobilization request for{' '}
                <strong className="text-[#78350F]">{mobilizeRequestRecord.candidateName}</strong>{' '}
                notifies Recruitment for approval. The candidate will appear in your{' '}
                <strong>Underprocess</strong> list once Recruitment approves the mobilization.
              </p>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                Mobilization Notes / Project Details (Optional)
              </label>
              <textarea
                rows={3}
                value={mobilizeRequestNotes}
                onChange={(e) => setMobilizeRequestNotes(e.target.value)}
                placeholder="e.g. Approved after department interview, target project, expected joining timeline..."
                className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E3E3E3]">
              <button
                type="button"
                disabled={submittingMobilizeRequest}
                onClick={() => setMobilizeRequestRecord(null)}
                className="px-4 py-2 text-xs font-semibold text-[#323233] border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingMobilizeRequest}
                onClick={() => void handleSubmitMobilizeRequest()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-50"
              >
                {submittingMobilizeRequest ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ArrowRightCircle className="w-3.5 h-3.5" />
                )}
                {submittingMobilizeRequest ? 'Submitting...' : 'Submit Mobilization Request'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Interview Line-Up Confirmation Modal (Department & Recruitment) */}
      {interviewLineupRecord && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[#111111]">
                  Line Up for Interview
                </h3>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  {interviewLineupRecord.candidateName}
                  {interviewLineupRecord.positionApplied
                    ? ` · ${interviewLineupRecord.positionApplied}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInterviewLineupRecord(null)}
                className="p-1.5 text-[#64748B] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 bg-[#FFF4ED] border border-[#FFD2B3] rounded-lg flex items-start gap-2.5 text-xs text-[#9A3412]">
              <Calendar className="w-4 h-4 text-[#C84D00] shrink-0 mt-0.5" />
              <p className="leading-relaxed">
                {isDepartmentOnlyUser
                  ? 'Confirm the interview type, mode, date, and time below. The candidate will move from CV Tracker to Candidate for Interview, and Recruitment will be notified to arrange the session.'
                  : 'Select Internal or Client Interview and confirm schedule details. The candidate will move out of active CV Tracker into Candidate for Interview while keeping full history.'}
              </p>
            </div>

            <CandidateAttachmentQuickBar
              record={interviewLineupRecord}
              docSummary={docSummaryMap[interviewLineupRecord.id]}
              onPreviewResume={(rec) => void openReviewResumeForRecord(rec)}
              onOpenFolderModal={(rec) =>
                void openCandidateFolderForRecord(rec, { allowWithoutLocalResume: true })
              }
            />

            <div className="space-y-3">
              {/* Interview Stage / Type */}
              <div>
                <label className="block text-[11px] font-semibold text-[#334155] mb-1.5">
                  Interview Type <span className="text-[#DC2626]">*</span>
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setInterviewLineupType('Internal Interview')}
                    className={`flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-bold rounded-lg border transition-colors cursor-pointer ${
                      interviewLineupType === 'Internal Interview'
                        ? 'bg-[#FFF4ED] text-[#C84D00] border-[#FF6900] ring-2 ring-[#FF6900]/20'
                        : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0] hover:bg-[#F1F5F9]'
                    }`}
                  >
                    <Calendar className="w-4 h-4" />
                    Internal Interview
                  </button>
                  <button
                    type="button"
                    onClick={() => setInterviewLineupType('Client Interview')}
                    className={`flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-bold rounded-lg border transition-colors cursor-pointer ${
                      interviewLineupType === 'Client Interview'
                        ? 'bg-[#1E1E22] text-white border-[#1E1E22] ring-2 ring-[#1E1E22]/20'
                        : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0] hover:bg-[#F1F5F9]'
                    }`}
                  >
                    <Building2 className="w-4 h-4" />
                    Client Interview
                  </button>
                </div>
              </div>

              {/* Client Name (for Client Interview) */}
              {interviewLineupType === 'Client Interview' && (
                <div>
                  <label
                    htmlFor="dept-interview-client"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    Client / Project Name
                  </label>
                  <ClientProjectSelectInput
                    id="dept-interview-client"
                    value={interviewLineupClientName}
                    options={clientProjectOptions}
                    onChange={setInterviewLineupClientName}
                    placeholder="Select Client / Project..."
                    disabled={submittingInterviewLineup}
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-[#334155] mb-1.5">
                  Interview Mode <span className="text-[#DC2626]">*</span>
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setInterviewLineupMode('Online')}
                    className={`flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-bold rounded-lg border transition-colors cursor-pointer ${
                      interviewLineupMode === 'Online'
                        ? 'bg-[#EFF6FF] text-[#1D4ED8] border-[#3B82F6] ring-2 ring-[#3B82F6]/20'
                        : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0] hover:bg-[#F1F5F9]'
                    }`}
                  >
                    <Video className="w-4 h-4" />
                    Online Interview
                  </button>
                  <button
                    type="button"
                    onClick={() => setInterviewLineupMode('Face-to-Face')}
                    className={`flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-bold rounded-lg border transition-colors cursor-pointer ${
                      interviewLineupMode === 'Face-to-Face'
                        ? 'bg-[#F0FDF4] text-[#15803D] border-[#22C55E] ring-2 ring-[#22C55E]/20'
                        : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0] hover:bg-[#F1F5F9]'
                    }`}
                  >
                    <MapPin className="w-4 h-4" />
                    Face-to-Face
                  </button>
                </div>
              </div>

              <div>
                <label
                  htmlFor="dept-interview-date"
                  className="block text-[11px] font-semibold text-[#334155] mb-1"
                >
                  Interview Date <span className="text-[#DC2626]">*</span>
                </label>
                <input
                  id="dept-interview-date"
                  type="date"
                  value={interviewLineupDate}
                  onChange={(e) => setInterviewLineupDate(e.target.value)}
                  className="w-full px-3 py-2 text-xs font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label
                    htmlFor="dept-interview-start"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    Start Time <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    id="dept-interview-start"
                    type="time"
                    value={interviewLineupTimeStart}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setInterviewLineupTimeStart(nextStart);
                      const autoEnd = addMinutesToHm(nextStart, 30);
                      if (autoEnd) setInterviewLineupTimeEnd(autoEnd);
                    }}
                    className="w-full px-3 py-2 text-xs font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="dept-interview-end"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    End Time (Optional)
                  </label>
                  <input
                    id="dept-interview-end"
                    type="time"
                    value={interviewLineupTimeEnd}
                    onChange={(e) => setInterviewLineupTimeEnd(e.target.value)}
                    className="w-full px-3 py-2 text-xs font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
              </div>

              {!isDepartmentOnlyUser && (
                <div>
                  <label
                    htmlFor="rec-interview-link-venue"
                    className="block text-[11px] font-semibold text-[#334155] mb-1"
                  >
                    {interviewLineupMode === 'Online'
                      ? 'Meeting Link (Optional — fills Confirmed status immediately)'
                      : 'Interview Venue / Room (Optional — fills Confirmed status immediately)'}
                  </label>
                  <input
                    id="rec-interview-link-venue"
                    type="text"
                    value={interviewLineupLinkOrVenue}
                    onChange={(e) => setInterviewLineupLinkOrVenue(e.target.value)}
                    placeholder={
                      interviewLineupMode === 'Online'
                        ? 'https://teams.microsoft.com/l/meetup-join/...'
                        : 'e.g. Khobar HQ — Conference Room B'
                    }
                    className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
              )}

              <div>
                <label
                  htmlFor="dept-interview-notes"
                  className="block text-[11px] font-semibold text-[#334155] mb-1"
                >
                  Interviewer / Meeting Details (Optional)
                </label>
                <textarea
                  id="dept-interview-notes"
                  rows={2}
                  value={interviewLineupNotes}
                  onChange={(e) => setInterviewLineupNotes(e.target.value)}
                  placeholder={
                    interviewLineupMode === 'Online'
                      ? 'e.g. MS Teams interview with Engineering Manager...'
                      : 'e.g. Main Office Conference Room B, ask for Dept Manager...'
                  }
                  className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E3E3E3]">
              <button
                type="button"
                disabled={submittingInterviewLineup}
                onClick={() => setInterviewLineupRecord(null)}
                className="px-4 py-2 text-xs font-semibold text-[#323233] border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  submittingInterviewLineup ||
                  !interviewLineupDate.trim() ||
                  !interviewLineupTimeStart.trim()
                }
                onClick={() => void handleSubmitInterviewLineup()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-50"
              >
                {submittingInterviewLineup ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Calendar className="w-3.5 h-3.5" />
                )}
                {submittingInterviewLineup
                  ? 'Saving...'
                  : isDepartmentOnlyUser
                    ? 'Confirm & Notify Recruitment'
                    : interviewLineupLinkOrVenue.trim()
                      ? 'Confirm & Schedule'
                      : 'Move to Interview Queue'}
              </button>
            </div>
          </div>
        </div>
      )}

      {multiCvModalOpen && (
        <MultiResumeUploadModal
          initialFiles={multiCvSeedFiles}
          onClose={() => {
            setMultiCvModalOpen(false);
            setMultiCvSeedFiles(undefined);
            void loadCVPipelineBaseDirHandle().then((h) => {
              if (h) setLocalBaseDirHandle(h);
            });
          }}
          onSaved={() => {
            void refreshDocSummaryMap();
            void loadCVPipelineBaseDirHandle().then((h) => {
              if (h) setLocalBaseDirHandle(h);
            });
          }}
        />
      )}

      {evaluatorState?.open && (
        <CVFitEvaluatorModal
          isOpen={evaluatorState.open}
          initialTab={evaluatorState.initialTab}
          initialFile={evaluatorState.file ?? null}
          initialFileName={evaluatorState.fileName || ''}
          candidateId={evaluatorState.record?.id}
          candidateName={evaluatorState.candidateName || ''}
          positionApplied={evaluatorState.positionApplied || ''}
          department={evaluatorState.department || ''}
          actorId={profile?.uid}
          onClose={() => setEvaluatorState(null)}
          onApplyRemarks={
            evaluatorState.record && profile && !isDepartmentOnlyUser && permissions.canEditCandidate
              ? async (summaryText) => {
                  const rec = evaluatorState.record!;
                  const existingRemarks = (rec.recruitmentCvReviewRemarks || '').trim();
                  const nextRemarks = existingRemarks
                    ? `${existingRemarks} | ${summaryText}`.slice(0, 1000)
                    : summaryText.slice(0, 1000);
                  await updateCVTrackerRecord(profile, rec, {
                    recruitmentCvReviewRemarks: nextRemarks,
                  });
                  notify('success', `Saved AI CV Fit summary to ${rec.candidateName}'s remarks.`);
                }
              : undefined
          }
        />
      )}
    </div>
  );
}
