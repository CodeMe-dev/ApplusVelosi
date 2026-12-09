import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  RotateCcw,
  Search,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { formatFriendlyFirestoreError } from '../firebase';
import { exportCandidatesToExcel } from '../services/excelService';
import {
  fetchCandidateHistory,
  recordActivityLog,
  reopenClosedApplicant,
} from '../services/firestoreService';
import type { CandidateHistoryEntry, ClosedApplicantRecord } from '../types/mobilization';
import {
  UNDERPROCESS_CANDIDATE_SUBFOLDERS,
  WINDOWS_FOLDER_OPENER_SETUP_COMMAND,
  buildCandidateFolderPath,
  buildCandidateFolderProtocolUrl,
  buildCandidateFolderTransferProtocolUrl,
  buildRejectedCandidateFolderPath,
} from '../utils/candidateFolder';
import {
  ensureDirPermission,
  getCandidateLocalFiles,
  resolveConnectedStageBaseHandle,
  transferCandidateStageFolder,
} from '../utils/localCandidateDocs';
import {
  capitalizeUserTextOnCommit,
  matchesDepartmentScope,
} from '../utils/textFormat';
import { ScrollableTableWrapper } from './ScrollableTableWrapper';

interface ClosedApplicantModuleProps {
  initialSelectedId?: string | null;
  onClearInitialSelection?: () => void;
}

