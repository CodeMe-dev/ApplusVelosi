import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Download, Eye, Pencil, Plus, Save, Search, Trash2, Users, X } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { formatFriendlyFirestoreError } from '../firebase';
import { exportCriticalPositionsToExcel } from '../services/excelService';
import {
  calculatePositionBalance,
  deleteCriticalPosition,
  recordActivityLog,
  saveCriticalPosition,
} from '../services/firestoreService';
import type { CriticalPositionRecord } from '../types/mobilization';

interface CriticalPositionModuleProps {
  initialSelectedId?: string | null;
  onClearInitialSelection?: () => void;
}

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
    activeUnderprocess,
    newlyJoined,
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
  const [detailTarget, setDetailTarget] = useState<CriticalPositionRecord | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);

  const [form, setForm] = useState(EMPTY_POSITION);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (initialSelectedId) {
      const found = criticalPositions.find((p) => p.id === initialSelectedId);
      if (found) setDetailTarget(found);
      onClearInitialSelection?.();
    }
  }, [initialSelectedId, criticalPositions, onClearInitialSelection]);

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
      setForm({
        ...EMPTY_POSITION,
        srNo: criticalPositions.length + 1,
        allowNegativeBalance: settings.allowNegativeBalanceDefault,
      });
    }
  }

  function updateNumField(key: keyof typeof EMPTY_POSITION, value: number) {
    setForm((prev) => {
      const next = { ...prev, [key]: Math.max(0, Math.round(value || 0)) };
      if (key === 'required' || key === 'arrivedJoined' || key === 'underHiring') {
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
      notify('success', `Deleted Critical Position: ${pos.position}`);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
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
        const hay = `${p.position} ${p.department} ${p.project} ${p.requiredProcess} ${p.status}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [criticalPositions, search, deptFilter, projectFilter, statusFilter]);

  const totals = useMemo(() => {
    return filtered.reduce(
      (acc, p) => {
        acc.required += p.required;
        acc.balance += p.balance;
        acc.underHiring += p.underHiring;
        acc.joined += p.arrivedJoined;
        return acc;
      },
      { required: 0, balance: 0, underHiring: 0, joined: 0 }
    );
  }, [filtered]);

  function handleExport() {
    exportCriticalPositionsToExcel(filtered, 'critical-positions');
    if (profile) {
      void recordActivityLog(profile, {
        action: 'Excel Export',
        module: 'Critical Position',
        recordRef: `${filtered.length} position(s)`,
        updatedValue: 'Exported Critical Position manpower report',
      }).catch(() => {});
    }
    notify('success', `Exported ${filtered.length} Critical Position(s) to Excel.`);
  }

  const associatedCandidates = useMemo(() => {
    if (!detailTarget) return { underprocess: [], joined: [] };
    const posLower = detailTarget.position.toLowerCase();
    const deptLower = detailTarget.department.toLowerCase();
    return {
      underprocess: activeUnderprocess.filter(
        (c) =>
          c.criticalPositionId === detailTarget.id ||
          (c.department.toLowerCase() === deptLower &&
            c.positionDisc.toLowerCase().includes(posLower))
      ),
      joined: newlyJoined.filter(
        (n) =>
          n.criticalPositionId === detailTarget.id ||
          (n.department.toLowerCase() === deptLower &&
            n.positionDisc.toLowerCase().includes(posLower))
      ),
    };
  }, [detailTarget, activeUnderprocess, newlyJoined]);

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
              {filtered.length} positions · Required: {totals.required} · Under Hiring:{' '}
              {totals.underHiring} · Arrived/Joined: {totals.joined} · Remaining Balance:{' '}
              {totals.balance}
            </p>
          </div>
          <div className="flex items-center gap-2">
            {permissions.canExportExcel && (
              <button
                type="button"
                disabled={filtered.length === 0}
                onClick={handleExport}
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

      {/* Critical Position Table */}
      <div className="bg-white border border-[#DCE2EC] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#DCE2EC] text-[#64748B]">
                <th className="text-left font-semibold px-3 py-3">Sr.</th>
                <th className="text-left font-semibold px-3 py-3">Position / Dept / Project</th>
                <th className="text-right font-semibold px-3 py-3">Required</th>
                <th className="text-right font-semibold px-3 py-3">Balance</th>
                <th className="text-right font-semibold px-3 py-3">CV Dev</th>
                <th className="text-right font-semibold px-3 py-3">Shortlisted</th>
                <th className="text-right font-semibold px-3 py-3">Client Int.</th>
                <th className="text-right font-semibold px-3 py-3">Rec. Hire</th>
                <th className="text-right font-semibold px-3 py-3">Under Hiring</th>
                <th className="text-right font-semibold px-3 py-3">Joined</th>
                <th className="text-left font-semibold px-3 py-3 w-32">Progress</th>
                <th className="text-left font-semibold px-3 py-3">Status</th>
                <th className="text-right font-semibold px-3 py-3">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE2EC]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={13} className="px-6 py-12 text-center text-[#64748B]">
                    No critical positions recorded yet. Click Add Critical Position or import your
                    Excel workbook.
                  </td>
                </tr>
              ) : (
                filtered.map((pos, idx) => {
                  const pct =
                    pos.required > 0
                      ? Math.min(100, Math.round((pos.arrivedJoined / pos.required) * 100))
                      : 0;
                  return (
                    <tr key={pos.id} className="hover:bg-[#F8FAFC]">
                      <td className="px-3 py-3 font-mono text-[#64748B] tabular-nums">
                        {pos.srNo || idx + 1}
                      </td>
                      <td className="px-3 py-3">
                        <button
                          type="button"
                          onClick={() => setDetailTarget(pos)}
                          className="text-left font-semibold text-[#0F172A] hover:text-[#1D4ED8] cursor-pointer"
                        >
                          {pos.position}
                        </button>
                        <p className="text-[11px] text-[#64748B]">
                          {pos.department}
                          {pos.project ? ` · ${pos.project}` : ''}
                        </p>
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums">
                        {pos.required}
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-mono font-bold tabular-nums ${
                          pos.balance > 0
                            ? 'text-[#B45309]'
                            : pos.balance < 0
                              ? 'text-[#DC2626]'
                              : 'text-[#15803D]'
                        }`}
                      >
                        {pos.balance}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">{pos.cvDevelop}</td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        {pos.cvShortlisted}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        {pos.forClientInterview}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums">
                        {pos.recommendedToHire}
                      </td>
                      <td className="px-3 py-3 text-right font-mono tabular-nums text-[#1D4ED8]">
                        {pos.underHiring}
                      </td>
                      <td className="px-3 py-3 text-right font-mono font-semibold tabular-nums text-[#15803D]">
                        {pos.arrivedJoined}
                      </td>
                      <td className="px-3 py-3">
                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 bg-[#E2E8F0] rounded-full overflow-hidden">
                            <div
                              className="h-full bg-[#1D4ED8] rounded-full"
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                          <span className="font-mono text-[10px] text-[#475569] tabular-nums w-8 text-right">
                            {pct}%
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-3 font-semibold text-[#0F172A] whitespace-nowrap">
                        {pos.status}
                      </td>
                      <td className="px-3 py-3 text-right whitespace-nowrap">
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
                              onClick={() => setDetailTarget(pos)}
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
                {editorTarget ? `Edit Critical Position: ${editorTarget.position}` : 'Add Critical Position'}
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
                    Position *
                  </label>
                  <input
                    type="text"
                    required
                    value={form.position}
                    onChange={(e) => setForm((p) => ({ ...p, position: e.target.value }))}
                    placeholder="e.g. Senior Welding Inspector (CSWIP 3.2)"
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
                    placeholder="e.g. Overseas / Local"
                    className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-lg"
                  />
                </div>
              </div>

              {/* Manpower & Stage Counters */}
              <div>
                <p className="text-xs font-bold text-[#0F172A] mb-2.5">
                  Manpower & Recruitment Funnel Counters
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {(
                    [
                      ['required', 'Required'],
                      ['arrivedJoined', 'Arrived / Joined'],
                      ['underHiring', 'Under Hiring'],
                      ['droppedBackout', 'Dropped / Backout'],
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
                        className="w-full px-2.5 py-1.5 text-xs font-mono border border-[#CBD5E1] rounded-lg tabular-nums"
                      />
                    </div>
                  ))}
                  <div>
                    <label className="block text-[11px] font-semibold text-[#0F172A] mb-1">
                      Calculated Balance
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
                          : 'border-[#CBD5E1] bg-[#F8FAFC] text-[#0F172A]'
                      }`}
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-[#E2E8F0]">
                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Position Status
                  </label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm((p) => ({ ...p, status: e.target.value }))}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg"
                  >
                    {(statuses.length > 0 ? statuses : ['Open', 'In Progress', 'On Hold', 'Filled', 'Closed']).map(
                      (s) => (
                        <option key={s} value={s}>
                          {s}
                        </option>
                      )
                    )}
                  </select>
                </div>
                {permissions.canAllowNegativeBalance && (
                  <label className="flex items-center gap-2 text-xs text-[#334155] self-end pb-2 cursor-pointer">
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
                )}
              </div>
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

      {/* Position Details Drawer Showing Associated Candidates */}
      {detailTarget && (
        <div
          className="fixed inset-0 z-50 bg-[#0B1629]/55 backdrop-blur-[2px] flex justify-end"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-2xl bg-white h-full border-l border-[#DCE2EC] shadow-2xl flex flex-col">
            <div className="px-6 py-4 border-b border-[#DCE2EC] flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-mono text-[#1D4ED8]">
                  Critical Position · {detailTarget.department} · {detailTarget.project || 'General'}
                </p>
                <h3 className="font-display text-lg font-bold text-[#0F172A] mt-0.5">
                  {detailTarget.position}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailTarget(null)}
                className="p-2 text-[#64748B] hover:text-[#0F172A] rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1 space-y-6">
              <div className="grid grid-cols-4 gap-3 p-4 bg-[#F8FAFC] border border-[#DCE2EC] rounded-lg text-xs">
                <div>
                  <p className="text-[#64748B]">Required</p>
                  <p className="font-mono text-lg font-bold text-[#0F172A] tabular-nums">
                    {detailTarget.required}
                  </p>
                </div>
                <div>
                  <p className="text-[#64748B]">Arrived/Joined</p>
                  <p className="font-mono text-lg font-bold text-[#15803D] tabular-nums">
                    {detailTarget.arrivedJoined}
                  </p>
                </div>
                <div>
                  <p className="text-[#64748B]">Under Hiring</p>
                  <p className="font-mono text-lg font-bold text-[#1D4ED8] tabular-nums">
                    {detailTarget.underHiring}
                  </p>
                </div>
                <div>
                  <p className="text-[#64748B]">Balance</p>
                  <p className="font-mono text-lg font-bold text-[#B45309] tabular-nums">
                    {detailTarget.balance}
                  </p>
                </div>
              </div>

              <div>
                <p className="text-xs font-bold text-[#0F172A] mb-2">
                  Complete Funnel Breakdown
                </p>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2 text-xs">
                  {[
                    ['CV Develop', detailTarget.cvDevelop],
                    ['CV Suitable', detailTarget.cvSuitable],
                    ['CV Pending', detailTarget.cvPending],
                    ['CV Shortlisted', detailTarget.cvShortlisted],
                    ['Pending for Interview', detailTarget.pendingForInterview],
                    ['CV Rejected', detailTarget.cvRejected],
                    ['Start Hiring', detailTarget.startHiring],
                    ['For Client Interview', detailTarget.forClientInterview],
                    ['Pending Int. by Client', detailTarget.pendingForInterviewByClient],
                    ['Rejected', detailTarget.rejected],
                    ['Recommended to Hire', detailTarget.recommendedToHire],
                    ['Dropped / Backout', detailTarget.droppedBackout],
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

              <div>
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A] mb-2">
                  <Users className="w-4 h-4 text-[#1D4ED8]" />
                  Associated Candidates ({associatedCandidates.underprocess.length} Underprocess ·{' '}
                  {associatedCandidates.joined.length} Joined)
                </div>
                {associatedCandidates.underprocess.length === 0 &&
                associatedCandidates.joined.length === 0 ? (
                  <p className="text-xs text-[#64748B] p-4 bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg">
                    No candidates linked to this position yet. Link candidates from the Underprocess
                    profile screen.
                  </p>
                ) : (
                  <div className="divide-y divide-[#E2E8F0] border border-[#DCE2EC] rounded-lg">
                    {associatedCandidates.underprocess.map((c) => (
                      <div key={c.id} className="p-3 text-xs flex justify-between items-center">
                        <div>
                          <p className="font-semibold text-[#0F172A]">{c.name}</p>
                          <p className="text-[11px] text-[#64748B]">
                            Underprocess · {c.currentStage} · {c.processingAgent || 'No Agent'}
                          </p>
                        </div>
                        <span className="font-mono text-[11px] text-[#1D4ED8]">{c.finalStatus}</span>
                      </div>
                    ))}
                    {associatedCandidates.joined.map((n) => (
                      <div key={n.id} className="p-3 text-xs flex justify-between items-center">
                        <div>
                          <p className="font-semibold text-[#0F172A]">{n.name}</p>
                          <p className="text-[11px] text-[#15803D]">
                            Newly Joined · {n.joinedDate}
                          </p>
                        </div>
                        <span className="font-mono text-[11px] text-[#15803D]">Joined</span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
