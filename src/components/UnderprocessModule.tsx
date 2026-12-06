import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowUpDown,
  Check,
  Columns,
  Copy,
  Download,
  FolderOpen,
  Plus,
  Search,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { exportCandidatesToExcel } from '../services/excelService';
import { recordActivityLog } from '../services/firestoreService';
import {
  computeDaysPassed,
  getCandidateOverdueAlerts,
  type CandidateRecord,
} from '../types/mobilization';
import {
  buildCandidateFolderPath,
  buildCandidateFolderProtocolUrl,
  WINDOWS_FOLDER_OPENER_SETUP_COMMAND,
} from '../utils/candidateFolder';
import { CandidateProfileModal } from './CandidateProfileModal';

interface UnderprocessModuleProps {
  initialSelectedId?: string | null;
  onClearInitialSelection?: () => void;
}

type ColumnKey =
  | 'srNo'
  | 'name'
  | 'nationality'
  | 'department'
  | 'positionDisc'
  | 'salt'
  | 'processingAgent'
  | 'processMethod'
  | 'daysPassed'
  | 'biStatus'
  | 'medicalStatus'
  | 'biometricDone'
  | 'visaStatus'
  | 'oecClearance'
  | 'tentativeTravelDate'
  | 'currentStage'
  | 'finalStatus'
  | 'candidateFolder'
  | 'alerts';

const ALL_COLUMNS: Array<{ key: ColumnKey; label: string; defaultVisible: boolean }> = [
  { key: 'srNo', label: 'Sr. No', defaultVisible: true },
  { key: 'name', label: 'Name', defaultVisible: true },
  { key: 'nationality', label: 'Nationality', defaultVisible: true },
  { key: 'department', label: 'Department', defaultVisible: true },
  { key: 'positionDisc', label: 'Position Disc', defaultVisible: true },
  { key: 'salt', label: 'SALT', defaultVisible: true },
  { key: 'processingAgent', label: 'Processing Agent', defaultVisible: true },
  { key: 'processMethod', label: 'Process Method', defaultVisible: false },
  { key: 'daysPassed', label: 'Days Passed', defaultVisible: true },
  { key: 'biStatus', label: 'BI Status', defaultVisible: false },
  { key: 'medicalStatus', label: 'Medical Status', defaultVisible: true },
  { key: 'biometricDone', label: 'Biometric Done', defaultVisible: false },
  { key: 'visaStatus', label: 'Visa Status', defaultVisible: true },
  { key: 'oecClearance', label: 'OEC Clearance', defaultVisible: false },
  { key: 'tentativeTravelDate', label: 'Tentative Travel', defaultVisible: true },
  { key: 'currentStage', label: 'Stage', defaultVisible: true },
  { key: 'finalStatus', label: 'Final Status', defaultVisible: true },
  { key: 'candidateFolder', label: 'Candidate Folder', defaultVisible: true },
  { key: 'alerts', label: 'Alerts', defaultVisible: true },
];