export function ClosedApplicantModule({
  initialSelectedId,
  onClearInitialSelection,
}: ClosedApplicantModuleProps) {
  const { closedApplicants, profile, permissions, notify } = useAppData();

  const userDept = (profile?.department || '').trim();
  const isDepartmentOnlyUser = Boolean(
    userDept &&
      userDept.toLowerCase() !== 'recruitment' &&
      profile?.role !== 'Super Admin'
  );

  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState('');
  const [showReopened, setShowReopened] = useState(false);

  const [selected, setSelected] = useState<ClosedApplicantRecord | null>(null);
  const [history, setHistory] = useState<CandidateHistoryEntry[]>([]);
  const [reopenNote, setReopenNote] = useState('');
  const [confirmReopen, setConfirmReopen] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [copiedFolderPath, setCopiedFolderPath] = useState(false);
  const [copiedSetupCmd, setCopiedSetupCmd] = useState(false);

  const deptScopedRecords = useMemo(() => {
    if (!isDepartmentOnlyUser) return closedApplicants;
    return closedApplicants.filter((c) => matchesDepartmentScope(c.department, userDept));
  }, [closedApplicants, isDepartmentOnlyUser, userDept]);

  useEffect(() => {
    if (initialSelectedId) {
      const found = deptScopedRecords.find((c) => c.id === initialSelectedId);
      if (found) openClosedProfile(found);
      onClearInitialSelection?.();
    }
  }, [initialSelectedId, deptScopedRecords, onClearInitialSelection]);

  function openClosedProfile(rec: ClosedApplicantRecord) {
    setSelected(rec);
    setConfirmReopen(false);
    setReopenNote('');
    fetchCandidateHistory(rec.sourceCandidateId || rec.id)
      .then(setHistory)
      .catch(() => setHistory([]));
  }

  const departments = useMemo(
    () => Array.from(new Set(deptScopedRecords.map((c) => c.department).filter(Boolean))).sort(),
    [deptScopedRecords]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return deptScopedRecords.filter((c) => {
      if (!showReopened && c.isReopened) return false;
      if (!isDepartmentOnlyUser && deptFilter && c.department !== deptFilter) return false;
      if (q) {
        const hay = [
          c.name,
          c.nationality,
          c.department,
          c.positionDisc,
          c.currentLocation,
          c.closureReason,
          c.projectProposed,
          c.finalStatus,
        ]
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [deptScopedRecords, isDepartmentOnlyUser, search, deptFilter, showReopened]);

  async function handleConfirmReopen() {
    if (!selected || !profile || !permissions.canReopenCandidate) return;
    setReopening(true);
    try {
      await reopenClosedApplicant(profile, selected, capitalizeUserTextOnCommit(reopenNote));

      let folderNote = '';
      try {
        const srcHandle = await resolveConnectedStageBaseHandle('closed_applicant', false);
        const destHandle = await resolveConnectedStageBaseHandle('underprocess', true);
        if (destHandle && (await ensureDirPermission(destHandle, 'readwrite', false))) {
          if (srcHandle) await ensureDirPermission(srcHandle, 'readwrite', false);
          const fallbackDocs = await getCandidateLocalFiles(
            selected.sourceCandidateId || selected.id
          );
          const res = await transferCandidateStageFolder({
            sourceBaseHandle: srcHandle,
            destBaseHandle: destHandle,
            department: selected.department,
            candidateName: selected.name,
            requiredSubfolders: UNDERPROCESS_CANDIDATE_SUBFOLDERS,
            fallbackDocs,
            removeSourceAfterCopy: true,
          });
          if (res.status === 'transferred') {
            folderNote = ` Folder restored to 4. Mobilization (${res.movedFilesCount} file(s)).`;
          }
        }
      } catch {
        // Non-blocking
      }

      notify(
        'success',
        `${selected.name} has been reopened and restored to Underprocess.${folderNote}`
      );
      setSelected(null);
    } catch (err) {
      notify('error', formatFriendlyFirestoreError(err));
    } finally {
      setReopening(false);
    }
  }

  function handleExport() {
    exportCandidatesToExcel(filtered, 'Closed Applicant', 'closed-applicants', (r) => {
      const cl = r as ClosedApplicantRecord;
      return {
        'Closure Reason': cl.closureReason,
        'Closed By': cl.closedByName || '',
        'Closed At': cl.closedAt || '',
        Reopened: cl.isReopened ? 'Yes' : 'No',
      };
    });
    if (profile) {
      void recordActivityLog(profile, {
        action: 'Excel Export',
        module: 'Closed Applicant',
        recordRef: `${filtered.length} applicant(s)`,
        updatedValue: 'Exported Closed Applicant report',
      }).catch(() => {});
    }
    notify('success', `Exported ${filtered.length} Closed Applicant record(s) to Excel.`);
  }

  return (
    <div className="space-y-4">
      <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-bold text-[#111111]">Closed Applicants</h2>
            <p className="text-xs text-[#646469] tabular-nums">
              {filtered.length} archived applicant(s) · Records are preserved permanently and can be
              reopened by authorized managers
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
              Export Closed Report
            </button>
          )}
        </div>

        <div
          className={`grid grid-cols-1 ${
            isDepartmentOnlyUser ? 'sm:grid-cols-2' : 'sm:grid-cols-3'
          } gap-2.5`}
        >
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-[#646469] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, location, closure reason, project..."
              className="w-full pl-8 pr-3 py-2 text-xs bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
            />
          </div>
          {!isDepartmentOnlyUser && (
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
          )}
          <label className="inline-flex items-center gap-2 px-3 py-2 text-xs text-[#323233] bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg cursor-pointer">
            <input
              type="checkbox"
              checked={showReopened}
              onChange={(e) => setShowReopened(e.target.checked)}
              className="accent-[#FF6900]"
            />
            Include Previously Reopened Records
          </label>
        </div>
      </div>

      <div className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
        <ScrollableTableWrapper
          watchKey={filtered.length}
          ariaLabel="Closed Applicants table horizontal scrollbar"
        >
          <table className="w-full text-xs">
            <thead className="sticky top-0 z-20">
              <tr className="bg-[#F6F6F6] border-b border-[#E3E3E3] text-[#646469]">
                <th className="text-left font-semibold px-4 py-3 whitespace-nowrap sticky left-0 z-30 bg-[#F6F6F6] w-[58px] min-w-[58px] max-w-[58px] border-r border-[#E3E3E3]">Sr.</th>
                <th className="text-left font-semibold px-4 py-3 whitespace-nowrap sticky left-[58px] z-30 bg-[#F6F6F6] min-w-[180px] border-r border-[#E3E3E3] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.10)]">Applicant Name</th>
                <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Department & Position</th>
                <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Current Location</th>
                <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Project Proposed</th>
                <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Closure Reason</th>
                <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Final Status</th>
                <th className="text-left font-semibold px-4 py-3 whitespace-nowrap">Candidate Folder</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E3E3E3]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={8} className="px-6 py-12 text-center text-[#64748B]">
                    No closed applicants found.
                  </td>
                </tr>
              ) : (
                filtered.map((c, idx) => (
                  <tr
                    key={c.id}
                    onClick={() => openClosedProfile(c)}
                    className="hover:bg-[#F8FAFC] cursor-pointer group"
                  >
                    <td className="px-4 py-3 font-mono text-[#64748B] tabular-nums whitespace-nowrap sticky left-0 z-10 bg-white group-hover:bg-[#F8FAFC] w-[58px] min-w-[58px] max-w-[58px] border-r border-[#F1F5F9]">
                      {c.srNo || idx + 1}
                    </td>
                    <td className="px-4 py-3 font-semibold text-[#0F172A] whitespace-nowrap sticky left-[58px] z-10 bg-white group-hover:bg-[#F8FAFC] min-w-[180px] border-r border-[#E2E8F0] shadow-[2px_0_4px_-2px_rgba(15,23,42,0.06)]">
                      {c.name}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <p className="font-medium text-[#0F172A]">{c.positionDisc || '—'}</p>
                      <p className="text-[11px] text-[#64748B]">{c.department}</p>
                    </td>
                    <td className="px-4 py-3 text-[#334155] whitespace-nowrap">{c.currentLocation || '—'}</td>
                    <td className="px-4 py-3 text-[#334155] whitespace-nowrap">{c.projectProposed || '—'}</td>
                    <td className="px-4 py-3 text-[#991B1B] max-w-xs truncate">
                      {c.closureReason}
                    </td>
                    <td className="px-4 py-3 font-semibold text-[#475569] whitespace-nowrap">
                      {c.isReopened ? 'Reopened' : c.finalStatus || 'Closed'}
                    </td>
                    <td className="px-4 py-3 whitespace-nowrap">
                      <a
                        href={buildCandidateFolderProtocolUrl(
                          buildRejectedCandidateFolderPath(c.department, c.name)
                        )}
                        onClick={(e) => e.stopPropagation()}
                        title={`Open Rejected Candidates folder: ${buildRejectedCandidateFolderPath(
                          c.department,
                          c.name
                        )}`}
                        className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] rounded"
                      >
                        <FolderOpen className="w-3 h-3" />
                        <span>Open</span>
                      </a>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </ScrollableTableWrapper>
      </div>

      {/* Closed Applicant Detail & Reopen Modal */}
      {selected && (
        <div
          className="fixed inset-0 z-50 bg-[#1E1E22]/65 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-3xl bg-white border border-[#E3E3E3] rounded-xl shadow-2xl my-auto flex flex-col max-h-[90vh] overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E3E3E3] flex items-start justify-between gap-4">
              <div>
                <p className="text-[11px] font-mono text-[#991B1B]">
                  Closed Applicant · Closed by {selected.closedByName || 'HR'}{' '}
                  {selected.closedAt ? `on ${new Date(selected.closedAt).toLocaleString()}` : ''}
                </p>
                <h3 className="font-display text-lg font-bold text-[#111111] mt-0.5">
                  {selected.name}
                </h3>
                <p className="text-xs text-[#646469]">
                  {selected.department} · {selected.positionDisc} · {selected.nationality} ·{' '}
                  {selected.currentLocation || 'Location N/A'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                aria-label="Close applicant detail"
                className="p-2 text-[#646469] hover:text-[#111111] rounded-lg cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {(() => {
              const rejectedPath = buildRejectedCandidateFolderPath(
                selected.department,
                selected.name
              );
              const mobPath = buildCandidateFolderPath(selected.department, selected.name);
              const openUrl = buildCandidateFolderProtocolUrl(rejectedPath);
              const transferUrl = buildCandidateFolderTransferProtocolUrl({
                fromPath: mobPath,
                toPath: rejectedPath,
              });
              return (
                <div className="px-6 py-2.5 bg-[#FEF2F2] border-b border-[#FECACA] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="flex items-center gap-2 min-w-0">
                    <FolderOpen className="w-4 h-4 text-[#991B1B] shrink-0" />
                    <span className="font-semibold text-[#991B1B] shrink-0">Rejected Folder:</span>
                    <code
                      title={rejectedPath}
                      className="px-2 py-0.5 bg-white border border-[#FECACA] rounded font-mono text-[11px] text-[#111111] truncate max-w-[390px]"
                    >
                      {rejectedPath}
                    </code>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                    <a
                      href={openUrl}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded"
                    >
                      <ExternalLink className="w-3 h-3" />
                      Open Folder
                    </a>
                    <a
                      href={transferUrl}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#991B1B] bg-white hover:bg-[#FEE2E2] border border-[#FCA5A5] rounded"
                      title="Move candidate folder from 4. Mobilization to 6. Rejected Candidates in Windows Explorer"
                    >
                      Move from Mobilization
                    </a>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(rejectedPath).then(() => {
                          setCopiedFolderPath(true);
                          setTimeout(() => setCopiedFolderPath(false), 2000);
                          notify('success', `Copied path: ${rejectedPath}`);
                        });
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#323233] bg-white hover:bg-[#F6F6F6] border border-[#E3E3E3] rounded cursor-pointer"
                    >
                      {copiedFolderPath ? <Check className="w-3 h-3 text-[#15803D]" /> : <Copy className="w-3 h-3" />}
                      {copiedFolderPath ? 'Copied' : 'Copy Path'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(WINDOWS_FOLDER_OPENER_SETUP_COMMAND).then(() => {
                          setCopiedSetupCmd(true);
                          setTimeout(() => setCopiedSetupCmd(false), 2500);
                          notify(
                            'success',
                            'Copied 1-time Folder Opener & Transfer setup! Paste once in Windows PowerShell.'
                          );
                        });
                      }}
                      className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-semibold text-[#C84D00] hover:underline cursor-pointer"
                    >
                      {copiedSetupCmd ? 'Setup Copied' : 'Enable 1-Click Open'}
                    </button>
                  </div>
                </div>
              );
            })()}

            <div className="p-6 overflow-y-auto flex-1 space-y-5">
              <div className="p-4 bg-[#FEF2F2] border border-[#FECACA] rounded-lg text-xs">
                <p className="font-bold text-[#991B1B]">Closure Reason ({selected.finalStatus})</p>
                <p className="text-[#7F1D1D] mt-1">{selected.closureReason}</p>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs p-4 bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg">
                <div>
                  <p className="text-[#64748B]">Processing Agent</p>
                  <p className="font-semibold text-[#0F172A] mt-0.5">{selected.processingAgent || '—'}</p>
                </div>
                <div>
                  <p className="text-[#64748B]">Project Proposed</p>
                  <p className="font-semibold text-[#0F172A] mt-0.5">{selected.projectProposed || '—'}</p>
                </div>
                <div>
                  <p className="text-[#64748B]">Medical / Visa</p>
                  <p className="font-semibold text-[#0F172A] mt-0.5">
                    {selected.medicalStatus || '—'} / {selected.visaStatus || '—'}
                  </p>
                </div>
                <div>
                  <p className="text-[#64748B]">Days Passed</p>
                  <p className="font-mono font-semibold text-[#0F172A] mt-0.5">{selected.daysPassed}d</p>
                </div>
              </div>

              {selected.finalRemarks && (
                <div className="text-xs">
                  <p className="font-bold text-[#0F172A]">Final Remarks</p>
                  <p className="text-[#475569] mt-1 leading-relaxed">{selected.finalRemarks}</p>
                </div>
              )}

              {confirmReopen && (
                <div className="p-4 bg-[#FFF4ED] border border-[#FFD2B3] rounded-lg space-y-3">
                  <p className="text-xs font-bold text-[#7C2D12]">
                    Confirm Reopening to Underprocess
                  </p>
                  <p className="text-xs text-[#9A3412]">
                    Original mobilization information will be restored to Underprocess and this
                    reopening event will be permanently recorded in Activity Logs.
                  </p>
                  <input
                    type="text"
                    value={reopenNote}
                    onChange={(e) => setReopenNote(e.target.value)}
                    onBlur={(e) => {
                      const formatted = capitalizeUserTextOnCommit(e.target.value);
                      if (formatted !== e.target.value) setReopenNote(formatted);
                    }}
                    placeholder="Reason for reopening (e.g. Candidate re-confirmed availability)..."
                    className="w-full px-3 py-2 text-xs bg-white border border-[#FFD2B3] rounded-lg capitalize focus:outline-none focus:border-[#FF6900]"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setConfirmReopen(false)}
                      className="px-3 py-1.5 text-xs text-[#323233] bg-white border border-[#E3E3E3] rounded-lg cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      disabled={reopening}
                      onClick={() => void handleConfirmReopen()}
                      className="px-4 py-1.5 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] disabled:opacity-50 rounded-lg cursor-pointer"
                    >
                      {reopening ? 'Reopening...' : 'Confirm Reopen'}
                    </button>
                  </div>
                </div>
              )}

              <div>
                <div className="flex items-center gap-1.5 text-xs font-bold text-[#111111] mb-2">
                  <Clock className="w-3.5 h-3.5 text-[#C84D00]" />
                  Candidate History
                </div>
                {history.length === 0 ? (
                  <p className="text-xs text-[#646469]">No historical log entries.</p>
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

            <div className="px-6 py-4 border-t border-[#E3E3E3] bg-[#F6F6F6] flex items-center justify-between gap-3">
              <div>
                {permissions.canReopenCandidate && !selected.isReopened && (
                  <button
                    type="button"
                    onClick={() => setConfirmReopen((v) => !v)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] rounded-lg cursor-pointer"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    Reopen Applicant
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setSelected(null)}
                className="px-4 py-2 text-xs font-semibold text-[#646469] cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
