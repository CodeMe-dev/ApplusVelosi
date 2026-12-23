import { useEffect, useMemo, useState } from 'react';
import {
  ArrowRightCircle,
  Ban,
  Building2,
  Calendar,
  CalendarClock,
  CheckCircle2,
  Clock,
  ExternalLink,
  Eye,
  FileText,
  Filter,
  FolderOpen,
  Link2,
  Loader2,
  Mail,
  MapPin,
  RotateCcw,
  Search,
  Video,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { isDepartmentOnlyUserProfile } from '../config/departmentModules';
import { formatFriendlyFirestoreError } from '../firebase';
import {
  PENDING_RECRUITMENT_MOBILIZATION_STATUS,
  STANDARD_MASTER_DATA_CATALOG,
  addClientProjectOption,
  advanceCandidateToClientInterview,
  cancelCandidateInterview,
  confirmInterviewArrangement,
  declineCVTrackerMobilizationRequest,
  mobilizeCVTrackerToUnderprocess,
  normalizeClientProjectKey,
  rejectCandidateFromInterview,
  requestCVTrackerMobilization,
  rescheduleCandidateInterview,
  type CandidateInterviewType,
  type DeptInterviewMode,
} from '../services/firestoreService';
import {
  isCandidateInInterviewQueue,
  resolveCandidateInterviewMode,
  resolveCandidateInterviewQueueStatus,
  resolveCandidateInterviewType,
  type CVTrackerRecord,
  type InterviewQueueStatus,
} from '../types/mobilization';
import {
  addOrReplaceResumeLocalFile,
  appendCandidateLocalDocuments,
  deleteSingleCandidateLocalDoc,
  getCandidateDocSummaryMap,
  getCandidateLocalFiles,
  setCandidateDocAsResume,
  storedDocToFile,
  type CandidateDocSummary,
  type StoredCandidateDoc,
} from '../utils/localCandidateDocs';
import {
  getPrimaryDepartment,
  matchesDepartmentListScope,
  matchesDepartmentScope,
  mergeUniqueDropdownOptions,
  parseDepartmentList,
} from '../utils/textFormat';
import {
  addMinutesToHm,
  buildInterviewAlertItem,
  computeInterview2hAlerts,
  getLocalCurrentHm,
  getLocalTodayYmd,
  toInputDateYmd,
  toInputTimeHm,
} from '../utils/interviewReminders';
import { CandidateAttachmentQuickBar } from './CandidateAttachmentQuickBar';
import { CandidateFolderModal } from './CandidateFolderModal';
import { ClientProjectSelectInput } from './ClientProjectSelectInput';
import { CVTrackerCandidateModal } from './CVTrackerCandidateModal';
import { InterviewDetailsModal } from './InterviewDetailsModal';
import { InterviewReminderEmailModal } from './InterviewReminderEmailModal';
import { ResumePreviewModal } from './ResumePreviewModal';
import { ScrollableTableWrapper } from './ScrollableTableWrapper';

interface CandidateInterviewModuleProps {
  initialSelectedId?: string | null;
  onClearInitialSelection?: () => void;
  onNavigateToCVTracker?: () => void;
  onNavigateToUnderprocess?: (candidateId: string) => void;
}

type StageFilter = 'all' | 'Pending Arrangement' | 'Confirmed';

function isExternalHttpUrl(raw: string): boolean {
  const s = (raw || '').trim();
  return /^https?:\/\/\S+/i.test(s);
}

function getQueueStatusStyle(status: InterviewQueueStatus): {
  dotClass: string;
  textClass: string;
  label: string;
} {
  if (status === 'Confirmed') {
    return {
      dotClass: 'bg-[#2563EB]',
      textClass: 'text-[#1D4ED8]',
      label: 'Confirmed',
    };
  }
  if (status === 'Completed') {
    return {
      dotClass: 'bg-[#16A34A]',
      textClass: 'text-[#15803D]',
      label: 'Completed',
    };
  }
  return {
    dotClass: 'bg-[#EA580C]',
    textClass: 'text-[#C84D00]',
    label: 'Pending Arrangement',
  };
}

export function CandidateInterviewModule({
  initialSelectedId,
  onClearInitialSelection,
  onNavigateToCVTracker,
  onNavigateToUnderprocess,
}: CandidateInterviewModuleProps) {
  const {
    cvTracker,
    cvLineupHistory,
    candidates,
    criticalPositions,
    profile,
    permissions,
    cvTrackerSyncing,
    notify,
    getDropdownOptions,
  } = useAppData();

  const userDept = (profile?.department || '').trim();
  const isDepartmentOnlyUser = isDepartmentOnlyUserProfile(profile);

  // Filters
  const [stageFilter, setStageFilter] = useState<StageFilter>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [typeFilter, setTypeFilter] = useState<'' | CandidateInterviewType>('');
  const [modeFilter, setModeFilter] = useState<'' | DeptInterviewMode>('');

  // Candidate detail & resume preview state
  const [viewingRecordId, setViewingRecordId] = useState<string | null>(null);
  const [interviewDetailsRecord, setInterviewDetailsRecord] =
    useState<CVTrackerRecord | null>(null);
  const [reminderModalOpen, setReminderModalOpen] = useState(false);
  const [reminderTargetId, setReminderTargetId] = useState<string | null>(null);
  const [clockMs, setClockMs] = useState(() => Date.now());
  const [docSummaryMap, setDocSummaryMap] = useState<Record<string, CandidateDocSummary>>({});
  const [resumePreviewRecord, setResumePreviewRecord] = useState<CVTrackerRecord | null>(null);
  const [resumePreviewFile, setResumePreviewFile] = useState<File | null>(null);
  const [resumePreviewMode, setResumePreviewMode] = useState<'resume' | 'document'>('resume');
  const [resumePreviewFileName, setResumePreviewFileName] = useState('');
  const [resumePreviewLoading, setResumePreviewLoading] = useState(false);
  const [folderTarget, setFolderTarget] = useState<CVTrackerRecord | null>(null);
  const [folderDocs, setFolderDocs] = useState<StoredCandidateDoc[]>([]);
  const [folderLoading, setFolderLoading] = useState(false);

  useEffect(() => {
    const timer = window.setInterval(() => setClockMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  // Arrange / Confirm modal (Recruitment)
  const [arrangeRecord, setArrangeRecord] = useState<CVTrackerRecord | null>(null);
  const [arrangeType, setArrangeType] = useState<CandidateInterviewType>('Internal Interview');
  const [arrangeClientName, setArrangeClientName] = useState('');
  const [arrangeDate, setArrangeDate] = useState('');
  const [arrangeStart, setArrangeStart] = useState('10:00');
  const [arrangeEnd, setArrangeEnd] = useState('');
  const [arrangeMode, setArrangeMode] = useState<DeptInterviewMode>('Online');
  const [arrangeLinkOrVenue, setArrangeLinkOrVenue] = useState('');
  const [arrangeNotes, setArrangeNotes] = useState('');
  const [submittingArrange, setSubmittingArrange] = useState(false);

  // Move to Client Interview modal
  const [clientStageRecord, setClientStageRecord] = useState<CVTrackerRecord | null>(null);
  const [clientStageName, setClientStageName] = useState('');
  const [clientStageDate, setClientStageDate] = useState('');
  const [clientStageStart, setClientStageStart] = useState('10:00');
  const [clientStageEnd, setClientStageEnd] = useState('');
  const [clientStageMode, setClientStageMode] = useState<DeptInterviewMode>('Online');
  const [clientStageLinkOrVenue, setClientStageLinkOrVenue] = useState('');
  const [clientStageNotes, setClientStageNotes] = useState('');
  const [submittingClientStage, setSubmittingClientStage] = useState(false);

  // Reschedule modal
  const [rescheduleRecord, setRescheduleRecord] = useState<CVTrackerRecord | null>(null);
  const [rescheduleType, setRescheduleType] =
    useState<CandidateInterviewType>('Internal Interview');
  const [rescheduleClientName, setRescheduleClientName] = useState('');
  const [rescheduleDate, setRescheduleDate] = useState('');
  const [rescheduleStart, setRescheduleStart] = useState('10:00');
  const [rescheduleEnd, setRescheduleEnd] = useState('');
  const [rescheduleMode, setRescheduleMode] = useState<DeptInterviewMode>('Online');
  const [rescheduleLinkOrVenue, setRescheduleLinkOrVenue] = useState('');
  const [rescheduleReason, setRescheduleReason] = useState('');
  const [submittingReschedule, setSubmittingReschedule] = useState(false);

  // Mobilize modal (Dept request or Recruitment confirm)
  const [mobilizeRecord, setMobilizeRecord] = useState<CVTrackerRecord | null>(null);
  const [mobilizeNotes, setMobilizeNotes] = useState('');
  const [submittingMobilize, setSubmittingMobilize] = useState(false);
  const [decliningMobilizeId, setDecliningMobilizeId] = useState<string | null>(null);

  // Reject modal (required remarks)
  const [rejectRecord, setRejectRecord] = useState<CVTrackerRecord | null>(null);
  const [rejectRemarks, setRejectRemarks] = useState('');
  const [submittingReject, setSubmittingReject] = useState(false);

  // Cancel Interview & return to CV Tracker modal (Department & Recruitment)
  const [cancelRecord, setCancelRecord] = useState<CVTrackerRecord | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [submittingCancel, setSubmittingCancel] = useState(false);

  const lineupByCandidateId = useMemo(() => {
    const map = new Map<string, typeof cvLineupHistory>();
    for (const entry of cvLineupHistory) {
      const list = map.get(entry.cvTrackerId);
      if (list) list.push(entry);
      else map.set(entry.cvTrackerId, [entry]);
    }
    return map;
  }, [cvLineupHistory]);

  const clientProjectOptions = useMemo(
    () =>
      mergeUniqueDropdownOptions(
        getDropdownOptions('projects'),
        criticalPositions.map((p) => p.project),
        cvLineupHistory.map((h) => h.clientName),
        STANDARD_MASTER_DATA_CATALOG.projects
      ),
    [criticalPositions, cvLineupHistory, getDropdownOptions]
  );

  // Load local resume availability map
  useEffect(() => {
    let active = true;
    void getCandidateDocSummaryMap()
      .then((map) => {
        if (active) setDocSummaryMap(map);
      })
      .catch(() => {
        // Ignore IndexedDB unavailability in restricted environments
      });
    return () => {
      active = false;
    };
  }, [cvTracker.length]);

  // Scoped base queue (Department sees own department only; Recruitment sees ALL departments)
  const scopedQueue = useMemo(() => {
    return cvTracker
      .filter((r) => {
        if (!isCandidateInInterviewQueue(r)) return false;
        if (isDepartmentOnlyUser && userDept) {
          const rowLineups = lineupByCandidateId.get(r.id) ?? [];
          const matchedLineup = rowLineups.some((e) =>
            matchesDepartmentScope(e.department, userDept)
          );
          const matchedDept = matchesDepartmentListScope(r.departments, userDept);
          if (!matchedDept && !matchedLineup) return false;
        }
        return true;
      })
      .sort((a, b) => {
        const rank = (s: InterviewQueueStatus) =>
          s === 'Pending Arrangement' ? 0 : s === 'Confirmed' ? 1 : 2;
        const ra = rank(resolveCandidateInterviewQueueStatus(a));
        const rb = rank(resolveCandidateInterviewQueueStatus(b));
        if (ra !== rb) return ra - rb;
        const da = a.deptInterviewDate || a.interviewScheduledDate || '9999-12-31';
        const db = b.deptInterviewDate || b.interviewScheduledDate || '9999-12-31';
        if (da !== db) return da.localeCompare(db);
        return (a.timeStart || '').localeCompare(b.timeStart || '');
      });
  }, [cvTracker, isDepartmentOnlyUser, userDept, lineupByCandidateId]);

  const interview2hSummary = useMemo(
    () => computeInterview2hAlerts(scopedQueue, new Date(clockMs)),
    [scopedQueue, clockMs]
  );

  // Handle deep-link selection from notifications or global search
  useEffect(() => {
    if (!initialSelectedId) return;
    if (cvTrackerSyncing && cvTracker.length === 0) return;

    if (
      initialSelectedId === '__interview_2h__' ||
      initialSelectedId.startsWith('__interview_2h__:')
    ) {
      const targetId = initialSelectedId.includes(':')
        ? initialSelectedId.slice('__interview_2h__:'.length).trim() || null
        : null;
      if (!isDepartmentOnlyUser) {
        setReminderTargetId(targetId);
        setReminderModalOpen(true);
      } else if (targetId) {
        const match =
          scopedQueue.find((r) => r.id === targetId) ??
          cvTracker.find((r) => r.id === targetId) ??
          null;
        if (match) setInterviewDetailsRecord(match);
      }
      onClearInitialSelection?.();
      return;
    }

    if (initialSelectedId.startsWith('__interview_details__:')) {
      const targetId = initialSelectedId.slice('__interview_details__:'.length).trim();
      const match =
        scopedQueue.find((r) => r.id === targetId) ??
        cvTracker.find((r) => r.id === targetId) ??
        null;
      if (match) {
        setInterviewDetailsRecord(match);
      }
      onClearInitialSelection?.();
      return;
    }

    const match = scopedQueue.find((r) => r.id === initialSelectedId);
    if (match) {
      if (!isDepartmentOnlyUser && resolveCandidateInterviewQueueStatus(match) === 'Pending Arrangement') {
        openArrangeModal(match);
      } else {
        setViewingRecordId(match.id);
      }
    }
    onClearInitialSelection?.();
  }, [
    initialSelectedId,
    scopedQueue,
    cvTracker,
    cvTrackerSyncing,
    isDepartmentOnlyUser,
    onClearInitialSelection,
  ]);

  const stageCounts = useMemo(() => {
    let pending = 0;
    let confirmed = 0;
    for (const r of scopedQueue) {
      const st = resolveCandidateInterviewQueueStatus(r);
      if (st === 'Pending Arrangement') pending += 1;
      else if (st === 'Confirmed') confirmed += 1;
    }
    return {
      all: scopedQueue.length,
      pending,
      confirmed,
    };
  }, [scopedQueue]);

  const departmentFilterOptions = useMemo(() => {
    const counts = new Map<string, number>();
    for (const r of scopedQueue) {
      for (const d of parseDepartmentList(r.departments)) {
        const clean = d.trim();
        if (!clean) continue;
        counts.set(clean, (counts.get(clean) ?? 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .map(([value, count]) => ({ value, count }))
      .sort((a, b) => a.value.localeCompare(b.value));
  }, [scopedQueue]);

  const filteredRows = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return scopedQueue.filter((r) => {
      const queueStatus = resolveCandidateInterviewQueueStatus(r);
      const stageType = resolveCandidateInterviewType(r);
      const mode = resolveCandidateInterviewMode(r);

      if (stageFilter !== 'all' && queueStatus !== stageFilter) return false;
      if (typeFilter && stageType !== typeFilter) return false;
      if (modeFilter && mode !== modeFilter) return false;
      if (deptFilter) {
        const depts = parseDepartmentList(r.departments);
        if (!depts.some((d) => d.trim().toLowerCase() === deptFilter.toLowerCase())) {
          return false;
        }
      }
      if (q) {
        const haystack = [
          r.candidateName,
          r.positionApplied,
          r.departments,
          r.saltNumber,
          r.nationality,
          r.interviewClientName,
          r.interviewLinkOrVenue,
          r.interviewNotes,
          r.deptInterviewDate,
          r.interviewScheduledDate,
          stageType,
          mode,
          queueStatus,
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [scopedQueue, stageFilter, typeFilter, modeFilter, deptFilter, searchQuery]);

  const viewingRecord = useMemo(
    () => (viewingRecordId ? cvTracker.find((r) => r.id === viewingRecordId) ?? null : null),
    [viewingRecordId, cvTracker]
  );

  const isPendingMobilizationApproval = (record: CVTrackerRecord) =>
    !record.mobilizedCandidateId &&
    (record.proceedToMobilization || '').trim().toLowerCase() ===
      PENDING_RECRUITMENT_MOBILIZATION_STATUS.toLowerCase();

  // Modal openers
  function openArrangeModal(record: CVTrackerRecord) {
    const existingDate = toInputDateYmd(
      record.deptInterviewDate || record.interviewScheduledDate
    );
    const existingStart = toInputTimeHm(record.timeStart);
    const existingEnd = toInputTimeHm(record.timeEnd);
    const isNewSchedule = !existingDate;
    const resolvedDate = existingDate || getLocalTodayYmd();
    const resolvedStart = isNewSchedule
      ? getLocalCurrentHm()
      : existingStart || getLocalCurrentHm();
    const resolvedEnd = isNewSchedule
      ? addMinutesToHm(resolvedStart, 30)
      : existingEnd || addMinutesToHm(resolvedStart, 30);

    setArrangeRecord(record);
    setArrangeType(resolveCandidateInterviewType(record));
    setArrangeClientName(record.interviewClientName || record.recruitmentInterviewSendCvTo || '');
    setArrangeDate(resolvedDate);
    setArrangeStart(resolvedStart);
    setArrangeEnd(resolvedEnd);
    setArrangeMode(resolveCandidateInterviewMode(record));
    setArrangeLinkOrVenue(record.interviewLinkOrVenue || '');
    setArrangeNotes(record.interviewNotes || '');
  }

  function openClientStageModal(record: CVTrackerRecord) {
    const nowHm = getLocalCurrentHm();
    setClientStageRecord(record);
    setClientStageName(record.interviewClientName || record.recruitmentInterviewSendCvTo || '');
    setClientStageDate(getLocalTodayYmd());
    setClientStageStart(nowHm);
    setClientStageEnd(addMinutesToHm(nowHm, 30));
    setClientStageMode('Online');
    setClientStageLinkOrVenue('');
    setClientStageNotes('');
  }

  function openRescheduleModal(record: CVTrackerRecord) {
    const existingDate = toInputDateYmd(
      record.deptInterviewDate || record.interviewScheduledDate
    );
    const existingStart = toInputTimeHm(record.timeStart);
    const existingEnd = toInputTimeHm(record.timeEnd);
    const resolvedStart = existingStart || getLocalCurrentHm();
    const resolvedEnd = existingEnd || addMinutesToHm(resolvedStart, 30);

    setRescheduleRecord(record);
    setRescheduleType(resolveCandidateInterviewType(record));
    setRescheduleClientName(record.interviewClientName || record.recruitmentInterviewSendCvTo || '');
    setRescheduleDate(existingDate || getLocalTodayYmd());
    setRescheduleStart(resolvedStart);
    setRescheduleEnd(resolvedEnd);
    setRescheduleMode(resolveCandidateInterviewMode(record));
    setRescheduleLinkOrVenue(record.interviewLinkOrVenue || '');
    setRescheduleReason('');
  }

  async function refreshDocSummaries() {
    try {
      const map = await getCandidateDocSummaryMap();
      setDocSummaryMap(map);
    } catch {
      // Ignore IndexedDB unavailability
    }
  }

  async function openCandidateFolder(record: CVTrackerRecord) {
    setFolderTarget(record);
    setFolderLoading(true);
    try {
      const docs = await getCandidateLocalFiles(record.id);
      setFolderDocs(docs);
    } catch {
      notify('error', 'Unable to load cached folder files from browser storage.');
    } finally {
      setFolderLoading(false);
    }
  }

  async function handleOpenResumePreview(record: CVTrackerRecord, docOverride?: StoredCandidateDoc) {
    setResumePreviewRecord(record);
    if (docOverride) {
      setResumePreviewMode(docOverride.role);
      setResumePreviewFileName(docOverride.fileName);
      setResumePreviewFile(storedDocToFile(docOverride));
      setResumePreviewLoading(false);
      return;
    }
    setResumePreviewMode('resume');
    setResumePreviewFileName('');
    setResumePreviewFile(null);
    setResumePreviewLoading(true);
    try {
      const files = await getCandidateLocalFiles(record.id);
      const resumeDoc = files.find((d) => d.role === 'resume') ?? files[0];
      if (resumeDoc) {
        setResumePreviewMode(resumeDoc.role);
        setResumePreviewFileName(resumeDoc.fileName);
        setResumePreviewFile(storedDocToFile(resumeDoc));
      }
    } catch {
      notify('error', 'Unable to open resume preview from browser storage.');
    } finally {
      setResumePreviewLoading(false);
    }
  }

  function resolveCanonicalClientName(rawClientName: string): {
    canonical: string;
    isExisting: boolean;
  } {
    const clean = rawClientName.trim().replace(/\s+/g, ' ').toUpperCase();
    if (!clean) return { canonical: '', isExisting: false };
    const key = normalizeClientProjectKey(clean);
    const existing = clientProjectOptions.find(
      (opt) => normalizeClientProjectKey(opt) === key
    );
    if (existing) {
      return {
        canonical: existing.trim().replace(/\s+/g, ' ').toUpperCase(),
        isExisting: true,
      };
    }
    return { canonical: clean, isExisting: false };
  }

  async function persistNewClientIfCustom(rawClientName: string) {
    if (!profile) return;
    const { canonical, isExisting } = resolveCanonicalClientName(rawClientName);
    if (!canonical || isExisting) return;
    try {
      await addClientProjectOption(profile, canonical);
    } catch {
      // Non-blocking: interview record still saves even if master-data save fails
    }
  }

  // Action submit handlers
  async function handleConfirmArrangement() {
    if (!arrangeRecord || !profile) return;
    setSubmittingArrange(true);
    try {
      const resolved =
        arrangeType === 'Client Interview'
          ? resolveCanonicalClientName(arrangeClientName)
          : { canonical: '', isExisting: false };
      await confirmInterviewArrangement(profile, arrangeRecord, {
        interviewType: arrangeType,
        interviewDate: arrangeDate,
        timeStart: arrangeStart,
        timeEnd: arrangeEnd,
        interviewMode: arrangeMode,
        linkOrVenue: arrangeLinkOrVenue,
        clientName: resolved.canonical,
        notes: arrangeNotes,
      });
      if (resolved.canonical && !resolved.isExisting) {
        void persistNewClientIfCustom(resolved.canonical);
      }
      notify(
        'success',
        `Interview confirmed for ${arrangeRecord.candidateName} (${arrangeType} · ${arrangeMode}).`
      );
      setArrangeRecord(null);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSubmittingArrange(false);
    }
  }

  async function handleAdvanceToClientStage() {
    if (!clientStageRecord || !profile) return;
    const resolved = resolveCanonicalClientName(clientStageName);
    if (!resolved.canonical) {
      notify('error', 'Please select or manually enter a Client / Project Name.');
      return;
    }
    setSubmittingClientStage(true);
    try {
      await advanceCandidateToClientInterview(profile, clientStageRecord, {
        clientName: resolved.canonical,
        interviewDate: clientStageDate,
        timeStart: clientStageStart,
        timeEnd: clientStageEnd,
        interviewMode: clientStageMode,
        linkOrVenue: !isDepartmentOnlyUser ? clientStageLinkOrVenue : '',
        notes: clientStageNotes,
        initiatedByRecruitment: !isDepartmentOnlyUser,
      });
      if (!resolved.isExisting) {
        void persistNewClientIfCustom(resolved.canonical);
      }
      notify(
        'success',
        `${clientStageRecord.candidateName} advanced to Client Interview (${resolved.canonical}).`
      );
      setClientStageRecord(null);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSubmittingClientStage(false);
    }
  }

  async function handleRescheduleSubmit() {
    if (!rescheduleRecord || !profile) return;
    setSubmittingReschedule(true);
    try {
      const resolved =
        rescheduleType === 'Client Interview'
          ? resolveCanonicalClientName(rescheduleClientName)
          : { canonical: '', isExisting: false };
      await rescheduleCandidateInterview(profile, rescheduleRecord, {
        interviewType: rescheduleType,
        interviewDate: rescheduleDate,
        timeStart: rescheduleStart,
        timeEnd: rescheduleEnd,
        interviewMode: rescheduleMode,
        clientName: resolved.canonical,
        linkOrVenue: !isDepartmentOnlyUser ? rescheduleLinkOrVenue : '',
        reason: rescheduleReason,
        initiatedByRecruitment: !isDepartmentOnlyUser,
      });
      if (resolved.canonical && !resolved.isExisting) {
        void persistNewClientIfCustom(resolved.canonical);
      }
      notify(
        'success',
        `Interview rescheduled for ${rescheduleRecord.candidateName} (${rescheduleDate} at ${rescheduleStart}).`
      );
      setRescheduleRecord(null);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSubmittingReschedule(false);
    }
  }

  async function handleMobilizeSubmit() {
    if (!mobilizeRecord || !profile) return;
    setSubmittingMobilize(true);
    try {
      if (isDepartmentOnlyUser) {
        await requestCVTrackerMobilization(profile, mobilizeRecord, mobilizeNotes);
        notify(
          'success',
          `Mobilization requested for ${mobilizeRecord.candidateName}. Recruitment has been notified for approval.`
        );
      } else {
        const nextSr =
          candidates.reduce((max, c) => (c.srNo > max ? c.srNo : max), 0) + 1;
        const createdId = await mobilizeCVTrackerToUnderprocess(profile, mobilizeRecord, nextSr);
        notify(
          'success',
          `${mobilizeRecord.candidateName} approved and transferred to Underprocess.`
        );
        setMobilizeRecord(null);
        setMobilizeNotes('');
        if (onNavigateToUnderprocess) {
          onNavigateToUnderprocess(createdId);
        }
        return;
      }
      setMobilizeRecord(null);
      setMobilizeNotes('');
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSubmittingMobilize(false);
    }
  }

  async function handleDeclineMobilizeRequest(record: CVTrackerRecord) {
    if (!profile || isDepartmentOnlyUser) return;
    setDecliningMobilizeId(record.id);
    try {
      await declineCVTrackerMobilizationRequest(profile, record, 'Declined from interview stage');
      notify('success', `Mobilization request declined for ${record.candidateName}.`);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setDecliningMobilizeId(null);
    }
  }

  async function handleRejectSubmit() {
    if (!rejectRecord || !profile) return;
    if (!rejectRemarks.trim()) {
      notify('error', 'Please enter rejection remarks before saving.');
      return;
    }
    setSubmittingReject(true);
    try {
      await rejectCandidateFromInterview(profile, rejectRecord, rejectRemarks);
      notify(
        'success',
        `${rejectRecord.candidateName} marked as Rejected and recorded in Lineup History.`
      );
      setRejectRecord(null);
      setRejectRemarks('');
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSubmittingReject(false);
    }
  }

  async function handleCancelInterviewSubmit() {
    if (!cancelRecord || !profile) return;
    if (!cancelReason.trim()) {
      notify('error', 'Please enter a cancellation reason before returning the candidate to CV Tracker.');
      return;
    }
    setSubmittingCancel(true);
    try {
      await cancelCandidateInterview(profile, cancelRecord, cancelReason);
      notify(
        'success',
        `Interview cancelled for ${cancelRecord.candidateName}. Candidate returned to active CV Tracker for future use.`
      );
      setCancelRecord(null);
      setCancelReason('');
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSubmittingCancel(false);
    }
  }

  const hasActiveFilters = Boolean(
    searchQuery.trim() || deptFilter || typeFilter || modeFilter || stageFilter !== 'all'
  );

  return (
    <div className="space-y-5">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="font-display text-xl font-bold text-[#111111] tracking-tight">
              Candidate for Interview
            </h2>
            <span className="font-mono text-xs font-bold text-[#C84D00] tabular-nums">
              {scopedQueue.length}
            </span>
          </div>
          <p className="text-xs text-[#646469] mt-0.5">
            {isDepartmentOnlyUser
              ? `Active Internal & Client interview candidates for ${userDept || 'your department'}`
              : 'All departments lined-up candidates — arrange sessions, confirm links/venues, and progress outcomes'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto">
          {!isDepartmentOnlyUser && (
            <button
              type="button"
              onClick={() => {
                setReminderTargetId(null);
                setReminderModalOpen(true);
              }}
              className={`relative inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold rounded-lg border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                interview2hSummary.due.length > 0
                  ? 'bg-[#FFF4ED] hover:bg-[#FFE6D5] text-[#C84D00] border-[#FFD2B3]'
                  : 'bg-white hover:bg-[#F6F6F6] text-[#111111] border-[#E3E3E3]'
              }`}
              title="Open 2-hour pre-interview email reminders (To: Candidate, CC: Team)"
            >
              <Mail className="w-3.5 h-3.5 text-[#C84D00]" />
              <span>2h Email Reminders</span>
              {interview2hSummary.due.length > 0 && (
                <span className="ml-0.5 px-1.5 py-0.5 rounded-full bg-[#DC2626] text-white font-mono text-[10px] font-bold tabular-nums">
                  {interview2hSummary.due.length}
                </span>
              )}
            </button>
          )}
          {onNavigateToCVTracker && (
            <button
              type="button"
              onClick={onNavigateToCVTracker}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Calendar className="w-3.5 h-3.5" />
              Line Up from CV Tracker
            </button>
          )}
        </div>
      </div>

      {/* Stage Filter Segmented Control & Single-Line Filter Bar */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          {/* Interactive Stage Tabs */}
          <div
            role="tablist"
            aria-label="Interview arrangement status filter"
            className="inline-flex flex-wrap items-center gap-1 bg-[#F6F6F6] p-1 rounded-lg border border-[#E3E3E3]"
          >
            {(
              [
                { key: 'all', label: 'All', count: stageCounts.all },
                {
                  key: 'Pending Arrangement',
                  label: 'Pending Arrangement',
                  count: stageCounts.pending,
                },
                { key: 'Confirmed', label: 'Confirmed', count: stageCounts.confirmed },
              ] as const
            ).map((tab) => {
              const active = stageFilter === tab.key;
              return (
                <button
                  key={tab.key}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStageFilter(tab.key)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-[#1E1E22] text-white'
                      : 'text-[#52525B] hover:text-[#111111] hover:bg-white/70'
                  }`}
                >
                  <span>{tab.label}</span>
                  <span
                    className={`font-mono text-[11px] tabular-nums ${
                      active ? 'text-[#FF6900]' : 'text-[#71717A]'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          {hasActiveFilters && (
            <button
              type="button"
              onClick={() => {
                setStageFilter('all');
                setSearchQuery('');
                setDeptFilter('');
                setTypeFilter('');
                setModeFilter('');
              }}
              className="text-xs font-semibold text-[#C84D00] hover:underline cursor-pointer whitespace-nowrap"
            >
              Reset filters
            </button>
          )}
        </div>

        {/* Search & Dropdown Filters */}
        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-[#746661] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search candidate, position, client, SALT, link or venue..."
              aria-label="Search candidates for interview"
              className="w-full pl-8 pr-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
            />
          </div>

          {!isDepartmentOnlyUser && departmentFilterOptions.length > 0 && (
            <select
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
              aria-label="Filter by Department"
              className="px-3 py-2 text-xs font-medium text-[#111111] bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900] cursor-pointer"
            >
              <option value="">All Departments</option>
              {departmentFilterOptions.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.value} ({opt.count})
                </option>
              ))}
            </select>
          )}

          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value as '' | CandidateInterviewType)}
            aria-label="Filter by Interview Type"
            className="px-3 py-2 text-xs font-medium text-[#111111] bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900] cursor-pointer"
          >
            <option value="">All Interview Types</option>
            <option value="Internal Interview">Internal Interview</option>
            <option value="Client Interview">Client Interview</option>
          </select>

          <select
            value={modeFilter}
            onChange={(e) => setModeFilter(e.target.value as '' | DeptInterviewMode)}
            aria-label="Filter by Interview Mode"
            className="px-3 py-2 text-xs font-medium text-[#111111] bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900] cursor-pointer"
          >
            <option value="">All Modes</option>
            <option value="Online">Online</option>
            <option value="Face-to-Face">Face-to-Face</option>
          </select>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-[#F0F0F0] text-xs text-[#646469]">
          <span className="inline-flex items-center gap-1.5 font-medium text-[#323233]">
            <Filter className="w-3.5 h-3.5 text-[#646469]" />
            Showing <strong className="font-mono tabular-nums">{filteredRows.length}</strong> of{' '}
            <strong className="font-mono tabular-nums">{scopedQueue.length}</strong> candidates for
            interview
          </span>
        </div>
      </div>

      {/* Main Coordination Table */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
        {cvTrackerSyncing && filteredRows.length === 0 ? (
          <div className="p-10 text-center text-xs text-[#646469]">
            Loading interview queue...
          </div>
        ) : filteredRows.length === 0 ? (
          <div className="p-10 text-center space-y-2.5">
            <Calendar className="w-7 h-7 text-[#A1A1AA] mx-auto" />
            <p className="text-sm font-semibold text-[#111111]">
              {scopedQueue.length === 0
                ? 'No candidates currently lined up for interview'
                : 'No interview candidates match your active filters'}
            </p>
            <p className="text-xs text-[#646469] max-w-md mx-auto">
              {scopedQueue.length === 0
                ? 'Click Line Up on any candidate in CV Tracker to schedule an Internal Interview or Client Interview.'
                : 'Try clearing one or more filters to view all scheduled and pending interviews.'}
            </p>
            {scopedQueue.length === 0 && onNavigateToCVTracker && (
              <div className="pt-1">
                <button
                  type="button"
                  onClick={onNavigateToCVTracker}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
                >
                  Open CV Tracker
                </button>
              </div>
            )}
          </div>
        ) : (
          <ScrollableTableWrapper>
            <table className="w-full text-left border-collapse min-w-[1120px]">
              <thead>
                <tr className="bg-[#1E1E22] text-white text-[11px] font-semibold uppercase tracking-wider">
                  <th className="px-3.5 py-3 w-12">Sr.</th>
                  <th className="px-3.5 py-3 min-w-[190px]">Candidate Name</th>
                  <th className="px-3.5 py-3 min-w-[175px]">Position & Dept</th>
                  <th className="px-3.5 py-3 min-w-[160px]">Interview Stage</th>
                  <th className="px-3.5 py-3 min-w-[165px]">Schedule & Mode</th>
                  <th className="px-3.5 py-3 min-w-[170px]">Link / Venue</th>
                  <th className="px-3.5 py-3 min-w-[140px]">Status</th>
                  <th className="px-3.5 py-3 w-28 text-center">CV &amp; Folder</th>
                  <th className="px-3.5 py-3 min-w-[270px]">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEFEF] text-xs">
                {filteredRows.map((row, idx) => {
                  const queueStatus = resolveCandidateInterviewQueueStatus(row);
                  const statusStyle = getQueueStatusStyle(queueStatus);
                  const stageType = resolveCandidateInterviewType(row);
                  const mode = resolveCandidateInterviewMode(row);
                  const dateVal = row.deptInterviewDate || row.interviewScheduledDate || '—';
                  const timeWindow = [row.timeStart, row.timeEnd].filter(Boolean).join(' – ');
                  const linkOrVenue = (row.interviewLinkOrVenue || '').trim();
                  const docSummary = docSummaryMap[row.id];
                  const pendingMobApproval = isPendingMobilizationApproval(row);
                  const isClientStage = stageType === 'Client Interview';
                  const alertItem =
                    queueStatus === 'Confirmed'
                      ? buildInterviewAlertItem(row, new Date(clockMs))
                      : null;

                  return (
                    <tr
                      key={row.id}
                      className="hover:bg-[#FAFAFA] transition-colors align-top"
                    >
                      <td className="px-3.5 py-3 font-mono text-[11px] text-[#646469] tabular-nums">
                        {idx + 1}
                      </td>

                      <td className="px-3.5 py-3">
                        <button
                          type="button"
                          onClick={() => setViewingRecordId(row.id)}
                          className="font-semibold text-[#111111] hover:text-[#C84D00] hover:underline text-left cursor-pointer"
                        >
                          {row.candidateName || '—'}
                        </button>
                        <div className="text-[11px] text-[#646469] mt-0.5 flex flex-wrap items-center gap-x-1.5">
                          {row.nationality && <span>{row.nationality}</span>}
                          {row.saltNumber && (
                            <span className="font-mono text-[#52525B]">
                              {row.nationality ? '· ' : ''}
                              {row.saltNumber}
                            </span>
                          )}
                        </div>
                        {row.interviewNotes && (
                          <p
                            className="text-[11px] text-[#52525B] mt-1 line-clamp-2 max-w-[230px]"
                            title={row.interviewNotes}
                          >
                            {row.interviewNotes}
                          </p>
                        )}
                      </td>

                      <td className="px-3.5 py-3">
                        <p className="font-medium text-[#111111] leading-snug">
                          {row.positionApplied || '—'}
                        </p>
                        <p className="text-[11px] font-semibold text-[#C84D00] mt-0.5">
                          {row.departments || 'Unassigned'}
                        </p>
                      </td>

                      <td className="px-3.5 py-3">
                        <div className="flex items-center gap-1.5 font-semibold text-[#111111]">
                          {isClientStage ? (
                            <Building2 className="w-3.5 h-3.5 text-[#1E1E22] shrink-0" />
                          ) : (
                            <Calendar className="w-3.5 h-3.5 text-[#C84D00] shrink-0" />
                          )}
                          <span>{stageType}</span>
                        </div>
                        {isClientStage && row.interviewClientName && (
                          <p className="text-[11px] text-[#52525B] mt-0.5 truncate max-w-[175px]">
                            Client:{' '}
                            <strong className="text-[#111111] uppercase">
                              {row.interviewClientName.toUpperCase()}
                            </strong>
                          </p>
                        )}
                        {row.interviewRequestedBy && (
                          <p className="text-[10px] text-[#71717A] mt-0.5 truncate max-w-[175px]">
                            By {row.interviewRequestedBy}
                          </p>
                        )}
                      </td>

                      <td className="px-3.5 py-3">
                        <p className="font-mono text-xs font-semibold text-[#111111] tabular-nums">
                          {dateVal}
                        </p>
                        {timeWindow && (
                          <p className="font-mono text-[11px] text-[#52525B] tabular-nums mt-0.5">
                            {timeWindow}
                          </p>
                        )}
                        <div
                          className={`inline-flex items-center gap-1 text-[11px] font-semibold mt-1 ${
                            mode === 'Online' ? 'text-[#1D4ED8]' : 'text-[#15803D]'
                          }`}
                        >
                          {mode === 'Online' ? (
                            <Video className="w-3 h-3 shrink-0" />
                          ) : (
                            <MapPin className="w-3 h-3 shrink-0" />
                          )}
                          <span>{mode}</span>
                        </div>
                      </td>

                      <td className="px-3.5 py-3">
                        {linkOrVenue ? (
                          isExternalHttpUrl(linkOrVenue) ? (
                            <a
                              href={linkOrVenue}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 text-xs font-semibold text-[#1D4ED8] hover:underline break-all"
                            >
                              <Link2 className="w-3.5 h-3.5 shrink-0" />
                              <span className="line-clamp-2">Join Meeting Link</span>
                              <ExternalLink className="w-3 h-3 shrink-0" />
                            </a>
                          ) : (
                            <p
                              className="text-xs text-[#323233] leading-snug line-clamp-2 max-w-[190px]"
                              title={linkOrVenue}
                            >
                              {linkOrVenue}
                            </p>
                          )
                        ) : (
                          <span className="text-[11px] italic text-[#94A3B8]">
                            Pending Recruitment
                          </span>
                        )}
                        {row.interviewArrangedBy && (
                          <p className="text-[10px] text-[#71717A] mt-1">
                            Confirmed by {row.interviewArrangedBy}
                          </p>
                        )}
                      </td>

                      <td className="px-3.5 py-3">
                        <div
                          className={`inline-flex items-center gap-1.5 text-xs font-semibold ${statusStyle.textClass}`}
                        >
                          <span className={`w-2 h-2 rounded-full shrink-0 ${statusStyle.dotClass}`} />
                          <span>{statusStyle.label}</span>
                        </div>
                        {alertItem?.bucket === 'due' && (
                          <p className="text-[10px] font-bold text-[#DC2626] mt-1">
                            2h Alert · {alertItem.countdownLabel}
                          </p>
                        )}
                        {alertItem?.bucket === 'sent' && !isDepartmentOnlyUser && (
                          <p className="text-[10px] font-semibold text-[#15803D] mt-1">
                            Reminder Email Sent
                          </p>
                        )}
                        {pendingMobApproval && (
                          <p className="text-[11px] font-semibold text-[#B45309] mt-1 inline-flex items-center gap-1">
                            <Clock className="w-3 h-3 shrink-0" />
                            Mobilize Pending
                          </p>
                        )}
                      </td>

                      <td className="px-3.5 py-3 text-center">
                        {docSummary?.hasResume ||
                        (docSummary?.totalCount ?? 0) > 0 ||
                        isExternalHttpUrl(row.onlineApplication?.externalCvUrl || '') ? (
                          <div className="inline-flex flex-col items-center gap-1">
                            {docSummary?.hasResume ? (
                              <button
                                type="button"
                                onClick={() => void handleOpenResumePreview(row)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#FFF4ED] hover:text-[#C84D00] border border-[#E3E3E3] rounded cursor-pointer"
                                title={docSummary.resumeName || 'Preview candidate resume'}
                              >
                                <FileText className="w-3 h-3" />
                                Resume
                              </button>
                            ) : isExternalHttpUrl(row.onlineApplication?.externalCvUrl || '') ? (
                              <a
                                href={(row.onlineApplication?.externalCvUrl || '').trim()}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#BFDBFE] rounded"
                                title="Open External CV Link"
                              >
                                <FileText className="w-3 h-3" />
                                CV Link
                              </a>
                            ) : null}
                            {(docSummary?.totalCount ?? 0) > 0 && (
                              <button
                                type="button"
                                onClick={() => void openCandidateFolder(row)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#334155] bg-white hover:bg-[#FFF4ED] hover:text-[#C84D00] border border-[#CBD5E1] rounded cursor-pointer"
                                title="Open Candidate Folder"
                              >
                                <FolderOpen className="w-3 h-3 text-[#C84D00]" />
                                Folder ({docSummary?.totalCount})
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-[11px] text-[#A1A1AA]">—</span>
                        )}
                      </td>

                      <td className="px-3.5 py-3">
                        <div className="flex flex-wrap items-center gap-1.5">
                          {/* Interview Details Modal Button */}
                          <button
                            type="button"
                            onClick={() => setInterviewDetailsRecord(row)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#1E1E22] bg-[#F4F4F5] hover:bg-[#E4E4E7] border border-[#D4D4D8] rounded cursor-pointer"
                            title="View interview schedule, link/venue, and notes"
                          >
                            <Eye className="w-3 h-3" />
                            Details
                          </button>

                          {/* Recruitment 2-Hour Email Reminder Button */}
                          {!isDepartmentOnlyUser && queueStatus === 'Confirmed' && (
                            <button
                              type="button"
                              onClick={() => {
                                setReminderTargetId(row.id);
                                setReminderModalOpen(true);
                              }}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded border cursor-pointer ${
                                alertItem?.bucket === 'due'
                                  ? 'bg-[#FFF4ED] hover:bg-[#FFE6D5] text-[#C84D00] border-[#FFD2B3]'
                                  : 'bg-white hover:bg-[#F8FAFC] text-[#334155] border-[#CBD5E1]'
                              }`}
                              title="Send interview reminder email to candidate & CC team"
                            >
                              <Mail className="w-3 h-3" />
                              Email
                            </button>
                          )}

                          {/* Recruitment Arrange / Edit Link */}
                          {!isDepartmentOnlyUser && (
                            <button
                              type="button"
                              onClick={() => openArrangeModal(row)}
                              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded border cursor-pointer ${
                                queueStatus === 'Pending Arrangement'
                                  ? 'bg-[#FF6900] hover:bg-[#E55E00] text-[#18181B] border-[#FF6900]'
                                  : 'bg-[#EFF6FF] hover:bg-[#DBEAFE] text-[#1D4ED8] border-[#BFDBFE]'
                              }`}
                            >
                              <Link2 className="w-3 h-3" />
                              {queueStatus === 'Pending Arrangement' ? 'Arrange' : 'Edit Link'}
                            </button>
                          )}

                          {/* Move to Client Interview (for Internal Interview candidates) */}
                          {stageType === 'Internal Interview' && (
                            <button
                              type="button"
                              onClick={() => openClientStageModal(row)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#111111] bg-[#F4F4F5] hover:bg-[#E4E4E7] border border-[#D4D4D8] rounded cursor-pointer"
                              title="Advance candidate from Internal Interview to Client Interview"
                            >
                              <Building2 className="w-3 h-3" />
                              Client Stage
                            </button>
                          )}

                          {/* Reschedule */}
                          <button
                            type="button"
                            onClick={() => openRescheduleModal(row)}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#334155] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#CBD5E1] rounded cursor-pointer"
                          >
                            <CalendarClock className="w-3 h-3" />
                            Reschedule
                          </button>

                          {/* Mobilize / Approve Mobilization */}
                          {isDepartmentOnlyUser ? (
                            pendingMobApproval ? (
                              <span className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded">
                                <Clock className="w-3 h-3" />
                                Pending Approval
                              </span>
                            ) : (
                              <button
                                type="button"
                                onClick={() => {
                                  setMobilizeRecord(row);
                                  setMobilizeNotes('');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] rounded cursor-pointer"
                              >
                                <ArrowRightCircle className="w-3 h-3" />
                                Mobilize
                              </button>
                            )
                          ) : pendingMobApproval ? (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setMobilizeRecord(row);
                                  setMobilizeNotes('');
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-white bg-[#15803D] hover:bg-[#166534] rounded cursor-pointer"
                              >
                                <CheckCircle2 className="w-3 h-3" />
                                Approve Mobilize
                              </button>
                              <button
                                type="button"
                                disabled={decliningMobilizeId === row.id}
                                onClick={() => void handleDeclineMobilizeRequest(row)}
                                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#B45309] bg-[#FFFBEB] hover:bg-[#FEF3C7] border border-[#FDE68A] rounded cursor-pointer disabled:opacity-50"
                              >
                                Decline
                              </button>
                            </>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setMobilizeRecord(row);
                                setMobilizeNotes('');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] rounded cursor-pointer"
                            >
                              <ArrowRightCircle className="w-3 h-3" />
                              Mobilize
                            </button>
                          )}

                          {/* Reject */}
                          <button
                            type="button"
                            onClick={() => {
                              setRejectRecord(row);
                              setRejectRemarks('');
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#DC2626] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded cursor-pointer"
                          >
                            <Ban className="w-3 h-3" />
                            Reject
                          </button>

                          {/* Cancel Interview & Return to CV Tracker (Department & Recruitment) */}
                          <button
                            type="button"
                            onClick={() => {
                              setCancelRecord(row);
                              setCancelReason('');
                            }}
                            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#52525B] bg-white hover:bg-[#F4F4F5] border border-[#D4D4D8] rounded cursor-pointer"
                            title="Cancel interview and send candidate back to CV Tracker for future use"
                          >
                            <RotateCcw className="w-3 h-3" />
                            Cancel
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </ScrollableTableWrapper>
        )}
      </div>

      {/* Candidate Detail & Lineup History Modal */}
      {viewingRecord && (
        <CVTrackerCandidateModal
          record={viewingRecord}
          docInfo={docSummaryMap[viewingRecord.id]}
          lineupEntries={lineupByCandidateId.get(viewingRecord.id) ?? []}
          isDepartmentOnlyUser={isDepartmentOnlyUser}
          canEdit={false}
          canTransfer={Boolean(permissions.canTransferCandidate && !isDepartmentOnlyUser)}
          canManageLineups={false}
          isSubModalOpen={Boolean(resumePreviewRecord || folderTarget)}
          onClose={() => setViewingRecordId(null)}
          onViewResume={(rec) => void handleOpenResumePreview(rec)}
          onOpenFolder={(rec) => void openCandidateFolder(rec)}
          onEdit={() => {}}
          onReject={(rec) => {
            setViewingRecordId(null);
            setRejectRecord(rec);
            setRejectRemarks('');
          }}
          onRequestMobilize={(rec) => {
            setViewingRecordId(null);
            setMobilizeRecord(rec);
            setMobilizeNotes('');
          }}
          onNavigateToUnderprocess={onNavigateToUnderprocess}
        />
      )}

      {/* Candidate Folder Pop-up Modal */}
      <CandidateFolderModal
        isOpen={Boolean(folderTarget)}
        candidateName={folderTarget?.candidateName || ''}
        department={getPrimaryDepartment(folderTarget?.departments)}
        positionApplied={folderTarget?.positionApplied}
        saltNumber={folderTarget?.saltNumber}
        docs={folderDocs}
        loading={folderLoading}
        canEdit={!isDepartmentOnlyUser && permissions.canEditCandidate}
        baseMode="cv_pipeline"
        onClose={() => {
          setFolderTarget(null);
          setFolderDocs([]);
        }}
        onPreviewDoc={(docItem) => {
          if (!folderTarget) return;
          void handleOpenResumePreview(folderTarget, docItem);
        }}
        onUploadDocs={async (files) => {
          if (!folderTarget) return;
          const fileList = Array.from(files);
          const updated = await appendCandidateLocalDocuments(folderTarget.id, fileList);
          setFolderDocs(updated);
          await refreshDocSummaries();
          notify(
            'success',
            `Added ${fileList.length} file${fileList.length === 1 ? '' : 's'} to ${folderTarget.candidateName}'s folder.`
          );
        }}
        onSetAsResume={async (docId) => {
          if (!folderTarget) return;
          const updated = await setCandidateDocAsResume(folderTarget.id, docId);
          setFolderDocs(updated);
          await refreshDocSummaries();
          notify('success', 'Updated primary Resume / CV for this candidate.');
        }}
        onRemoveDoc={async (docId) => {
          if (!folderTarget) return;
          await deleteSingleCandidateLocalDoc(docId);
          const updated = await getCandidateLocalFiles(folderTarget.id);
          setFolderDocs(updated);
          await refreshDocSummaries();
        }}
        onSaveAllToLocalFolder={() => {
          if (!folderTarget || folderDocs.length === 0) return;
          for (const docItem of folderDocs) {
            const url = URL.createObjectURL(docItem.blob);
            const a = document.createElement('a');
            a.href = url;
            a.download = docItem.fileName;
            document.body.appendChild(a);
            a.click();
            document.body.removeChild(a);
            window.setTimeout(() => URL.revokeObjectURL(url), 1000);
          }
        }}
      />

      {/* Resume Preview Modal */}
      {resumePreviewRecord && (
        <ResumePreviewModal
          isOpen
          candidateName={resumePreviewRecord.candidateName}
          positionApplied={resumePreviewRecord.positionApplied}
          department={resumePreviewRecord.departments}
          saltNumber={resumePreviewRecord.saltNumber}
          mode={resumePreviewMode}
          file={resumePreviewFile}
          fileName={
            resumePreviewFileName ||
            resumePreviewFile?.name ||
            docSummaryMap[resumePreviewRecord.id]?.resumeName ||
            `${resumePreviewRecord.candidateName}-Resume`
          }
          loading={resumePreviewLoading}
          canEdit={!isDepartmentOnlyUser && permissions.canEditCandidate}
          onAttachOrReplaceFile={async (pickedFile) => {
            const target = resumePreviewRecord;
            const saved = await addOrReplaceResumeLocalFile(
              target.id,
              pickedFile,
              'Saved locally on this browser'
            );
            await refreshDocSummaries();
            if (folderTarget?.id === target.id) {
              setFolderDocs(await getCandidateLocalFiles(target.id));
            }
            setResumePreviewMode('resume');
            setResumePreviewFileName(saved.fileName);
            setResumePreviewFile(storedDocToFile(saved));
            notify('success', `Attached "${pickedFile.name}" for ${target.candidateName}.`);
          }}
          onOpenCandidateFolder={() => {
            const rec = resumePreviewRecord;
            setResumePreviewRecord(null);
            setResumePreviewFile(null);
            void openCandidateFolder(rec);
          }}
          onClose={() => {
            setResumePreviewRecord(null);
            setResumePreviewFile(null);
            setResumePreviewFileName('');
          }}
        />
      )}

      {/* 1. Arrange & Confirm Interview Modal (Recruitment) */}
      {arrangeRecord && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[#111111]">
                  Arrange & Confirm Interview
                </h3>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  {arrangeRecord.candidateName}
                  {arrangeRecord.departments ? ` · ${arrangeRecord.departments}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setArrangeRecord(null)}
                className="p-1.5 text-[#64748B] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <CandidateAttachmentQuickBar
              record={arrangeRecord}
              docSummary={docSummaryMap[arrangeRecord.id]}
              onPreviewResume={(rec) => void handleOpenResumePreview(rec)}
              onOpenFolderModal={(rec) => void openCandidateFolder(rec)}
            />

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#334155] mb-1.5">
                  Interview Type
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setArrangeType('Internal Interview')}
                    className={`flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg border cursor-pointer ${
                      arrangeType === 'Internal Interview'
                        ? 'bg-[#FFF4ED] text-[#C84D00] border-[#FF6900]'
                        : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]'
                    }`}
                  >
                    <Calendar className="w-3.5 h-3.5" />
                    Internal Interview
                  </button>
                  <button
                    type="button"
                    onClick={() => setArrangeType('Client Interview')}
                    className={`flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg border cursor-pointer ${
                      arrangeType === 'Client Interview'
                        ? 'bg-[#1E1E22] text-white border-[#1E1E22]'
                        : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]'
                    }`}
                  >
                    <Building2 className="w-3.5 h-3.5" />
                    Client Interview
                  </button>
                </div>
              </div>

              {arrangeType === 'Client Interview' && (
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Client / Project Name
                  </label>
                  <ClientProjectSelectInput
                    value={arrangeClientName}
                    options={clientProjectOptions}
                    onChange={setArrangeClientName}
                    placeholder="Select Client / Project..."
                    disabled={submittingArrange}
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-[#334155] mb-1.5">
                  Interview Mode
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setArrangeMode('Online')}
                    className={`flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg border cursor-pointer ${
                      arrangeMode === 'Online'
                        ? 'bg-[#EFF6FF] text-[#1D4ED8] border-[#3B82F6]'
                        : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]'
                    }`}
                  >
                    <Video className="w-3.5 h-3.5" />
                    Online
                  </button>
                  <button
                    type="button"
                    onClick={() => setArrangeMode('Face-to-Face')}
                    className={`flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg border cursor-pointer ${
                      arrangeMode === 'Face-to-Face'
                        ? 'bg-[#F0FDF4] text-[#15803D] border-[#22C55E]'
                        : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]'
                    }`}
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    Face-to-Face
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Date <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    type="date"
                    value={arrangeDate}
                    onChange={(e) => setArrangeDate(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Start <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    type="time"
                    value={arrangeStart}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setArrangeStart(nextStart);
                      const autoEnd = addMinutesToHm(nextStart, 30);
                      if (autoEnd) setArrangeEnd(autoEnd);
                    }}
                    className="w-full px-2.5 py-2 text-xs font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    End
                  </label>
                  <input
                    type="time"
                    value={arrangeEnd}
                    onChange={(e) => setArrangeEnd(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                  {arrangeMode === 'Online' ? 'Meeting Link' : 'Interview Venue / Office Room'}{' '}
                  <span className="text-[#DC2626]">*</span>
                </label>
                <input
                  type="text"
                  value={arrangeLinkOrVenue}
                  onChange={(e) => setArrangeLinkOrVenue(e.target.value)}
                  placeholder={
                    arrangeMode === 'Online'
                      ? 'https://teams.microsoft.com/l/meetup-join/...'
                      : 'e.g. Khobar HQ — Meeting Room 2'
                  }
                  className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                  Arrangement Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  value={arrangeNotes}
                  onChange={(e) => setArrangeNotes(e.target.value)}
                  placeholder="Panel members, instructions, or candidate confirmation notes..."
                  className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E3E3E3]">
              <button
                type="button"
                disabled={submittingArrange}
                onClick={() => setArrangeRecord(null)}
                className="px-4 py-2 text-xs font-semibold text-[#323233] border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  submittingArrange ||
                  !arrangeDate.trim() ||
                  !arrangeStart.trim() ||
                  !arrangeLinkOrVenue.trim()
                }
                onClick={() => void handleConfirmArrangement()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-50"
              >
                {submittingArrange ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CheckCircle2 className="w-3.5 h-3.5" />
                )}
                {submittingArrange ? 'Saving...' : 'Confirm Interview'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 2. Move to Client Interview Modal */}
      {clientStageRecord && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[#111111]">
                  Advance to Client Interview
                </h3>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  {clientStageRecord.candidateName}
                  {clientStageRecord.positionApplied
                    ? ` · ${clientStageRecord.positionApplied}`
                    : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setClientStageRecord(null)}
                className="p-1.5 text-[#64748B] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <CandidateAttachmentQuickBar
              record={clientStageRecord}
              docSummary={docSummaryMap[clientStageRecord.id]}
              onPreviewResume={(rec) => void handleOpenResumePreview(rec)}
              onOpenFolderModal={(rec) => void openCandidateFolder(rec)}
            />

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                  Client / Project Name <span className="text-[#DC2626]">*</span>
                </label>
                <ClientProjectSelectInput
                  value={clientStageName}
                  options={clientProjectOptions}
                  onChange={setClientStageName}
                  placeholder="Select Client / Project..."
                  disabled={submittingClientStage}
                />
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-[#334155] mb-1.5">
                  Interview Mode
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setClientStageMode('Online')}
                    className={`flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg border cursor-pointer ${
                      clientStageMode === 'Online'
                        ? 'bg-[#EFF6FF] text-[#1D4ED8] border-[#3B82F6]'
                        : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]'
                    }`}
                  >
                    <Video className="w-3.5 h-3.5" />
                    Online
                  </button>
                  <button
                    type="button"
                    onClick={() => setClientStageMode('Face-to-Face')}
                    className={`flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg border cursor-pointer ${
                      clientStageMode === 'Face-to-Face'
                        ? 'bg-[#F0FDF4] text-[#15803D] border-[#22C55E]'
                        : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]'
                    }`}
                  >
                    <MapPin className="w-3.5 h-3.5" />
                    Face-to-Face
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Date <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    type="date"
                    value={clientStageDate}
                    onChange={(e) => setClientStageDate(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Start <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    type="time"
                    value={clientStageStart}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setClientStageStart(nextStart);
                      const autoEnd = addMinutesToHm(nextStart, 30);
                      if (autoEnd) setClientStageEnd(autoEnd);
                    }}
                    className="w-full px-2.5 py-2 text-xs font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    End
                  </label>
                  <input
                    type="time"
                    value={clientStageEnd}
                    onChange={(e) => setClientStageEnd(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
              </div>

              {!isDepartmentOnlyUser && (
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    {clientStageMode === 'Online'
                      ? 'Meeting Link (Optional)'
                      : 'Client Venue (Optional)'}
                  </label>
                  <input
                    type="text"
                    value={clientStageLinkOrVenue}
                    onChange={(e) => setClientStageLinkOrVenue(e.target.value)}
                    placeholder={
                      clientStageMode === 'Online'
                        ? 'https://teams.microsoft.com/...'
                        : 'Client office address or room...'
                    }
                    className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                  Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  value={clientStageNotes}
                  onChange={(e) => setClientStageNotes(e.target.value)}
                  placeholder="Client panel or preparation details..."
                  className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E3E3E3]">
              <button
                type="button"
                disabled={submittingClientStage}
                onClick={() => setClientStageRecord(null)}
                className="px-4 py-2 text-xs font-semibold text-[#323233] border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  submittingClientStage ||
                  !clientStageName.trim() ||
                  !clientStageDate.trim() ||
                  !clientStageStart.trim()
                }
                onClick={() => void handleAdvanceToClientStage()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#1E1E22] hover:bg-[#2C2C31] rounded-lg cursor-pointer disabled:opacity-50"
              >
                {submittingClientStage ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Building2 className="w-3.5 h-3.5 text-[#FF6900]" />
                )}
                {submittingClientStage ? 'Advancing...' : 'Move to Client Interview'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 4. Reschedule Interview Modal */}
      {rescheduleRecord && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[#111111]">
                  Reschedule Interview
                </h3>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  {rescheduleRecord.candidateName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRescheduleRecord(null)}
                className="p-1.5 text-[#64748B] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <CandidateAttachmentQuickBar
              record={rescheduleRecord}
              docSummary={docSummaryMap[rescheduleRecord.id]}
              onPreviewResume={(rec) => void handleOpenResumePreview(rec)}
              onOpenFolderModal={(rec) => void openCandidateFolder(rec)}
            />

            <div className="space-y-3">
              <div>
                <label className="block text-[11px] font-semibold text-[#334155] mb-1.5">
                  Interview Type
                </label>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setRescheduleType('Internal Interview')}
                    className={`flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg border cursor-pointer ${
                      rescheduleType === 'Internal Interview'
                        ? 'bg-[#FFF4ED] text-[#C84D00] border-[#FF6900]'
                        : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]'
                    }`}
                  >
                    Internal Interview
                  </button>
                  <button
                    type="button"
                    onClick={() => setRescheduleType('Client Interview')}
                    className={`flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg border cursor-pointer ${
                      rescheduleType === 'Client Interview'
                        ? 'bg-[#1E1E22] text-white border-[#1E1E22]'
                        : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]'
                    }`}
                  >
                    Client Interview
                  </button>
                </div>
              </div>

              {rescheduleType === 'Client Interview' && (
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Client / Project Name
                  </label>
                  <ClientProjectSelectInput
                    value={rescheduleClientName}
                    options={clientProjectOptions}
                    onChange={setRescheduleClientName}
                    placeholder="Select Client / Project..."
                    disabled={submittingReschedule}
                  />
                </div>
              )}

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setRescheduleMode('Online')}
                  className={`flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg border cursor-pointer ${
                    rescheduleMode === 'Online'
                      ? 'bg-[#EFF6FF] text-[#1D4ED8] border-[#3B82F6]'
                      : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]'
                  }`}
                >
                  <Video className="w-3.5 h-3.5" />
                  Online
                </button>
                <button
                  type="button"
                  onClick={() => setRescheduleMode('Face-to-Face')}
                  className={`flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-lg border cursor-pointer ${
                    rescheduleMode === 'Face-to-Face'
                      ? 'bg-[#F0FDF4] text-[#15803D] border-[#22C55E]'
                      : 'bg-[#F8FAFC] text-[#475569] border-[#E2E8F0]'
                  }`}
                >
                  <MapPin className="w-3.5 h-3.5" />
                  Face-to-Face
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    New Date <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    type="date"
                    value={rescheduleDate}
                    onChange={(e) => setRescheduleDate(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Start <span className="text-[#DC2626]">*</span>
                  </label>
                  <input
                    type="time"
                    value={rescheduleStart}
                    onChange={(e) => {
                      const nextStart = e.target.value;
                      setRescheduleStart(nextStart);
                      const autoEnd = addMinutesToHm(nextStart, 30);
                      if (autoEnd) setRescheduleEnd(autoEnd);
                    }}
                    className="w-full px-2.5 py-2 text-xs font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    End
                  </label>
                  <input
                    type="time"
                    value={rescheduleEnd}
                    onChange={(e) => setRescheduleEnd(e.target.value)}
                    className="w-full px-2.5 py-2 text-xs font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
              </div>

              {!isDepartmentOnlyUser && (
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Updated Meeting Link / Venue (Optional)
                  </label>
                  <input
                    type="text"
                    value={rescheduleLinkOrVenue}
                    onChange={(e) => setRescheduleLinkOrVenue(e.target.value)}
                    placeholder={
                      rescheduleMode === 'Online'
                        ? 'Updated Teams/Zoom link...'
                        : 'Updated venue or room...'
                    }
                    className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
              )}

              <div>
                <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                  Reason for Rescheduling <span className="text-[#DC2626]">*</span>
                </label>
                <textarea
                  rows={2}
                  value={rescheduleReason}
                  onChange={(e) => setRescheduleReason(e.target.value)}
                  placeholder="e.g. Interviewer travel conflict, candidate requested afternoon slot..."
                  className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E3E3E3]">
              <button
                type="button"
                disabled={submittingReschedule}
                onClick={() => setRescheduleRecord(null)}
                className="px-4 py-2 text-xs font-semibold text-[#323233] border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  submittingReschedule ||
                  !rescheduleDate.trim() ||
                  !rescheduleStart.trim() ||
                  !rescheduleReason.trim()
                }
                onClick={() => void handleRescheduleSubmit()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-50"
              >
                {submittingReschedule ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <CalendarClock className="w-3.5 h-3.5" />
                )}
                {submittingReschedule ? 'Saving...' : 'Save Reschedule'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5. Mobilize Modal */}
      {mobilizeRecord && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[#111111]">
                  {isDepartmentOnlyUser
                    ? 'Request Mobilization'
                    : 'Mobilize Candidate to Underprocess'}
                </h3>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  {mobilizeRecord.candidateName}
                  {mobilizeRecord.positionApplied ? ` · ${mobilizeRecord.positionApplied}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setMobilizeRecord(null)}
                className="p-1.5 text-[#64748B] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#475569] leading-relaxed">
              {isDepartmentOnlyUser
                ? 'Submit mobilization approval request to Recruitment. Once Recruitment approves, the candidate will automatically move to Underprocess.'
                : 'This will create an active Underprocess mobilization record for this candidate and remove them from the Candidate for Interview queue.'}
            </p>

            {isDepartmentOnlyUser && (
              <div>
                <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                  Remarks / Recommended Offer Notes (Optional)
                </label>
                <textarea
                  rows={2}
                  value={mobilizeNotes}
                  onChange={(e) => setMobilizeNotes(e.target.value)}
                  placeholder="Optional notes for Recruitment..."
                  className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                />
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E3E3E3]">
              <button
                type="button"
                disabled={submittingMobilize}
                onClick={() => setMobilizeRecord(null)}
                className="px-4 py-2 text-xs font-semibold text-[#323233] border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingMobilize}
                onClick={() => void handleMobilizeSubmit()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#15803D] hover:bg-[#166534] rounded-lg cursor-pointer disabled:opacity-50"
              >
                {submittingMobilize ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <ArrowRightCircle className="w-3.5 h-3.5" />
                )}
                {submittingMobilize
                  ? 'Processing...'
                  : isDepartmentOnlyUser
                    ? 'Submit Mobilization Request'
                    : 'Approve & Transfer to Underprocess'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 6. Reject Modal (Required Remarks) */}
      {rejectRecord && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[#DC2626]">
                  Reject Candidate
                </h3>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  {rejectRecord.candidateName} · {resolveCandidateInterviewType(rejectRecord)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRejectRecord(null)}
                className="p-1.5 text-[#64748B] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                Rejection Remarks <span className="text-[#DC2626]">*</span>
              </label>
              <textarea
                rows={3}
                value={rejectRemarks}
                onChange={(e) => setRejectRemarks(e.target.value)}
                placeholder="Enter reason for rejection (logged permanently in Lineup History)..."
                className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#DC2626]"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E3E3E3]">
              <button
                type="button"
                disabled={submittingReject}
                onClick={() => setRejectRecord(null)}
                className="px-4 py-2 text-xs font-semibold text-[#323233] border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={submittingReject || !rejectRemarks.trim()}
                onClick={() => void handleRejectSubmit()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-lg cursor-pointer disabled:opacity-50"
              >
                {submittingReject ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Ban className="w-3.5 h-3.5" />
                )}
                {submittingReject ? 'Saving...' : 'Confirm Reject'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 6. Cancel Interview & Return to CV Tracker Modal (Department & Recruitment) */}
      {cancelRecord && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white border border-[#E3E3E3] rounded-2xl max-w-md w-full p-6 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="font-display text-base font-bold text-[#111111]">
                  Cancel Interview
                </h3>
                <p className="text-[11px] text-[#64748B] mt-0.5">
                  {cancelRecord.candidateName} · {resolveCandidateInterviewType(cancelRecord)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCancelRecord(null)}
                className="p-1.5 text-[#64748B] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs text-[#475569] leading-relaxed">
              This will cancel the scheduled interview and return the candidate to the active CV
              Tracker pool for future use (not marked as rejected).
            </p>

            <div>
              <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                Cancellation Reason <span className="text-[#DC2626]">*</span>
              </label>
              <textarea
                rows={3}
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="e.g. Position put on hold, requirement paused, candidate kept for future openings..."
                className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
              />
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-[#E3E3E3]">
              <button
                type="button"
                disabled={submittingCancel}
                onClick={() => setCancelRecord(null)}
                className="px-4 py-2 text-xs font-semibold text-[#323233] border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
              >
                Keep Interview
              </button>
              <button
                type="button"
                disabled={submittingCancel || !cancelReason.trim()}
                onClick={() => void handleCancelInterviewSubmit()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white bg-[#2C2C31] hover:bg-[#1E1E22] rounded-lg cursor-pointer disabled:opacity-50"
              >
                {submittingCancel ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <RotateCcw className="w-3.5 h-3.5" />
                )}
                {submittingCancel ? 'Cancelling...' : 'Cancel & Send to CV Tracker'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 7. 2-Hour Interview Reminder Email Modal (Recruitment) */}
      {reminderModalOpen && !isDepartmentOnlyUser && (
        <InterviewReminderEmailModal
          summary={interview2hSummary}
          initialTargetId={reminderTargetId}
          onClose={() => {
            setReminderModalOpen(false);
            setReminderTargetId(null);
          }}
        />
      )}

      {/* 8. Interview Details Modal (Department notification & quick details) */}
      {interviewDetailsRecord && (
        <InterviewDetailsModal
          record={interviewDetailsRecord}
          hasResume={Boolean(docSummaryMap[interviewDetailsRecord.id]?.hasResume)}
          docSummary={docSummaryMap[interviewDetailsRecord.id]}
          onClose={() => setInterviewDetailsRecord(null)}
          onViewResume={(rec) => {
            setInterviewDetailsRecord(null);
            void handleOpenResumePreview(rec);
          }}
          onOpenFolderModal={(rec) => {
            setInterviewDetailsRecord(null);
            void openCandidateFolder(rec);
          }}
          onOpenFullProfile={(rec) => {
            setInterviewDetailsRecord(null);
            setViewingRecordId(rec.id);
          }}
        />
      )}
    </div>
  );
}
