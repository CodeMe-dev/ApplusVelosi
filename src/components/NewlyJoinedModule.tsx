import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Clock, Download, Save, Search, X } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { formatFriendlyFirestoreError } from '../firebase';
import { exportCandidatesToExcel } from '../services/excelService';
import {
  fetchCandidateHistory,
  recordActivityLog,
  STANDARD_MASTER_DATA_CATALOG,
  updateNewlyJoinedRecord,
} from '../services/firestoreService';
import type { CandidateHistoryEntry, NewlyJoinedRecord } from '../types/mobilization';
import {
  capitalizeUserTextOnCommit,
  mergeUniqueDropdownOptions,
} from '../utils/textFormat';
import { ScrollableTableWrapper } from './ScrollableTableWrapper';
import { SmartDroplistControl } from './SmartDroplistControl';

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

  const statusOptions = useMemo(
    () =>
      mergeUniqueDropdownOptions(
        ['Joined', 'Active', 'Onboarded', 'Probation'],
        newlyJoined.map((n) => n.status)
      ),
    [newlyJoined]
  );

  const finalStatusOptions = useMemo(
    () =>
      mergeUniqueDropdownOptions(
        STANDARD_MASTER_DATA_CATALOG.final_status,
        newlyJoined.map((n) => n.finalStatus)
      ),
    [newlyJoined]
  );

  const outstandingDocsOptions = useMemo(
    () => mergeUniqueDropdownOptions(newlyJoined.map((n) => n.outstandingDocs)),
    [newlyJoined]
  );

  async function handleSaveProfile(e: FormEvent) {
    e.preventDefault();
    if (!selected || !profile || !permissions.canEditCandidate) return;
    setSaving(true);
    try {
      await updateNewlyJoinedRecord(profile, selected, {
        joinedDate: editJoinedDate,
        status: capitalizeUserTextOnCommit(editStatus),
        finalStatus: capitalizeUserTextOnCommit(editFinalStatus),
        outstandingDocs: capitalizeUserTextOnCommit(editOutstandingDocs),
        finalRemarks: capitalizeUserTextOnCommit(editRemarks),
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
      <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-[#111111]">
              Newly Joined Employees
            </h2>
            <p className="text-xs text-[#646469] tabular-nums">
              {filtered.length} employee(s) · Candidates enter here via controlled transfer from
              Underprocess or confirmed Excel migration
            </p>
          </div>
          {permissions.canExportExcel && (
            <button
              type="button"
              disabled={filtered.length === 0}
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#EEEEEE] disabled:opacity-50 border border-[#E3E3E3] rounded-lg cursor-pointer"
            >
              <Download className="w-3.5 h-3.5" />
              Export Employee Report
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#646469] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, SALT, position..."
              className="w-full pl-8 pr-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
            />
          </div>
          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="px-2.5 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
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
            className="px-2.5 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
          >
            <option value="">All Processing Agents</option>
            {agents.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
          <label className="inline-flex items-center gap-2 px-3 py-2 text-xs font-medium text-[#7C2D12] bg-[#FFF4ED] border border-[#FFD2B3] rounded-lg cursor-pointer">
            <input
              type="checkbox"
              checked={docsPendingOnly}
              onChange={(e) => setDocsPendingOnly(e.target.checked)}
              className="accent-[#FF6900]"
            />
            Outstanding Docs Only
          </label>
        </div>
      </div>

      <div className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
        <ScrollableTableWrapper
          watchKey={filtered.length}
          ariaLabel="Newly Joined table horizontal scrollbar"
        >
          <table className="w-full text-xs">
            <thead className="sticky top-0 z-20">
              <tr className="bg-[#F6F6F6] border-b border-[#E3E3E3] text-[#646469]">
                <th className="text-left font-semibold px-4 py-3 whitespace-nowrap sticky left-0 z-30 bg-[#F6F6F6] w-[58px] min-w-[58px] max-w-[58px] border-r border-[#E3E3E3]">Sr.</th>
                <th className="text-left font-semibold px-4 py-3 whitespace-nowrap sticky left-[58px] z-30 bg-[#F6F6F6] min-w-[180px] border-r border-[#E3E3E3] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.10)]">Employee Name</th>
                <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Nationality</th>
                <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Department & Position</th>
                <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">SALT</th>
                <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Joined Date</th>
                <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Outstanding Docs</th>
                <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Transferred By</th>
                <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Final Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E3E3]">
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
                    className="hover:bg-[#F8FAFC] cursor-pointer group"
                  >
                    <td className="px-4 py-3 font-mono text-[#64748B] tabular-nums whitespace-nowrap sticky left-0 z-10 bg-white group-hover:bg-[#F8FAFC] w-[58px] min-w-[58px] max-w-[58px] border-r border-[#F1F5F9]">
                      {n.srNo || idx + 1}
                    </td>
                    <td className="px-4 py-3 font-semibold text-[#0F172A] whitespace-nowrap sticky left-[58px] z-10 bg-white group-hover:bg-[#F8FAFC] min-w-[180px] border-r border-[#E2E8F0] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.06)]">
                      {n.name}
                    </td>
                    <td className="px-4 py-3 text-[#334155] whitespace-nowrap">{n.nationality || '—'}</td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <p className="font-medium text-[#0F172A]">{n.positionDisc || '—'}</p>
                      <p className="text-[11px] text-[#64748B]">{n.department}</p>
                    </td>
                    <td className="px-4 py-3 font-mono text-[#475569] whitespace-nowrap">{n.salt || '—'}</td>
                    <td className="px-4 py-3 font-mono font-semibold text-[#15803D] tabular-nums whitespace-nowrap">
                      {n.joinedDate || '—'}
                    </td>
                    <td className="px-4 py-3 text-[#B45309] whitespace-nowrap">
                      {n.outstandingDocs || <span className="text-[#16A34A]">Complete</span>}
                    </td>
                    <td className="px-4 py-3 text-[#475569] whitespace-nowrap">{n.transferredByName || '—'}</td>
                    <td className="px-4 py-3 font-semibold text-[#15803D] whitespace-nowrap">
                      {n.finalStatus || 'Joined'}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </ScrollableTableWrapper>
      </div>

      {/* Employee Profile & Historical Processing Modal */}
      {selected && (
        <div
          className="fixed inset-0 z-50 bg-[#1E1E22]/65 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl bg-white border border-[#E3E3E3] rounded-xl shadow-2xl my-auto flex flex-col max-h-[90vh] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E3E3E3] flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-mono text-[#15803D]">
                  Newly Joined · Transferred by {selected.transferredByName || 'System'}{' '}
                  {selected.transferredAt
                    ? `on ${new Date(selected.transferredAt).toLocaleString()}`
                    : ''}
                </p>
                <h3 className="font-display text-lg font-bold text-[#111111] mt-0.5">
                  {selected.name}
                </h3>
                <p className="text-xs text-[#646469]">
                  {selected.department} · {selected.positionDisc} · {selected.nationality} · SALT:{' '}
                  {selected.salt || '—'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close employee profile"
                className="p-2 text-[#646469] hover:text-[#111111] rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto flex-1 space-y-6">
              {/* Historical Mobilization Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg text-xs">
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
                    <SmartDroplistControl
                      value={editStatus}
                      options={statusOptions}
                      placeholder="Select Status..."
                      customPlaceholder="Enter new Status..."
                      disabled={!permissions.canEditCandidate}
                      allowSingleDropdown
                      capitalize
                      onChange={setEditStatus}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                      Final Status
                    </label>
                    <SmartDroplistControl
                      value={editFinalStatus}
                      options={finalStatusOptions}
                      placeholder="Select Final Status..."
                      customPlaceholder="Enter new Final Status..."
                      disabled={!permissions.canEditCandidate}
                      allowSingleDropdown
                      capitalize
                      onChange={setEditFinalStatus}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                    Outstanding Onboarding Documentation
                  </label>
                  <SmartDroplistControl
                    value={editOutstandingDocs}
                    options={outstandingDocsOptions}
                    placeholder="Select or leave blank..."
                    customPlaceholder="Leave blank if all onboarding documents are complete"
                    disabled={!permissions.canEditCandidate}
                    allowSingleDropdown={false}
                    capitalize
                    onChange={setEditOutstandingDocs}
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
                    onBlur={(e) => setEditRemarks(capitalizeUserTextOnCommit(e.target.value))}
                    className="w-full px-3 py-2 text-xs border border-[#CBD5E1] rounded-lg capitalize"
                  />
                </div>
              </form>

              {/* Processing History */}
              <div>
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#111111] mb-2">
                  <Clock className="w-3.5 h-3.5 text-[#C84D00]" />
                  Historical Processing Timeline
                </div>
                {history.length === 0 ? (
                  <p className="text-xs text-[#646469]">No historical milestones logged.</p>
                ) : (
                  <div className="divide-y divide-[#E3E3E3] border border-[#E3E3E3] rounded-lg">
                    {history.map((h) => (
                      <div key={h.id} className="p-3 text-xs">
                        <div className="flex justify-between gap-2">
                          <span className="font-semibold text-[#111111]">{h.eventType}</span>
                          <span className="font-mono text-[11px] text-[#646469]">
                            {h.createdAt ? new Date(h.createdAt).toLocaleString() : '—'}
                          </span>
                        </div>
                        <p className="text-[#646469] mt-0.5">{h.summary}</p>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            <div className="px-6 py-4 border-t border-[#E3E3E3] bg-[#F6F6F6] flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="px-4 py-2 text-xs font-semibold text-[#646469] cursor-pointer"
              >
                Close
              </button>
              {permissions.canEditCandidate && (
                <button
                  type="submit"
                  form="newly-joined-edit-form"
                  disabled={saving}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] disabled:opacity-50 rounded-lg cursor-pointer"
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
