import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import {
  Calendar,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Download,
  Eye,
  Mail,
  Pencil,
  Plus,
  RefreshCw,
  RotateCcw,
  Save,
  Search,
  Send,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { formatFriendlyFirestoreError } from '../firebase';
import {
  buildUrgentPositionEmailDraft,
  computeCriticalPositionMetrics,
  DEFAULT_CRITICAL_START_DATE,
  formatDDMMMYYYY,
  getNextScheduledRunLabel,
  hasCounterDrift,
  URGENT_EMAIL_RECIPIENTS,
} from '../services/criticalPositionEngine';
import { exportCriticalPositionsToExcel } from '../services/excelService';
import {
  calculatePositionBalance,
  deleteCriticalPosition,
  recordActivityLog,
  saveCriticalPosition,
  syncCriticalPositionsMetricsToFirestore,
} from '../services/firestoreService';
import type { CriticalPositionRecord } from '../types/mobilization';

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
    profile,
    permissions,
    settings,
    getDropdownOptions,
    notify,
  } = useAppData();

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
  const directMailtoRef = useRef<HTMLAnchorElement | null>(null);
  const emailTableRef = useRef<HTMLTableElement | null>(null);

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
      // Only auto-adjust balance on brand new positions so manual balances on existing rows are preserved
      if (!editorTarget && (key === 'required' || key === 'arrivedJoined' || key === 'underHiring')) {
        next.balance = calculatePositionBalance(next, settings.balanceFormula);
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

    setSaving(true);
    try {
      await saveCriticalPosition(profile, form, editorTarget);
      notify(
        'success',
        editorTarget
          ? `Updated Critical Position: ${form.position}`
          : `Added Critical Position: ${form.position}`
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

  const departments = useMemo(
    () =>
      Array.from(
        new Set([...getDropdownOptions('departments'), ...criticalPositions.map((p) => p.department)])
      )
        .filter(Boolean)
        .sort(),
    [criticalPositions, getDropdownOptions]
  );

  const projects = useMemo(
    () =>
      Array.from(
        new Set([...getDropdownOptions('projects'), ...criticalPositions.map((p) => p.project)])
      )
        .filter(Boolean)
        .sort(),
    [criticalPositions, getDropdownOptions]
  );

  const statuses = useMemo(
    () =>
      Array.from(
        new Set([
          ...getDropdownOptions('critical_position_status'),
          ...criticalPositions.map((p) => p.status),
        ])
      )
        .filter(Boolean)
        .sort(),
    [criticalPositions, getDropdownOptions]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return criticalPositions.filter((p) => {
      if (deptFilter && p.department !== deptFilter) return false;
      if (projectFilter && p.project !== projectFilter) return false;
      if (statusFilter && p.status !== statusFilter) return false;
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
    const cleanTo = emailRecipients
      .split(/[;,]/)
      .map((s) => s.trim())
      .filter(Boolean)
      .join(';');
    const cleanCc = emailCc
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

    if (directMailtoRef.current) {
      directMailtoRef.current.href = classicOutlookMailtoHref;
      directMailtoRef.current.click();
    }

    setCopiedEmail(copied);
    if (copied) {
      setTimeout(() => setCopiedEmail(false), 3000);
    }

    const note = copied
      ? 'Classic Outlook opened directly with To, CC, Subject, greeting, and footer filled (no file downloaded). Press Ctrl + V in place of the marker line to drop the formatted 22-column table right in.'
      : 'Classic Outlook opened directly with To, CC, Subject, greeting, and footer filled. Click "Copy HTML Table" and press Ctrl + V inside Outlook.';
    setOutlookLaunchNote(note);
    notify(
      'success',
      copied
        ? 'Opened Classic Outlook & copied 22-column table (press Ctrl + V).'
        : 'Opened Classic Outlook compose window.'
    );

    if (profile) {
      void recordActivityLog(profile, {
        action: 'Classic Outlook Email Opened',
        module: 'Critical Position',
        recordRef: emailSubject,
        updatedValue: `Opened Classic Outlook new email directly (${emailRows.length} positions) for ${emailRecipients}`,
      }).catch(() => {});
    }
  }

  return (
    <div className="space-y-4">
      {/* Header & Summary Strip */}
      <div className="bg-white border border-[#DCE2EC] rounded-xl p-4 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-[#0F172A]">
              Critical Positions & Manpower Requirements
            </h2>
            <p className="text-xs text-[#64748B] tabular-nums">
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
                    ? 'bg-[#EFF6FF] text-[#1D4ED8] border-[#93C5FD] hover:bg-[#DBEAFE]'
                    : 'bg-[#F8FAFC] text-[#334155] border-[#CBD5E1] hover:bg-[#F1F5F9]'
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
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#0F172A] bg-[#F8FAFC] hover:bg-[#F1F5F9] disabled:opacity-50 border border-[#CBD5E1] rounded-lg cursor-pointer"
            >
              <Mail className="w-3.5 h-3.5 text-[#1D4ED8]" />
              Send via Classic Outlook
            </button>
            {permissions.canExportExcel && (
              <button
                type="button"
                disabled={filtered.length === 0}
                onClick={() => handleExport(filtered)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#334155] bg-[#F8FAFC] hover:bg-[#F1F5F9] disabled:opacity-50 border border-[#CBD5E1] rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export Excel
              </button>
            )}
            {permissions.canManageCriticalPositions && (
              <button
                type="button"
                onClick={() => openEditor(null)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add Critical Position
              </button>
            )}
          </div>
        </div>

        {/* Live VBA Formula Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-3.5 py-2.5 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold text-[#0F172A]">Live Calculation Rule:</span>
            <label className="inline-flex items-center gap-1.5 text-[#334155]">
              <Calendar className="w-3.5 h-3.5 text-[#1D4ED8]" />
              <span>CV Cutoff ≥</span>
              <input
                type="date"
                value={criticalStartDate}
                onChange={(e) => setCriticalStartDate(e.target.value || DEFAULT_CRITICAL_START_DATE)}
                className="px-2 py-1 text-xs font-mono bg-white border border-[#CBD5E1] rounded focus:outline-none focus:border-[#1D4ED8]"
              />
            </label>
            {criticalStartDate !== DEFAULT_CRITICAL_START_DATE && (
              <button
                type="button"
                onClick={() => setCriticalStartDate(DEFAULT_CRITICAL_START_DATE)}
                className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                Reset ({DEFAULT_CRITICAL_START_DATE})
              </button>
            )}
            <span className="text-[#475569]">
              Priority: <strong className="text-[#0F172A]">Top</strong> · Match:{' '}
              <strong className="text-[#0F172A]">Position Level + Department</strong>
            </span>
          </div>
          <div className="flex items-center gap-3 text-[11px] text-[#475569] tabular-nums">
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
              <span className="font-semibold text-[#B45309]">
                {driftedIds.size} updated live
              </span>
            )}
          </div>
        </div>

        {/* Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search position, department, project..."
              className="w-full pl-8 pr-3 py-2 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg focus:bg-white focus:outline-none focus:border-[#1D4ED8]"
            />
          </div>
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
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
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="px-2.5 py-2 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg"
          >
            <option value="">All Projects</option>
            {projects.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-2 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg"
          >
            <option value="">All Statuses</option>
            {statuses.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Full 22-Column Critical Position Table */}
      <div className="bg-white border border-[#DCE2EC] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse">
            <thead>
              <tr className="bg-[#0F172A] text-white border-b border-[#1E293B]">
                <th className="sticky left-0 z-20 bg-[#0F172A] text-left font-semibold px-3 py-2.5 whitespace-nowrap border-r border-[#1E293B]">
                  Sr. No
                </th>
                <th className="sticky left-[52px] z-20 bg-[#0F172A] text-left font-semibold px-3 py-2.5 whitespace-nowrap min-w-[210px] border-r border-[#334155]">
                  Position
                </th>
                <th className="text-left font-semibold px-2.5 py-2.5 whitespace-nowrap">Department</th>
                <th className="text-left font-semibold px-2.5 py-2.5 whitespace-nowrap">Project</th>
                <th className="text-left font-semibold px-2.5 py-2.5 whitespace-nowrap">
                  Required Process
                </th>
                <th className="text-right font-semibold px-2.5 py-2.5 whitespace-nowrap bg-[#1E293B]">
                  Required
                </th>
                <th className="text-right font-semibold px-2.5 py-2.5 whitespace-nowrap bg-[#1E293B]">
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
                <th className="text-right font-semibold px-2.5 py-2.5 whitespace-nowrap bg-[#1E3A8A]">
                  Under Hiring
                </th>
                <th className="text-right font-semibold px-2.5 py-2.5 whitespace-nowrap bg-[#14532D]">
                  Arrived/Joined
                </th>
                <th className="text-right font-semibold px-2.5 py-2.5 whitespace-nowrap bg-[#7F1D1D]">
                  Dropped/Backout
                </th>
                <th className="text-left font-semibold px-2.5 py-2.5 whitespace-nowrap">Status</th>
                <th className="text-right font-semibold px-3 py-2.5 whitespace-nowrap">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E2E8F0]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={23} className="px-6 py-12 text-center text-[#64748B]">
                    No critical positions match your filters. Click Add Critical Position or clear
                    active filters.
                  </td>
                </tr>
              ) : (
                filtered.map((pos, idx) => {
                  const isDrifted = driftedIds.has(pos.id);
                  return (
                    <tr key={pos.id} className="hover:bg-[#F8FAFC] group">
                      <td className="sticky left-0 z-10 bg-white group-hover:bg-[#F8FAFC] px-3 py-2.5 font-mono text-[#64748B] tabular-nums border-r border-[#E2E8F0]">
                        <div className="flex items-center gap-1.5">
                          <span>{pos.srNo || idx + 1}</span>
                          {isDrifted && (
                            <span
                              title="Live count differs from stored Firestore snapshot — click Sync Counts to DB"
                              className="w-1.5 h-1.5 rounded-full bg-[#2563EB] inline-block shrink-0"
                            />
                          )}
                        </div>
                      </td>
                      <td className="sticky left-[52px] z-10 bg-white group-hover:bg-[#F8FAFC] px-3 py-2.5 border-r border-[#CBD5E1] whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => {
                            setDetailTargetId(pos.id);
                            setDrilldownTab('cv_tracker');
                          }}
                          className="text-left font-semibold text-[#0F172A] hover:text-[#1D4ED8] cursor-pointer"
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
                      <td className="px-2.5 py-2.5 text-right font-mono font-semibold tabular-nums text-[#1D4ED8] bg-[#EFF6FF]/60">
                        {pos.underHiring}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono font-semibold tabular-nums text-[#15803D] bg-[#F0FDF4]/60">
                        {pos.arrivedJoined}
                      </td>
                      <td className="px-2.5 py-2.5 text-right font-mono font-semibold tabular-nums text-[#B91C1C] bg-[#FEF2F2]/60">
                        {pos.droppedBackout}
                      </td>
                      <td className="px-2.5 py-2.5 font-semibold text-[#0F172A] whitespace-nowrap">
                        {pos.status || '—'}
                      </td>
                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        {confirmDeleteId === pos.id ? (
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2 py-1 text-[11px] border border-[#CBD5E1] rounded cursor-pointer"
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
                              className="p-1.5 text-[#475569] hover:text-[#1D4ED8] hover:bg-[#EFF6FF] rounded cursor-pointer"
                            >
                              <Eye className="w-3.5 h-3.5" />
                            </button>
                            {permissions.canManageCriticalPositions && (
                              <button
                                type="button"
                                onClick={() => openEditor(pos)}
                                aria-label={`Edit ${pos.position}`}
                                className="p-1.5 text-[#475569] hover:text-[#0F172A] hover:bg-[#F1F5F9] rounded cursor-pointer"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {permissions.canDeleteRecords && (
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(pos.id)}
                                aria-label={`Delete ${pos.position}`}
                                className="p-1.5 text-[#64748B] hover:text-[#DC2626] hover:bg-[#FEF2F2] rounded cursor-pointer"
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
                <tr className="bg-[#F1F5F9] border-t-2 border-[#CBD5E1] font-mono font-bold text-[#0F172A] tabular-nums">
                  <td
                    colSpan={5}
                    className="sticky left-0 z-10 bg-[#F1F5F9] px-3 py-2.5 font-sans text-right text-xs border-r border-[#CBD5E1]"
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
                  <td className="px-2.5 py-2.5 text-right text-[#1D4ED8]">{totals.underHiring}</td>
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
        </div>
      </div>

      {/* Add / Edit Critical Position Modal */}
      {editorTarget !== undefined && (
        <div
          className="fixed inset-0 z-50 bg-[#0B1629]/60 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-4xl bg-white border border-[#DCE2EC] rounded-xl shadow-2xl my-auto flex flex-col max-h-[92vh] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#DCE2EC] flex items-center justify-between">
              <h3 className="font-display text-lg font-bold text-[#0F172A]">
                {editorTarget
                  ? `Edit Critical Position: ${editorTarget.position}`
                  : 'Add Critical Position'}
              </h3>
              <button
                type="button"
                onClick={() => setEditorTarget(undefined)}
                className="p-2 text-[#64748B] hover:text-[#0F172A] rounded-lg cursor-pointer"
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
                  <input
                    type="text"
                    required
                    value={form.position}
                    onChange={(e) => setForm((p) => ({ ...p, position: e.target.value }))}
                    placeholder="e.g. Welding/Piping - Onshore"
                    className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Department *
                  </label>
                  <input
                    type="text"
                    required
                    list="dept-options-list"
                    value={form.department}
                    onChange={(e) => setForm((p) => ({ ...p, department: e.target.value }))}
                    className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-lg"
                  />
                  <datalist id="dept-options-list">
                    {departments.map((d) => (
                      <option key={d} value={d} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Project
                  </label>
                  <input
                    type="text"
                    list="proj-options-list"
                    value={form.project}
                    onChange={(e) => setForm((p) => ({ ...p, project: e.target.value }))}
                    className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-lg"
                  />
                  <datalist id="proj-options-list">
                    {projects.map((p) => (
                      <option key={p} value={p} />
                    ))}
                  </datalist>
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Required Process
                  </label>
                  <input
                    type="text"
                    value={form.requiredProcess}
                    onChange={(e) => setForm((p) => ({ ...p, requiredProcess: e.target.value }))}
                    placeholder="e.g. Local Transfer / Any"
                    className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-lg"
                  />
                </div>
              </div>

              {/* Manual Targets */}
              <div className="p-4 bg-[#F8FAFC] border border-[#DCE2EC] rounded-lg space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-xs font-bold text-[#0F172A]">
                    Manpower Targets (Manual)
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        balance: calculatePositionBalance(prev, settings.balanceFormula),
                      }))
                    }
                    className="text-[11px] font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
                  >
                    Recalculate Balance ({settings.balanceFormula === 'required_minus_joined_and_under_hiring' ? 'Required - Joined - Under Hiring' : 'Required - Joined'})
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                      Required
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={form.required}
                      onChange={(e) => updateNumField('required', Number(e.target.value))}
                      className="w-full px-2.5 py-1.5 text-xs font-mono font-bold bg-white border border-[#CBD5E1] rounded-lg tabular-nums"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                      Balance
                    </label>
                    <input
                      type="number"
                      value={form.balance}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, balance: Math.round(Number(e.target.value) || 0) }))
                      }
                      className={`w-full px-2.5 py-1.5 text-xs font-mono font-bold border rounded-lg tabular-nums ${
                        form.balance < 0
                          ? 'border-[#FCA5A5] bg-[#FEF2F2] text-[#DC2626]'
                          : 'border-[#CBD5E1] bg-white text-[#0F172A]'
                      }`}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                      Position Status
                    </label>
                    <select
                      value={form.status}
                      onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))}
                      className="w-full px-3 py-1.5 text-xs bg-white border border-[#CBD5E1] rounded-lg"
                    >
                      {(statuses.length > 0
                        ? statuses
                        : ['Open', 'In Progress', 'On Hold', 'Filled', 'Closed']
                      ).map((s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      ))}
                    </select>
                  </div>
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
                <div className="pt-2 border-t border-[#E2E8F0]">
                  <label className="flex items-center gap-2 text-xs text-[#334155] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={form.allowNegativeBalance}
                      onChange={(e) =>
                        setForm((p) => ({ ...p, allowNegativeBalance: e.target.checked }))
                      }
                      className="accent-[#1D4ED8]"
                    />
                    Authorize negative balance override (over-hire approval)
                  </label>
                </div>
              )}
            </form>

            <div className="px-6 py-4 border-t border-[#DCE2EC] bg-[#F8FAFC] flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setEditorTarget(undefined)}
                className="px-4 py-2 text-xs font-semibold text-[#475569] cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="critical-pos-form"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg cursor-pointer"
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
          className="fixed inset-0 z-50 bg-[#0B1629]/55 backdrop-blur-[2px] flex justify-end"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl bg-white h-full border-l border-[#DCE2EC] shadow-2xl flex flex-col">
            <div className="px-6 py-4 border-b border-[#DCE2EC] flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-mono text-[#1D4ED8]">
                  Sr. #{detailTarget.srNo} · {detailTarget.department} ·{' '}
                  {detailTarget.project || 'No Project'} · {detailTarget.requiredProcess || 'Any'}
                </p>
                <h3 className="font-display text-lg font-bold text-[#0F172A] mt-0.5">
                  {detailTarget.position}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailTargetId(null)}
                className="p-2 text-[#64748B] hover:text-[#0F172A] rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1 space-y-5">
              {/* Top 4 KPIs */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-[#F8FAFC] border border-[#DCE2EC] rounded-lg text-xs">
                <div>
                  <p className="text-[#64748B]">Required</p>
                  <p className="font-mono text-lg font-bold text-[#0F172A] tabular-nums">
                    {detailTarget.required}
                  </p>
                </div>
                <div>
                  <p className="text-[#64748B]">Balance</p>
                  <p className="font-mono text-lg font-bold text-[#B45309] tabular-nums">
                    {detailTarget.balance}
                  </p>
                </div>
                <div>
                  <p className="text-[#64748B]">Under Hiring</p>
                  <p className="font-mono text-lg font-bold text-[#1D4ED8] tabular-nums">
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
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A]">
                  <Users className="w-4 h-4 text-[#1D4ED8]" />
                  Exact Matched Source Records
                </div>
                <div className="flex flex-wrap gap-1.5 border-b border-[#DCE2EC] pb-2">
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
                          ? 'bg-[#0F172A] text-white'
                          : 'bg-[#F1F5F9] text-[#475569] hover:text-[#0F172A]'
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
                          <span className="font-mono text-[11px] font-semibold text-[#1D4ED8] whitespace-nowrap">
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
          className="fixed inset-0 z-50 bg-[#0B1629]/60 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-6xl bg-white border border-[#DCE2EC] rounded-xl shadow-2xl my-auto flex flex-col max-h-[92vh] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#DCE2EC] flex items-center justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-bold text-[#0F172A]">
                  Top Urgent Position Email & Excel Dispatch
                </h3>
                <p className="text-xs text-[#64748B] inline-flex items-center gap-1.5 mt-0.5">
                  <Clock className="w-3.5 h-3.5 text-[#1D4ED8]" />
                  Next VBA Schedule Slot (Sun / Tue / Thu 09:30 AM):{' '}
                  <strong className="text-[#0F172A]">{nextScheduledRun}</strong>
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEmailModalOpen(false)}
                className="p-2 text-[#64748B] hover:text-[#0F172A] rounded-lg cursor-pointer"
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

              <details className="bg-[#FFFBEB] border border-[#FDE68A] rounded-lg text-xs text-[#78350F]">
                <summary className="px-3.5 py-2.5 font-semibold cursor-pointer flex items-center justify-between gap-2">
                  <span>Opening New Outlook instead of Classic Outlook? (One-time Windows fix)</span>
                  <span className="text-[11px] font-medium text-[#B45309]">Click for steps</span>
                </summary>
                <div className="px-3.5 pb-3 pt-1 border-t border-[#FDE68A] space-y-2 text-[11px] leading-relaxed">
                  <p>
                    Windows decides whether <code className="font-mono font-semibold">mailto:</code>{' '}
                    opens <strong>Outlook (new)</strong> or <strong>Outlook (classic)</strong>. Set
                    Classic Outlook as default once:
                  </p>
                  <ol className="list-decimal pl-4 space-y-1">
                    <li>
                      Click{' '}
                      <a
                        href="ms-settings:defaultapps"
                        className="font-semibold text-[#1D4ED8] underline"
                      >
                        Open Windows Default Apps
                      </a>{' '}
                      (or press <strong>Win + I → Apps → Default apps</strong>).
                    </li>
                    <li>
                      Search <strong>Outlook</strong> and click <strong>Outlook (classic)</strong>.
                    </li>
                    <li>
                      Click <strong>MAILTO</strong> (and <strong>.eml</strong>), select{' '}
                      <strong>Outlook (classic)</strong>, and click <strong>Set default</strong>.
                    </li>
                  </ol>
                </div>
              </details>

              {/* Recipients, CC, Subject & Scope */}
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    To (Classic Outlook Recipients)
                  </label>
                  <input
                    type="text"
                    value={emailRecipients}
                    onChange={(e) => setEmailRecipients(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg focus:bg-white focus:outline-none focus:border-[#1D4ED8]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    CC (Optional, semicolon or comma separated)
                  </label>
                  <input
                    type="text"
                    value={emailCc}
                    onChange={(e) => setEmailCc(e.target.value)}
                    placeholder="manager@applus.com; hr@applus.com"
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg focus:bg-white focus:outline-none focus:border-[#1D4ED8]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Subject
                  </label>
                  <input
                    type="text"
                    value={emailSubject}
                    onChange={(e) => setEmailSubject(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg focus:bg-white focus:outline-none focus:border-[#1D4ED8]"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Positions Included
                  </label>
                  <select
                    value={emailScope}
                    onChange={(e) => setEmailScope(e.target.value as EmailScope)}
                    className="w-full px-3 py-2 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg"
                  >
                    <option value="filtered">Current Filtered View ({filtered.length})</option>
                    <option value="open">Open Positions Only ({openPositions.length})</option>
                    <option value="all">All Critical Positions ({criticalPositions.length})</option>
                  </select>
                </div>
              </div>

              {/* Safe React Preview of Exact VBA Email Body */}
              <div className="border border-[#CBD5E1] rounded-xl overflow-hidden bg-white">
                <div className="px-4 py-2.5 bg-[#F8FAFC] border-b border-[#E2E8F0] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="font-semibold text-[#0F172A]">
                    Email Preview ({emailRows.length} positions)
                  </span>
                  <span className="text-[11px] text-[#475569]">
                    Table auto-copied on click — paste with Ctrl + V in Classic Outlook
                  </span>
                </div>
                <div className="p-4 space-y-3 text-xs text-[#0F172A]">
                  <p>Dear Team,</p>
                  <p>
                    The below positions are urgent; please prioritize sourcing for these positions
                    below.
                  </p>
                  <div className="overflow-x-auto border border-[#CBD5E1] rounded">
                    <table ref={emailTableRef} className="w-full text-[11px] border-collapse">
                      <thead>
                        <tr className="bg-[#0F172A] text-white">
                          <th className="border border-[#334155] px-2 py-1.5 text-center whitespace-nowrap">Sr. No</th>
                          <th className="border border-[#334155] px-2 py-1.5 text-left whitespace-nowrap">Position</th>
                          <th className="border border-[#334155] px-2 py-1.5 text-left whitespace-nowrap">Department</th>
                          <th className="border border-[#334155] px-2 py-1.5 text-left whitespace-nowrap">Project</th>
                          <th className="border border-[#334155] px-2 py-1.5 text-left whitespace-nowrap">Required Process</th>
                          <th className="border border-[#334155] px-2 py-1.5 text-center whitespace-nowrap">Required</th>
                          <th className="border border-[#334155] px-2 py-1.5 text-center whitespace-nowrap">Balance</th>
                          <th className="border border-[#334155] px-2 py-1.5 text-center whitespace-nowrap">CV Develop</th>
                          <th className="border border-[#334155] px-2 py-1.5 text-center whitespace-nowrap">CV Suitable</th>
                          <th className="border border-[#334155] px-2 py-1.5 text-center whitespace-nowrap">CV Pending</th>
                          <th className="border border-[#334155] px-2 py-1.5 text-center whitespace-nowrap">CV Shortlisted</th>
                          <th className="border border-[#334155] px-2 py-1.5 text-center whitespace-nowrap">Pending for Interview</th>
                          <th className="border border-[#334155] px-2 py-1.5 text-center whitespace-nowrap">CV Rejected</th>
                          <th className="border border-[#334155] px-2 py-1.5 text-center whitespace-nowrap">Start Hiring</th>
                          <th className="border border-[#334155] px-2 py-1.5 text-center whitespace-nowrap">For Client Interview</th>
                          <th className="border border-[#334155] px-2 py-1.5 text-center whitespace-nowrap">Pending for Interview by Client</th>
                          <th className="border border-[#334155] px-2 py-1.5 text-center whitespace-nowrap">Rejected</th>
                          <th className="border border-[#334155] px-2 py-1.5 text-center whitespace-nowrap">Recommended to Hire</th>
                          <th className="border border-[#334155] px-2 py-1.5 text-center whitespace-nowrap">Under Hiring</th>
                          <th className="border border-[#334155] px-2 py-1.5 text-center whitespace-nowrap">Arrived/Joined</th>
                          <th className="border border-[#334155] px-2 py-1.5 text-center whitespace-nowrap">Dropped/Backout</th>
                          <th className="border border-[#334155] px-2 py-1.5 text-center whitespace-nowrap">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {emailRows.map((p, idx) => (
                          <tr key={p.id} className={idx % 2 === 1 ? 'bg-[#F8FAFC]' : 'bg-white'}>
                            <td className="border border-[#CBD5E1] px-2 py-1 text-center font-mono tabular-nums">{p.srNo || idx + 1}</td>
                            <td className="border border-[#CBD5E1] px-2 py-1 font-semibold whitespace-nowrap">{p.position}</td>
                            <td className="border border-[#CBD5E1] px-2 py-1 whitespace-nowrap">{p.department}</td>
                            <td className="border border-[#CBD5E1] px-2 py-1 whitespace-nowrap">{p.project}</td>
                            <td className="border border-[#CBD5E1] px-2 py-1 whitespace-nowrap">{p.requiredProcess}</td>
                            <td className="border border-[#CBD5E1] px-2 py-1 text-center font-mono font-bold tabular-nums">{p.required}</td>
                            <td className="border border-[#CBD5E1] px-2 py-1 text-center font-mono font-bold tabular-nums">{p.balance}</td>
                            <td className="border border-[#CBD5E1] px-2 py-1 text-center font-mono tabular-nums">{p.cvDevelop}</td>
                            <td className="border border-[#CBD5E1] px-2 py-1 text-center font-mono tabular-nums">{p.cvSuitable}</td>
                            <td className="border border-[#CBD5E1] px-2 py-1 text-center font-mono tabular-nums">{p.cvPending}</td>
                            <td className="border border-[#CBD5E1] px-2 py-1 text-center font-mono tabular-nums">{p.cvShortlisted}</td>
                            <td className="border border-[#CBD5E1] px-2 py-1 text-center font-mono tabular-nums">{p.pendingForInterview}</td>
                            <td className="border border-[#CBD5E1] px-2 py-1 text-center font-mono tabular-nums">{p.cvRejected}</td>
                            <td className="border border-[#CBD5E1] px-2 py-1 text-center font-mono tabular-nums">{p.startHiring}</td>
                            <td className="border border-[#CBD5E1] px-2 py-1 text-center font-mono tabular-nums">{p.forClientInterview}</td>
                            <td className="border border-[#CBD5E1] px-2 py-1 text-center font-mono tabular-nums">{p.pendingForInterviewByClient}</td>
                            <td className="border border-[#CBD5E1] px-2 py-1 text-center font-mono tabular-nums">{p.rejected}</td>
                            <td className="border border-[#CBD5E1] px-2 py-1 text-center font-mono tabular-nums">{p.recommendedToHire}</td>
                            <td className="border border-[#CBD5E1] px-2 py-1 text-center font-mono font-semibold text-[#1D4ED8] tabular-nums">{p.underHiring}</td>
                            <td className="border border-[#CBD5E1] px-2 py-1 text-center font-mono font-semibold text-[#15803D] tabular-nums">{p.arrivedJoined}</td>
                            <td className="border border-[#CBD5E1] px-2 py-1 text-center font-mono tabular-nums">{p.droppedBackout}</td>
                            <td className="border border-[#CBD5E1] px-2 py-1 text-center font-semibold whitespace-nowrap">{p.status}</td>
                          </tr>
                        ))}
                        <tr className="bg-[#E2E8F0] font-bold">
                          <td colSpan={5} className="border border-[#CBD5E1] px-2 py-1.5 text-right">
                            Total ({emailRows.length} Positions)
                          </td>
                          <td className="border border-[#CBD5E1] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.required}</td>
                          <td className="border border-[#CBD5E1] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.balance}</td>
                          <td className="border border-[#CBD5E1] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.cvDevelop}</td>
                          <td className="border border-[#CBD5E1] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.cvSuitable}</td>
                          <td className="border border-[#CBD5E1] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.cvPending}</td>
                          <td className="border border-[#CBD5E1] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.cvShortlisted}</td>
                          <td className="border border-[#CBD5E1] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.pendingForInterview}</td>
                          <td className="border border-[#CBD5E1] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.cvRejected}</td>
                          <td className="border border-[#CBD5E1] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.startHiring}</td>
                          <td className="border border-[#CBD5E1] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.forClientInterview}</td>
                          <td className="border border-[#CBD5E1] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.pendingForInterviewByClient}</td>
                          <td className="border border-[#CBD5E1] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.rejected}</td>
                          <td className="border border-[#CBD5E1] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.recommendedToHire}</td>
                          <td className="border border-[#CBD5E1] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.underHiring}</td>
                          <td className="border border-[#CBD5E1] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.arrivedJoined}</td>
                          <td className="border border-[#CBD5E1] px-2 py-1.5 text-center font-mono tabular-nums">{emailTotals.droppedBackout}</td>
                          <td className="border border-[#CBD5E1] px-2 py-1.5" />
                        </tr>
                      </tbody>
                    </table>
                  </div>
                  <p className="font-bold pt-1">
                    This is an automatically generated email. If you have any urgent positions that
                    need support from the team, please feel free to share them so we can add them to
                    our priority list.
                  </p>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-[#DCE2EC] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-2.5">
              {/* Hidden mailto anchor used to launch Classic Outlook directly with zero file download */}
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
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#334155] bg-white hover:bg-[#F1F5F9] border border-[#CBD5E1] rounded-lg cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download Excel
                </button>
                <button
                  type="button"
                  onClick={() => void handleCopyFormattedEmail()}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#334155] bg-white hover:bg-[#F1F5F9] border border-[#CBD5E1] rounded-lg cursor-pointer"
                >
                  {copiedEmail ? <Check className="w-3.5 h-3.5 text-[#15803D]" /> : <Copy className="w-3.5 h-3.5" />}
                  {copiedEmail ? 'Table Copied' : 'Copy HTML Table'}
                </button>
              </div>
              <button
                type="button"
                disabled={emailRows.length === 0}
                onClick={() => void handleOpenDirectInClassicOutlook()}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg cursor-pointer"
              >
                <Send className="w-3.5 h-3.5" />
                Open New Email in Classic Outlook
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