export function UnderprocessModule({
  initialSelectedId,
  onClearInitialSelection,
}: UnderprocessModuleProps) {
  const { activeUnderprocess, profile, permissions, settings, getDropdownOptions, notify } =
    useAppData();

  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [agentFilter, setAgentFilter] = useState('');
  const [methodFilter, setMethodFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);

  const [sortField, setSortField] = useState<'name' | 'department' | 'daysPassed' | 'tentativeTravelDate'>('daysPassed');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const [visibleCols, setVisibleCols] = useState<Set<ColumnKey>>(
    () => new Set(ALL_COLUMNS.filter((c) => c.defaultVisible).map((c) => c.key))
  );
  const [colMenuOpen, setColMenuOpen] = useState(false);

  const [modalCandidate, setModalCandidate] = useState<CandidateRecord | null | undefined>(
    undefined
  );
  const [showFolderSetup, setShowFolderSetup] = useState(false);
  const [copiedFolderSetup, setCopiedFolderSetup] = useState(false);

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
        setModalCandidate(found);
      }
      onClearInitialSelection?.();
    }
  }, [initialSelectedId, activeUnderprocess, onClearInitialSelection]);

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
        if (deptFilter && c.department !== deptFilter) return false;
        if (agentFilter && c.processingAgent !== agentFilter) return false;
        if (methodFilter && c.processMethod !== methodFilter) return false;
        if (statusFilter && c.finalStatus !== statusFilter) return false;
        if (dateFrom && c.interviewResultSentDate && c.interviewResultSentDate < dateFrom) return false;
        if (dateTo && c.interviewResultSentDate && c.interviewResultSentDate > dateTo) return false;
        if (overdueOnly && getCandidateOverdueAlerts(c, settings.overdueDaysThreshold).length === 0) {
          return false;
        }
        if (q) {
          const hay = [
            c.name,
            c.nationality,
            c.discipline,
            c.department,
            c.positionDisc,
            c.salt,
            c.processingAgent,
            c.processMethod,
            c.finalStatus,
            c.projectProposed,
          ]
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
    statusFilter,
    dateFrom,
    dateTo,
    overdueOnly,
    settings.overdueDaysThreshold,
    sortField,
    sortDir,
  ]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const safePage = Math.min(page, totalPages);
  const pageRows = filtered.slice((safePage - 1) * pageSize, safePage * pageSize);

  function toggleSort(field: typeof sortField) {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  }

  function toggleCol(key: ColumnKey) {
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
        updatedValue: onlyFiltered ? 'Exported filtered Underprocess records' : 'Exported complete Underprocess records',
      }).catch(() => {});
    }
    notify('success', `Exported ${rows.length} Underprocess record(s) to Excel.`);
  }

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="bg-white border border-[#DCE2EC] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-[#0F172A]">
              Underprocess Candidates
            </h2>
            <p className="text-xs text-[#64748B] tabular-nums">
              {filtered.length} matching of {activeUnderprocess.length} active candidate(s)
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowFolderSetup((s) => !s)}
              className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#BFDBFE] rounded-lg cursor-pointer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
              1-Click Folder Setup
            </button>
            <div className="relative">
              <button
                type="button"
                onClick={() => setColMenuOpen((o) => !o)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#334155] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#CBD5E1] rounded-lg cursor-pointer"
              >
                <Columns className="w-3.5 h-3.5" />
                Columns
              </button>
              {colMenuOpen && (
                <div className="absolute right-0 mt-1.5 w-56 bg-white border border-[#DCE2EC] rounded-xl shadow-lg p-3 z-40 max-h-72 overflow-y-auto space-y-1.5">
                  <p className="text-[11px] font-bold text-[#0F172A] mb-1">Visible Columns</p>
                  {ALL_COLUMNS.map((col) => (
                    <label
                      key={col.key}
                      className="flex items-center gap-2 text-xs text-[#334155] cursor-pointer py-0.5"
                    >
                      <input
                        type="checkbox"
                        checked={visibleCols.has(col.key)}
                        onChange={() => toggleCol(col.key)}
                        className="accent-[#1D4ED8]"
                      />
                      <span>{col.label}</span>
                    </label>
                  ))}
                </div>
              )}
            </div>

            {permissions.canExportExcel && (
              <button
                type="button"
                disabled={filtered.length === 0}
                onClick={() => handleExport(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#334155] bg-[#F8FAFC] hover:bg-[#F1F5F9] disabled:opacity-50 border border-[#CBD5E1] rounded-lg cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Export Excel
              </button>
            )}

            {permissions.canCreateCandidate && (
              <button
                type="button"
                onClick={() => setModalCandidate(null)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Add Candidate
              </button>
            )}
          </div>
        </div>

        {showFolderSetup && (
          <div className="p-3.5 bg-[#EFF6FF]/70 border border-[#BFDBFE] rounded-lg text-xs text-[#1E3A8A] space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold">
                Enable 1-Click Windows File Explorer Folder Open (One-Time Setup, No Admin Needed)
              </p>
              <button
                type="button"
                onClick={() => void handleCopyFolderOpenerSetup()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg cursor-pointer"
              >
                {copiedFolderSetup ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedFolderSetup ? 'Copied! Paste in PowerShell' : 'Copy 1-Time Setup Command'}
              </button>
            </div>
            <p className="text-[11px] text-[#334155] leading-relaxed">
              Chrome and Edge block direct <code className="font-mono font-semibold">file://</code>{' '}
              links from web apps. Paste this command once into <strong>Windows PowerShell</strong>{' '}
              (<strong>Win + X</strong> → <strong>Terminal / PowerShell</strong> → right-click →{' '}
              <strong>Enter</strong>). After that, clicking <strong>Open</strong> on any candidate
              opens{' '}
              <code className="font-mono font-semibold">
                \\KSA-VFS-01\Recruitment OOK\16. HR File - New hire\4. Mobilization\&lt;Department&gt;\&lt;Candidate&gt;
              </code>{' '}
              straight in Windows File Explorer (tick <strong>Always allow</strong> when Chrome/Edge
              prompts once).
            </p>
          </div>
        )}

        {/* Search & Multi-Filters */}
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-2.5">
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
              className="w-full pl-8 pr-3 py-2 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg focus:bg-white focus:outline-none focus:border-[#1D4ED8]"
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
            aria-label="Filter by process method"
            value={methodFilter}
            onChange={(e) => {
              setMethodFilter(e.target.value);
              setPage(1);
            }}
            className="px-2.5 py-2 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg"
          >
            <option value="">All Process Methods</option>
            {methods.map((m) => (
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
        </div>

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
          {(search || deptFilter || agentFilter || methodFilter || statusFilter || dateFrom || dateTo || overdueOnly) && (
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setDeptFilter('');
                setAgentFilter('');
                setMethodFilter('');
                setStatusFilter('');
                setDateFrom('');
                setDateTo('');
                setOverdueOnly(false);
                setPage(1);
              }}
              className="text-xs font-semibold text-[#1D4ED8] hover:underline cursor-pointer"
            >
              Reset Filters
            </button>
          )}
        </div>
      </div>

      {/* Data Table */}
      <div className="bg-white border border-[#DCE2EC] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#DCE2EC] text-[#64748B]">
                {visibleCols.has('srNo') && (
                  <th className="text-left font-semibold px-3 py-3 whitespace-nowrap">Sr.</th>
                )}
                {visibleCols.has('name') && (
                  <th className="text-left font-semibold px-3 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('name')}
                      className="inline-flex items-center gap-1 hover:text-[#0F172A] cursor-pointer"
                    >
                      Name <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                )}
                {visibleCols.has('nationality') && (
                  <th className="text-left font-semibold px-3 py-3 whitespace-nowrap">Nationality</th>
                )}
                {visibleCols.has('department') && (
                  <th className="text-left font-semibold px-3 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('department')}
                      className="inline-flex items-center gap-1 hover:text-[#0F172A] cursor-pointer"
                    >
                      Department <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                )}
                {visibleCols.has('positionDisc') && (
                  <th className="text-left font-semibold px-3 py-3 whitespace-nowrap">Position Disc</th>
                )}
                {visibleCols.has('salt') && (
                  <th className="text-left font-semibold px-3 py-3 whitespace-nowrap">SALT</th>
                )}
                {visibleCols.has('processingAgent') && (
                  <th className="text-left font-semibold px-3 py-3 whitespace-nowrap">Agent</th>
                )}
                {visibleCols.has('processMethod') && (
                  <th className="text-left font-semibold px-3 py-3 whitespace-nowrap">Method</th>
                )}
                {visibleCols.has('daysPassed') && (
                  <th className="text-right font-semibold px-3 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('daysPassed')}
                      className="inline-flex items-center gap-1 hover:text-[#0F172A] cursor-pointer"
                    >
                      Days <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                )}
                {visibleCols.has('biStatus') && (
                  <th className="text-left font-semibold px-3 py-3 whitespace-nowrap">BI Status</th>
                )}
                {visibleCols.has('medicalStatus') && (
                  <th className="text-left font-semibold px-3 py-3 whitespace-nowrap">Medical</th>
                )}
                {visibleCols.has('biometricDone') && (
                  <th className="text-left font-semibold px-3 py-3 whitespace-nowrap">Biometric</th>
                )}
                {visibleCols.has('visaStatus') && (
                  <th className="text-left font-semibold px-3 py-3 whitespace-nowrap">Visa Status</th>
                )}
                {visibleCols.has('oecClearance') && (
                  <th className="text-left font-semibold px-3 py-3 whitespace-nowrap">OEC</th>
                )}
                {visibleCols.has('tentativeTravelDate') && (
                  <th className="text-left font-semibold px-3 py-3 whitespace-nowrap">
                    <button
                      type="button"
                      onClick={() => toggleSort('tentativeTravelDate')}
                      className="inline-flex items-center gap-1 hover:text-[#0F172A] cursor-pointer"
                    >
                      Travel Date <ArrowUpDown className="w-3 h-3" />
                    </button>
                  </th>
                )}
                {visibleCols.has('currentStage') && (
                  <th className="text-left font-semibold px-3 py-3 whitespace-nowrap">Stage</th>
                )}
                {visibleCols.has('finalStatus') && (
                  <th className="text-left font-semibold px-3 py-3 whitespace-nowrap">Final Status</th>
                )}
                {visibleCols.has('candidateFolder') && (
                  <th className="text-left font-semibold px-3 py-3 whitespace-nowrap">Folder</th>
                )}
                {visibleCols.has('alerts') && (
                  <th className="text-left font-semibold px-3 py-3 whitespace-nowrap">Alerts</th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE2EC]">
              {pageRows.length === 0 ? (
                <tr>
                  <td colSpan={visibleCols.size} className="px-6 py-12 text-center text-[#64748B]">
                    {activeUnderprocess.length === 0
                      ? 'No candidates in Underprocess yet. Click Add Candidate or Import Excel to get started.'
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
                      onClick={() => setModalCandidate(c)}
                      className="hover:bg-[#F8FAFC] cursor-pointer transition-colors"
                    >
                      {visibleCols.has('srNo') && (
                        <td className="px-3 py-3 font-mono text-[#64748B] tabular-nums">
                          {c.srNo || (safePage - 1) * pageSize + idx + 1}
                        </td>
                      )}
                      {visibleCols.has('name') && (
                        <td className="px-3 py-3 font-semibold text-[#0F172A] whitespace-nowrap">
                          {c.name}
                        </td>
                      )}
                      {visibleCols.has('nationality') && (
                        <td className="px-3 py-3 text-[#334155] whitespace-nowrap">
                          {c.nationality || '—'}
                        </td>
                      )}
                      {visibleCols.has('department') && (
                        <td className="px-3 py-3 text-[#334155] whitespace-nowrap">
                          {c.department}
                        </td>
                      )}
                      {visibleCols.has('positionDisc') && (
                        <td className="px-3 py-3 text-[#334155] max-w-[200px] truncate">
                          {c.positionDisc || '—'}
                        </td>
                      )}
                      {visibleCols.has('salt') && (
                        <td className="px-3 py-3 font-mono text-[#475569] whitespace-nowrap">
                          {c.salt || '—'}
                        </td>
                      )}
                      {visibleCols.has('processingAgent') && (
                        <td className="px-3 py-3 text-[#334155] whitespace-nowrap">
                          {c.processingAgent || '—'}
                        </td>
                      )}
                      {visibleCols.has('processMethod') && (
                        <td className="px-3 py-3 text-[#334155] whitespace-nowrap">
                          {c.processMethod || '—'}
                        </td>
                      )}
                      {visibleCols.has('daysPassed') && (
                        <td
                          className={`px-3 py-3 text-right font-mono tabular-nums font-semibold ${
                            days >= settings.overdueDaysThreshold
                              ? 'text-[#DC2626]'
                              : 'text-[#334155]'
                          }`}
                        >
                          {days}d
                        </td>
                      )}
                      {visibleCols.has('biStatus') && (
                        <td className="px-3 py-3 text-[#334155] whitespace-nowrap">
                          {c.biStatus || '—'}
                        </td>
                      )}
                      {visibleCols.has('medicalStatus') && (
                        <td className="px-3 py-3 text-[#334155] whitespace-nowrap">
                          {c.medicalResult || c.medicalStatus || 'Pending'}
                        </td>
                      )}
                      {visibleCols.has('biometricDone') && (
                        <td className="px-3 py-3 text-[#334155] whitespace-nowrap">
                          {c.biometricDone || c.biometric || 'Pending'}
                        </td>
                      )}
                      {visibleCols.has('visaStatus') && (
                        <td className="px-3 py-3 text-[#334155] whitespace-nowrap">
                          {c.visaStatus || '—'}
                        </td>
                      )}
                      {visibleCols.has('oecClearance') && (
                        <td className="px-3 py-3 text-[#334155] whitespace-nowrap">
                          {c.oecClearance || '—'}
                        </td>
                      )}
                      {visibleCols.has('tentativeTravelDate') && (
                        <td className="px-3 py-3 font-mono text-[#334155] tabular-nums whitespace-nowrap">
                          {c.tentativeTravelDate || '—'}
                        </td>
                      )}
                      {visibleCols.has('currentStage') && (
                        <td className="px-3 py-3 font-medium text-[#1D4ED8] whitespace-nowrap">
                          {c.currentStage}
                        </td>
                      )}
                      {visibleCols.has('finalStatus') && (
                        <td className="px-3 py-3 font-medium text-[#0F172A] whitespace-nowrap">
                          {c.finalStatus || 'Underprocess'}
                        </td>
                      )}
                      {visibleCols.has('candidateFolder') && (
                        <td
                          className="px-3 py-3 whitespace-nowrap"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <a
                            href={buildCandidateFolderProtocolUrl(
                              buildCandidateFolderPath(c.department, c.name)
                            )}
                            title={`Open in Windows File Explorer: ${buildCandidateFolderPath(c.department, c.name)}`}
                            className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#1D4ED8] bg-[#EFF6FF] hover:bg-[#DBEAFE] border border-[#BFDBFE] rounded"
                          >
                            <FolderOpen className="w-3 h-3" />
                            <span>Open</span>
                          </a>
                        </td>
                      )}
                      {visibleCols.has('alerts') && (
                        <td className="px-3 py-3 whitespace-nowrap">
                          {alerts.length > 0 ? (
                            <span
                              title={alerts.join(' · ')}
                              className="inline-flex items-center gap-1 text-[#DC2626] font-semibold"
                            >
                              <AlertTriangle className="w-3.5 h-3.5" />
                              {alerts.length}
                            </span>
                          ) : (
                            <span className="text-[#16A34A]">On Track</span>
                          )}
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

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

      {modalCandidate !== undefined && (
        <CandidateProfileModal
          candidate={modalCandidate}
          onClose={() => setModalCandidate(undefined)}
        />
      )}
    </div>
  );
}
