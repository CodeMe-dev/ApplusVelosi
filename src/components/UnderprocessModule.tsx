import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Check,
  CheckCircle2,
  Columns,
  Copy,
  Download,
  Filter,
  FolderOpen,
  Plus,
  Search,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { exportCandidatesToExcel } from '../services/excelService';
import { recordActivityLog } from '../services/firestoreService';
import {
  buildPositionAppliedLookup,
  computeDaysPassed,
  computeHiringProgress,
  computeRemainingSuggestedEta,
  getCandidateHiringMode,
  getCandidateOverdueAlerts,
  getEtaHealthStatus,
  getMissingTransferMandatoryFields,
  getPrimaryOverdueAction,
  getTransferMandatoryChecklist,
  isLocalTransferCandidate,
  resolveCandidatePositionApplied,
  type CandidateBaseFields,
  type CandidateModalTabKey,
  type CandidateRecord,
} from '../types/mobilization';
import {
  UNDERPROCESS_CANDIDATE_SUBFOLDERS,
  buildCandidateFolderPath,
  buildCandidateFolderProtocolUrl,
  WINDOWS_FOLDER_OPENER_SETUP_COMMAND,
} from '../utils/candidateFolder';
import {
  isEmbeddedInIframe,
  loadRecruitmentOOKRootDirHandle,
  saveRecruitmentOOKRootDirHandle,
  type LocalDirHandleLike,
} from '../utils/localCandidateDocs';
import { matchesDepartmentScope } from '../utils/textFormat';
import { CandidateProfileModal } from './CandidateProfileModal';
import { ScrollableTableWrapper } from './ScrollableTableWrapper';

interface UnderprocessModuleProps {
  initialSelectedId?: string | null;
  initialTab?: CandidateModalTabKey;
  initialHighlightFields?: Array<keyof CandidateBaseFields>;
  onClearInitialSelection?: () => void;
}

type SectionGroupKey =
  | 'candidate_details'
  | 'bi_medical'
  | 'biometric_other'
  | 'visa_passport'
  | 'elearning_tentative'
  | 'final_status'
  | 'tracking';

type SectionFilterKey = 'all' | Exclude<SectionGroupKey, 'tracking'> | 'custom';

type ColumnKey =
  | 'srNo'
  | 'name'
  | 'nationality'
  | 'discipline'
  | 'department'
  | 'positionDisc'
  | 'salt'
  | 'source'
  | 'processMethod'
  | 'processingAgent'
  | 'interviewResultSentDate'
  | 'daysPassed'
  | 'biStatus'
  | 'biDatePaid'
  | 'medicalTestDate'
  | 'medicalStatus'
  | 'medicalResult'
  | 'jobOfferAttestation'
  | 'degreeAttestation'
  | 'biometric'
  | 'biometricDate'
  | 'biometricDone'
  | 'skillTest'
  | 'passportSubmittedConsulate'
  | 'visaStatus'
  | 'visaStampedDate'
  | 'oecClearance'
  | 'immigrationClearance'
  | 'passportDispatchDate'
  | 'ticketStatus'
  | 'tentativeTravelDate'
  | 'finalRemarks'
  | 'eLearningSentDate'
  | 'eLearningDone'
  | 'joinedDate'
  | 'drivingLicense'
  | 'projectProposed'
  | 'finalStatus'
  | 'currentStage'
  | 'hiringProgress'
  | 'transferReady'
  | 'candidateFolder'
  | 'alerts';

interface ColumnDef {
  key: ColumnKey;
  label: string;
  group: SectionGroupKey;
  mandatoryForTransfer?: boolean;
}

const SECTION_GROUPS: Array<{
  key: SectionGroupKey;
  label: string;
  modalTab: CandidateModalTabKey;
  headerBg: string;
}> = [
  {
    key: 'candidate_details',
    label: 'Candidate Details',
    modalTab: 'basic',
    headerBg: 'bg-[#1E1E22] text-white',
  },
  {
    key: 'bi_medical',
    label: 'BI and Medical',
    modalTab: 'bi_medical',
    headerBg: 'bg-[#2C2C31] text-white',
  },
  {
    key: 'biometric_other',
    label: 'Biometric and Other',
    modalTab: 'biometric_other',
    headerBg: 'bg-[#3A3A40] text-white',
  },
  {
    key: 'visa_passport',
    label: 'VISA and Passport',
    modalTab: 'visa_passport',
    headerBg: 'bg-[#2C2C31] text-white',
  },
  {
    key: 'elearning_tentative',
    label: 'E-learning and Tentative Date',
    modalTab: 'elearning_tentative',
    headerBg: 'bg-[#3A3A40] text-white',
  },
  {
    key: 'final_status',
    label: 'Final Status',
    modalTab: 'final_status',
    headerBg: 'bg-[#2C2C31] text-white',
  },
  {
    key: 'tracking',
    label: 'Tracking & Transfer',
    modalTab: 'basic',
    headerBg: 'bg-[#1E1E22] text-white',
  },
];

const ALL_COLUMNS: ColumnDef[] = [
  // 1. Candidate Details (12)
  { key: 'srNo', label: 'Sr. No', group: 'candidate_details' },
  { key: 'name', label: 'Name', group: 'candidate_details', mandatoryForTransfer: true },
  { key: 'nationality', label: 'Nationality', group: 'candidate_details', mandatoryForTransfer: true },
  { key: 'discipline', label: 'Discipline', group: 'candidate_details' },
  { key: 'department', label: 'Department', group: 'candidate_details', mandatoryForTransfer: true },
  { key: 'positionDisc', label: 'Position Applied', group: 'candidate_details', mandatoryForTransfer: true },
  { key: 'salt', label: 'SALT', group: 'candidate_details' },
  { key: 'source', label: 'Source', group: 'candidate_details' },
  { key: 'processMethod', label: 'Mode of Hiring', group: 'candidate_details', mandatoryForTransfer: true },
  { key: 'processingAgent', label: 'Processing Agent', group: 'candidate_details' },
  {
    key: 'interviewResultSentDate',
    label: 'Interview Result Sent to the candidate / SRACO',
    group: 'candidate_details',
  },
  { key: 'daysPassed', label: 'No. of Days Passed', group: 'candidate_details' },

  // 2. BI and Medical (5)
  { key: 'biStatus', label: 'BI Status', group: 'bi_medical', mandatoryForTransfer: true },
  { key: 'biDatePaid', label: 'BI Date paid', group: 'bi_medical' },
  { key: 'medicalTestDate', label: 'Medical Test Date', group: 'bi_medical' },
  {
    key: 'medicalStatus',
    label: 'Medical Status',
    group: 'bi_medical',
    mandatoryForTransfer: true,
  },
  { key: 'medicalResult', label: 'Medical Result', group: 'bi_medical' },

  // 3. Biometric and Other (6)
  { key: 'jobOfferAttestation', label: 'Job offer attestation', group: 'biometric_other' },
  {
    key: 'degreeAttestation',
    label: 'Degree/Diploma Attestation / Apostile',
    group: 'biometric_other',
  },
  {
    key: 'biometric',
    label: 'Biometric',
    group: 'biometric_other',
  },
  { key: 'biometricDate', label: 'Biometric Date', group: 'biometric_other' },
  { key: 'biometricDone', label: 'Biometric Done', group: 'biometric_other' },
  { key: 'skillTest', label: 'Skill Test', group: 'biometric_other' },

  // 4. VISA and Passport (6)
  {
    key: 'passportSubmittedConsulate',
    label: 'Passport submitted to saudi consulate',
    group: 'visa_passport',
  },
  { key: 'visaStatus', label: 'Visa Status', group: 'visa_passport', mandatoryForTransfer: true },
  { key: 'visaStampedDate', label: 'Visa Stamped Date', group: 'visa_passport' },
  { key: 'oecClearance', label: 'OEC Clearance', group: 'visa_passport' },
  { key: 'immigrationClearance', label: 'Immigration Clearance', group: 'visa_passport' },
  {
    key: 'passportDispatchDate',
    label: 'Passport Dispatch to Candidate',
    group: 'visa_passport',
  },

  // 5. E-learning and Tentative Date (5)
  {
    key: 'ticketStatus',
    label: 'Ticket Status',
    group: 'elearning_tentative',
    mandatoryForTransfer: true,
  },
  {
    key: 'tentativeTravelDate',
    label: 'ETA (Tentative Travel Date)',
    group: 'elearning_tentative',
    mandatoryForTransfer: true,
  },
  { key: 'finalRemarks', label: 'Final Remarks', group: 'elearning_tentative' },
  { key: 'eLearningSentDate', label: 'E-Learning Sent Date', group: 'elearning_tentative' },
  {
    key: 'eLearningDone',
    label: 'E-Learning Done',
    group: 'elearning_tentative',
    mandatoryForTransfer: true,
  },

  // 6. Final Status (4)
  { key: 'joinedDate', label: 'Joined Date', group: 'final_status' },
  { key: 'drivingLicense', label: 'Driver License', group: 'final_status', mandatoryForTransfer: true },
  { key: 'projectProposed', label: 'Project', group: 'final_status', mandatoryForTransfer: true },
  { key: 'finalStatus', label: 'Final Status', group: 'final_status' },

  // 7. Tracking & Transfer (5)
  { key: 'hiringProgress', label: 'Hiring Status', group: 'tracking' },
  { key: 'currentStage', label: 'Stage', group: 'tracking' },
  { key: 'transferReady', label: 'Joined Gate', group: 'tracking' },
  { key: 'candidateFolder', label: 'Folder', group: 'tracking' },
  { key: 'alerts', label: 'Alerts', group: 'tracking' },
];

