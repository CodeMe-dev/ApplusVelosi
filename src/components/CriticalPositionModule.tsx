import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Cloud,
  Copy,
  Download,
  Eye,
  FolderOpen,
  Loader2,
  LogOut,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  ShieldCheck,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { ScrollableTableWrapper } from './ScrollableTableWrapper';
import { SmartDroplistControl } from './SmartDroplistControl';
import { isEmbeddedInIframe } from '../utils/localCandidateDocs';
import { formatFriendlyFirestoreError } from '../firebase';
import {
  buildUrgentPositionEmailDraft,
  computeCriticalPositionMetrics,
  computeLiveBalanceAndStatus,
  DEFAULT_CRITICAL_START_DATE,
  downloadClassicOutlookDraftEml,
  formatDDMMMYYYY,
  getNextScheduledRunLabel,
  hasCounterDrift,
  URGENT_EMAIL_RECIPIENTS,
} from '../services/criticalPositionEngine';
import {
  buildCriticalPositionsWorkbookBase64,
  exportCriticalPositionsToExcel,
} from '../services/excelService';
import {
  STANDARD_MASTER_DATA_CATALOG,
  calculatePositionBalance,
  deleteCriticalPosition,
  recordActivityLog,
  saveCriticalPosition,
  syncCriticalPositionsMetricsToFirestore,
} from '../services/firestoreService';
import {
  createMicrosoftOutlookMessage,
  disconnectMicrosoftSession,
  fetchMicrosoftAuthUrl,
  fetchMicrosoftStatus,
  type MicrosoftStatusResponse,
} from '../services/microsoftGraphClient';
import type { CriticalPositionRecord } from '../types/mobilization';
import { DEPARTMENT_DIRECTORY_SEED } from '../data/departmentDirectorySeed';
import {
  capitalizeUserTextOnCommit,
  mergeUniqueDropdownOptions,
} from '../utils/textFormat';
import { extractPlainEmailsString } from '../utils/probationReminders';
import {
  RecipientDirectoryInput,
  buildDirectoryContactOptions,
} from './RecipientDirectoryInput';

interface CriticalPositionModuleProps {
  initialSelectedId?: string | null;
  onClearInitialSelection?: () => void;
}

type DrilldownTab = 'cv_tracker' | 'underprocess' | 'newly_joined' | 'closed';
type EmailScope = 'open' | 'filtered' | 'all';

const EMPTY_POSITION: Omit<
  CriticalPositionRecord,
  'id' | 'createdBy' | 'updatedBy' | 'createdAt' | 'updatedAt'
> = {
  srNo: 0,
  position: '',
  department: '',
  project: '',
  requiredProcess: '',
  required: 1,
  balance: 1,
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
  nationalityRequirement: '',
  yearsOfExperience: '',
  genderPreference: '',
  jobDescription: '',
  educationRequirement: '',
  trainingCertificates: '',
};

