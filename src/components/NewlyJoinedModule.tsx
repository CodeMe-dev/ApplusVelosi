import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Clock, Download, Save, Search, X } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { formatFriendlyFirestoreError } from '../firebase';
import { exportCandidatesToExcel } from '../services/excelService';
import {
  fetchCandidateHistory,
  recordActivityLog,
  updateNewlyJoinedRecord,
} from '../services/firestoreService';
import type { CandidateHistoryEntry, NewlyJoinedRecord } from '../types/mobilization';

interface NewlyJoinedModuleProps {
  initialSelectedId?: string | null;
  onClearInitialSelection?: () => void;
}

export function NewlyJoinedModule({
  initialSelectedId,
  onClearInitialSelection,
}: NewlyJoinedModuleProps) {
  const { newlyJoined, profile, permissions, notify } = useAppData();

  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [agentFilter, setAgentFilter] = useState('');
  const [docsPendingOnly, setDocsPendingOnly] = useState(false);

  const [selected, setSelected] = useState<NewlyJoinedRecord | null>(null);
  const [editJoinedDate, setEditJoinedDate] = useState('');
  const [editStatus, setEditStatus] = useState('');
  const [editFinalStatus, setEditFinalStatus] = useState('');
  const [editOutstandingDocs, setEditOutstandingDocs] = useState('');
  const [editRemarks, setEditRemarks] = useState('');
  const [saving, setSaving] = useState(false);
  const [history, setHistory] = useState<CandidateHistoryEntry[]>([]);

  useEffect(() => {
    if (initialSelectedId) {
      const found = newlyJoined.find((n) => n.id === initialSelectedId);
      if (found) openProfile(found);
      onClearInitialSelection?.();
    }
  }, [initialSelectedId, newlyJoined, onClearInitialSelection]);

  function openProfile(rec: NewlyJoinedRecord) {
    setSelected(rec);
    setEditJoinedDate(rec.joinedDate || '');
    setEditStatus(rec.status || 'Joined');
    setEditFinalStatus(rec.finalStatus || 'Joined');
    setEditOutstandingDocs(rec.outstandingDocs || '');
    setEditRemarks(rec.finalRemarks || '');
    fetchCandidateHistory(rec.sourceCandidateId || rec.id)
      .then(setHistory)
      .catch(() => setHistory([]));
  }

  const departments = useMemo(
    () => Array.from(new Set(newlyJoined.map((n) => n.department).filter(Boolean))).sort(),
    [newlyJoined]
  );

  const agents = useMemo(
    () => Array.from(new Set(newlyJoined.map((n) => n.processingAgent).filter(Boolean))).sort(),
    [newlyJoined]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return newlyJoined.filter((n) => {
      if (deptFilter && n.department !== deptFilter) return false;
      if (agentFilter && n.processingAgent !== agentFilter) return false;
      if (docsPendingOnly && !n.outstandingDocs.trim()) return false;
      if (q) {
        const hay = [n.name, n.nationality, n.department, n.positionDisc, n.salt, n.processingAgent, n.joinedDate]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [newlyJoined, search, deptFilter, agentFilter, docsPendingOnly]);

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!selected || !profile || !permissions.canEditCandidate) return;
    setSaving(true);
    try {
      await updateNewlyJoinedRecord(profile, selected, {
        joinedDate: editJoinedDate,
        status: editStatus,
        finalStatus: editFinalStatus,
        outstandingDocs: editOutstandingDocs,
        finalRemarks: editRemarks,
      });
      notify('success', `Updated newly joined record for ${selected.name}.`);
      setSelected(null);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setSaving(false);
    }
  }

  function handleExport() {
    exportCandidatesToExcel(filtered, 'Newly Joined', 'newly-joined-employees', (r) => {
      const nj = r as NewlyJoinedRecord;
      return {
        'Outstanding Docs': nj.outstandingDocs || '',
        'Transferred By': nj.transferredByName || '',
        'Transferred At': nj.transferredAt || '',
      };
    });
    if (profile) {
      void recordActivityLog(profile, {
        action: 'Excel Export',
        module: 'Newly Joined',
        recordRef: `${filtered.length} employee(s)`,
        updatedValue: 'Exported Newly Joined employee report',
      }).catch(() => {});
    }
    notify('success', `Exported ${filtered.length} Newly Joined employee(s) to Excel.`);
  }

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#DCE2EC] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-[#0F172A]">
              Newly Joined Employees
            </h2>
            <p className="text-xs text-[#64748B] tabular-nums">
              {filtered.length} employee(s) · Candidates enter here via controlled transfer from
              Underprocess or confirmed Excel migration
            </p>
          </div>
          {permissions.canExportExcel && (
            <button
              type="button"
              disabled={filtered.length === 0}
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#334155] bg-[#F8FAFC] hover:bg-[#F1F5F9] disabled:opacity-50 border border-[#CBD5E1] rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export Employee Report
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#64748B] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, SALT, position..."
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
            value={agentFilter}
            onChange={(e) => setAgentFilter(e.target.value)}
            className="px-2.5 py-2 text-xs bg-[#F8FAFC] border border-[#CBD5E1] rounded-lg"
          >
            <option value="">All Processing Agents</option>
            {agents.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg cursor-pointer">
            <input
              type="checkbox"
              checked={docsPendingOnly}
              onChange={(e) => setDocsPendingOnly(e.target.checked)}
              className="accent-[#B45309]"
            />
            Outstanding Docs Only
          </label>
        </div>
      </div>

      <div className="bg-white border border-[#DCE2EC] rounded-xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs">
            <thead>
              <tr className="bg-[#F8FAFC] border-b border-[#DCE2EC] text-[#64748B]">
                <th className="text-left font-semibold px-4 py-3">Sr.</th>
                <th className="text-left font-semibold px-4 py-3">Employee Name</th>
                <th className="text-left font-semibold px-4 py-3">Nationality</th>
                <th className="text-left font-semibold px-4 py-3">Department & Position</th>
                <th className="text-left font-semibold px-4 py-3">SALT</th>
                <th className="text-left font-semibold px-4 py-3">Joined Date</th>
                <th className="text-left font-semibold px-4 py-3">Outstanding Docs</th>
                <th className="text-left font-semibold px-4 py-3">Transferred By</th>
                <th className="text-left font-semibold px-4 py-3">Final Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#DCE2EC]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-6 py-12 text-center text-[#64748B]">
                    No newly joined employees recorded yet.
                  </td>
                </tr>
              ) : (
                filtered.map((n, idx) => (
                  <tr
                    key={n.id}
                    onClick={() => openProfile(n)}
                    className="hover:bg-[#F8FAFC] cursor-pointer"
                  >
                    <td className="px-4 py-3 font-mono text-[#64748B] tabular-nums">
                      {n.srNo || idx + 1}
                    </td>
                    <td className="px-4 py-3 font-semibold text-[#0F172A] whitespace-nowrap">
                      {n.name}
                    </td>
                    <td className="px-4 py-3 text-[#334155]">{n.nationality || '—'}</td>
                    <td className="px-4 py-3">
                      <p className="font-medium text-[#0F172A]">{n.positionDisc || '—'}</p>
                      <p className="text-[11px] text-[#64748B]">{n.department}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-[#475569]">{n.salt || '—'}</td>
                    <td className="px-4 py-3 font-mono font-semibold text-[#15803D] tabular-nums whitespace-nowrap">
                      {n.joinedDate || '—'}
                    </td>
                    <td className="px-4 py-3 text-[#B45309]">
                      {n.outstandingDocs || <span className="text-[#16A34A]">Complete</span>}
                    </td>
                    <td className="px-4 py-3 text-[#475569]">{n.transferredByName || '—'}</td>
                    <td className="px-4 py-3 font-semibold text-[#15803D]">
                      {n.finalStatus || 'Joined'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Employee Profile & Historical Processing Modal */}
      {selected && (
        <div
          className="fixed inset-0 z-50 bg-[#0B1629]/60 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl bg-white border border-[#DCE2EC] rounded-xl shadow-2xl my-auto flex flex-col max-h-[90vh] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#DCE2EC] flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-mono text-[#15803D]">
                  Newly Joined · Transferred by {selected.transferredByName || 'System'}{' '}
                  {selected.transferredAt
                    ? `on ${new Date(selected.transferredAt).toLocaleString()}`
                    : ''}
                </p>
                <h3 className="font-display text-lg font-bold text-[#0F172A] mt-0.5">
                  {selected.name}
                </h3>
                <p className="text-xs text-[#64748B]">
                  {selected.department} · {selected.positionDisc} · {selected.nationality} · SALT:{' '}
                  {selected.salt || '—'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close employee profile"
                className="p-2 text-[#64748B] hover:text-[#0F172A] rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1 space-y-6">
              {/* Historical Mobilization Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-[#F8FAFC] border border-[#DCE2EC] rounded-lg text-xs">
                <div>
                  <p className="text-[#64748B]">Processing Agent</p>
                  <p className="font-semibold text-[#0F172A] mt-0.5">{selected.processingAgent || '—'}</p>
                </div>
                <div>
                  <p className="text-[#64748B]">Medical Result</p>
                  <p className="font-semibold text-[#0F172A] mt-0.5">{selected.medicalResult || selected.medicalStatus || '—'}</p>
                </div>
                <div>
                  <p className="text-[#64748B]">Visa Stamped</p>
                  <p className="font-mono font-semibold text-[#0F172A] mt-0.5">{selected.visaStampedDate || selected.visaStatus || '—'}</p>
                </div>
                <div>
                  <p className="text-[#64748B]">E-Learning</p>
                  <p className="font-semibold text-[#0F172A] mt-0.5">{selected.eLearningDone || '—'}</p>
                </div>
              </div>

              <form id="newly-joined-edit-form" onSubmit={handleSaveProfile} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                      Actual Joined Date *
                    </label>
                    <input
                      type="date"
                      required
                      disabled={!permissions.canEditCandidate}
                      value={editJoinedDate}
                      onChange={(e) => setEditJoinedDate(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                      Status
                    </label>
                    <input
                      type="text"
                      disabled={!permissions.canEditCandidate}
                      value={editStatus}
                      onChange={(e) => setEditStatus(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                      Final Status
                    </label>
                    <input
                      type="text"
                      disabled={!permissions.canEditCandidate}
                      value={editFinalStatus}
                      onChange={(e) => setEditFinalStatus(e.target.value)}
                      className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-lg"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Outstanding Onboarding Documentation
                  </label>
                  <input
                    type="text"
                    disabled={!permissions.canEditCandidate}
                    value={editOutstandingDocs}
                    onChange={(e) => setEditOutstandingDocs(e.target.value)}
                    placeholder="Leave blank if all onboarding documents are complete"
                    className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Final Remarks
                  </label>
                  <textarea
                    rows={3}
                    disabled={!permissions.canEditCandidate}
                    value={editRemarks}
                    onChange={(e) => setEditRemarks(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-lg"
                  />
                </div>
              </form>

              {/* Processing History */}
              <div>
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#0F172A] mb-2">
                  <Clock className="w-3.5 h-3.5 text-[#1D4ED8]" />
                  Historical Processing Timeline
                </div>
                {history.length === 0 ? (
                  <p className="text-xs text-[#64748B]">No historical milestones logged.</p>
                ) : (
                  <div className="divide-y divide-[#E2E8F0] border border-[#DCE2EC] rounded-lg">
                    {history.map((h) => (
                      <div key={h.id} className="p-3 text-xs">
                        <div className="flex justify-between gap-2">
                          <span className="font-semibold text-[#0F172A]">{h.eventType}</span>
                          <span className="font-mono text-[11px] text-[#64748B]">
                            {h.createdAt ? new Date(h.createdAt).toLocaleString() : '—'}
                          </span>
                        </div>
                        <p className="text-[#475569] mt-0.5">{h.summary}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-[#DCE2EC] bg-[#F8FAFC] flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="px-4 py-2 text-xs font-semibold text-[#475569] cursor-pointer"
              >
                Close
              </button>
              {permissions.canEditCandidate && (
                <button
                  type="submit"
                  form="newly-joined-edit-form"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" />
                  {saving ? 'Saving...' : 'Save Joining Updates'}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