const DEPARTMENT_UNDERPROCESS_COLUMNS: ColumnDef[] = [
  { key: 'name', label: 'Name', group: 'candidate_details' },
  { key: 'positionDisc', label: 'Position Applied', group: 'candidate_details' },
  { key: 'nationality', label: 'Nationality', group: 'candidate_details' },
  { key: 'projectProposed', label: 'Project', group: 'final_status' },
  { key: 'drivingLicense', label: 'Driver License', group: 'final_status' },
  { key: 'processMethod', label: 'Mode of Hiring', group: 'candidate_details' },
  { key: 'tentativeTravelDate', label: 'ETA', group: 'elearning_tentative' },
  { key: 'hiringProgress', label: 'Hiring Status', group: 'tracking' },
];

const ALL_COLUMN_KEYS = ALL_COLUMNS.map((c) => c.key);

function getColumnsForSection(section: Exclude<SectionFilterKey, 'custom'>): Set<ColumnKey> {
  if (section === 'all') {
    return new Set(ALL_COLUMN_KEYS);
  }
  const keys = ALL_COLUMNS.filter(
    (col) =>
      col.key === 'srNo' ||
      col.key === 'name' ||
      col.group === section ||
      col.group === 'tracking'
  ).map((col) => col.key);
  return new Set(keys);
}