export function CriticalPositionModule({
  initialSelectedId,
  onClearInitialSelection,
}: CriticalPositionModuleProps) {
  const {
    criticalPositions,
    rawCriticalPositions,
    criticalStartDate,
    setCriticalStartDate,
    cvTracker,
    activeUnderprocess,
    newlyJoined,
    closedApplicants,
    departmentDirectory,
    usersList,
    profile,
    permissions,
    settings,
    activateModuleData,
    getDropdownOptions,
    notify,
  } = useAppData();

  const directoryContactOptions = useMemo(
    () => buildDirectoryContactOptions(departmentDirectory, usersList),
    [departmentDirectory, usersList]
  );

  useEffect(() => {
    activateModuleData('department_directory');
  }, [activateModuleData]);

  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');

  const [editorTarget, setEditorTarget] = useState<CriticalPositionRecord | null | undefined>(
    undefined
  );
  const [detailTargetId, setDetailTargetId] = useState<string | null>(null);
  const [drilldownTab, setDrilldownTab] = useState<DrilldownTab>('cv_tracker');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [syncingDb, setSyncingDb] = useState(false);

  // Urgent Position Email Report modal state
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [emailScope, setEmailScope] = useState<EmailScope>('filtered');
  const [emailRecipients, setEmailRecipients] = useState(URGENT_EMAIL_RECIPIENTS);
  const [emailCc, setEmailCc] = useState('');
  const [emailSubject, setEmailSubject] = useState(
    () => `Top Urgent Position - ( Dated: ${formatDDMMMYYYY()} )`
  );
  const [outlookLaunchNote, setOutlookLaunchNote] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState(false);
  const [copiedCallbackUrl, setCopiedCallbackUrl] = useState(false);
  const [cleanupScope, setCleanupScope] = useState<'all_eml' | 'urgent_only' | 'all_files'>(
    'all_eml'
  );
  const [browserCleanupNote, setBrowserCleanupNote] = useState<string | null>(null);
  const [pendingBrowserCleanup, setPendingBrowserCleanup] = useState<{
    folderName: string;
    fileNames: string[];
    dirHandle: {
      removeEntry: (name: string) => Promise<void>;
    };
  } | null>(null);
  const [cleaningBrowserFolder, setCleaningBrowserFolder] = useState(false);
  const directMailtoRef = useRef<HTMLAnchorElement | null>(null);
  const emailTableRef = useRef<HTMLTableElement | null>(null);

  // Microsoft 365 Outlook (Zero-Download Graph API) state — kept strictly in memory
  const [msSessionToken, setMsSessionToken] = useState<string | null>(null);
  const [msStatus, setMsStatus] = useState<MicrosoftStatusResponse | null>(null);
  const [msLoadingStatus, setMsLoadingStatus] = useState(false);
  const [msBusyMode, setMsBusyMode] = useState<'connect' | 'draft' | 'send' | null>(null);
  const [msError, setMsError] = useState<string | null>(null);

  const [form, setForm] = useState(EMPTY_POSITION);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (initialSelectedId) {
      const found = criticalPositions.find((p) => p.id === initialSelectedId);
      if (found) {
        setDetailTargetId(found.id);
        setDrilldownTab('cv_tracker');
      }
      onClearInitialSelection?.();
    }
  }, [initialSelectedId, criticalPositions, onClearInitialSelection]);

  // Check Microsoft 365 Outlook server status whenever the email modal opens
  useEffect(() => {
    if (!emailModalOpen) return;
    let active = true;
    setMsLoadingStatus(true);
    fetchMicrosoftStatus(msSessionToken)
      .then((status) => {
        if (!active) return;
        setMsStatus(status);
        if (!status.connected && msSessionToken) {
          setMsSessionToken(null);
        }
      })
      .catch(() => {
        // Keep previous status if network check fails temporarily
      })
      .finally(() => {
        if (active) setMsLoadingStatus(false);
      });
    return () => {
      active = false;
    };
  }, [emailModalOpen, msSessionToken]);

  // Listen for Microsoft 365 OAuth popup callback messages
  useEffect(() => {
    function handleOAuthMessage(event: MessageEvent) {
      const origin = event.origin || '';
      const isTrustedOrigin =
        origin === window.location.origin ||
        origin.endsWith('.run.app') ||
        origin.includes('localhost');
      if (!isTrustedOrigin) return;

      const data = event.data as
        | {
            type?: string;
            sessionToken?: string;
            user?: { displayName: string; email: string };
            error?: string;
          }
        | undefined;
      if (!data || typeof data !== 'object') return;

      if (data.type === 'MICROSOFT_OAUTH_SUCCESS' && typeof data.sessionToken === 'string') {
        setMsSessionToken(data.sessionToken);
        setMsBusyMode(null);
        setMsError(null);
        const connectedUser = data.user || { displayName: 'Outlook User', email: '' };
        setMsStatus((prev) => ({
          configured: true,
          tenantId: prev?.tenantId || 'common',
          callbackUrl: prev?.callbackUrl || '',
          connected: true,
          user: connectedUser,
        }));
        const mailboxLabel = connectedUser.email || connectedUser.displayName;
        setOutlookLaunchNote(
          `Connected to Microsoft 365 Outlook (${mailboxLabel}). Click "Save to Outlook Drafts (Zero Download)" or "Send Now via Outlook" below — zero files will be downloaded.`
        );
        notify('success', `Connected Microsoft 365 Outlook (${mailboxLabel}).`);
      } else if (data.type === 'MICROSOFT_OAUTH_ERROR') {
        setMsBusyMode(null);
        const msg = data.error || 'Microsoft 365 sign-in was cancelled or failed.';
        setMsError(msg);
        notify('error', msg);
      }
    }

    window.addEventListener('message', handleOAuthMessage);
    return () => window.removeEventListener('message', handleOAuthMessage);
  }, [notify]);

  const detailTarget = useMemo(
    () => (detailTargetId ? criticalPositions.find((p) => p.id === detailTargetId) ?? null : null),
    [detailTargetId, criticalPositions]
  );

  // Track which positions have live counters that differ from the stored Firestore snapshot
  const driftedIds = useMemo(() => {
    const rawMap = new Map(rawCriticalPositions.map((r) => [r.id, r]));
    const set = new Set<string>();
    for (const live of criticalPositions) {
      const stored = rawMap.get(live.id);
      if (stored && hasCounterDrift(stored, live)) {
        set.add(live.id);
      }
    }
    return set;
  }, [rawCriticalPositions, criticalPositions]);

  function openEditor(pos: CriticalPositionRecord | null) {
    setFormError(null);
    setEditorTarget(pos);
    if (pos) {
      setForm({
        srNo: pos.srNo,
        position: pos.position,
        department: pos.department,
        project: pos.project,
        requiredProcess: pos.requiredProcess,
        required: pos.required,
        balance: pos.balance,
        cvDevelop: pos.cvDevelop,
        cvSuitable: pos.cvSuitable,
        cvPending: pos.cvPending,
        cvShortlisted: pos.cvShortlisted,
        pendingForInterview: pos.pendingForInterview,
        cvRejected: pos.cvRejected,
        startHiring: pos.startHiring,
        forClientInterview: pos.forClientInterview,
        pendingForInterviewByClient: pos.pendingForInterviewByClient,
        rejected: pos.rejected,
        recommendedToHire: pos.recommendedToHire,
        underHiring: pos.underHiring,
        arrivedJoined: pos.arrivedJoined,
        droppedBackout: pos.droppedBackout,
        status: pos.status,
        allowNegativeBalance: pos.allowNegativeBalance,
        nationalityRequirement:
          pos.requiredProcess.trim().toLowerCase() === 'saudi national'
            ? 'Saudi'
            : pos.nationalityRequirement || '',
        yearsOfExperience: pos.yearsOfExperience || '',
        genderPreference: pos.genderPreference || '',
        jobDescription: pos.jobDescription || '',
        educationRequirement: pos.educationRequirement || '',
        trainingCertificates: pos.trainingCertificates || '',
      });
    } else {
      const maxSr = criticalPositions.reduce((m, p) => Math.max(m, p.srNo || 0), 0);
      setForm({
        ...EMPTY_POSITION,
        srNo: maxSr + 1,
        allowNegativeBalance: settings.allowNegativeBalanceDefault,
      });
    }
  }

  function updateNumField(key: keyof typeof EMPTY_POSITION, value: number) {
    setForm((prev) => {
      const next = { ...prev, [key]: Math.max(0, Math.round(value || 0)) };
      if (key === 'required' || key === 'arrivedJoined' || key === 'underHiring') {
        const computed = computeLiveBalanceAndStatus(next);
        next.balance = computed.balance;
        next.status = computed.status;
      }
      return next;
    });
  }

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    if (!profile || !permissions.canManageCriticalPositions) return;
    setFormError(null);

    if (form.balance < 0 && (!form.allowNegativeBalance || !permissions.canAllowNegativeBalance)) {
      setFormError(
        `Calculated balance is ${form.balance}. Negative balances require Manager/Admin authorization.`
      );
      return;
    }

    if (!form.nationalityRequirement.trim()) {
      setFormError('Nationality requirement (Expat / Saudi) is mandatory.');
      return;
    }
    if (!form.yearsOfExperience.trim()) {
      setFormError('Years of Experience is mandatory.');
      return;
    }
    if (!form.educationRequirement.trim()) {
      setFormError('Education (Bachelor / Diploma) is mandatory.');
      return;
    }
    if (!form.trainingCertificates.trim()) {
      setFormError('Training / Certificate requirement is mandatory.');
      return;
    }
    if (!form.jobDescription.trim()) {
      setFormError('Job Description (JD) is mandatory.');
      return;
    }

    setSaving(true);
    try {
      const cleanProcess = capitalizeUserTextOnCommit(form.requiredProcess);
      const cleanNationalityReq =
        cleanProcess.toLowerCase() === 'saudi national'
          ? 'Saudi'
          : form.nationalityRequirement.trim();
      const normalizedForm = {
        ...form,
        position: capitalizeUserTextOnCommit(form.position),
        department: capitalizeUserTextOnCommit(form.department),
        project: capitalizeUserTextOnCommit(form.project),
        requiredProcess: cleanProcess,
        status: capitalizeUserTextOnCommit(form.status),
        nationalityRequirement: cleanNationalityReq,
        yearsOfExperience: form.yearsOfExperience.trim(),
        genderPreference: form.genderPreference.trim(),
        educationRequirement: form.educationRequirement.trim(),
        trainingCertificates: form.trainingCertificates.trim(),
        jobDescription: form.jobDescription.trim(),
      };
      await saveCriticalPosition(profile, normalizedForm, editorTarget);
      notify(
        'success',
        editorTarget
          ? `Updated Critical Position: ${normalizedForm.position}`
          : `Added Critical Position: ${normalizedForm.position}`
      );
      setEditorTarget(undefined);
    } catch (err) {
      setFormError(formatFriendlyFirestoreError(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(pos: CriticalPositionRecord) {
    if (!profile || !permissions.canDeleteRecords) return;
    try {
      await deleteCriticalPosition(profile, pos);
      setConfirmDeleteId(null);
      if (detailTargetId === pos.id) setDetailTargetId(null);
      notify('success', `Deleted Critical Position: ${pos.position}`);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    }
  }

  async function handleSyncToDb() {
    if (!profile || !permissions.canManageCriticalPositions || criticalPositions.length === 0) return;
    const toSync =
      driftedIds.size > 0
        ? criticalPositions.filter((p) => driftedIds.has(p.id))
        : criticalPositions;

    setSyncingDb(true);
    try {
      const count = await syncCriticalPositionsMetricsToFirestore(
        profile,
        toSync,
        criticalStartDate
      );
      notify(
        'success',
        `Synced live VBA funnel counts to Firestore for ${count} Critical Position(s).`
      );
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSyncingDb(false);
    }
  }

  const positions = useMemo(
    () =>
      mergeUniqueDropdownOptions(
        getDropdownOptions('positions'),
        criticalPositions.map((p) => p.position),
        STANDARD_MASTER_DATA_CATALOG.positions
      ),
    [criticalPositions, getDropdownOptions]
  );

  const directoryDepartmentNames = useMemo(() => {
    const source =
      departmentDirectory.length > 0 ? departmentDirectory : DEPARTMENT_DIRECTORY_SEED;
    return source.map((d) => d.department);
  }, [departmentDirectory]);

  const formDepartments = useMemo(
    () => mergeUniqueDropdownOptions(directoryDepartmentNames),
    [directoryDepartmentNames]
  );

  const formProjects = useMemo(
    () =>
      mergeUniqueDropdownOptions(
        getDropdownOptions('projects'),
        criticalPositions.map((p) => p.project),
        STANDARD_MASTER_DATA_CATALOG.projects
      ),
    [criticalPositions, getDropdownOptions]
  );

  const requiredProcesses = useMemo(
    () => ['Local Transfer', 'Saudi National', 'Overseas'],
    []
  );

  const formStatuses = useMemo(
    () =>
      mergeUniqueDropdownOptions(
        getDropdownOptions('critical_position_status'),
        ['Open', 'In Progress', 'On Hold', 'Filled', 'Closed'],
        criticalPositions.map((p) => p.status)
      ),
    [criticalPositions, getDropdownOptions]
  );

  // Filter dropdowns strictly reflect values that actually exist in Critical Positions
  const filterDepartments = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of criticalPositions) {
      const trimmed = (p.department || '').trim();
      if (!trimmed || trimmed === '—' || trimmed === '-') continue;
      const key = trimmed.toLowerCase();
      if (!map.has(key)) map.set(key, trimmed);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [criticalPositions]);

  const filterProjects = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of criticalPositions) {
      const trimmed = (p.project || '').trim();
      if (!trimmed || trimmed === '—' || trimmed === '-') continue;
      const key = trimmed.toLowerCase();
      if (!map.has(key)) map.set(key, trimmed);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [criticalPositions]);

  const filterStatuses = useMemo(() => {
    const map = new Map<string, string>();
    for (const p of criticalPositions) {
      const trimmed = (p.status || '').trim();
      if (!trimmed || trimmed === '—' || trimmed === '-') continue;
      const key = trimmed.toLowerCase();
      if (!map.has(key)) map.set(key, trimmed);
    }
    return Array.from(map.values()).sort((a, b) => a.localeCompare(b));
  }, [criticalPositions]);

  useEffect(() => {
    if (criticalPositions.length === 0) return;
    if (
      deptFilter &&
      !filterDepartments.some((d) => d.toLowerCase() === deptFilter.trim().toLowerCase())
    ) {
      setDeptFilter('');
    }
    if (
      projectFilter &&
      !filterProjects.some((p) => p.toLowerCase() === projectFilter.trim().toLowerCase())
    ) {
      setProjectFilter('');
    }
    if (
      statusFilter &&
      !filterStatuses.some((s) => s.toLowerCase() === statusFilter.trim().toLowerCase())
    ) {
      setStatusFilter('');
    }
  }, [
    criticalPositions.length,
    deptFilter,
    projectFilter,
    statusFilter,
    filterDepartments,
    filterProjects,
    filterStatuses,
  ]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const deptNorm = deptFilter.trim().toLowerCase();
    const projectNorm = projectFilter.trim().toLowerCase();
    const statusNorm = statusFilter.trim().toLowerCase();
    return criticalPositions.filter((p) => {
      if (deptNorm && (p.department || '').trim().toLowerCase() !== deptNorm) return false;
      if (projectNorm && (p.project || '').trim().toLowerCase() !== projectNorm) return false;
      if (statusNorm && (p.status || '').trim().toLowerCase() !== statusNorm) return false;
      if (q) {
        const hay =
          `${p.srNo} ${p.position} ${p.department} ${p.project} ${p.requiredProcess} ${p.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [criticalPositions, search, deptFilter, projectFilter, statusFilter]);

  const openPositions = useMemo(
    () => criticalPositions.filter((p) => (p.status || '').trim().toLowerCase() === 'open'),
    [criticalPositions]
  );

  const totals = useMemo(() => {
    return filtered.reduce(
      (acc, p) => {
        acc.required += p.required;
        acc.balance += p.balance;
        acc.cvDevelop += p.cvDevelop;
        acc.cvSuitable += p.cvSuitable;
        acc.cvPending += p.cvPending;
        acc.cvShortlisted += p.cvShortlisted;
        acc.pendingForInterview += p.pendingForInterview;
        acc.cvRejected += p.cvRejected;
        acc.startHiring += p.startHiring;
        acc.forClientInterview += p.forClientInterview;
        acc.pendingForInterviewByClient += p.pendingForInterviewByClient;
        acc.rejected += p.rejected;
        acc.recommendedToHire += p.recommendedToHire;
        acc.underHiring += p.underHiring;
        acc.arrivedJoined += p.arrivedJoined;
        acc.droppedBackout += p.droppedBackout;
        return acc;
      },
      {
        required: 0,
        balance: 0,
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
      }
    );
  }, [filtered]);

  function handleExport(rows: CriticalPositionRecord[] = filtered) {
    const fileName = `Critical Position - ${formatDDMMMYYYY()}.xlsx`;
    exportCriticalPositionsToExcel(rows, fileName, true);
    if (profile) {
      void recordActivityLog(profile, {
        action: 'Excel Export',
        module: 'Critical Position',
        recordRef: `${rows.length} position(s)`,
        updatedValue: `Exported ${fileName}`,
      }).catch(() => {});
    }
    notify('success', `Downloaded ${fileName} (${rows.length} positions).`);
  }

  // Exact 4-sheet candidate drilldown for the selected position
  const detailBreakdown = useMemo(() => {
    if (!detailTarget) return null;
    return computeCriticalPositionMetrics(detailTarget, {
      cvTracker,
      activeUnderprocess,
      newlyJoined,
      closedApplicants,
      startDate: criticalStartDate,
    });
  }, [
    detailTarget,
    cvTracker,
    activeUnderprocess,
    newlyJoined,
    closedApplicants,
    criticalStartDate,
  ]);

  // Email Report Modal data
  const emailRows = useMemo(() => {
    if (emailScope === 'open') return openPositions;
    if (emailScope === 'all') return criticalPositions;
    return filtered;
  }, [emailScope, openPositions, criticalPositions, filtered]);

  const emailDraft = useMemo(
    () =>
      buildUrgentPositionEmailDraft(emailRows, {
        to: emailRecipients,
      }),
    [emailRows, emailRecipients]
  );

  const emailTotals = useMemo(() => {
    return emailRows.reduce(
      (acc, p) => {
        acc.required += p.required;
        acc.balance += p.balance;
        acc.cvDevelop += p.cvDevelop;
        acc.cvSuitable += p.cvSuitable;
        acc.cvPending += p.cvPending;
        acc.cvShortlisted += p.cvShortlisted;
        acc.pendingForInterview += p.pendingForInterview;
        acc.cvRejected += p.cvRejected;
        acc.startHiring += p.startHiring;
        acc.forClientInterview += p.forClientInterview;
        acc.pendingForInterviewByClient += p.pendingForInterviewByClient;
        acc.rejected += p.rejected;
        acc.recommendedToHire += p.recommendedToHire;
        acc.underHiring += p.underHiring;
        acc.arrivedJoined += p.arrivedJoined;
        acc.droppedBackout += p.droppedBackout;
        return acc;
      },
      {
        required: 0,
        balance: 0,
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
      }
    );
  }, [emailRows]);

  const nextScheduledRun = useMemo(() => getNextScheduledRunLabel(), []);

  async function copyRichTableToClipboard(): Promise<boolean> {
    try {
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        const htmlBlob = new Blob([emailDraft.htmlTable], { type: 'text/html' });
        const textBlob = new Blob([emailDraft.plainTable], { type: 'text/plain' });
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': htmlBlob,
            'text/plain': textBlob,
          }),
        ]);
        return true;
      }
    } catch {
      // Fallback below for iframe clipboard permissions
    }

    try {
      const tableEl = emailTableRef.current;
      if (tableEl) {
        const range = document.createRange();
        range.selectNode(tableEl);
        const selection = window.getSelection();
        if (selection) {
          selection.removeAllRanges();
          selection.addRange(range);
          const ok = document.execCommand('copy');
          selection.removeAllRanges();
          if (ok) return true;
        }
      }
    } catch {
      // Fall through to plain text clipboard
    }

    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(emailDraft.plainTable);
        return true;
      }
    } catch {
      // Clipboard blocked
    }
    return false;
  }

  async function handleCopyFormattedEmail() {
    const ok = await copyRichTableToClipboard();
    if (ok) {
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 2500);
      notify('success', 'Copied formatted 22-column table for Classic Outlook.');
      if (profile) {
        void recordActivityLog(profile, {
          action: 'Urgent Position Table Copied',
          module: 'Critical Position',
          recordRef: emailSubject,
          updatedValue: `Copied formatted table (${emailRows.length} positions) for ${emailRecipients}`,
        }).catch(() => {});
      }
    } else {
      notify('error', 'Clipboard access was blocked by the browser.');
    }
  }

  const classicOutlookMailtoHref = useMemo(() => {
    const cleanTo = extractPlainEmailsString(emailRecipients)
      .split(/[;,]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .join(';');
    const cleanCc = extractPlainEmailsString(emailCc)
      .split(/[;,]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .join(';');
    const bodyText = [
      'Dear Team,',
      '',
      'The below positions are urgent; please prioritize sourcing for these positions below.',
      '',
      `[Press Ctrl + V here to paste the ${emailRows.length}-position table]`,
      '',
      'This is an automatically generated email. If you have any urgent positions that need support from the team, please feel free to share them so we can add them to our priority list.',
    ].join('\r\n');

    const params: string[] = [];
    if (cleanCc) params.push(`cc=${cleanCc}`);
    if (emailSubject.trim()) params.push(`subject=${encodeURIComponent(emailSubject.trim())}`);
    params.push(`body=${encodeURIComponent(bodyText)}`);
    return `mailto:${cleanTo}?${params.join('&')}`;
  }, [emailRecipients, emailCc, emailSubject, emailRows.length]);

  async function handleOpenDirectInClassicOutlook() {
    const copied = await copyRichTableToClipboard();
    exportCriticalPositionsToExcel(emailRows, emailDraft.fileName, true);

    if (directMailtoRef.current) {
      directMailtoRef.current.href = classicOutlookMailtoHref;
      directMailtoRef.current.click();
    }

    setCopiedEmail(copied);
    if (copied) {
      setTimeout(() => setCopiedEmail(false), 3000);
    }

    const note = copied
      ? `Classic Outlook opened with To, CC, Subject, greeting, and footer filled. The formatted 22-column table is copied (press Ctrl + V on the marker line), and "${emailDraft.fileName}" was saved so you can drag-and-drop attach it.`
      : `Classic Outlook opened and "${emailDraft.fileName}" was saved to attach. Click "Copy HTML Table" and press Ctrl + V inside Outlook.`;
    setOutlookLaunchNote(note);
    notify(
      'success',
      copied
        ? `Table copied, ${emailDraft.fileName} downloaded, and Classic Outlook opened.`
        : `Downloaded ${emailDraft.fileName} and opened Classic Outlook.`
    );

    if (profile) {
      void recordActivityLog(profile, {
        action: 'Classic Outlook Email Opened',
        module: 'Critical Position',
        recordRef: emailSubject,
        updatedValue: `Copied table, exported ${emailDraft.fileName}, and opened Classic Outlook (${emailRows.length} positions)`,
      }).catch(() => {});
    }
  }

  async function handleOpenFullClassicOutlookEmail() {
    const copied = await copyRichTableToClipboard();
    const attachmentBase64 = buildCriticalPositionsWorkbookBase64(emailRows);
    const emlFileName = downloadClassicOutlookDraftEml({
      to: emailRecipients,
      cc: emailCc,
      subject: emailSubject,
      htmlBody: emailDraft.htmlBody,
      plainTextBody: emailDraft.plainTextBody,
      attachmentFileName: emailDraft.fileName,
      attachmentBase64,
      draftFileName: `Top Urgent Position - ${emailDraft.formattedDate}.eml`,
    });

    if (copied) {
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 3000);
    }

    setOutlookLaunchNote(
      `Ready for Classic Outlook (${emlFileName}) with the formatted 22-column table ALREADY in the email body, "${emailDraft.fileName}" ALREADY attached, and the table copied to your clipboard. Enable "Always open files of this type" on the .eml file once in Chrome/Edge so future clicks open Classic Outlook automatically in 1 click.`
    );
    notify(
      'success',
      `Classic Outlook email ready (table in body + ${emailDraft.fileName} attached + copied).`
    );

    if (profile) {
      void recordActivityLog(profile, {
        action: 'Classic Outlook Full Email Generated',
        module: 'Critical Position',
        recordRef: emailSubject,
        updatedValue: `Generated ${emlFileName} (${emailRows.length} positions + ${emailDraft.fileName}) for ${emailRecipients}`,
      }).catch(() => {});
    }
  }

  async function handleRefreshMicrosoftStatus() {
    setMsLoadingStatus(true);
    setMsError(null);
    try {
      const status = await fetchMicrosoftStatus(msSessionToken);
      setMsStatus(status);
      if (!status.connected && msSessionToken) {
        setMsSessionToken(null);
      }
    } catch (err) {
      setMsError(err instanceof Error ? err.message : 'Unable to check Microsoft 365 status.');
    } finally {
      setMsLoadingStatus(false);
    }
  }

  async function handleConnectMicrosoft365() {
    setMsError(null);
    setMsBusyMode('connect');
    try {
      const { url } = await fetchMicrosoftAuthUrl();
      const popup = window.open(
        url,
        'microsoft_oauth_popup',
        'width=600,height=700,noopener=no,noreferrer=no'
      );
      if (!popup) {
        setMsBusyMode(null);
        setMsError(
          'Popup was blocked by your browser. Please allow popups for this site and click Connect Microsoft 365 Outlook again.'
        );
        return;
      }
      const timer = window.setInterval(() => {
        if (popup.closed) {
          window.clearInterval(timer);
          setMsBusyMode((current) => (current === 'connect' ? null : current));
        }
      }, 600);
    } catch (err) {
      setMsBusyMode(null);
      const msg = err instanceof Error ? err.message : 'Unable to start Microsoft 365 sign-in.';
      setMsError(msg);
      notify('error', msg);
    }
  }

  async function handleDisconnectMicrosoft365() {
    await disconnectMicrosoftSession(msSessionToken);
    setMsSessionToken(null);
    setMsStatus((prev) => (prev ? { ...prev, connected: false, user: null } : prev));
    setOutlookLaunchNote(null);
    setMsError(null);
    notify('success', 'Disconnected Microsoft 365 Outlook.');
  }

  async function handleCopyCallbackUrl() {
    const uri = msStatus?.callbackUrl;
    if (!uri) return;
    try {
      await navigator.clipboard.writeText(uri);
      setCopiedCallbackUrl(true);
      setTimeout(() => setCopiedCallbackUrl(false), 2000);
      notify('success', 'Copied Redirect URI to clipboard.');
    } catch {
      notify('error', 'Clipboard access was blocked by the browser.');
    }
  }

  async function handleSelectMirFolderInBrowser() {
    setBrowserCleanupNote(null);
    setPendingBrowserCleanup(null);
    const picker = (
      window as unknown as {
        showDirectoryPicker?: (opts?: { mode?: 'read' | 'readwrite' }) => Promise<{
          name: string;
          values: () => AsyncIterable<{ kind: string; name: string }>;
          removeEntry: (name: string) => Promise<void>;
        }>;
      }
    ).showDirectoryPicker;

    if (typeof picker !== 'function' || isEmbeddedInIframe()) {
      setBrowserCleanupNote(
        isEmbeddedInIframe()
          ? 'Chrome blocks folder picking inside the preview frame. Open the app in a full Chrome/Edge tab to clean a local folder directly.'
          : 'Direct folder picking requires Chrome or Edge in a full browser tab.'
      );
      return;
    }

    try {
      const dirHandle = await picker({ mode: 'readwrite' });
      const matched: string[] = [];
      for await (const entry of dirHandle.values()) {
        if (entry.kind !== 'file') continue;
        const lower = entry.name.toLowerCase();
        if (cleanupScope === 'all_files') {
          matched.push(entry.name);
        } else if (cleanupScope === 'all_eml') {
          if (lower.endsWith('.eml')) {
            matched.push(entry.name);
          }
        } else if (
          (lower.startsWith('top urgent position') && lower.endsWith('.eml')) ||
          (lower.startsWith('critical position - ') && lower.endsWith('.xlsx'))
        ) {
          matched.push(entry.name);
        }
      }

      if (matched.length === 0) {
        setBrowserCleanupNote(
          cleanupScope === 'all_files'
            ? `No files found inside "${dirHandle.name}". Folder is already clean!`
            : cleanupScope === 'all_eml'
              ? `No .eml files found inside "${dirHandle.name}". Folder is already clean!`
              : `No Urgent Position .eml or .xlsx files found inside "${dirHandle.name}".`
        );
        return;
      }

      setPendingBrowserCleanup({
        folderName: dirHandle.name,
        fileNames: matched,
        dirHandle,
      });
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'AbortError') return;
      setBrowserCleanupNote(
        'Direct folder selection is blocked inside an embedded preview frame. Open this app in its own browser tab to delete files directly in Chrome/Edge, OR use the 1-line Sunday PowerShell command below (works anywhere, no admin needed).'
      );
    }
  }

  async function handleConfirmBrowserFolderDelete() {
    if (!pendingBrowserCleanup) return;
    setCleaningBrowserFolder(true);
    let deleted = 0;
    try {
      for (const fileName of pendingBrowserCleanup.fileNames) {
        try {
          await pendingBrowserCleanup.dirHandle.removeEntry(fileName);
          deleted += 1;
        } catch {
          // Skip files locked by Classic Outlook or OneDrive
        }
      }
      setBrowserCleanupNote(
        `Deleted ${deleted} of ${pendingBrowserCleanup.fileNames.length} file(s) from "${pendingBrowserCleanup.folderName}".`
      );
      notify('success', `Deleted ${deleted} file(s) from ${pendingBrowserCleanup.folderName}.`);
      setPendingBrowserCleanup(null);
    } finally {
      setCleaningBrowserFolder(false);
    }
  }

  async function handleMicrosoftOutlookDispatch(sendImmediately: boolean) {
    if (!msSessionToken || emailRows.length === 0) return;
    setMsError(null);
    setOutlookLaunchNote(null);
    setMsBusyMode(sendImmediately ? 'send' : 'draft');

    try {
      const attachmentBase64 = buildCriticalPositionsWorkbookBase64(emailRows);
      const res = await createMicrosoftOutlookMessage(msSessionToken, {
        to: extractPlainEmailsString(emailRecipients) || emailRecipients,
        cc: extractPlainEmailsString(emailCc),
        subject: emailSubject,
        htmlBody: emailDraft.htmlBody,
        attachmentFileName: emailDraft.fileName,
        attachmentBase64,
        sendImmediately,
      });

      if (res.mode === 'sent') {
        setOutlookLaunchNote(
          `Sent directly via Microsoft 365 Outlook (${res.senderEmail}) with the full 22-column HTML table and "${emailDraft.fileName}" attached — ZERO files downloaded! Check your Sent Items in Classic Outlook.`
        );
        notify(
          'success',
          `Urgent Position email sent via Outlook (${emailRows.length} positions + Excel attached, zero downloads).`
        );
      } else {
        setOutlookLaunchNote(
          `Saved directly to your Classic Outlook Drafts folder (${res.senderEmail}) with the full 22-column HTML table and "${emailDraft.fileName}" ALREADY attached — ZERO files downloaded! Open your Drafts folder in Classic Outlook to review and click Send.`
        );
        notify(
          'success',
          `Draft saved directly to Classic Outlook Drafts (${emailRows.length} positions + Excel attached, zero downloads).`
        );
      }

      if (profile) {
        void recordActivityLog(profile, {
          action:
            res.mode === 'sent'
              ? 'Urgent Position Sent via Outlook (Graph)'
              : 'Urgent Position Draft Saved to Outlook (Graph)',
          module: 'Critical Position',
          recordRef: emailSubject,
          updatedValue: `${res.mode === 'sent' ? 'Sent' : 'Saved Draft'} via ${res.senderEmail} (${emailRows.length} positions + ${emailDraft.fileName}) to ${emailRecipients}`,
        }).catch(() => {});
      }
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'Failed to create message in Microsoft 365 Outlook.';
      setMsError(msg);
      notify('error', msg);
      if (msg.toLowerCase().includes('expired') || msg.toLowerCase().includes('connect your')) {
        setMsSessionToken(null);
        setMsStatus((prev) => (prev ? { ...prev, connected: false, user: null } : prev));
      }
    } finally {
      setMsBusyMode(null);
    }
  }

  return (
    <div className="space-y-4">
      {/* Header & Summary Strip */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-[#111111]">
              Critical Positions & Manpower Requirements
            </h2>
            <p className="text-xs text-[#646469] tabular-nums">
              {filtered.length} positions · Required: {totals.required} · CV Develop:{' '}
              {totals.cvDevelop} · Under Hiring: {totals.underHiring} · Arrived/Joined:{' '}
              {totals.arrivedJoined} · Balance: {totals.balance}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {permissions.canManageCriticalPositions && (
              <button
                type="button"
                disabled={syncingDb || criticalPositions.length === 0}
                onClick={() => void handleSyncToDb()}
                className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg border cursor-pointer disabled:opacity-50 ${
                  driftedIds.size > 0
                    ? 'bg-[#FFF4ED] text-[#C84D00] border-[#FFD2B3] hover:bg-[#FFE6D5]'
                    : 'bg-[#F6F6F6] text-[#323233] border-[#E3E3E3] hover:bg-[#EEEEEE]'
                }`}
              >
                <RefreshCw className={`w-3.5 h-3.5 ${syncingDb ? 'animate-spin' : ''}`} />
                {syncingDb
                  ? 'Syncing...'
                  : driftedIds.size > 0
                    ? `Sync Counts to DB (${driftedIds.size})`
                    : 'Sync Counts to DB'}
              </button>
            )}
            <button
              type="button"
              disabled={criticalPositions.length === 0}
              onClick={() => {
                setEmailSubject(`Top Urgent Position - ( Dated: ${formatDDMMMYYYY()} )`);
                setOutlookLaunchNote(null);
                setEmailModalOpen(true);
              }}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#111111] bg-[#F6F6F6] hover:bg-[#EEEEEE] disabled:opacity-50 border border-[#E3E3E3] rounded-lg cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5 text-[#C84D00]" />
              Send via Classic Outlook
            </button>
            {permissions.canExportExcel && (
              <button
                type="button"
                disabled={filtered.length === 0}
                onClick={() => handleExport(filtered)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#EEEEEE] disabled:opacity-50 border border-[#E3E3E3] rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export Excel
              </button>
            )}
            {permissions.canManageCriticalPositions && (
              <button
                type="button"
                onClick={() => openEditor(null)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add Critical Position
              </button>
            )}
          </div>
        </div>

        {/* Live VBA Formula Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold text-[#111111]">Live Calculation Rule:</span>
            <label className="inline-flex items-center gap-1.5 text-[#323233]">
              <Calendar className="w-3.5 h-3.5 text-[#C84D00]" />
              <span>CV Cutoff ≥</span>
              <input
                type="date"
                value={criticalStartDate}
                onChange={(e) => setCriticalStartDate(e.target.value || DEFAULT_CRITICAL_START_DATE)}
                className="px-2 py-1 text-xs font-mono bg-white border border-[#E3E3E3] rounded focus:outline-none focus:border-[#FF6900]"
              />
            </label>
            {criticalStartDate !== DEFAULT_CRITICAL_START_DATE && (
              <button
                type="button"
                onClick={() => setCriticalStartDate(DEFAULT_CRITICAL_START_DATE)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#C84D00] hover:underline cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Reset ({DEFAULT_CRITICAL_START_DATE})
              </button>
            )}
            <span className="text-[#646469]">
              Priority: <strong className="text-[#111111]">Top</strong> · Match:{' '}
              <strong className="text-[#111111]">Position Level + Department</strong>
            </span>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-[#646469] tabular-nums">
            <span>
              Sources: {cvTracker.length} CV · {activeUnderprocess.length} Underprocess ·{' '}
              {newlyJoined.length} Joined · {closedApplicants.length} Closed
            </span>
            {driftedIds.size === 0 ? (
              <span className="inline-flex items-center gap-1 font-semibold text-[#15803D]">
                <CheckCircle2 className="w-3.5 h-3.5" />
                DB Synced
              </span>
            ) : (
              <span className="font-semibold text-[#C84D00]">
                {driftedIds.size} updated live
              </span>
            )}
          </div>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#646469] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search position, department, project..."
              className="w-full pl-8 pr-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
            />
          </div>
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="px-2.5 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
          >
            <option value="">All Departments</option>
            {filterDepartments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="px-2.5 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
          >
            <option value="">All Projects</option>
            {filterProjects.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
          >
            <option value="">All Statuses</option>
            {filterStatuses.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Full 22-Column Critical Position Table */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
        <ScrollableTableWrapper
          watchKey={filtered.length}
          ariaLabel="Critical Positions table horizontal scrollbar"
        >
          <table className="w-full text-xs border-collapse">
            <thead className="sticky top-0 z-20">
              <tr className="bg-[#1E1E22] text-white border-b border-[#323233]">
                <th className="sticky left-0 z-30 bg-[#1E1E22] text-left font-semibold px-3 py-2.5 whitespace-nowrap border-r border-[#323233] w-[52px] min-w-[52px] max-w-[52px]">
                  Sr. No
                </th>
                <th className="sticky left-[52px] z-30 bg-[#1E1E22] text-left font-semibold px-3 py-2.5 whitespace-nowrap min-w-[210px] border-r border-[#3E3E42] shadow-[2px_0_4px_-2px_rgba(0,0,0,0.35)]">
                  Position
                </th>
                <th className="text-left font-semibold px-2.5 py-2.5 whitespace-nowrap">Department</th>
                <th className="text-left font-semibold px-2.5 py-2.5 whitespace-nowrap">Project</th>
                <th className="text-left font-semibold px-2.5 py-2.5 whitespace-nowrap">
                  Required Process
                </th>
                <th className="text-right font-semibold px-2.5 py-2.5 whitespace-nowrap bg-[#2C2C31]">
                  Required
                </th>
                <th className="text-right font-semibold px-2.5 py-2.5 whitespace-nowrap bg-[#2C2C31]">
                  Balance
                </th>
                <th className="text-right font-semibold px-2.5 py-2.5 whitespace-nowrap">CV Develop</th>
                <th className="text-right font-semibold px-2.5 py-2.5 whitespace-nowrap">CV Suitable</th>
                <th className="text-right font-semibold px-2.5 py-2.5 whitespace-nowrap">CV Pending</th>
                <th className="text-right font-semibold px-2.5 py-2.5 whitespace-nowrap">
                  CV Shortlisted
                </th>
                <th className="text-right font-semibold px-2.5 py-2.5 whitespace-nowrap">
                  Pending for Interview
                </th>
                <th className="text-right font-semibold px-2.5 py-2.5 whitespace-nowrap">CV Rejected</th>
                <th className="text-right font-semibold px-2.5 py-2.5 whitespace-nowrap">
                  Start Hiring
                </th>
                <th className="text-right font-semibold px-2.5 py-2.5 whitespace-nowrap">
                  For Client Interview
                </th>
                <th className="text-right font-semibold px-2.5 py-2.5 whitespace-nowrap">
                  Pending for Interview by Client
                </th>
                <th className="text-right font-semibold px-2.5 py-2.5 whitespace-nowrap">Rejected</th>
                <th className="text-right font-semibold px-2.5 py-2.5 whitespace-nowrap">
                  Recommended to Hire
                </th>
                <th className="text-right font-semibold px-2.5 py-2.5 whitespace-nowrap bg-[#C84D00]">
                  Under Hiring
                </th>
                <th className="text-right font-semibold px-2.5 py-2.5 whitespace-nowrap bg-[#14532D]">
                  Arrived/Joined
                </th>
                <th className="text-right font-semibold px-2.5 py-2.5 whitespace-nowrap bg-[#7F1D1D]">
                  Dropped/Backout
                </th>
                <th className="text-left font-semibold px-2.5 py-2.5 whitespace-nowrap">Status</th>
                <th className="text-right font-semibold px-3 py-2.5 whitespace-nowrap sticky right-0 z-30 bg-[#1E1E22] shadow-[-2px_0_4px_-2px_rgba(0,0,0,0.35)]">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E3E3]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={23} className="px-6 py-12 text-center text-[#646469]">
                    No critical positions match your filters. Click Add Critical Position or clear
                    active filters.
                  </td>
                </tr>
              ) : (
                filtered.map((pos, idx) => {
                  const isDrifted = driftedIds.has(pos.id);
                  return (
                    <tr key={pos.id} className="hover:bg-[#F6F6F6] group">
                      <td className="sticky left-0 z-10 bg-white group-hover:bg-[#F6F6F6] px-3 py-2.5 font-mono text-[#646469] tabular-nums border-r border-[#E3E3E3]">
                        <div className="flex items-center gap-1.5">
                          <span>{pos.srNo || idx + 1}</span>
                          {isDrifted && (
                            <span
                              title="Live count differs from stored Firestore snapshot — click Sync Counts to DB"
                              className="w-1.5 h-1.5 rounded-full bg-[#FF6900] inline-block shrink-0"
                            />
                          )}
                        </div>
                      </td>
                      <td className="sticky left-[52px] z-10 bg-white group-hover:bg-[#F6F6F6] px-3 py-2.5 border-r border-[#E3E3E3] whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setDetailTargetId(pos.id);
                            setDrilldownTab('cv_tracker');
                          }}
                          className="text-left font-semibold text-[#111111] hover:text-[#C84D00] cursor-pointer"
                        >
                          {pos.position}
                        </button>
                      </td>
                      <td className="px-2.5 py-2.5 text-[#334155] whitespace-nowrap">
                        {pos.department}
                      </td>
                      <td className="px-2.5 py-2.5 text-[#475569] whitespace-nowrap">
                        {pos.project || '—'}
                      </td>
                      <td className="px-2.5 py-2.5 text-[#475569] whitespace-nowrap">
                        {pos.requiredProcess || '—'}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono font-bold text-[#0F172A] bg-[#F8FAFC] tabular-nums">
                        {pos.required}
                      </td>
                      <td
                        className={`px-2.5 py-2.5 text-right font-mono font-bold bg-[#F8FAFC] tabular-nums ${
                          pos.balance > 0
                            ? 'text-[#B45309]'
                            : pos.balance < 0
                              ? 'text-[#DC2626]'
                              : 'text-[#15803D]'
                        }`}
                      >
                        {pos.balance}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-[#0F172A]">
                        {pos.cvDevelop}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-[#334155]">
                        {pos.cvSuitable}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-[#475569]">
                        {pos.cvPending}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-[#0F172A]">
                        {pos.cvShortlisted}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-[#475569]">
                        {pos.pendingForInterview}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-[#64748B]">
                        {pos.cvRejected}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-[#0F172A]">
                        {pos.startHiring}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-[#334155]">
                        {pos.forClientInterview}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-[#475569]">
                        {pos.pendingForInterviewByClient}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-[#64748B]">
                        {pos.rejected}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono tabular-nums text-[#0F172A]">
                        {pos.recommendedToHire}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono font-semibold tabular-nums text-[#C84D00] bg-[#FFF4ED]/70">
                        {pos.underHiring}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono font-semibold tabular-nums text-[#15803D] bg-[#F0FDF4]/60">
                        {pos.arrivedJoined}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono font-semibold tabular-nums text-[#B91C1C] bg-[#FEF2F2]/60">
                        {pos.droppedBackout}
                      </td>
                      <td className="px-2.5 py-2.5 font-semibold text-[#111111] whitespace-nowrap">
                        {pos.status || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap sticky right-0 z-10 bg-white group-hover:bg-[#F6F6F6] border-l border-[#E3E3E3] shadow-[-2px_0_4px_-2px_rgba(15,23,42,0.06)]">
                        {confirmDeleteId === pos.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 text-[11px] border border-[#E3E3E3] rounded cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              onClick={() => void handleDelete(pos)}
                              className="px-2 py-1 text-[11px] text-white bg-[#DC2626] rounded cursor-pointer"
                            >
                              Delete
                            </button>
                          </div>
                        ) : (
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setDetailTargetId(pos.id);
                                setDrilldownTab('cv_tracker');
                              }}
                              aria-label={`Inspect ${pos.position}`}
                              className="p-1.5 text-[#646469] hover:text-[#C84D00] hover:bg-[#FFF4ED] rounded cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            {permissions.canManageCriticalPositions && (
                              <button
                                type="button"
                                onClick={() => openEditor(pos)}
                                aria-label={`Edit ${pos.position}`}
                                className="p-1.5 text-[#646469] hover:text-[#111111] hover:bg-[#F6F6F6] rounded cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {permissions.canDeleteRecords && (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(pos.id)}
                                aria-label={`Delete ${pos.position}`}
                                className="p-1.5 text-[#646469] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {filtered.length > 0 && (
              <tfoot>
                <tr className="bg-[#F6F6F6] border-t-2 border-[#E3E3E3] font-mono font-bold text-[#111111] tabular-nums">
                  <td
                    colSpan={5}
                    className="sticky left-0 z-10 bg-[#F6F6F6] px-3 py-2.5 font-sans text-right text-xs border-r border-[#E3E3E3]"
                  >
                    Total ({filtered.length} Positions)
                  </td>
                  <td className="px-2.5 py-2.5 text-right">{totals.required}</td>
                  <td className="px-2.5 py-2.5 text-right text-[#B45309]">{totals.balance}</td>
                  <td className="px-2.5 py-2.5 text-right">{totals.cvDevelop}</td>
                  <td className="px-2.5 py-2.5 text-right">{totals.cvSuitable}</td>
                  <td className="px-2.5 py-2.5 text-right">{totals.cvPending}</td>
                  <td className="px-2.5 py-2.5 text-right">{totals.cvShortlisted}</td>
                  <td className="px-2.5 py-2.5 text-right">{totals.pendingForInterview}</td>
                  <td className="px-2.5 py-2.5 text-right">{totals.cvRejected}</td>
                  <td className="px-2.5 py-2.5 text-right">{totals.startHiring}</td>
                  <td className="px-2.5 py-2.5 text-right">{totals.forClientInterview}</td>
                  <td className="px-2.5 py-2.5 text-right">{totals.pendingForInterviewByClient}</td>
                  <td className="px-2.5 py-2.5 text-right">{totals.rejected}</td>
                  <td className="px-2.5 py-2.5 text-right">{totals.recommendedToHire}</td>
                  <td className="px-2.5 py-2.5 text-right text-[#C84D00]">{totals.underHiring}</td>
                  <td className="px-2.5 py-2.5 text-right text-[#15803D]">
                    {totals.arrivedJoined}
                  </td>
                  <td className="px-2.5 py-2.5 text-right text-[#B91C1C]">
                    {totals.droppedBackout}
                  </td>
                  <td colSpan={2} className="px-2.5 py-2.5" />
                </tr>
              </tfoot>
            )}
          </table>
        </ScrollableTableWrapper>
      </div>

      {/* Add / Edit Critical Position Modal */}
      {editorTarget !== undefined && (
        <div
          className="fixed inset-0 z-50 bg-[#1E1E22]/65 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-4xl bg-white border border-[#E3E3E3] rounded-xl shadow-2xl my-auto flex flex-col max-h-[92vh] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E3E3E3] flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#111111]">
                {editorTarget
                  ? `Edit Critical Position: ${editorTarget.position}`
                  : 'Add Critical Position'}
              </h3>
              <button
                type="button"
                onClick={() => setEditorTarget(undefined)}
                className="p-2 text-[#646469] hover:text-[#111111] rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form
              id="critical-pos-form"
              onSubmit={handleSave}
              className="p-6 overflow-y-auto space-y-5"
            >
              {formError && (
                <div
                  role="alert"
                  className="p-3 text-xs text-[#991B1B] bg-[#FEF2F2] border border-[#FECACA] rounded-lg"
                >
                  {formError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Sr. No
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={form.srNo}
                    onChange={(e) => updateNumField('srNo', Number(e.target.value))}
                    className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-lg tabular-nums"
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Position * (matches CV Tracker Position Level & Mobilization Position Disc)
                  </label>
                  <SmartDroplistControl
                    value={form.position}
                    options={positions}
                    onChange={(nextVal) => setForm((p) => ({ ...p, position: nextVal }))}
                    placeholder="Select Position..."
                    customPlaceholder="e.g. Welding/Piping - Onshore"
                    required
                    allowSingleDropdown={false}
                    inputClassName="px-3 py-2 text-xs border-[#CBD5E1]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Department *
                  </label>
                  <SmartDroplistControl
                    value={form.department}
                    options={formDepartments}
                    onChange={(nextVal) => setForm((p) => ({ ...p, department: nextVal }))}
                    placeholder="Select Department..."
                    required
                    allowSingleDropdown
                    allowCustom={false}
                    inputClassName="px-3 py-2 text-xs border-[#CBD5E1]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Project
                  </label>
                  <SmartDroplistControl
                    value={form.project}
                    options={formProjects}
                    onChange={(nextVal) => setForm((p) => ({ ...p, project: nextVal }))}
                    placeholder="Select Project..."
                    customPlaceholder="Enter new project..."
                    allowSingleDropdown={false}
                    inputClassName="px-3 py-2 text-xs border-[#CBD5E1]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Required Process
                  </label>
                  <SmartDroplistControl
                    value={form.requiredProcess}
                    options={requiredProcesses}
                    onChange={(nextVal) =>
                      setForm((p) => ({
                        ...p,
                        requiredProcess: nextVal,
                        nationalityRequirement:
                          nextVal === 'Saudi National'
                            ? 'Saudi'
                            : (nextVal === 'Local Transfer' || nextVal === 'Overseas') &&
                                p.nationalityRequirement === 'Saudi'
                              ? ''
                              : p.nationalityRequirement,
                      }))
                    }
                    placeholder="Select Required Process..."
                    allowSingleDropdown
                    allowCustom={false}
                    inputClassName="px-3 py-2 text-xs border-[#CBD5E1]"
                  />
                </div>
              </div>

              {/* Manual Targets */}
              <div className="p-4 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[#111111]">
                    Manpower Targets (Manual)
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((prev) => {
                        const computed = computeLiveBalanceAndStatus(prev);
                        return {
                          ...prev,
                          balance: computed.balance,
                          status: computed.status,
                        };
                      })
                    }
                    className="text-[11px] font-semibold text-[#C84D00] hover:underline cursor-pointer"
                  >
                    Recalculate Balance (Required - Under Hiring - Arrived/Joined)
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1 truncate">
                      Required
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={form.required}
                      onChange={(e) => updateNumField('required', Number(e.target.value))}
                      className="w-full h-9 px-3 py-2 text-xs font-mono font-bold bg-white border border-[#CBD5E1] rounded-lg tabular-nums focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>
                  <div>
                    <label
                      title="Auto: Required - Under Hiring - Arrived/Joined"
                      className="block text-[11px] font-semibold text-[#334155] mb-1 truncate"
                    >
                      Balance <span className="font-normal text-[#64748B]">(Auto)</span>
                    </label>
                    <input
                      type="number"
                      value={form.balance}
                      onChange={(e) => {
                        const bal = Math.round(Number(e.target.value) || 0);
                        setForm((p) => ({
                          ...p,
                          balance: bal,
                          status:
                            bal <= 0 && p.status.trim().toLowerCase() !== 'cancelled'
                              ? 'Closed'
                              : bal > 0 && p.status.trim().toLowerCase() === 'closed'
                                ? 'Open'
                                : p.status,
                        }));
                      }}
                      className={`w-full h-9 px-3 py-2 text-xs font-mono font-bold border rounded-lg tabular-nums focus:outline-none focus:border-[#FF6900] ${
                        form.balance < 0
                          ? 'border-[#FCA5A5] bg-[#FEF2F2] text-[#DC2626]'
                          : 'border-[#CBD5E1] bg-white text-[#0F172A]'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1 truncate">
                      Position Status
                    </label>
                    <SmartDroplistControl
                      value={form.status}
                      options={formStatuses}
                      onChange={(nextVal) => setForm((p) => ({ ...p, status: nextVal }))}
                      placeholder="Select Position Status..."
                      customPlaceholder="Enter new status..."
                      allowSingleDropdown
                      inputClassName="h-9 px-3 py-2 text-xs border-[#CBD5E1]"
                    />
                  </div>
                </div>
              </div>

              {/* Online Hiring Requirements & Job Description */}
              <div className="p-4 bg-[#FFFBF7] border border-[#FFD9BE] rounded-lg space-y-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[#111111]">
                    Online Hiring Requirements &amp; Job Description (Shown to Applicants)
                  </p>
                  <span className="text-[11px] text-[#646469]">
                    Fields marked with * are mandatory
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                      Nationality <span className="text-[#DC2626]">*</span>
                      {form.requiredProcess.trim().toLowerCase() === 'saudi national' && (
                        <span className="ms-1.5 text-[10px] font-normal text-[#64748B]">
                          (Locked: Saudi)
                        </span>
                      )}
                    </label>
                    <select
                      required
                      disabled={form.requiredProcess.trim().toLowerCase() === 'saudi national'}
                      value={
                        form.requiredProcess.trim().toLowerCase() === 'saudi national'
                          ? 'Saudi'
                          : (form.requiredProcess.trim().toLowerCase() === 'local transfer' ||
                                form.requiredProcess.trim().toLowerCase() === 'overseas') &&
                              form.nationalityRequirement === 'Saudi'
                            ? ''
                            : form.nationalityRequirement
                      }
                      onChange={(e) => {
                        const nextNat = e.target.value;
                        setForm((p) => ({
                          ...p,
                          nationalityRequirement: nextNat,
                          requiredProcess:
                            nextNat === 'Saudi'
                              ? 'Saudi National'
                              : nextNat === 'Expat' && p.requiredProcess === 'Saudi National'
                                ? ''
                                : p.requiredProcess,
                        }));
                      }}
                      className="w-full px-2.5 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#FF6900] disabled:bg-[#F1F5F9] disabled:text-[#475569] disabled:cursor-not-allowed"
                    >
                      <option value="">Select Nationality...</option>
                      <option value="Expat">Expat</option>
                      {form.requiredProcess.trim().toLowerCase() !== 'local transfer' &&
                        form.requiredProcess.trim().toLowerCase() !== 'overseas' && (
                          <option value="Saudi">Saudi</option>
                        )}
                      <option value="Expat & Saudi">Expat &amp; Saudi</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                      Years of Experience <span className="text-[#DC2626]">*</span>
                    </label>
                    <input
                      type="text"
                      required
                      value={form.yearsOfExperience}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, yearsOfExperience: e.target.value }))
                      }
                      placeholder="e.g. 5+ Years or 3-5 Years"
                      className="w-full px-2.5 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                      Education <span className="text-[#DC2626]">*</span>
                    </label>
                    <SmartDroplistControl
                      value={form.educationRequirement}
                      options={[
                        'Bachelor',
                        'Diploma',
                        'Bachelor or Diploma',
                        "Master's Degree",
                        'Technical / Vocational Certificate',
                      ]}
                      onChange={(nextVal) =>
                        setForm((p) => ({ ...p, educationRequirement: nextVal }))
                      }
                      placeholder="Select Bachelor or Diploma..."
                      customPlaceholder="Enter education requirement..."
                      required
                      allowSingleDropdown
                      inputClassName="px-2.5 py-2 text-xs border-[#CBD5E1]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                      Gender <span className="text-[#64748B] font-normal">(Optional)</span>
                    </label>
                    <select
                      value={form.genderPreference}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, genderPreference: e.target.value }))
                      }
                      className="w-full px-2.5 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#FF6900]"
                    >
                      <option value="">Any / Not Specified</option>
                      <option value="Male">Male</option>
                      <option value="Female">Female</option>
                      <option value="Male / Female">Male / Female</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Training / Certificate <span className="text-[#DC2626]">*</span>
                  </label>
                  <textarea
                    rows={2}
                    required
                    value={form.trainingCertificates}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, trainingCertificates: e.target.value }))
                    }
                    placeholder="e.g. Aramco CBT, CSWIP 3.1, BGAS Grade 2, OSHA 30Hr, ISO 9001 Lead Auditor..."
                    className="w-full px-3 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    JD (Job Description) <span className="text-[#DC2626]">*</span>
                  </label>
                  <textarea
                    rows={4}
                    required
                    value={form.jobDescription}
                    onChange={(e) =>
                      setForm((p) => ({ ...p, jobDescription: e.target.value }))
                    }
                    placeholder="Enter key responsibilities, inspection/engineering scope, client project requirements, and site duties..."
                    className="w-full px-3 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
              </div>

              {/* Live VBA-Computed Funnel Snapshot */}
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2.5">
                  <p className="text-xs font-bold text-[#0F172A]">
                    Auto-Computed Funnel Counters (Live from CV Tracker, Underprocess, Newly Joined & Closed)
                  </p>
                  <span className="text-[11px] text-[#64748B]">
                    Cutoff ≥ {criticalStartDate} · Priority = Top
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {(
                    [
                      ['cvDevelop', 'CV Develop'],
                      ['cvSuitable', 'CV Suitable'],
                      ['cvPending', 'CV Pending'],
                      ['cvShortlisted', 'CV Shortlisted'],
                      ['pendingForInterview', 'Pending for Interview'],
                      ['cvRejected', 'CV Rejected'],
                      ['startHiring', 'Start Hiring'],
                      ['forClientInterview', 'For Client Interview'],
                      ['pendingForInterviewByClient', 'Pending Int. by Client'],
                      ['rejected', 'Rejected'],
                      ['recommendedToHire', 'Recommended to Hire'],
                      ['underHiring', 'Under Hiring'],
                      ['arrivedJoined', 'Arrived / Joined'],
                      ['droppedBackout', 'Dropped / Backout'],
                    ] as Array<[keyof typeof EMPTY_POSITION, string]>
                  ).map(([key, label]) => (
                    <div key={key}>
                      <label className="block text-[11px] font-medium text-[#475569] mb-1">
                        {label}
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={Number(form[key])}
                        onChange={(e) => updateNumField(key, Number(e.target.value))}
                        className="w-full px-2.5 py-1.5 text-xs font-mono bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg tabular-nums"
                      />
                    </div>
                  ))}
                </div>
              </div>

              {permissions.canAllowNegativeBalance && (
                <div className="pt-2 border-t border-[#E3E3E3]">
                  <label className="flex items-center gap-2 text-xs text-[#323233] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.allowNegativeBalance}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, allowNegativeBalance: e.target.checked }))
                      }
                      className="accent-[#FF6900]"
                    />
                    Authorize negative balance override (over-hire approval)
                  </label>
                </div>
              )}
            </form>

            <div className="px-6 py-4 border-t border-[#E3E3E3] bg-[#F6F6F6] flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setEditorTarget(undefined)}
                className="px-4 py-2 text-xs font-semibold text-[#646469] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="critical-pos-form"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] disabled:opacity-50 rounded-lg cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : 'Save Critical Position'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Position Details Drawer Showing 4-Sheet Exact Matched Candidates */}
      {detailTarget && detailBreakdown && (
        <div
          className="fixed inset-0 z-50 bg-[#1E1E22]/60 backdrop-blur-[2px] flex justify-end"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl bg-white h-full border-l border-[#E3E3E3] shadow-2xl flex flex-col">
            <div className="px-6 py-4 border-b border-[#E3E3E3] flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-mono text-[#C84D00]">
                  Sr. #{detailTarget.srNo} · {detailTarget.department} ·{' '}
                  {detailTarget.project || 'No Project'} · {detailTarget.requiredProcess || 'Any'}
                </p>
                <h3 className="font-display text-lg font-bold text-[#111111] mt-0.5">
                  {detailTarget.position}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailTargetId(null)}
                className="p-2 text-[#646469] hover:text-[#111111] rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1 space-y-5">
              {/* Top 4 KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg text-xs">
                <div>
                  <p className="text-[#646469]">Required</p>
                  <p className="font-mono text-lg font-bold text-[#111111] tabular-nums">
                    {detailTarget.required}
                  </p>
                </div>
                <div>
                  <p className="text-[#646469]">Balance</p>
                  <p className="font-mono text-lg font-bold text-[#B45309] tabular-nums">
                    {detailTarget.balance}
                  </p>
                </div>
                <div>
                  <p className="text-[#646469]">Under Hiring</p>
                  <p className="font-mono text-lg font-bold text-[#C84D00] tabular-nums">
                    {detailBreakdown.underHiring}
                  </p>
                </div>
                <div>
                  <p className="text-[#64748B]">Arrived / Joined</p>
                  <p className="font-mono text-lg font-bold text-[#15803D] tabular-nums">
                    {detailBreakdown.arrivedJoined}
                  </p>
                </div>
              </div>

              {(detailTarget.nationalityRequirement ||
                detailTarget.yearsOfExperience ||
                detailTarget.educationRequirement ||
                detailTarget.genderPreference ||
                detailTarget.trainingCertificates ||
                detailTarget.jobDescription) && (
                <div className="p-4 bg-[#FFFBF7] border border-[#FFD9BE] rounded-lg space-y-2.5 text-xs">
                  <p className="font-bold text-[#111111]">
                    Online Hiring Requirements &amp; Job Description
                  </p>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-[#64748B] block">
                        Nationality
                      </span>
                      <span className="font-semibold text-[#111111]">
                        {detailTarget.nationalityRequirement || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-[#64748B] block">
                        Experience
                      </span>
                      <span className="font-semibold text-[#111111]">
                        {detailTarget.yearsOfExperience || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-[#64748B] block">
                        Education
                      </span>
                      <span className="font-semibold text-[#111111]">
                        {detailTarget.educationRequirement || '—'}
                      </span>
                    </div>
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-[#64748B] block">
                        Gender
                      </span>
                      <span className="font-semibold text-[#111111]">
                        {detailTarget.genderPreference || 'Any'}
                      </span>
                    </div>
                  </div>
                  {detailTarget.trainingCertificates && (
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-[#64748B] block">
                        Training / Certificate
                      </span>
                      <p className="text-[#334155] whitespace-pre-line">
                        {detailTarget.trainingCertificates}
                      </p>
                    </div>
                  )}
                  {detailTarget.jobDescription && (
                    <div>
                      <span className="text-[10px] uppercase tracking-wider text-[#64748B] block">
                        Job Description (JD)
                      </span>
                      <p className="text-[#334155] whitespace-pre-line leading-relaxed">
                        {detailTarget.jobDescription}
                      </p>
                    </div>
                  )}
                </div>
              )}

              {/* All 14 Computed Counters */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <p className="text-xs font-bold text-[#0F172A]">
                    Live VBA Funnel Breakdown (Cutoff ≥ {criticalStartDate}, Priority = Top)
                  </p>
                  <span className="text-[11px] font-semibold text-[#475569]">
                    Status: {detailTarget.status || '—'}
                  </span>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                  {[
                    ['CV Develop', detailBreakdown.cvDevelop],
                    ['CV Suitable', detailBreakdown.cvSuitable],
                    ['CV Pending', detailBreakdown.cvPending],
                    ['CV Shortlisted', detailBreakdown.cvShortlisted],
                    ['Pending for Interview', detailBreakdown.pendingForInterview],
                    ['CV Rejected', detailBreakdown.cvRejected],
                    ['Start Hiring', detailBreakdown.startHiring],
                    ['For Client Interview', detailBreakdown.forClientInterview],
                    ['Pending Int. by Client', detailBreakdown.pendingForInterviewByClient],
                    ['Rejected (Client)', detailBreakdown.rejected],
                    ['Recommended to Hire', detailBreakdown.recommendedToHire],
                    ['Dropped / Backout', detailBreakdown.droppedBackout],
                  ].map(([lbl, num]) => (
                    <div
                      key={String(lbl)}
                      className="flex justify-between px-3 py-2 bg-[#F8FAFC] border border-[#E2E8F0] rounded"
                    >
                      <span className="text-[#475569]">{lbl}</span>
                      <span className="font-mono font-semibold text-[#0F172A] tabular-nums">
                        {num}
                      </span>
                    </div>
                  ))}
                </div>
              </div>

              {/* 4-Sheet Candidate Drill-Down Tabs */}
              <div className="space-y-3">
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#111111]">
                  <Users className="w-4 h-4 text-[#C84D00]" />
                  Exact Matched Source Records
                </div>
                <div className="flex flex-wrap gap-1.5 border-b border-[#E3E3E3] pb-2">
                  {(
                    [
                      ['cv_tracker', `CV Tracker (${detailBreakdown.matchedCvTracker.length})`],
                      ['underprocess', `Underprocess (${detailBreakdown.matchedUnderprocess.length})`],
                      ['newly_joined', `Newly Joined (${detailBreakdown.matchedNewlyJoined.length})`],
                      ['closed', `Closed Applicant (${detailBreakdown.matchedClosed.length})`],
                    ] as Array<[DrilldownTab, string]>
                  ).map(([tabKey, label]) => (
                    <button
                      key={tabKey}
                      type="button"
                      onClick={() => setDrilldownTab(tabKey)}
                      className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer ${
                        drilldownTab === tabKey
                          ? 'bg-[#2C2C31] text-white'
                          : 'bg-[#F6F6F6] text-[#646469] hover:text-[#111111]'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                {drilldownTab === 'cv_tracker' && (
                  detailBreakdown.matchedCvTracker.length === 0 ? (
                    <p className="text-xs text-[#64748B] p-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg">
                      No Top-priority CV Tracker submissions on or after {criticalStartDate} match
                      Position Level "{detailTarget.position}" in "{detailTarget.department}".
                    </p>
                  ) : (
                    <div className="divide-y divide-[#E2E8F0] border border-[#DCE2EC] rounded-lg max-h-[340px] overflow-y-auto">
                      {detailBreakdown.matchedCvTracker.map((cv) => (
                        <div key={cv.id} className="p-3 text-xs space-y-1">
                          <div className="flex items-center justify-between gap-2">
                            <p className="font-semibold text-[#0F172A]">
                              #{cv.srNo} · {cv.candidateName}
                            </p>
                            <span className="font-mono text-[11px] text-[#475569]">
                              {cv.submissionDate}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#475569]">
                            CV Review: <strong>{cv.recruitmentCvReviewResult || '—'}</strong> · Dept
                            Eval: <strong>{cv.departmentEvaluationResult || '—'}</strong>
                          </p>
                          <p className="text-[11px] text-[#64748B]">
                            Dept Int: {cv.interviewStatusDept || '—'} · Client Int:{' '}
                            {cv.interviewStatusClient || '—'} · Recruiter: {cv.recruiter || '—'}
                          </p>
                        </div>
                      ))}
                    </div>
                  )
                )}

                {drilldownTab === 'underprocess' && (
                  detailBreakdown.matchedUnderprocess.length === 0 ? (
                    <p className="text-xs text-[#64748B] p-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg">
                      No Underprocess candidates match Position Disc "{detailTarget.position}" in "
                      {detailTarget.department}".
                    </p>
                  ) : (
                    <div className="divide-y divide-[#E2E8F0] border border-[#DCE2EC] rounded-lg">
                      {detailBreakdown.matchedUnderprocess.map((c) => (
                        <div key={c.id} className="p-3 text-xs flex justify-between items-center gap-3">
                          <div>
                            <p className="font-semibold text-[#0F172A]">
                              #{c.srNo} · {c.name}
                            </p>
                            <p className="text-[11px] text-[#64748B]">
                              {c.nationality || '—'} · {c.processingAgent || 'No Agent'} ·{' '}
                              {c.visaStatus || c.currentStage || 'Underprocess'}
                            </p>
                          </div>
                          <span className="font-mono text-[11px] font-semibold text-[#C84D00] whitespace-nowrap">
                            {c.finalStatus || 'Underprocess'}
                          </span>
                        </div>
                      ))}
                    </div>
                  )
                )}

                {drilldownTab === 'newly_joined' && (
                  detailBreakdown.matchedNewlyJoined.length === 0 ? (
                    <p className="text-xs text-[#64748B] p-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg">
                      No Newly Joined records match Position Disc "{detailTarget.position}" in "
                      {detailTarget.department}".
                    </p>
                  ) : (
                    <div className="divide-y divide-[#E2E8F0] border border-[#DCE2EC] rounded-lg">
                      {detailBreakdown.matchedNewlyJoined.map((n) => (
                        <div key={n.id} className="p-3 text-xs flex justify-between items-center gap-3">
                          <div>
                            <p className="font-semibold text-[#0F172A]">
                              #{n.srNo} · {n.name}
                            </p>
                            <p className="text-[11px] text-[#64748B]">
                              {n.nationality || '—'} · {n.processingAgent || 'Direct'} · Joined:{' '}
                              {n.joinedDate || '—'}
                            </p>
                          </div>
                          <span className="font-mono text-[11px] font-semibold text-[#15803D] whitespace-nowrap">
                            Joined
                          </span>
                        </div>
                      ))}
                    </div>
                  )
                )}

                {drilldownTab === 'closed' && (
                  detailBreakdown.matchedClosed.length === 0 ? (
                    <p className="text-xs text-[#64748B] p-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg">
                      No Closed Applicant records match Position Disc "{detailTarget.position}" in "
                      {detailTarget.department}".
                    </p>
                  ) : (
                    <div className="divide-y divide-[#E2E8F0] border border-[#DCE2EC] rounded-lg">
                      {detailBreakdown.matchedClosed.map((cl) => (
                        <div key={cl.id} className="p-3 text-xs space-y-1">
                          <div className="flex justify-between items-center gap-3">
                            <p className="font-semibold text-[#0F172A]">
                              #{cl.srNo} · {cl.name}
                            </p>
                            <span className="font-mono text-[11px] font-semibold text-[#B91C1C] whitespace-nowrap">
                              {cl.finalStatus || 'Drop/Backout'}
                            </span>
                          </div>
                          <p className="text-[11px] text-[#64748B]">
                            {cl.closureReason || cl.finalRemarks || 'Closed / Backed out'}
                          </p>
                        </div>
                      ))}
                    </div>
                  )
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Urgent Position Email & Excel Report Modal (matches VBA SendMobilizationEmail) */}
      {emailModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-[#1E1E22]/65 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-6xl bg-white border border-[#E3E3E3] rounded-xl shadow-2xl my-auto flex flex-col max-h-[92vh] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E3E3E3] flex items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-bold text-[#111111]">
                  Top Urgent Position Email & Excel Dispatch
                </h3>
                <p className="text-xs text-[#646469] inline-flex items-center gap-1.5 mt-0.5">
                  <Clock className="w-3.5 h-3.5 text-[#C84D00]" />
                  Next VBA Schedule Slot (Sun / Tue / Thu 09:30 AM):{' '}
                  <strong className="text-[#111111]">{nextScheduledRun}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEmailModalOpen(false)}
                className="p-2 text-[#646469] hover:text-[#111111] rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-4">
              {outlookLaunchNote && (
                <div className="flex items-start gap-2.5 p-3.5 bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg text-xs text-[#166534]">
                  <CheckCircle2 className="w-4 h-4 text-[#15803D] shrink-0 mt-0.5" />
                  <p className="font-medium leading-relaxed">{outlookLaunchNote}</p>
                </div>
              )}

              {msError && (
                <div
                  role="alert"
                  className="flex items-start gap-2.5 p-3.5 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs text-[#991B1B]"
                >
                  <AlertCircle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                  <p className="font-medium leading-relaxed">{msError}</p>
                </div>
              )}

              {/* 1-Click Classic Outlook + Browser Download Folder Cleanup */}
              <details
                open
                className="rounded-xl border border-[#FFD2B3] bg-[#FFF4ED]/70 text-xs text-[#7C2D12]"
              >
                <summary className="px-4 py-2.5 font-semibold cursor-pointer flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2">
                    <Trash2 className="w-3.5 h-3.5 text-[#C84D00]" />
                    1-Click Classic Outlook &amp; Download Folder Cleanup
                  </span>
                  <span className="text-[11px] font-medium text-[#C84D00]">
                    Browser Native · No PowerShell
                  </span>
                </summary>
                <div className="px-4 pb-4 pt-2.5 border-t border-[#FFD2B3] bg-white rounded-b-xl space-y-3 text-[#323233]">
                  <p className="text-[11px] leading-relaxed">
                    <strong>1-Click Auto-Open Tip:</strong> Click{' '}
                    <strong>Open in Classic Outlook (Table + Excel Attached)</strong> once, click
                    the <strong>…</strong> menu next to the{' '}
                    <code className="font-mono font-semibold">.eml</code> file in Chrome/Edge&apos;s
                    downloads bar, and enable <strong>Always open files of this type</strong>.
                  </p>

                  <div className="flex flex-wrap items-end gap-2.5">
                    <div className="min-w-[240px]">
                      <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                        Files to Delete (Subfolders Kept Safe)
                      </label>
                      <select
                        value={cleanupScope}
                        onChange={(e) => {
                          setCleanupScope(
                            e.target.value as 'all_eml' | 'urgent_only' | 'all_files'
                          );
                          setPendingBrowserCleanup(null);
                        }}
                        className="w-full px-2.5 py-1.5 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg"
                      >
                        <option value="all_eml">All .eml files (*.eml)</option>
                        <option value="urgent_only">Only Urgent Position .eml & .xlsx</option>
                        <option value="all_files">All files inside Download folder</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => void handleSelectMirFolderInBrowser()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] rounded-lg cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      Clean Download Folder Directly in Chrome/Edge
                    </button>
                  </div>

                  {pendingBrowserCleanup && (
                    <div className="p-3 bg-[#FFFBEB] border border-[#FDE68A] rounded-lg flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#78350F]">
                      <div>
                        <p className="font-semibold">
                          Ready to delete {pendingBrowserCleanup.fileNames.length} file(s) from
                          &quot;{pendingBrowserCleanup.folderName}&quot;
                        </p>
                        <p className="text-[#92400E] mt-0.5 truncate max-w-xl">
                          {pendingBrowserCleanup.fileNames.slice(0, 5).join(', ')}
                          {pendingBrowserCleanup.fileNames.length > 5
                            ? ` + ${pendingBrowserCleanup.fileNames.length - 5} more`
                            : ''}
                        </p>
                      </div>
                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => setPendingBrowserCleanup(null)}
                          className="px-2.5 py-1 text-xs font-semibold text-[#475569] bg-white border border-[#CBD5E1] rounded cursor-pointer"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={cleaningBrowserFolder}
                          onClick={() => void handleConfirmBrowserFolderDelete()}
                          className="inline-flex items-center gap-1 px-3 py-1 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 rounded cursor-pointer"
                        >
                          <Trash2 className="w-3 h-3" />
                          {cleaningBrowserFolder
                            ? 'Deleting...'
                            : `Confirm Delete (${pendingBrowserCleanup.fileNames.length})`}
                        </button>
                      </div>
                    </div>
                  )}

                  {browserCleanupNote && (
                    <p className="text-[11px] font-medium text-[#7C2D12] bg-[#FFF4ED] border border-[#FFD2B3] rounded px-3 py-2">
                      {browserCleanupNote}
                    </p>
                  )}

                  <p className="text-[11px] text-[#646469]">
                    To schedule automatic Sunday cleanup once: Press <strong>Win + X</strong> →{' '}
                    <strong>Terminal / Windows PowerShell</strong> → right-click to paste → press{' '}
                    <strong>Enter</strong>.
                  </p>
                </div>
              </details>

              {/* Optional Microsoft 365 Direct Sync (shown prominently only if configured or connected) */}
              {(msStatus?.configured || msStatus?.connected) && (
                <div className="rounded-xl border border-[#E3E3E3] bg-[#F6F6F6] p-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    <div
                      className={`p-2 rounded-lg shrink-0 ${
                        msStatus?.connected
                          ? 'bg-[#DCFCE7] text-[#15803D]'
                          : 'bg-[#FFF4ED] text-[#C84D00]'
                      }`}
                    >
                      {msStatus?.connected ? (
                        <ShieldCheck className="w-4 h-4" />
                      ) : (
                        <Cloud className="w-4 h-4" />
                      )}
                    </div>
                    <div>
                      <p className="text-xs font-bold text-[#111111]">
                        {msStatus?.connected
                          ? `Microsoft 365 Outlook Connected: ${msStatus.user?.displayName || 'Mailbox'} (${msStatus.user?.email || ''})`
                          : 'Microsoft 365 Outlook Direct Sync Available'}
                      </p>
                      <p className="text-[11px] text-[#646469] mt-0.5">
                        {msStatus?.connected
                          ? 'Save directly to Classic Outlook Drafts or send immediately with zero file downloads.'
                          : 'Sign in with Microsoft 365 to create Outlook drafts with zero file downloads.'}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {msStatus?.connected ? (
                      <button
                        type="button"
                        onClick={() => void handleDisconnectMicrosoft365()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#646469] bg-white hover:bg-[#EEEEEE] border border-[#E3E3E3] rounded-lg cursor-pointer"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        Disconnect
                      </button>
                    ) : (
                      <button
                        type="button"
                        disabled={msBusyMode !== null}
                        onClick={() => void handleConnectMicrosoft365()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#C84D00] bg-white hover:bg-[#FFF4ED] border border-[#FFD2B3] disabled:opacity-50 rounded-lg cursor-pointer"
                      >
                        {msBusyMode === 'connect' ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Cloud className="w-3.5 h-3.5" />
                        )}
                        {msBusyMode === 'connect' ? 'Waiting...' : 'Connect Microsoft 365'}
                      </button>
                    )}
                  </div>
                </div>
              )}

              {/* Recipients, CC, Subject & Scope */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                    To (Classic Outlook Recipients)
                  </label>
                  <RecipientDirectoryInput
                    value={emailRecipients}
                    onChange={setEmailRecipients}
                    contacts={directoryContactOptions}
                    preferredDepartments={['Recruitment', ...(deptFilter ? [deptFilter] : [])]}
                    placeholder="recipient@applus.com; type name to add dept members"
                    className="w-full px-3 py-2 text-xs font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                  <p className="mt-1 text-[10px] text-[#64748B]">
                    Tip: Add <code className="font-mono font-bold text-[#111111]">;</code> and type a name or department to insert team members.
                  </p>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                    CC (Optional, semicolon or comma separated)
                  </label>
                  <RecipientDirectoryInput
                    value={emailCc}
                    onChange={setEmailCc}
                    contacts={directoryContactOptions}
                    preferredDepartments={['Recruitment', ...(deptFilter ? [deptFilter] : [])]}
                    placeholder="manager@applus.com; type name to add dept members"
                    className="w-full px-3 py-2 text-xs font-mono bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                    Subject
                  </label>
                  <input
                    type="text"
                    value={emailSubject}
                    onChange={(e) => setEmailSubject(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#323233] mb-1">
                    Positions Included
                  </label>
                  <select
                    value={emailScope}
                    onChange={(e) => setEmailScope(e.target.value as EmailScope)}
                    className="w-full px-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg"
                  >
                    <option value="filtered">Current Filtered View ({filtered.length})</option>
                    <option value="open">Open Positions Only ({openPositions.length})</option>
                    <option value="all">All Critical Positions ({criticalPositions.length})</option>
                  </select>
                </div>
              </div>

              {/* Safe React Preview of Exact VBA Email Body */}
              <div className="border border-[#E3E3E3] rounded-xl overflow-hidden bg-white">
                <div className="px-4 py-2.5 bg-[#F6F6F6] border-b border-[#E3E3E3] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#111111]">
                    Email Preview ({emailRows.length} positions)
                  </span>
                  <span className="font-mono text-[11px] text-[#646469]">
                    Attachment: {emailDraft.fileName} (auto-fitted columns)
                  </span>
                </div>
                <div className="p-4 space-y-3 text-xs text-[#111111]">
                  <p>Dear Team,</p>
                  <p>
                    The below positions are urgent; please prioritize sourcing for these positions
                    below.
                  </p>
                  <div className="border border-[#E3E3E3] rounded overflow-hidden">
                    <ScrollableTableWrapper
                      scrollClassName="overflow-auto max-h-[45vh]"
                      watchKey={emailRows.length}
                      ariaLabel="Email preview table horizontal scrollbar"
                    >
                    <table ref={emailTableRef} className="w-full text-[11px] border-collapse">
                      <thead>
                        <tr className="bg-[#1E1E22] text-white">
                          <th className="border border-[#323233] px-2 py-1.5 text-center whitespace-nowrap">Sr. No</th>
                          <th className="border border-[#323233] px-2 py-1.5 text-left whitespace-nowrap">Position</th>
                          <th className="border border-[#323233] px-2 py-1.5 text-left whitespace-nowrap">Department</th>
                          <th className="border border-[#323233] px-2 py-1.5 text-left whitespace-nowrap">Project</th>
                          <th className="border border-[#323233] px-2 py-1.5 text-left whitespace-nowrap">Required Process</th>
                          <th className="border border-[#323233] px-2 py-1.5 text-center whitespace-nowrap">Required</th>
                          <th className="border border-[#323233] px-2 py-1.5 text-center whitespace-nowrap">Balance</th>
                          <th className="border border-[#323233] px-2 py-1.5 text-center whitespace-nowrap">CV Develop</th>
                          <th className="border border-[#323233] px-2 py-1.5 text-center whitespace-nowrap">CV Suitable</th>
                          <th className="border border-[#323233] px-2 py-1.5 text-center whitespace-nowrap">CV Pending</th>
                          <th className="border border-[#323233] px-2 py-1.5 text-center whitespace-nowrap">CV Shortlisted</th>
                          <th className="border border-[#323233] px-2 py-1.5 text-center whitespace-nowrap">Pending for Interview</th>
                          <th className="border border-[#323233] px-2 py-1.5 text-center whitespace-nowrap">CV Rejected</th>
                          <th className="border border-[#323233] px-2 py-1.5 text-center whitespace-nowrap">Start Hiring</th>
                          <th className="border border-[#323233] px-2 py-1.5 text-center whitespace-nowrap">For Client Interview</th>
                          <th className="border border-[#323233] px-2 py-1.5 text-center whitespace-nowrap">Pending for Interview by Client</th>
                          <th className="border border-[#323233] px-2 py-1.5 text-center whitespace-nowrap">Rejected</th>
                          <th className="border border-[#323233] px-2 py-1.5 text-center whitespace-nowrap">Recommended to Hire</th>
                          <th className="border border-[#323233] px-2 py-1.5 text-center whitespace-nowrap">Under Hiring</th>
                          <th className="border border-[#323233] px-2 py-1.5 text-center whitespace-nowrap">Arrived/Joined</th>
                          <th className="border border-[#323233] px-2 py-1.5 text-center whitespace-nowrap">Dropped/Backout</th>
                          <th className="border border-[#323233] px-2 py-1.5 text-center whitespace-nowrap">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {emailRows.map((p, idx) => (
                          <tr key={p.id} className={idx % 2 === 1 ? 'bg-[#F6F6F6]' : 'bg-white'}>
                            <td className="border border-[#E3E3E3] px-2 py-1 text-center font-mono tabular-nums">{p.srNo || idx + 1}</td>
                            <td className="border border-[#E3E3E3] px-2 py-1 font-semibold whitespace-nowrap">{p.position}</td>
                            <td className="border border-[#E3E3E3] px-2 py-1 whitespace-nowrap">{p.department}</td>
                            <td className="border border-[#E3E3E3] px-2 py-1 whitespace-nowrap">{p.project}</td>
                            <td className="border border-[#E3E3E3] px-2 py-1 whitespace-nowrap">{p.requiredProcess}</td>
                            <td className="border border-[#E3E3E3] px-2 py-1 text-center font-mono font-bold tabular-nums">{p.required}</td>
                            <td className="border border-[#E3E3E3] px-2 py-1 text-center font-mono font-bold tabular-nums">{p.balance}</td>
                            <td className="border border-[#E3E3E3] px-2 py-1 text-center font-mono tabular-nums">{p.cvDevelop}</td>
                            <td className="border border-[#E3E3E3] px-2 py-1 text-center font-mono tabular-nums">{p.cvSuitable}</td>
                            <td className="border border-[#E3E3E3] px-2 py-1 text-center font-mono tabular-nums">{p.cvPending}</td>
                            <td className="border border-[#E3E3E3] px-2 py-1 text-center font-mono tabular-nums">{p.cvShortlisted}</td>
                            <td className="border border-[#E3E3E3] px-2 py-1 text-center font-mono tabular-nums">{p.pendingForInterview}</td>
                            <td className="border border-[#E3E3E3] px-2 py-1 text-center font-mono tabular-nums">{p.cvRejected}</td>
                            <td className="border border-[#E3E3E3] px-2 py-1 text-center font-mono tabular-nums">{p.startHiring}</td>
                            <td className="border border-[#E3E3E3] px-2 py-1 text-center font-mono tabular-nums">{p.forClientInterview}</td>
                            <td className="border border-[#E3E3E3] px-2 py-1 text-center font-mono tabular-nums">{p.pendingForInterviewByClient}</td>
                            <td className="border border-[#E3E3E3] px-2 py-1 text-center font-mono tabular-nums">{p.rejected}</td>
                            <td className="border border-[#E3E3E3] px-2 py-1 text-center font-mono tabular-nums">{p.recommendedToHire}</td>
                            <td className="border border-[#E3E3E3] px-2 py-1 text-center font-mono font-semibold text-[#C84D00] tabular-nums">{p.underHiring}</td>
                            <td className="border border-[#E3E3E3] px-2 py-1 text-center font-mono font-semibold text-[#15803D] tabular-nums">{p.arrivedJoined}</td>
                            <td className="border border-[#E3E3E3] px-2 py-1 text-center font-mono tabular-nums">{p.droppedBackout}</td>
                            <td className="border border-[#E3E3E3] px-2 py-1 text-center font-semibold whitespace-nowrap">{p.status}</td>
                          </tr>
                        ))}
                        <tr className="bg-[#EEEEEE] font-bold">
                          <td colSpan={5} className="border border-[#E3E3E3] px-2 py-1.5 text-right">
                            Total ({emailRows.length} Positions)
                          </td>
                          <td className="border border-[#E3E3E3] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.required}</td>
                          <td className="border border-[#E3E3E3] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.balance}</td>
                          <td className="border border-[#E3E3E3] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.cvDevelop}</td>
                          <td className="border border-[#E3E3E3] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.cvSuitable}</td>
                          <td className="border border-[#E3E3E3] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.cvPending}</td>
                          <td className="border border-[#E3E3E3] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.cvShortlisted}</td>
                          <td className="border border-[#E3E3E3] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.pendingForInterview}</td>
                          <td className="border border-[#E3E3E3] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.cvRejected}</td>
                          <td className="border border-[#E3E3E3] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.startHiring}</td>
                          <td className="border border-[#E3E3E3] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.forClientInterview}</td>
                          <td className="border border-[#E3E3E3] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.pendingForInterviewByClient}</td>
                          <td className="border border-[#E3E3E3] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.rejected}</td>
                          <td className="border border-[#E3E3E3] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.recommendedToHire}</td>
                          <td className="border border-[#E3E3E3] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.underHiring}</td>
                          <td className="border border-[#E3E3E3] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.arrivedJoined}</td>
                          <td className="border border-[#E3E3E3] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.droppedBackout}</td>
                          <td className="border border-[#E3E3E3] px-2 py-1.5" />
                        </tr>
                      </tbody>
                    </table>
                    </ScrollableTableWrapper>
                  </div>
                  <p className="font-bold pt-1">
                    This is an automatically generated email. If you have any urgent positions that
                    need support from the team, please feel free to share them so we can add them to
                    our priority list.
                  </p>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-[#E3E3E3] bg-[#F6F6F6] flex flex-wrap items-center justify-between gap-2.5">
              {/* Hidden mailto anchor for optional fallback */}
              <a
                ref={directMailtoRef}
                href={classicOutlookMailtoHref}
                className="hidden"
                aria-hidden="true"
                tabIndex={-1}
              >
                Open Classic Outlook
              </a>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleExport(emailRows)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#323233] bg-white hover:bg-[#EEEEEE] border border-[#E3E3E3] rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Excel
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyFormattedEmail()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#323233] bg-white hover:bg-[#EEEEEE] border border-[#E3E3E3] rounded-lg cursor-pointer"
                >
                  {copiedEmail ? <Check className="w-3.5 h-3.5 text-[#15803D]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedEmail ? 'Table Copied' : 'Copy HTML Table'}
                </button>
                {!msStatus?.connected && (
                  <button
                    type="button"
                    disabled={emailRows.length === 0}
                    onClick={() => void handleOpenDirectInClassicOutlook()}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#111111] bg-white hover:bg-[#EEEEEE] disabled:opacity-50 border border-[#E3E3E3] rounded-lg cursor-pointer"
                  >
                    <Mail className="w-3.5 h-3.5 text-[#C84D00]" />
                    Copy Table + Excel & Open New Email
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {msStatus?.connected ? (
                  <>
                    <button
                      type="button"
                      disabled={emailRows.length === 0 || msBusyMode !== null}
                      onClick={() => void handleMicrosoftOutlookDispatch(false)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] disabled:opacity-50 rounded-lg cursor-pointer"
                    >
                      {msBusyMode === 'draft' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Save className="w-3.5 h-3.5" />
                      )}
                      {msBusyMode === 'draft'
                        ? 'Saving to Outlook Drafts...'
                        : 'Save to Outlook Drafts (Zero Download)'}
                    </button>
                    <button
                      type="button"
                      disabled={emailRows.length === 0 || msBusyMode !== null}
                      onClick={() => void handleMicrosoftOutlookDispatch(true)}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#047857] hover:bg-[#065F46] disabled:opacity-50 rounded-lg cursor-pointer"
                    >
                      {msBusyMode === 'send' ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      {msBusyMode === 'send' ? 'Sending...' : 'Send Now via Outlook'}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    disabled={emailRows.length === 0}
                    onClick={() => void handleOpenFullClassicOutlookEmail()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] disabled:opacity-50 rounded-lg cursor-pointer"
                  >
                    <Send className="w-3.5 h-3.5" />
                    Open in Classic Outlook (Table + Excel Attached)
                  </button>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
