import { useMemo, useState } from 'react';
import {
  BellRing,
  Building2,
  CheckCircle2,
  Clock,
  FileCheck2,
  MessageSquarePlus,
  Send,
} from 'lucide-react';
import { isDepartmentOnlyUserProfile } from '../config/departmentModules';
import { useAppData } from '../context/AppDataContext';
import { DEPARTMENT_DIRECTORY_SEED } from '../data/departmentDirectorySeed';
import { sendEmployeeRequestFollowUp } from '../services/firestoreService';
import type { EmployeeRequestRecord, EmployeeRequestStatus } from '../types/mobilization';
import { matchesDepartmentScope } from '../utils/textFormat';

interface DepartmentStatusTrackerProps {
  onSelectRequest: (requestId: string) => void;
}

function formatDateShort(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const hours24 = d.getHours();
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 || 12;
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${d.getDate()} ${months[d.getMonth()]} ${d.getFullYear()}, ${hours12}:${minutes} ${period}`;
}

function toLocalDateTimeInputValue(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function statusMeta(status: EmployeeRequestStatus): {
  label: string;
  text: string;
  stepIndex: number;
} {
  switch (status) {
    case 'Pending Department Review':
      return { label: 'Pending Dept Review', text: 'text-amber-800', stepIndex: 1 };
    case 'Sent to Concerned Department':
      return { label: 'Sent to Concerned Dept', text: 'text-[#C24E00]', stepIndex: 2 };
    case 'In Progress':
      return { label: 'On Process', text: 'text-blue-800', stepIndex: 2 };
    case 'Revise Requested':
      return { label: 'Revise Requested', text: 'text-orange-700', stepIndex: 1 };
    case 'Returned to Department (Done)':
      return { label: 'Returned to Dept (Done)', text: 'text-teal-800', stepIndex: 3 };
    case 'Completed':
      return { label: 'Completed', text: 'text-emerald-800', stepIndex: 4 };
    case 'Rejected':
      return { label: 'Rejected', text: 'text-red-700', stepIndex: 0 };
  }
}

export function DepartmentStatusTracker({ onSelectRequest }: DepartmentStatusTrackerProps) {
  const {
    profile,
    permissions,
    employeeRequests,
    departmentDirectory,
    requestFormTemplates,
    notify,
  } = useAppData();

  // Official departments from the Department Nav directory first, plus any on existing requests/forms
  const allDepartments = useMemo(() => {
    const list: string[] = [];
    const seen = new Set<string>();
    const addDept = (raw: string) => {
      const name = raw.trim();
      if (name && !seen.has(name.toLowerCase())) {
        seen.add(name.toLowerCase());
        list.push(name);
      }
    };
    const dir =
      departmentDirectory.length > 0 ? departmentDirectory : DEPARTMENT_DIRECTORY_SEED;
    dir.forEach((c) => addDept(c.department));
    employeeRequests.forEach((r) => {
      addDept(r.employeeDepartment);
      addDept(r.concernedDepartment);
      addDept(r.requestedServiceDepartment);
    });
    requestFormTemplates.forEach((t) => addDept(t.ownerDepartment));
    return list;
  }, [employeeRequests, requestFormTemplates, departmentDirectory]);

  const isDepartmentOnlyUser = isDepartmentOnlyUserProfile(profile);
  const userDept = (profile?.department || '').trim();

  // Default to 'ALL' for Recruitment owner; locked to userDept for department users
  const [selectedDept, setSelectedDept] = useState<string>('ALL');
  const [viewMode, setViewMode] = useState<'outgoing' | 'incoming'>('outgoing');
  const [followUpRowId, setFollowUpRowId] = useState<string | null>(null);
  const [followUpNote, setFollowUpNote] = useState('');
  const [followUpDateTime, setFollowUpDateTime] = useState(() => toLocalDateTimeInputValue());
  const [sendingFollowUp, setSendingFollowUp] = useState(false);

  const effectiveDept = isDepartmentOnlyUser && userDept ? userDept : selectedDept;

  // Departments that have active requests for quick chips
  const activeDeptCounts = useMemo(() => {
    const map = new Map<string, number>();
    employeeRequests.forEach((r) => {
      const key =
        viewMode === 'outgoing'
          ? r.employeeDepartment.trim()
          : (r.concernedDepartment || r.requestedServiceDepartment).trim();
      if (key) map.set(key, (map.get(key) || 0) + 1);
    });
    return Array.from(map.entries()).sort((a, b) => b[1] - a[1]);
  }, [employeeRequests, viewMode]);

  const scopedRequests = useMemo(() => {
    return employeeRequests.filter((r) => {
      if (effectiveDept === 'ALL') return true;
      if (viewMode === 'outgoing') {
        return matchesDepartmentScope(r.employeeDepartment, effectiveDept);
      }
      return (
        matchesDepartmentScope(r.concernedDepartment, effectiveDept) ||
        (!r.concernedDepartment &&
          matchesDepartmentScope(r.requestedServiceDepartment, effectiveDept))
      );
    });
  }, [employeeRequests, effectiveDept, viewMode]);

  const stats = useMemo(() => {
    let pendingDept = 0;
    let reviseRequested = 0;
    let withConcerned = 0;
    let returnedDone = 0;
    let completed = 0;
    let followedUp = 0;
    for (const r of scopedRequests) {
      if (r.status === 'Pending Department Review') pendingDept++;
      else if (r.status === 'Revise Requested') reviseRequested++;
      else if (r.status === 'Sent to Concerned Department' || r.status === 'In Progress') {
        withConcerned++;
      } else if (r.status === 'Returned to Department (Done)') returnedDone++;
      else if (r.status === 'Completed') completed++;
      if ((r.followUpCount || 0) > 0) followedUp++;
    }
    return { pendingDept, reviseRequested, withConcerned, returnedDone, completed, followedUp };
  }, [scopedRequests]);

  const handleSendFollowUp = async (req: EmployeeRequestRecord) => {
    if (!profile) return;
    const targetDept = req.concernedDepartment || req.requestedServiceDepartment || 'Concerned Dept';
    const note =
      followUpNote.trim() ||
      `${req.employeeDepartment} following up on ${req.formTitle || req.requestType} (${req.requestCode}) — please advise current status.`;
    const followUpAtIso = followUpDateTime
      ? new Date(followUpDateTime).toISOString()
      : new Date().toISOString();
    setSendingFollowUp(true);
    try {
      await sendEmployeeRequestFollowUp(profile, req, note, undefined, followUpAtIso);
      setFollowUpRowId(null);
      setFollowUpNote('');
      setFollowUpDateTime(toLocalDateTimeInputValue());
      notify(
        'success',
        `Follow-up recorded (${req.employeeDepartment} → ${targetDept}) at ${formatDateShort(followUpAtIso)}.`
      );
    } catch (err) {
      notify('error', err instanceof Error ? err.message : 'Unable to send follow-up.');
    } finally {
      setSendingFollowUp(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* Department Selector & Mode Switch */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div>
            <h3 className="font-display text-base font-bold text-[#1E1E22]">
              {isDepartmentOnlyUser && userDept
                ? `${userDept} Request Status & Follow-Up Board`
                : 'Department Request Status & Follow-Up Board'}
            </h3>
            <p className="text-xs text-[#616164] mt-0.5">
              {isDepartmentOnlyUser && userDept
                ? `Track requests filed by ${userDept} or assigned to ${userDept} as the concerned department, and send follow-up reminders directly.`
                : 'Track every request submitted by a department (e.g. TSS), see live progress inside Admin / HR / Concerned Department, and send follow-up reminders directly.'}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg p-0.5">
              <button
                type="button"
                onClick={() => setViewMode('outgoing')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                  viewMode === 'outgoing'
                    ? 'bg-[#1E1E22] text-white'
                    : 'text-[#555558] hover:text-[#1E1E22]'
                }`}
              >
                {isDepartmentOnlyUser && userDept ? `Filed By ${userDept}` : 'Filed By Department'}
              </button>
              <button
                type="button"
                onClick={() => setViewMode('incoming')}
                className={`px-3 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                  viewMode === 'incoming'
                    ? 'bg-[#1E1E22] text-white'
                    : 'text-[#555558] hover:text-[#1E1E22]'
                }`}
              >
                {isDepartmentOnlyUser && userDept
                  ? `Assigned To ${userDept}`
                  : 'Assigned To Concerned Dept'}
              </button>
            </div>

            {!isDepartmentOnlyUser && (
              <select
                value={selectedDept}
                onChange={(e) => setSelectedDept(e.target.value)}
                aria-label="Select Department"
                className="px-3 py-1.5 text-xs font-semibold bg-white border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
              >
                <option value="ALL">All Departments ({employeeRequests.length})</option>
                {allDepartments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Quick Active Department Chips (Recruitment Owner only) */}
        {!isDepartmentOnlyUser && activeDeptCounts.length > 0 && (
          <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-[#EFEFEF]">
            <span className="text-[11px] text-[#746661] mr-1">
              {viewMode === 'outgoing' ? 'Departments with requests:' : 'Concerned departments:'}
            </span>
            <button
              type="button"
              onClick={() => setSelectedDept('ALL')}
              className={`px-2.5 py-1 text-[11px] font-semibold rounded-md border cursor-pointer ${
                selectedDept === 'ALL'
                  ? 'bg-[#1E1E22] text-white border-[#1E1E22]'
                  : 'bg-[#FAFAFA] text-[#323233] border-[#E3E3E3] hover:bg-[#F2F2F2]'
              }`}
            >
              All
            </button>
            {activeDeptCounts.map(([dept, count]) => (
              <button
                key={dept}
                type="button"
                onClick={() => setSelectedDept(dept)}
                className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold rounded-md border cursor-pointer ${
                  selectedDept.toLowerCase() === dept.toLowerCase()
                    ? 'bg-[#FF6900] text-white border-[#FF6900]'
                    : 'bg-[#FAFAFA] text-[#323233] border-[#E3E3E3] hover:bg-[#F2F2F2]'
                }`}
              >
                <Building2 className="w-3 h-3" />
                {dept} ({count})
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Department KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white border border-[#E3E3E3] rounded-xl px-4 py-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#746661]">
            Pending / Revise
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="font-mono tabular-nums text-2xl font-bold text-[#1E1E22]">
              {stats.pendingDept + stats.reviseRequested}
            </span>
            {stats.reviseRequested > 0 && (
              <span className="text-[11px] font-semibold text-orange-700">
                {stats.reviseRequested} revise
              </span>
            )}
          </div>
        </div>
        <div className="bg-white border border-[#E3E3E3] rounded-xl px-4 py-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[#746661]">
            With Concerned Dept
          </div>
          <div className="mt-1 flex items-baseline justify-between">
            <span className="font-mono tabular-nums text-2xl font-bold text-[#FF6900]">
              {stats.withConcerned}
            </span>
            {stats.followedUp > 0 && (
              <span className="text-[11px] font-semibold text-amber-700">
                {stats.followedUp} followed up
              </span>
            )}
          </div>
        </div>
        <div className="bg-white border border-[#E3E3E3] rounded-xl px-4 py-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-teal-800">
            Returned Done
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-[#1E1E22] mt-1">
            {stats.returnedDone}
          </div>
        </div>
        <div className="bg-white border border-[#E3E3E3] rounded-xl px-4 py-3">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-emerald-800">
            Completed / Closed
          </div>
          <div className="font-mono tabular-nums text-2xl font-bold text-[#1E1E22] mt-1">
            {stats.completed}
          </div>
        </div>
      </div>

      {/* Status & Follow-Up Table */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
        {scopedRequests.length === 0 ? (
          <div className="px-6 py-12 text-center">
            <FileCheck2 className="w-8 h-8 text-[#BDBDBD] mx-auto mb-2" />
            <div className="font-display text-sm font-bold text-[#1E1E22]">
              No requests found for {effectiveDept === 'ALL' ? 'any department' : effectiveDept}
            </div>
            <p className="text-xs text-[#616164] mt-1">
              Submitted employee requests will appear here with real-time department status and
              follow-up controls.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[#E3E3E3] bg-[#FAFAFA] text-[11px] font-semibold uppercase tracking-wider text-[#746661]">
                  <th className="py-3 px-4">Request &amp; Form</th>
                  <th className="py-3 px-4">Employee &amp; Dept</th>
                  <th className="py-3 px-4">Concerned Dept</th>
                  <th className="py-3 px-4">Live Status</th>
                  <th className="py-3 px-4">Follow-Up Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EFEFEF] text-xs">
                {scopedRequests.map((req) => {
                  const meta = statusMeta(req.status);
                  const canFollowUp =
                    req.status !== 'Completed' && req.status !== 'Rejected';
                  const targetDept =
                    req.concernedDepartment || req.requestedServiceDepartment || 'Concerned Dept';
                  const isComposing = followUpRowId === req.id;

                  return (
                    <tr key={req.id} className="hover:bg-[#FFF9F5] transition-colors">
                      <td className="py-3.5 px-4 align-top whitespace-nowrap">
                        <div className="font-mono tabular-nums font-bold text-[#1E1E22]">
                          {req.requestCode}
                        </div>
                        <div className="text-[11px] font-semibold text-[#FF6900] mt-0.5">
                          {req.formTitle || `${req.requestType} Form`}
                        </div>
                        <div className="text-[11px] text-[#746661] tabular-nums">
                          {formatDateShort(req.createdAt)}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        <div className="font-semibold text-[#1E1E22]">{req.employeeName}</div>
                        <div className="text-[11px] text-[#616164] mt-0.5">
                          Dept: <strong className="text-[#1E1E22]">{req.employeeDepartment}</strong>
                          {req.badgeNo ? ` · ID ${req.badgeNo}` : ''}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top">
                        <div
                          className={
                            req.concernedDepartment
                              ? 'font-semibold text-[#1E1E22]'
                              : 'text-[#746661] italic'
                          }
                        >
                          {req.concernedDepartment ||
                            (req.requestedServiceDepartment
                              ? `Pending → ${req.requestedServiceDepartment}`
                              : 'Pending Dept Approval')}
                        </div>
                        <div className="text-[11px] text-[#746661] mt-0.5">
                          {req.accommodationAssigned
                            ? `Result: ${req.accommodationAssigned}`
                            : req.assignedTo
                            ? `PIC: ${req.assignedTo}`
                            : req.status === 'Pending Department Review'
                            ? `Waiting ${req.employeeDepartment} approval`
                            : 'Awaiting update'}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 align-top max-w-[220px]">
                        <div className={`font-semibold whitespace-nowrap ${meta.text}`}>
                          {meta.label}
                        </div>
                        <div className="mt-1.5 flex items-center gap-1 w-28">
                          <span
                            className={`h-1 flex-1 rounded-full ${
                              req.status === 'Rejected' ? 'bg-red-300' : 'bg-[#1E1E22]'
                            }`}
                          />
                          <span
                            className={`h-1 flex-1 rounded-full ${
                              meta.stepIndex >= 2
                                ? 'bg-[#FF6900]'
                                : req.status === 'Revise Requested'
                                ? 'bg-orange-400'
                                : req.status === 'Pending Department Review'
                                ? 'bg-amber-400'
                                : 'bg-[#E3E3E3]'
                            }`}
                          />
                          <span
                            className={`h-1 flex-1 rounded-full ${
                              meta.stepIndex >= 3
                                ? 'bg-teal-600'
                                : req.status === 'In Progress'
                                ? 'bg-blue-500'
                                : 'bg-[#E3E3E3]'
                            }`}
                          />
                          <span
                            className={`h-1 flex-1 rounded-full ${
                              meta.stepIndex >= 4 ? 'bg-emerald-600' : 'bg-[#E3E3E3]'
                            }`}
                          />
                        </div>
                        {(() => {
                          const latest =
                            req.statusComments && req.statusComments.length > 0
                              ? req.statusComments[req.statusComments.length - 1]
                              : null;
                          const noteText = latest
                            ? `${latest.authorName}: ${latest.comment}`
                            : req.status === 'Revise Requested' && req.revisionNotes
                            ? req.revisionNotes
                            : '';
                          if (!noteText) return null;
                          return (
                            <div
                              className="text-[11px] text-[#616164] mt-1 line-clamp-2"
                              title={noteText}
                            >
                              {noteText}
                            </div>
                          );
                        })()}
                      </td>

                      <td className="py-3.5 px-4 align-top max-w-xs">
                        {(req.followUpCount || 0) > 0 ? (
                          <div className="space-y-1">
                            <div className="inline-flex items-center gap-1 font-semibold text-amber-800">
                              <BellRing className="w-3.5 h-3.5 text-[#FF6900]" />
                              Follow-Up #{req.followUpCount}
                              <span className="text-[10px] font-normal text-[#616164]">
                                ({req.employeeDepartment} → {targetDept})
                              </span>
                            </div>
                            <div className="text-[11px] font-mono font-semibold text-[#1E1E22] tabular-nums">
                              {formatDateShort(req.lastFollowUpAt)}
                            </div>
                            <div className="text-[11px] text-[#323233] line-clamp-2">
                              {req.lastFollowUpNote}
                            </div>
                            {req.followUpHistory && req.followUpHistory.length > 1 && (
                              <div className="text-[10px] text-[#746661]">
                                {req.followUpHistory.length} total recorded follow-ups · click Open
                                to view full log
                              </div>
                            )}
                          </div>
                        ) : req.status === 'Completed' ||
                          req.status === 'Returned to Department (Done)' ? (
                          <span className="inline-flex items-center gap-1 text-[11px] text-emerald-700 font-medium">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Fulfilled
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] text-[#746661]">
                            <Clock className="w-3.5 h-3.5" />
                            No follow-up yet
                          </span>
                        )}

                        {/* Inline Quick Follow-Up Composer */}
                        {isComposing && (
                          <div className="mt-2.5 p-2.5 bg-[#FFF8F2] border border-[#FFD8BD] rounded-lg space-y-2">
                            <div className="text-[11px] font-bold text-[#1E1E22]">
                              Record Follow-Up · {req.employeeDepartment} → {targetDept}
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#746661] mb-1">
                                Follow-Up Date &amp; Time
                              </label>
                              <input
                                type="datetime-local"
                                value={followUpDateTime}
                                onChange={(e) => setFollowUpDateTime(e.target.value)}
                                className="w-full px-2.5 py-1.5 text-xs font-mono bg-white border border-[#E3E3E3] rounded-md focus:outline-none focus:border-[#FF6900]"
                              />
                            </div>
                            <div>
                              <label className="block text-[10px] font-semibold uppercase tracking-wider text-[#746661] mb-1">
                                Follow-Up Note
                              </label>
                              <input
                                type="text"
                                value={followUpNote}
                                onChange={(e) => setFollowUpNote(e.target.value)}
                                placeholder={`Ask ${targetDept} for status update...`}
                                className="w-full px-2.5 py-1.5 text-xs bg-white border border-[#E3E3E3] rounded-md focus:outline-none focus:border-[#FF6900]"
                              />
                            </div>
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => {
                                  setFollowUpRowId(null);
                                  setFollowUpNote('');
                                }}
                                className="px-2 py-1 text-[11px] text-[#616164] cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                disabled={sendingFollowUp}
                                onClick={() => handleSendFollowUp(req)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-[#FF6900] hover:bg-[#E05A00] text-white rounded-md cursor-pointer"
                              >
                                <Send className="w-3 h-3" />
                                {sendingFollowUp ? 'Recording...' : 'Record Follow-Up'}
                              </button>
                            </div>
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 align-top text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          {canFollowUp && permissions.canEditCandidate && !isComposing && (
                            <button
                              type="button"
                              onClick={() => {
                                setFollowUpRowId(req.id);
                                setFollowUpNote('');
                                setFollowUpDateTime(toLocalDateTimeInputValue());
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold border border-[#FF6900] text-[#FF6900] hover:bg-[#FFF4EC] rounded-lg cursor-pointer"
                            >
                              <MessageSquarePlus className="w-3.5 h-3.5" />
                              Follow Up
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => onSelectRequest(req.id)}
                            className="px-3 py-1.5 text-xs font-semibold bg-[#1E1E22] hover:bg-[#323233] text-white rounded-lg cursor-pointer"
                          >
                            Open
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