export function UnderprocessModule({
  initialSelectedId,
  initialTab,
  initialHighlightFields,
  onClearInitialSelection,
}: UnderprocessModuleProps) {
  const {
    activeUnderprocess,
    cvTracker,
    profile,
    permissions,
    settings,
    getDropdownOptions,
    notify,
  } = useAppData();

  const positionAppliedLookup = useMemo(
    () => buildPositionAppliedLookup(cvTracker),
    [cvTracker]
  );

  const userDept = (profile?.department || '').trim();
  const isDepartmentOnlyUser =
    userDept &&
    userDept.toLowerCase() !== 'recruitment' &&
    profile?.role !== 'Super Admin';

  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState(() => (isDepartmentOnlyUser ? userDept : ''));
  const [agentFilter, setAgentFilter] = useState('');
  const [methodFilter, setMethodFilter] = useState('');
  const [progressFilter, setProgressFilter] = useState<'' | 'completed' | 'in_progress' | 'not_started'>('');
  const [statusFilter, setStatusFilter] = useState('');
  const [transferFilter, setTransferFilter] = useState<'' | 'ready' | 'missing'>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);

  const [sectionFilter, setSectionFilter] = useState<SectionFilterKey>('all');
  const [visibleCols, setVisibleCols] = useState<Set<ColumnKey>>(() => getColumnsForSection('all'));
  const [colMenuOpen, setColMenuOpen] = useState(false);

  const [sortField, setSortField] = useState<
    'name' | 'department' | 'daysPassed' | 'tentativeTravelDate'
  >('daysPassed');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const [modalCandidate, setModalCandidate] = useState<CandidateRecord | null | undefined>(
    undefined
  );
  const [deptPreviewCandidate, setDeptPreviewCandidate] = useState<CandidateRecord | null>(null);
  const [modalInitialTab, setModalInitialTab] = useState<CandidateModalTabKey | undefined>(
    undefined
  );
  const [modalHighlightFields, setModalHighlightFields] = useState<
    Array<keyof CandidateBaseFields> | undefined
  >(undefined);
  const [showFolderSetup, setShowFolderSetup] = useState(false);
  const [copiedFolderSetup, setCopiedFolderSetup] = useState(false);
  const [connectedRootName, setConnectedRootName] = useState<string | null>(null);

  useEffect(() => {
    if (isDepartmentOnlyUser) {
      setDeptFilter(userDept);
      setColMenuOpen(false);
      setModalCandidate(undefined);
    } else {
      setDeptFilter('');
      setDeptPreviewCandidate(null);
    }
  }, [isDepartmentOnlyUser, userDept]);

  useEffect(() => {
    void loadRecruitmentOOKRootDirHandle().then((h) => {
      if (h) setConnectedRootName(h.name);
    });
  }, []);

  async function handleConnectRecruitmentOOKRoot() {
    const picker = (window as unknown as {
      showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<LocalDirHandleLike>;
    }).showDirectoryPicker;
    if (!picker || isEmbeddedInIframe()) {
      notify(
        'info',
        'Chrome blocks folder picking inside the preview frame. Open the app in a full Chrome/Edge tab to connect folders, or use the 1-Click Explorer Setup below.'
      );
      return;
    }
    try {
      const handle = await picker({ mode: 'readwrite' });
      await saveRecruitmentOOKRootDirHandle(handle);
      setConnectedRootName(handle.name);
      notify(
        'success',
        `Connected "${handle.name}" for automatic folder transfers & subfolder creation.`
      );
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      notify(
        'error',
        'Browser preview iframe blocks direct folder picking; use the 1-Click Explorer Setup command or open in a full browser tab.'
      );
    }
  }

  async function handleCopyFolderOpenerSetup() {
    try {
      await navigator.clipboard.writeText(WINDOWS_FOLDER_OPENER_SETUP_COMMAND);
      setCopiedFolderSetup(true);
      setTimeout(() => setCopiedFolderSetup(false), 2500);
      notify(
        'success',
        'Copied 1-time Folder Opener command! Paste once in Windows PowerShell (Win + X → Terminal / PowerShell) — no admin needed.'
      );
    } catch {
      notify('error', 'Clipboard access was blocked by the browser.');
    }
  }

  useEffect(() => {
    if (initialSelectedId) {
      const found = activeUnderprocess.find((c) => c.id === initialSelectedId);
      if (found) {
        if (isDepartmentOnlyUser) {
          setDeptPreviewCandidate(found);
        } else {
          setModalCandidate(found);
          setModalInitialTab(initialTab);
          setModalHighlightFields(initialHighlightFields);
        }
      }
      onClearInitialSelection?.();
    }
  }, [
    initialSelectedId,
    initialTab,
    initialHighlightFields,
    activeUnderprocess,
    isDepartmentOnlyUser,
    onClearInitialSelection,
  ]);

  const departments = useMemo(() => {
    const set = new Set<string>(getDropdownOptions('departments'));
    activeUnderprocess.forEach((c) => c.department && set.add(c.department));
    return Array.from(set).sort();
  }, [activeUnderprocess, getDropdownOptions]);

  const agents = useMemo(() => {
    const set = new Set<string>(getDropdownOptions('processing_agents'));
    activeUnderprocess.forEach((c) => c.processingAgent && set.add(c.processingAgent));
    return Array.from(set).sort();
  }, [activeUnderprocess, getDropdownOptions]);

  const methods = useMemo(() => {
    const set = new Set<string>(getDropdownOptions('process_methods'));
    activeUnderprocess.forEach((c) => c.processMethod && set.add(c.processMethod));
    return Array.from(set).sort();
  }, [activeUnderprocess, getDropdownOptions]);

  const statuses = useMemo(() => {
    const set = new Set<string>(getDropdownOptions('final_status'));
    activeUnderprocess.forEach((c) => c.finalStatus && set.add(c.finalStatus));
    return Array.from(set).sort();
  }, [activeUnderprocess, getDropdownOptions]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return activeUnderprocess
      .filter((c) => {
        if (isDepartmentOnlyUser && userDept) {
          if (!matchesDepartmentScope(c.department, userDept)) return false;
        } else if (deptFilter && c.department !== deptFilter) {
          return false;
        }
        if (!isDepartmentOnlyUser && agentFilter && c.processingAgent !== agentFilter) return false;
        if (methodFilter) {
          if (methodFilter === 'Overseas' || methodFilter === 'Local Transfer') {
            if (getCandidateHiringMode(c) !== methodFilter) return false;
          } else if (c.processMethod !== methodFilter) {
            return false;
          }
        }
        if (progressFilter) {
          const prog = computeHiringProgress(c);
          if (progressFilter === 'completed' && !prog.isCompleted) return false;
          if (progressFilter === 'in_progress' && (prog.percent === 0 || prog.isCompleted)) return false;
          if (progressFilter === 'not_started' && prog.percent > 0) return false;
        }
        if (!isDepartmentOnlyUser && statusFilter && c.finalStatus !== statusFilter) return false;
        if (!isDepartmentOnlyUser && transferFilter) {
          const missingCount = getMissingTransferMandatoryFields(c).length;
          if (transferFilter === 'ready' && missingCount > 0) return false;
          if (transferFilter === 'missing' && missingCount === 0) return false;
        }
        if (!isDepartmentOnlyUser && dateFrom && c.interviewResultSentDate && c.interviewResultSentDate < dateFrom) {
          return false;
        }
        if (!isDepartmentOnlyUser && dateTo && c.interviewResultSentDate && c.interviewResultSentDate > dateTo) {
          return false;
        }
        if (
          !isDepartmentOnlyUser &&
          overdueOnly &&
          getCandidateOverdueAlerts(c, settings.overdueDaysThreshold).length === 0
        ) {
          return false;
        }
        if (q) {
          const resolvedPosition = resolveCandidatePositionApplied(c, positionAppliedLookup);
          const hay = (
            isDepartmentOnlyUser
              ? [
                  c.name,
                  resolvedPosition,
                  c.nationality,
                  c.projectProposed,
                  c.drivingLicense,
                  getCandidateHiringMode(c),
                  c.processMethod,
                  c.tentativeTravelDate,
                ]
              : [
                  c.name,
                  c.nationality,
                  c.discipline,
                  c.department,
                  resolvedPosition,
                  c.positionDisc,
                  c.salt,
                  c.source,
                  c.processingAgent,
                  c.processMethod,
                  c.biStatus,
                  c.medicalStatus,
                  c.medicalResult,
                  c.biometric,
                  c.visaStatus,
                  c.oecClearance,
                  c.ticketStatus,
                  c.eLearningDone,
                  c.finalStatus,
                  c.projectProposed,
                  c.drivingLicense,
                  c.tentativeTravelDate,
                  c.finalRemarks,
                ]
          )
            .join(' ')
            .toLowerCase();
          if (!hay.includes(q)) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const dir = sortDir === 'asc' ? 1 : -1;
        if (sortField === 'daysPassed') {
          const da = computeDaysPassed(a.interviewResultSentDate, a.daysPassed);
          const db = computeDaysPassed(b.interviewResultSentDate, b.daysPassed);
          return (da - db) * dir;
        }
        return String(a[sortField] || '').localeCompare(String(b[sortField] || '')) * dir;
      });
  }, [
    activeUnderprocess,
    search,
    deptFilter,
    agentFilter,
    methodFilter,
    progressFilter,
    statusFilter,
    transferFilter,
    dateFrom,
    dateTo,
    overdueOnly,
    settings.overdueDaysThreshold,
    sortField,
    sortDir,
    isDepartmentOnlyUser,
    userDept,
  ]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  const activeColumns = useMemo(
    () =>
      isDepartmentOnlyUser
        ? DEPARTMENT_UNDERPROCESS_COLUMNS
        : ALL_COLUMNS.filter((col) => visibleCols.has(col.key)),
    [isDepartmentOnlyUser, visibleCols]
  );

  const visibleGroupSpans = useMemo(() => {
    const spans: Array<{
      key: SectionGroupKey;
      label: string;
      headerBg: string;
      count: number;
    }> = [];
    for (const group of SECTION_GROUPS) {
      const count = activeColumns.filter((col) => col.group === group.key).length;
      if (count > 0) {
        spans.push({
          key: group.key,
          label: group.label,
          headerBg: group.headerBg,
          count,
        });
      }
    }
    return spans;
  }, [activeColumns]);

  const activeFilterChips = useMemo(() => {
    const chips: Array<{ key: string; label: string; clear: () => void }> = [];
    if (search.trim()) {
      chips.push({ key: 'search', label: `Search: "${search.trim()}"`, clear: () => setSearch('') });
    }
    if (!isDepartmentOnlyUser && deptFilter) {
      chips.push({ key: 'dept', label: `Department: ${deptFilter}`, clear: () => setDeptFilter('') });
    }
    if (!isDepartmentOnlyUser && agentFilter) {
      chips.push({ key: 'agent', label: `Agent: ${agentFilter}`, clear: () => setAgentFilter('') });
    }
    if (methodFilter) {
      chips.push({
        key: 'method',
        label: `Mode of Hiring: ${methodFilter}`,
        clear: () => setMethodFilter(''),
      });
    }
    if (progressFilter) {
      const progressLabel =
        progressFilter === 'completed'
          ? 'Completed (100%)'
          : progressFilter === 'in_progress'
            ? 'In Progress (1%–99%)'
            : 'Not Started (0%)';
      chips.push({
        key: 'progress',
        label: `Hiring Status: ${progressLabel}`,
        clear: () => setProgressFilter(''),
      });
    }
    if (!isDepartmentOnlyUser && statusFilter) {
      chips.push({
        key: 'status',
        label: `Final Status: ${statusFilter}`,
        clear: () => setStatusFilter(''),
      });
    }
    if (!isDepartmentOnlyUser && transferFilter === 'ready') {
      chips.push({
        key: 'transfer',
        label: 'Joined Gate: Ready',
        clear: () => setTransferFilter(''),
      });
    } else if (!isDepartmentOnlyUser && transferFilter === 'missing') {
      chips.push({
        key: 'transfer',
        label: 'Joined Gate: Missing Mandatory',
        clear: () => setTransferFilter(''),
      });
    }
    if (!isDepartmentOnlyUser && (dateFrom || dateTo)) {
      chips.push({
        key: 'dates',
        label: `Interview Sent: ${dateFrom || '...'} to ${dateTo || '...'}`,
        clear: () => {
          setDateFrom('');
          setDateTo('');
        },
      });
    }
    if (!isDepartmentOnlyUser && overdueOnly) {
      chips.push({
        key: 'overdue',
        label: 'Overdue / Alerts Only',
        clear: () => setOverdueOnly(false),
      });
    }
    if (!isDepartmentOnlyUser && sectionFilter !== 'all') {
      const groupName =
        SECTION_GROUPS.find((g) => g.key === sectionFilter)?.label || 'Custom Columns';
      chips.push({
        key: 'section',
        label: `Columns: ${groupName}`,
        clear: () => handleSelectSection('all'),
      });
    }
    return chips;
  }, [
    isDepartmentOnlyUser,
    search,
    deptFilter,
    agentFilter,
    methodFilter,
    progressFilter,
    statusFilter,
    transferFilter,
    dateFrom,
    dateTo,
    overdueOnly,
    sectionFilter,
  ]);

  function handleSelectSection(next: Exclude<SectionFilterKey, 'custom'>) {
    setSectionFilter(next);
    setVisibleCols(getColumnsForSection(next));
  }

  function resetAllFilters() {
    setSearch('');
    if (!isDepartmentOnlyUser) setDeptFilter('');
    setAgentFilter('');
    setMethodFilter('');
    setProgressFilter('');
    setStatusFilter('');
    setTransferFilter('');
    setDateFrom('');
    setDateTo('');
    setOverdueOnly(false);
    if (!isDepartmentOnlyUser) handleSelectSection('all');
    setPage(1);
  }

  function toggleSort(field: typeof sortField) {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  }

  function toggleCol(key: ColumnKey) {
    setSectionFilter('custom');
    setVisibleCols((prev) => {
      const next = new Set(prev);
      if (next.has(key)) {
        if (next.size > 2) next.delete(key);
      } else {
        next.add(key);
      }
      return next;
    });
  }

  function handleExport(onlyFiltered: boolean) {
    const rows = onlyFiltered ? filtered : activeUnderprocess;
    exportCandidatesToExcel(
      rows,
      'Underprocess',
      onlyFiltered ? 'underprocess-filtered' : 'underprocess-all'
    );
    if (profile) {
      void recordActivityLog(profile, {
        action: 'Excel Export',
        module: 'Underprocess',
        recordRef: `${rows.length} record(s)`,
        updatedValue: onlyFiltered
          ? 'Exported filtered Underprocess records'
          : 'Exported complete Underprocess records',
      }).catch(() => {});
    }
    notify('success', `Exported ${rows.length} Underprocess record(s) to Excel.`);
  }

  function openCandidateForActiveSection(candidate: CandidateRecord) {
    if (isDepartmentOnlyUser) {
      setDeptPreviewCandidate(candidate);
      return;
    }
    const groupMeta = SECTION_GROUPS.find((g) => g.key === sectionFilter);
    setModalCandidate(candidate);
    setModalInitialTab(groupMeta ? groupMeta.modalTab : 'basic');
    setModalHighlightFields(undefined);
  }

  function renderCellContent(
    c: CandidateRecord,
    idx: number,
    colKey: ColumnKey,
    days: number,
    alerts: string[]
  ) {
    const missingMandatory = getMissingTransferMandatoryFields(c);
    switch (colKey) {
      case 'srNo':
        return (
          <span className="font-mono text-[#64748B] tabular-nums">
            {c.srNo || (safePage - 1) * pageSize + idx + 1}
          </span>
        );
      case 'name':
        return <span className="font-semibold text-[#0F172A]">{c.name}</span>;
      case 'nationality':
        return c.nationality ? (
          c.nationality
        ) : !isDepartmentOnlyUser ? (
          <span className="text-[#DC2626]">Missing</span>
        ) : (
          '—'
        );
      case 'discipline':
        return c.discipline || '—';
      case 'department':
        return c.department || '—';
      case 'positionDisc': {
        const resolvedPosition = resolveCandidatePositionApplied(c, positionAppliedLookup);
        const showDiscNote =
          !isDepartmentOnlyUser &&
          c.positionDisc &&
          resolvedPosition &&
          c.positionDisc.trim().toLowerCase() !== resolvedPosition.trim().toLowerCase();
        return (
          <div className="max-w-[220px]">
            <span className="block truncate" title={resolvedPosition || undefined}>
              {resolvedPosition ? (
                resolvedPosition
              ) : !isDepartmentOnlyUser ? (
                <span className="text-[#DC2626]">Missing</span>
              ) : (
                '—'
              )}
            </span>
            {showDiscNote && (
              <span className="block text-[10px] text-[#64748B] truncate" title={`Position Disc: ${c.positionDisc}`}>
                Disc: {c.positionDisc}
              </span>
            )}
          </div>
        );
      }
      case 'salt':
        return (
          <span className={`font-mono ${c.salt ? 'text-[#475569]' : 'text-[#94A3B8]'}`}>
            {c.salt || '—'}
          </span>
        );
      case 'source':
        return c.source || '—';
      case 'processMethod': {
        if (!c.processMethod && !isDepartmentOnlyUser) {
          return <span className="text-[#DC2626] font-medium">Missing</span>;
        }
        const mode = getCandidateHiringMode(c);
        const isLocal = mode === 'Local Transfer';
        return (
          <span
            className={`inline-flex items-center px-2 py-0.5 text-[11px] font-semibold rounded border ${
              isLocal
                ? 'bg-[#FFF4ED] text-[#C84D00] border-[#FFD2B3]'
                : 'bg-[#EFF6FF] text-[#1D4ED8] border-[#BFDBFE]'
            }`}
          >
            {mode}
          </span>
        );
      }
      case 'processingAgent':
        return c.processingAgent || '—';
      case 'interviewResultSentDate':
        return <span className="font-mono tabular-nums">{c.interviewResultSentDate || '—'}</span>;
      case 'daysPassed':
        return (
          <span
            className={`font-mono tabular-nums font-semibold ${
              days >= settings.overdueDaysThreshold ? 'text-[#DC2626]' : 'text-[#334155]'
            }`}
          >
            {days}d
          </span>
        );
      case 'biStatus':
        return (
          <span className={c.biStatus ? 'text-[#334155]' : 'text-[#DC2626]'}>
            {c.biStatus || 'Missing'}
          </span>
        );
      case 'biDatePaid':
        return <span className="font-mono tabular-nums">{c.biDatePaid || '—'}</span>;
      case 'medicalTestDate':
        return <span className="font-mono tabular-nums">{c.medicalTestDate || '—'}</span>;
      case 'medicalStatus':
        return (
          <span className={c.medicalStatus ? 'text-[#334155]' : 'text-[#DC2626]'}>
            {c.medicalStatus || 'Missing'}
          </span>
        );
      case 'medicalResult':
        return c.medicalResult || '—';
      case 'jobOfferAttestation':
        return c.jobOfferAttestation || '—';
      case 'degreeAttestation':
        return c.degreeAttestation || '—';
      case 'biometric':
        return <span className="text-[#334155]">{c.biometric || '—'}</span>;
      case 'biometricDate':
        return <span className="font-mono tabular-nums">{c.biometricDate || '—'}</span>;
      case 'biometricDone':
        return c.biometricDone || '—';
      case 'skillTest':
        return c.skillTest || '—';
      case 'passportSubmittedConsulate':
        return c.passportSubmittedConsulate || '—';
      case 'visaStatus': {
        const isLocal = isLocalTransferCandidate(c);
        return (
          <span className={c.visaStatus || isLocal ? 'text-[#334155]' : 'text-[#DC2626]'}>
            {c.visaStatus || (isLocal ? 'N/A (Local)' : 'Missing')}
          </span>
        );
      }
      case 'visaStampedDate':
        return <span className="font-mono tabular-nums">{c.visaStampedDate || '—'}</span>;
      case 'oecClearance':
        return c.oecClearance || '—';
      case 'immigrationClearance':
        return c.immigrationClearance || '—';
      case 'passportDispatchDate':
        return <span className="font-mono tabular-nums">{c.passportDispatchDate || '—'}</span>;
      case 'ticketStatus': {
        const isLocal = isLocalTransferCandidate(c);
        if (isLocal && !c.ticketStatus) {
          return <span className="text-[#94A3B8]">N/A (Local)</span>;
        }
        return (
          <span className={c.ticketStatus ? 'text-[#334155]' : 'text-[#DC2626]'}>
            {c.ticketStatus || 'Missing'}
          </span>
        );
      }
      case 'tentativeTravelDate': {
        const rem = computeRemainingSuggestedEta(c);
        if (rem.isCompleted) {
          return (
            <div className="leading-tight">
              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold text-[#15803D] bg-[#F0FDF4] border border-[#BBF7D0] rounded">
                <CheckCircle2 className="w-3 h-3" />
                Completed
              </span>
              {c.joinedDate && (
                <span className="text-[10px] font-mono text-[#64748B] block mt-0.5">
                  {c.joinedDate}
                </span>
              )}
            </div>
          );
        }

        if (!c.tentativeTravelDate) {
          if (!isDepartmentOnlyUser) {
            return (
              <div className="leading-tight">
                <span className="text-[#DC2626] font-medium block">Missing</span>
                {c.processMethod && (
                  <span className="text-[10px] font-mono text-[#64748B] block">
                    Est ({rem.remainingWeeks}w): {rem.suggestedDate}
                  </span>
                )}
              </div>
            );
          }
          if (c.processMethod) {
            return (
              <div className="leading-tight">
                <span className="font-mono tabular-nums text-[#64748B] block">
                  {rem.suggestedDate}
                </span>
                <span className="text-[10px] text-[#94A3B8] block">
                  {rem.isReportInOfficeReady
                    ? 'Report in Office'
                    : `Est. ${rem.remainingWeeks} wk${rem.remainingWeeks === 1 ? '' : 's'}`}
                </span>
              </div>
            );
          }
          return <span className="text-[#94A3B8]">—</span>;
        }

        const health = getEtaHealthStatus(c);
        return (
          <div className="leading-tight">
            <span
              className={`font-mono tabular-nums block ${
                health.state === 'overdue' ? 'text-[#B91C1C] font-semibold' : 'text-[#0F172A]'
              }`}
            >
              {c.tentativeTravelDate}
            </span>
            {rem.isReportInOfficeReady ? (
              <span className="inline-flex items-center px-1.5 py-0.5 mt-0.5 text-[10px] font-semibold text-[#1D4ED8] bg-[#EFF6FF] border border-[#BFDBFE] rounded">
                Report in Office
              </span>
            ) : health.state === 'overdue' ? (
              <span className="text-[10px] font-semibold text-[#DC2626] block">
                {!isDepartmentOnlyUser ? `Revise · ${health.label}` : health.label}
              </span>
            ) : (
              <span
                className={`text-[10px] block ${
                  health.state === 'due_soon' ? 'font-semibold text-[#D97706]' : 'text-[#64748B]'
                }`}
              >
                {rem.remainingWeeks} wk{rem.remainingWeeks === 1 ? '' : 's'} est. · {health.label}
              </span>
            )}
          </div>
        );
      }
      case 'finalRemarks':
        return (
          <span title={c.finalRemarks || undefined} className="block max-w-[220px] truncate">
            {c.finalRemarks || '—'}
          </span>
        );
      case 'eLearningSentDate':
        return <span className="font-mono tabular-nums">{c.eLearningSentDate || '—'}</span>;
      case 'eLearningDone': {
        const isLocal = isLocalTransferCandidate(c);
        return (
          <span className={c.eLearningDone || !isLocal ? 'text-[#334155]' : 'text-[#DC2626]'}>
            {c.eLearningDone || (isLocal ? 'Missing' : '—')}
          </span>
        );
      }
      case 'joinedDate':
        return <span className="font-mono tabular-nums">{c.joinedDate || '—'}</span>;
      case 'drivingLicense':
        return c.drivingLicense ? (
          c.drivingLicense
        ) : !isDepartmentOnlyUser ? (
          <span className="text-[#DC2626]">Missing</span>
        ) : (
          '—'
        );
      case 'projectProposed':
        return c.projectProposed ? (
          <span className="block max-w-[180px] truncate" title={c.projectProposed}>
            {c.projectProposed}
          </span>
        ) : !isDepartmentOnlyUser ? (
          <span className="text-[#DC2626]">Missing</span>
        ) : (
          '—'
        );
      case 'finalStatus':
        return <span className="font-medium text-[#111111]">{c.finalStatus || 'Underprocess'}</span>;
      case 'currentStage':
        return <span className="font-medium text-[#C84D00]">{c.currentStage}</span>;
      case 'hiringProgress': {
        const progress = computeHiringProgress(c);
        return (
          <div className="min-w-[215px] space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex-1 h-2 bg-[#E2E8F0] rounded-full overflow-hidden">
                <div
                  className={`h-full rounded-full transition-all ${
                    progress.isCompleted
                      ? 'bg-[#16A34A]'
                      : progress.percent > 0
                        ? 'bg-[#FF6900]'
                        : 'bg-[#CBD5E1]'
                  }`}
                  style={{ width: `${progress.percent}%` }}
                />
              </div>
              {progress.isCompleted ? (
                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-bold text-[#15803D] bg-[#F0FDF4] border border-[#BBF7D0] rounded shrink-0">
                  <CheckCircle2 className="w-3 h-3" />
                  100% Completed
                </span>
              ) : (
                <span className="text-[11px] font-mono font-bold tabular-nums text-[#0F172A] shrink-0">
                  {progress.percent}%
                </span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {progress.steps.map((step) => (
                <span
                  key={step.key}
                  title={
                    isDepartmentOnlyUser
                      ? `${step.label}: ${step.currentValue}`
                      : `${step.label}: ${step.currentValue} (Required: ${step.requirementText})`
                  }
                  className={`inline-flex items-center gap-0.5 px-1.5 py-0.5 text-[9px] font-semibold rounded border ${
                    step.satisfied
                      ? 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]'
                      : 'bg-[#F8FAFC] text-[#64748B] border-[#E2E8F0]'
                  }`}
                >
                  {step.satisfied && <Check className="w-2.5 h-2.5" />}
                  {step.shortLabel}
                </span>
              ))}
            </div>
          </div>
        );
      }
      case 'transferReady': {
        const checklist = getTransferMandatoryChecklist(c);
        const totalMandatory = checklist.length;
        const passedMandatory = totalMandatory - missingMandatory.length;
        const localTag = isLocalTransferCandidate(c) ? ' (Local)' : '';
        if (missingMandatory.length === 0) {
          return (
            <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-[#15803D] bg-[#F0FDF4] border border-[#BBF7D0] rounded">
              <CheckCircle2 className="w-3 h-3" />
              {passedMandatory}/{totalMandatory} Ready{localTag}
            </span>
          );
        }
        return (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              const firstMissing = missingMandatory[0];
              setModalCandidate(c);
              setModalInitialTab(firstMissing.tab);
              setModalHighlightFields(missingMandatory.map((m) => m.field));
            }}
            title={`Missing mandatory requirements for Newly Joined: ${missingMandatory
              .map((m) => (m.requirementText ? `${m.label} (${m.requirementText})` : m.label))
              .join(', ')}`}
            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-semibold text-[#991B1B] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded cursor-pointer"
          >
            {passedMandatory}/{totalMandatory}
            {localTag} · {missingMandatory.length} missing
          </button>
        );
      }
      case 'candidateFolder':
        return (
          <a
            href={buildCandidateFolderProtocolUrl(
              buildCandidateFolderPath(c.department, c.name)
            )}
            onClick={(e) => e.stopPropagation()}
            title={`Open in Windows File Explorer: ${buildCandidateFolderPath(
              c.department,
              c.name
            )}`}
            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] rounded"
          >
            <FolderOpen className="w-3 h-3" />
            <span>Open</span>
          </a>
        );
      case 'alerts':
        return alerts.length > 0 ? (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              const target = getPrimaryOverdueAction(c, settings.overdueDaysThreshold);
              setModalCandidate(c);
              setModalInitialTab(target.tab);
              setModalHighlightFields(target.highlightFields);
            }}
            title={`${alerts.join(' · ')} — Click to jump to pending update`}
            className="inline-flex items-center gap-1 text-[#DC2626] hover:underline font-semibold cursor-pointer"
          >
            <AlertTriangle className="w-3.5 h-3.5" />
            {alerts.length}
          </button>
        ) : (
          <span className="text-[#16A34A]">On Track</span>
        );
    }
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-[#111111]">
              {isDepartmentOnlyUser
                ? `${userDept} — Underprocess Candidates`
                : 'Underprocess Candidates'}
            </h2>
            {isDepartmentOnlyUser ? (
              <p className="text-xs text-[#64748B] tabular-nums">
                {filtered.length} active candidate(s) ·{' '}
                <span className="font-medium text-[#334155]">Overseas:</span> BI, Medical (Fit to Work), Visa (Stamped), Ticket Issued &amp; Joining ·{' '}
                <span className="font-medium text-[#334155]">Local Transfer:</span> BI, Medical (Fit to Work), E-Learning &amp; Joining
              </p>
            ) : (
              <p className="text-xs text-[#64748B] tabular-nums">
                {filtered.length} matching of {activeUnderprocess.length} active candidate(s) ·{' '}
                <span className="font-medium text-[#334155]">Mandatory for Department &amp; Joining:</span>{' '}
                Overseas (BI, Medical Fit to Work, Visa Stamped, Ticket Issued) · Local Transfer (BI, Medical Fit to Work, E-Learning Completed)
              </p>
            )}
          </div>
          {!isDepartmentOnlyUser && (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowFolderSetup((s) => !s)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] rounded-lg cursor-pointer"
              >
                <FolderOpen className="w-3.5 h-3.5" />
                1-Click Folder Setup
              </button>
              <div className="relative">
                <button
                  type="button"
                  onClick={() => setColMenuOpen((o) => !o)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#EFEFEF] border border-[#E3E3E3] rounded-lg cursor-pointer"
                >
                  <Columns className="w-3.5 h-3.5" />
                  Columns ({activeColumns.length})
                </button>
                {colMenuOpen && (
                  <div className="absolute right-0 mt-1.5 w-72 bg-white border border-[#E3E3E3] rounded-xl shadow-lg p-3 z-40 max-h-96 overflow-y-auto space-y-3">
                    <div className="flex items-center justify-between border-b border-[#E3E3E3] pb-2">
                      <p className="text-[11px] font-bold text-[#111111]">
                        Visible Columns by Group
                      </p>
                      <button
                        type="button"
                        onClick={() => handleSelectSection('all')}
                        className="text-[11px] font-semibold text-[#C84D00] hover:underline cursor-pointer"
                      >
                        Show All
                      </button>
                    </div>
                    {SECTION_GROUPS.map((group) => (
                      <div key={group.key} className="space-y-1">
                        <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                          {group.label}
                        </p>
                        {ALL_COLUMNS.filter((c) => c.group === group.key).map((col) => (
                          <label
                            key={col.key}
                            className="flex items-center justify-between gap-2 text-xs text-[#323233] cursor-pointer py-0.5"
                          >
                            <span className="flex items-center gap-2 min-w-0">
                              <input
                                type="checkbox"
                                checked={visibleCols.has(col.key)}
                                onChange={() => toggleCol(col.key)}
                                className="accent-[#FF6900]"
                              />
                              <span className="truncate">{col.label}</span>
                            </span>
                            {col.mandatoryForTransfer && (
                              <span className="text-[9px] font-semibold text-[#C84D00] bg-[#FFF4ED] px-1 rounded shrink-0">
                                Mandatory
                              </span>
                            )}
                          </label>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {permissions.canExportExcel && (
                <button
                  type="button"
                  disabled={filtered.length === 0}
                  onClick={() => handleExport(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#EFEFEF] disabled:opacity-50 border border-[#E3E3E3] rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Export Excel
                </button>
              )}

              {permissions.canCreateCandidate && (
                <button
                  type="button"
                  onClick={() => {
                    setModalCandidate(null);
                    setModalInitialTab('basic');
                    setModalHighlightFields(undefined);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  Add Candidate
                </button>
              )}
            </div>
          )}
        </div>

        {!isDepartmentOnlyUser && showFolderSetup && (
          <div className="p-3.5 bg-[#FFF4ED] border border-[#FFD2B3] rounded-lg text-xs text-[#7C2D12] space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold">
                Enable 1-Click Windows File Explorer Folder Open &amp; Transfer (No Admin Needed)
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleConnectRecruitmentOOKRoot()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#323233] bg-white hover:bg-[#F6F6F6] border border-[#FFD2B3] rounded-lg cursor-pointer"
                  title="Optional (Chrome/Edge tab): Select \\KSA-VFS-01\Recruitment OOK once to auto-transfer folders silently on stage moves"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-[#C84D00]" />
                  {connectedRootName
                    ? `Connected: "${connectedRootName}"`
                    : 'Connect "Recruitment OOK" Folder'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyFolderOpenerSetup()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
                >
                  {copiedFolderSetup ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedFolderSetup ? 'Copied! Paste in PowerShell' : 'Copy 1-Time Setup Command'}
                </button>
              </div>
            </div>
            <p className="text-[11px] text-[#323233] leading-relaxed">
              Chrome and Edge block direct <code className="font-mono font-semibold">file://</code>{' '}
              links from web apps. Paste the 1-time command into <strong>Windows PowerShell</strong>{' '}
              (<strong>Win + X</strong> → <strong>Terminal / PowerShell</strong> → right-click →{' '}
              <strong>Enter</strong>). After that, 1-click Explorer actions automatically create &amp;
              transfer folders across{' '}
              <code className="font-mono font-semibold">
                %USERPROFILE%\ApplusGlobal\Recruitment Team - Documents\CV Pipeline
              </code>{' '}
              (auto-created if missing) →{' '}
              <code className="font-mono font-semibold">4. Mobilization</code> (with{' '}
              <span className="font-mono">{UNDERPROCESS_CANDIDATE_SUBFOLDERS.join(', ')}</span>) →{' '}
              <code className="font-mono font-semibold">5. Joined Candidates</code> /{' '}
              <code className="font-mono font-semibold">6. Rejected Candidates</code>.
            </p>
          </div>
        )}

        {/* Section / Column Group Filter Strip (Recruitment / Admin only) */}
        {!isDepartmentOnlyUser && (
          <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-[#F1F5F9]">
            <span className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#64748B] mr-1">
              <Filter className="w-3 h-3" />
              Section View:
            </span>
            {(
              [
                { key: 'all', label: 'All Columns' },
                { key: 'candidate_details', label: 'Candidate Details' },
                { key: 'bi_medical', label: 'BI and Medical' },
                { key: 'biometric_other', label: 'Biometric and Other' },
                { key: 'visa_passport', label: 'VISA and Passport' },
                { key: 'elearning_tentative', label: 'E-learning and Tentative Date' },
                { key: 'final_status', label: 'Final Status' },
              ] as Array<{ key: Exclude<SectionFilterKey, 'custom'>; label: string }>
            ).map((sec) => {
              const active = sectionFilter === sec.key;
              return (
                <button
                  key={sec.key}
                  type="button"
                  onClick={() => handleSelectSection(sec.key)}
                  className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#2C2C31] text-white border-[#2C2C31]'
                      : 'bg-[#F8FAFC] text-[#334155] border-[#E2E8F0] hover:border-[#FF6900]'
                  }`}
                >
                  {sec.label}
                </button>
              );
            })}
          </div>
        )}

        {/* Search & Multi-Filters */}
        {isDepartmentOnlyUser ? (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
            <div className="lg:col-span-2 relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search name, position, nationality, project..."
                className="w-full pl-8 pr-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
              />
            </div>
            <select
              aria-label="Filter by mode of hiring"
              value={methodFilter}
              onChange={(e) => {
                setMethodFilter(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-2 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg"
            >
              <option value="">All Modes of Hiring</option>
              <option value="Overseas">Overseas</option>
              <option value="Local Transfer">Local Transfer</option>
            </select>
            <select
              aria-label="Filter by hiring progress"
              value={progressFilter}
              onChange={(e) => {
                setProgressFilter(e.target.value as '' | 'completed' | 'in_progress' | 'not_started');
                setPage(1);
              }}
              className="px-2.5 py-2 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg"
            >
              <option value="">All Hiring Status</option>
              <option value="completed">Completed (100%)</option>
              <option value="in_progress">In Progress (1%–99%)</option>
              <option value="not_started">Not Started (0%)</option>
            </select>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-7 gap-2.5">
            <div className="lg:col-span-2 relative">
              <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={search}
                onChange={(e) => {
                  setSearch(e.target.value);
                  setPage(1);
                }}
                placeholder="Search name, SALT, nationality, position, agent..."
                className="w-full pl-8 pr-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
              />
            </div>
            <select
              aria-label="Filter by department"
              value={deptFilter}
              onChange={(e) => {
                setDeptFilter(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-2 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg"
            >
              <option value="">All Departments</option>
              {departments.map((d) => (
                <option key={d} value={d}>
                  {d}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by processing agent"
              value={agentFilter}
              onChange={(e) => {
                setAgentFilter(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-2 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg"
            >
              <option value="">All Processing Agents</option>
              {agents.map((a) => (
                <option key={a} value={a}>
                  {a}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by mode of hiring"
              value={methodFilter}
              onChange={(e) => {
                setMethodFilter(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-2 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg"
            >
              <option value="">All Modes of Hiring</option>
              <option value="Overseas">Overseas</option>
              <option value="Local Transfer">Local Transfer</option>
              {methods
                .filter((m) => m !== 'Overseas' && m !== 'Local Transfer')
                .map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
            </select>
            <select
              aria-label="Filter by final status"
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
              className="px-2.5 py-2 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg"
            >
              <option value="">All Final Statuses</option>
              {statuses.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <select
              aria-label="Filter by Newly Joined mandatory readiness"
              value={transferFilter}
              onChange={(e) => {
                setTransferFilter(e.target.value as '' | 'ready' | 'missing');
                setPage(1);
              }}
              className="px-2.5 py-2 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg"
            >
              <option value="">Joined Gate: All</option>
              <option value="ready">Ready for Joined (All Mandatory Met)</option>
              <option value="missing">Missing Mandatory Fields</option>
            </select>
          </div>
        )}

        {!isDepartmentOnlyUser && (
          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <div className="flex flex-wrap items-center gap-3 text-xs text-[#475569]">
              <label className="flex items-center gap-1.5">
                <span>Interview Sent From:</span>
                <input
                  type="date"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                  className="px-2 py-1 text-xs border border-[#CBD5E1] rounded bg-white"
                />
              </label>
              <label className="flex items-center gap-1.5">
                <span>To:</span>
                <input
                  type="date"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                  className="px-2 py-1 text-xs border border-[#CBD5E1] rounded bg-white"
                />
              </label>
              <label className="inline-flex items-center gap-1.5 font-medium text-[#DC2626] cursor-pointer">
                <input
                  type="checkbox"
                  checked={overdueOnly}
                  onChange={(e) => {
                    setOverdueOnly(e.target.checked);
                    setPage(1);
                  }}
                  className="accent-[#DC2626]"
                />
                Overdue / Alerts Only
              </label>
            </div>
            {activeFilterChips.length > 0 && (
              <button
                type="button"
                onClick={resetAllFilters}
                className="text-xs font-semibold text-[#C84D00] hover:underline cursor-pointer"
              >
                Reset All Filters
              </button>
            )}
          </div>
        )}

        {/* Current Active Filters Strip */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#F1F5F9] text-[11px]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="font-semibold text-[#64748B]">Current Filters:</span>
            {activeFilterChips.length === 0 ? (
              <span className="text-[#94A3B8]">
                {isDepartmentOnlyUser
                  ? `Showing all active Underprocess candidates for ${userDept}`
                  : 'None (Showing all active Underprocess candidates across all groups)'}
              </span>
            ) : (
              activeFilterChips.map((chip) => (
                <span
                  key={chip.key}
                  className="inline-flex items-center gap-1 px-2 py-0.5 bg-[#FFF4ED] text-[#9A3412] border border-[#FED7AA] rounded font-medium"
                >
                  <span>{chip.label}</span>
                  <button
                    type="button"
                    onClick={() => {
                      chip.clear();
                      setPage(1);
                    }}
                    aria-label={`Remove ${chip.label}`}
                    className="hover:text-[#111111] cursor-pointer"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </span>
              ))
            )}
          </div>
          {isDepartmentOnlyUser && activeFilterChips.length > 0 && (
            <button
              type="button"
              onClick={resetAllFilters}
              className="text-xs font-semibold text-[#C84D00] hover:underline cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* Data Table */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
        <ScrollableTableWrapper
          watchKey={`${isDepartmentOnlyUser ? 'dept' : sectionFilter}-${activeColumns.length}-${page}-${pageRows.length}`}
          ariaLabel="Underprocess table horizontal scrollbar"
        >
          {(() => {
            const hasSrNoCol = activeColumns.some((c) => c.key === 'srNo');
            const nameLeftClass = hasSrNoCol ? 'left-[58px]' : 'left-0';
            return (
              <table className="w-full text-xs border-collapse">
                <thead className="sticky top-0 z-20">
                  {/* Group Section Header Row (Recruitment / Admin only) */}
                  {!isDepartmentOnlyUser && (
                    <tr>
                      {visibleGroupSpans.map((span) => (
                        <th
                          key={span.key}
                          colSpan={span.count}
                          className={`px-3 py-1.5 text-left text-[10px] font-bold uppercase tracking-wider border-r border-white/15 whitespace-nowrap ${span.headerBg}`}
                        >
                          {span.label}
                        </th>
                      ))}
                    </tr>
                  )}
                  {/* Column Header Row */}
                  <tr className="bg-[#F6F6F6] border-b border-[#E3E3E3] text-[#64748B]">
                    {activeColumns.map((col) => {
                      const isSortable =
                        col.key === 'name' ||
                        col.key === 'department' ||
                        col.key === 'daysPassed' ||
                        col.key === 'tentativeTravelDate';
                      const stickyHeaderClass =
                        col.key === 'srNo'
                          ? 'sticky left-0 z-30 bg-[#F6F6F6] w-[58px] min-w-[58px] max-w-[58px]'
                          : col.key === 'name'
                            ? `sticky ${nameLeftClass} z-30 bg-[#F6F6F6] min-w-[180px] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.12)]`
                            : '';
                      return (
                        <th
                          key={col.key}
                          className={`px-3 py-2.5 font-semibold whitespace-nowrap border-r border-[#E8EDF3] ${
                            col.key === 'daysPassed' ? 'text-right' : 'text-left'
                          } ${stickyHeaderClass}`}
                        >
                          {isSortable ? (
                            <button
                              type="button"
                              onClick={() =>
                                toggleSort(
                                  col.key as 'name' | 'department' | 'daysPassed' | 'tentativeTravelDate'
                                )
                              }
                              className="inline-flex items-center gap-1 hover:text-[#0F172A] cursor-pointer"
                            >
                              <span>{col.label}</span>
                              <ArrowUpDown className="w-3 h-3" />
                            </button>
                          ) : (
                            <span className="inline-flex items-center gap-1">
                              <span>{col.label}</span>
                              {col.mandatoryForTransfer && (
                                <span
                                  title="Mandatory before moving candidate to Newly Joined"
                                  className="text-[#DC2626] font-bold"
                                >
                                  *
                                </span>
                              )}
                            </span>
                          )}
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#DCE2EC]">
                  {pageRows.length === 0 ? (
                    <tr>
                      <td
                        colSpan={Math.max(1, activeColumns.length)}
                        className="px-6 py-12 text-center text-[#64748B]"
                      >
                        {activeUnderprocess.length === 0
                          ? isDepartmentOnlyUser
                            ? 'No candidates are currently under process for your department.'
                            : 'No candidates in Underprocess yet. Click Add Candidate or Import Excel to get started.'
                          : 'No candidates match the selected search and filters.'}
                      </td>
                    </tr>
                  ) : (
                    pageRows.map((c, idx) => {
                      const days = computeDaysPassed(c.interviewResultSentDate, c.daysPassed);
                      const alerts = getCandidateOverdueAlerts(c, settings.overdueDaysThreshold);
                      return (
                        <tr
                          key={c.id}
                          onClick={() => openCandidateForActiveSection(c)}
                          className="hover:bg-[#FFF9F4] cursor-pointer transition-colors group"
                        >
                          {activeColumns.map((col) => {
                            const stickyCellClass =
                              col.key === 'srNo'
                                ? 'sticky left-0 z-10 bg-white group-hover:bg-[#FFF9F4] w-[58px] min-w-[58px] max-w-[58px]'
                                : col.key === 'name'
                                  ? `sticky ${nameLeftClass} z-10 bg-white group-hover:bg-[#FFF9F4] min-w-[180px] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.06)]`
                                  : '';
                            return (
                              <td
                                key={col.key}
                                className={`px-3 py-2.5 whitespace-nowrap border-r border-[#F1F5F9] ${
                                  col.key === 'daysPassed' ? 'text-right' : 'text-[#334155]'
                                } ${stickyCellClass}`}
                              >
                                {renderCellContent(c, idx, col.key, days, alerts)}
                              </td>
                            );
                          })}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            );
          })()}
        </ScrollableTableWrapper>

        {/* Pagination */}
        {totalPages > 1 && (
          <div className="px-4 py-3 border-t border-[#DCE2EC] bg-[#F8FAFC] flex items-center justify-between text-xs text-[#64748B]">
            <span className="tabular-nums">
              Page {safePage} of {totalPages} ({filtered.length} records)
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={safePage <= 1}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="px-3 py-1 bg-white border border-[#CBD5E1] rounded disabled:opacity-40 cursor-pointer"
              >
                Previous
              </button>
              <button
                type="button"
                disabled={safePage >= totalPages}
                onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                className="px-3 py-1 bg-white border border-[#CBD5E1] rounded disabled:opacity-40 cursor-pointer"
              >
                Next
              </button>
            </div>
          </div>
        )}
      </div>

      {!isDepartmentOnlyUser && modalCandidate !== undefined && (
        <CandidateProfileModal
          candidate={modalCandidate}
          initialTab={modalInitialTab}
          highlightFields={modalHighlightFields}
          onClose={() => {
            setModalCandidate(undefined);
            setModalInitialTab(undefined);
            setModalHighlightFields(undefined);
          }}
        />
      )}

      {/* Read-Only Department Hiring Progress Modal */}
      {isDepartmentOnlyUser && deptPreviewCandidate && (() => {
        const progress = computeHiringProgress(deptPreviewCandidate);
        const mode = progress.mode;
        return (
          <div
            className="fixed inset-0 z-50 bg-[#1E1E22]/65 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
            role="dialog"
            aria-modal="true"
            aria-labelledby="dept-underprocess-modal-title"
            onClick={() => setDeptPreviewCandidate(null)}
          >
            <div
              className="w-full max-w-xl bg-white border border-[#E3E3E3] rounded-2xl shadow-2xl overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-6 py-4 bg-[#1E1E22] text-white flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3
                      id="dept-underprocess-modal-title"
                      className="font-display text-base font-bold truncate"
                    >
                      {deptPreviewCandidate.name}
                    </h3>
                    <span
                      className={`px-2 py-0.5 text-[10px] font-semibold rounded border ${
                        mode === 'Local Transfer'
                          ? 'bg-[#FF6900]/20 text-[#FFD2B3] border-[#FF6900]/40'
                          : 'bg-blue-500/20 text-blue-200 border-blue-400/40'
                      }`}
                    >
                      {mode}
                    </span>
                  </div>
                  <p className="text-xs text-[#D4D4D8] mt-0.5 truncate">
                    {resolveCandidatePositionApplied(deptPreviewCandidate, positionAppliedLookup) ||
                      'Position Not Specified'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDeptPreviewCandidate(null)}
                  aria-label="Close hiring progress overview"
                  className="p-1.5 text-[#A1A1AA] hover:text-white hover:bg-white/10 rounded-lg cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-5 bg-[#F8FAFC]">
                {/* Limited Department Candidate Fields */}
                <div className="grid grid-cols-2 gap-3.5 bg-white border border-[#E2E8F0] rounded-xl p-4">
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Position Applied
                    </p>
                    <p className="text-xs font-semibold text-[#0F172A] mt-0.5">
                      {resolveCandidatePositionApplied(deptPreviewCandidate, positionAppliedLookup) ||
                        '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Nationality
                    </p>
                    <p className="text-xs font-semibold text-[#0F172A] mt-0.5">
                      {deptPreviewCandidate.nationality || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Project
                    </p>
                    <p className="text-xs font-semibold text-[#0F172A] mt-0.5">
                      {deptPreviewCandidate.projectProposed || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Driver License
                    </p>
                    <p className="text-xs font-semibold text-[#0F172A] mt-0.5">
                      {deptPreviewCandidate.drivingLicense || '—'}
                    </p>
                  </div>
                  <div>
                    <p className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                      Mode of Hiring
                    </p>
                    <p className="text-xs font-semibold text-[#0F172A] mt-0.5">{mode}</p>
                  </div>
                  <div>
                    {(() => {
                      const etaHealth = getEtaHealthStatus(deptPreviewCandidate);
                      const rem = computeRemainingSuggestedEta(deptPreviewCandidate);
                      const displayDate = rem.isCompleted
                        ? deptPreviewCandidate.joinedDate || deptPreviewCandidate.tentativeTravelDate
                        : deptPreviewCandidate.tentativeTravelDate ||
                          (deptPreviewCandidate.processMethod ? rem.suggestedDate : '');
                      return (
                        <>
                          <p className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                            {rem.isReportInOfficeReady ? 'Report in Office (ETA)' : 'ETA'}
                          </p>
                          <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                            {rem.isCompleted ? (
                              <>
                                <span className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] font-bold rounded bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0]">
                                  <CheckCircle2 className="w-3 h-3" />
                                  Completed
                                </span>
                                {displayDate && (
                                  <span className="text-xs font-mono text-[#475569]">
                                    ({displayDate})
                                  </span>
                                )}
                              </>
                            ) : (
                              <>
                                <p className="text-xs font-mono font-semibold text-[#0F172A]">
                                  {displayDate || '—'}
                                </p>
                                {rem.isReportInOfficeReady ? (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#EFF6FF] text-[#1D4ED8] border border-[#BFDBFE]">
                                    Report in Office
                                  </span>
                                ) : !deptPreviewCandidate.tentativeTravelDate && displayDate ? (
                                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#F1F5F9] text-[#475569]">
                                    Est. {rem.remainingWeeks} wk{rem.remainingWeeks === 1 ? '' : 's'}
                                  </span>
                                ) : etaHealth.state === 'overdue' ? (
                                  <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded bg-[#FEF2F2] text-[#B91C1C] border border-[#FECACA]">
                                    {etaHealth.label}
                                  </span>
                                ) : (
                                  <span className="text-[10px] font-medium px-1.5 py-0.5 rounded bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0]">
                                    {rem.remainingWeeks} wk{rem.remainingWeeks === 1 ? '' : 's'} est.
                                  </span>
                                )}
                              </>
                            )}
                          </div>
                        </>
                      );
                    })()}
                  </div>
                </div>

                {/* Hiring Status Percentage & Step Checklist */}
                <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 space-y-3.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-bold text-[#0F172A]">
                      Hiring Progress ({mode})
                    </p>
                    {progress.isCompleted ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 text-xs font-bold text-[#15803D] bg-[#F0FDF4] border border-[#BBF7D0] rounded">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        100% Completed
                      </span>
                    ) : (
                      <span className="text-sm font-mono font-bold text-[#C84D00]">
                        {progress.percent}% ({progress.completedCount}/{progress.totalCount})
                      </span>
                    )}
                  </div>

                  <div className="w-full h-2.5 bg-[#E2E8F0] rounded-full overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        progress.isCompleted
                          ? 'bg-[#16A34A]'
                          : progress.percent > 0
                            ? 'bg-[#FF6900]'
                            : 'bg-[#CBD5E1]'
                      }`}
                      style={{ width: `${progress.percent}%` }}
                    />
                  </div>

                  <div className="space-y-2 pt-1">
                    {progress.steps.map((step, i) => (
                      <div
                        key={step.key}
                        className={`px-3 py-2.5 rounded-lg border flex items-center justify-between gap-3 ${
                          step.satisfied
                            ? 'bg-[#F0FDF4] border-[#BBF7D0]'
                            : 'bg-[#F8FAFC] border-[#E2E8F0]'
                        }`}
                      >
                        <div className="flex items-center gap-2.5 min-w-0">
                          <span
                            className={`w-5 h-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${
                              step.satisfied
                                ? 'bg-[#16A34A] text-white'
                                : 'bg-[#E2E8F0] text-[#475569]'
                            }`}
                          >
                            {step.satisfied ? <Check className="w-3 h-3" /> : i + 1}
                          </span>
                          <div className="min-w-0">
                            <p className="text-xs font-semibold text-[#0F172A]">{step.label}</p>
                          </div>
                        </div>
                        <span
                          className={`text-[11px] font-semibold shrink-0 ${
                            step.satisfied ? 'text-[#15803D]' : 'text-[#64748B]'
                          }`}
                        >
                          {step.currentValue}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>

              <div className="px-6 py-3.5 bg-white border-t border-[#E3E3E3] flex items-center justify-end">
                <button
                  type="button"
                  onClick={() => setDeptPreviewCandidate(null)}
                  className="px-4 py-2 text-xs font-semibold text-[#334155] bg-[#F6F6F6] hover:bg-[#EAEAEA] border border-[#E3E3E3] rounded-lg cursor-pointer"
                >
                  Close
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </div>
  );
}
