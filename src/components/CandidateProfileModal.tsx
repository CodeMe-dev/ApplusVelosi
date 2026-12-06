import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  ArrowRightCircle,
  Check,
  Clock,
  Copy,
  ExternalLink,
  FolderOpen,
  Save,
  UserMinus,
  X,
} from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { formatFriendlyFirestoreError } from '../firebase';
import {
  closeCandidateApplicant,
  createCandidate,
  fetchCandidateHistory,
  transferCandidateToNewlyJoined,
  updateCandidate,
} from '../services/firestoreService';
import {
  computeDaysPassed,
  deriveMobilizationStage,
  EMPTY_CANDIDATE_FIELDS,
  getCandidateOverdueAlerts,
  MOBILIZATION_STAGES,
  type CandidateBaseFields,
  type CandidateHistoryEntry,
  type CandidateRecord,
  type MasterDataCategory,
} from '../types/mobilization';
import {
  buildCandidateFolderPath,
  buildCandidateFolderProtocolUrl,
  WINDOWS_FOLDER_OPENER_SETUP_COMMAND,
} from '../utils/candidateFolder';

interface CandidateProfileModalProps {
  candidate: CandidateRecord | null; // null = Add new candidate
  onClose: () => void;
}

type TabKey = 'basic' | 'bi_medical' | 'visa_travel' | 'status' | 'history';

export function CandidateProfileModal({ candidate, onClose }: CandidateProfileModalProps) {
  const {
    profile,
    permissions,
    criticalPositions,
    settings,
    getDropdownOptions,
    notify,
  } = useAppData();

  const isEditing = Boolean(candidate);
  const canEdit = isEditing ? permissions.canEditCandidate : permissions.canCreateCandidate;

  const [activeTab, setActiveTab] = useState<TabKey>('basic');
  const [form, setForm] = useState<CandidateBaseFields>(
    candidate ? { ...EMPTY_CANDIDATE_FIELDS, ...candidate } : { ...EMPTY_CANDIDATE_FIELDS }
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [history, setHistory] = useState<CandidateHistoryEntry[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Controlled Transfer Confirmation State
  const [showTransferConfirm, setShowTransferConfirm] = useState(false);
  const [transferJoinedDate, setTransferJoinedDate] = useState(
    candidate?.joinedDate || new Date().toISOString().slice(0, 10)
  );
  const [transferOutstandingDocs, setTransferOutstandingDocs] = useState('');
  const [transferStatus, setTransferStatus] = useState('Joined');
  const [transferring, setTransferring] = useState(false);

  // Controlled Close Applicant Confirmation State
  const [showCloseConfirm, setShowCloseConfirm] = useState(false);
  const [closureReason, setClosureReason] = useState('');
  const [closureFinalStatus, setClosureFinalStatus] = useState('Backed Out');
  const [closing, setClosing] = useState(false);
  const [copiedFolderPath, setCopiedFolderPath] = useState(false);
  const [copiedSetupCmd, setCopiedSetupCmd] = useState(false);

  const candidateFolderPath = useMemo(
    () => buildCandidateFolderPath(form.department, form.name),
    [form.department, form.name]
  );

  const candidateFolderProtocolUrl = useMemo(
    () => buildCandidateFolderProtocolUrl(candidateFolderPath),
    [candidateFolderPath]
  );

  async function handleCopyFolderPath() {
    try {
      await navigator.clipboard.writeText(candidateFolderPath);
      setCopiedFolderPath(true);
      setTimeout(() => setCopiedFolderPath(false), 2000);
      notify('success', `Copied path: ${candidateFolderPath}`);
    } catch {
      notify('error', `Clipboard blocked. Path: ${candidateFolderPath}`);
    }
  }

  async function handleCopySetupCommand() {
    try {
      await navigator.clipboard.writeText(WINDOWS_FOLDER_OPENER_SETUP_COMMAND);
      setCopiedSetupCmd(true);
      setTimeout(() => setCopiedSetupCmd(false), 2500);
      notify(
        'success',
        'Copied 1-time Folder Opener setup! Paste once in Windows PowerShell (Win + X → Terminal / PowerShell).'
      );
    } catch {
      notify('error', 'Clipboard access was blocked by the browser.');
    }
  }

  useEffect(() => {
    if (!candidate) return;
    setLoadingHistory(true);
    fetchCandidateHistory(candidate.id)
      .then(setHistory)
      .catch(() => {})
      .finally(() => setLoadingHistory(false));
  }, [candidate]);

  function updateField<K extends keyof CandidateBaseFields>(
    key: K,
    value: CandidateBaseFields[K]
  ) {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === 'interviewResultSentDate') {
        next.daysPassed = computeDaysPassed(String(value), prev.daysPassed);
      }
      if (key !== 'currentStage') {
        next.currentStage = deriveMobilizationStage(next);
      }
      return next;
    });
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!profile || !canEdit) return;
    if (!form.name.trim()) {
      setError('Candidate Name is required.');
      setActiveTab('basic');
      return;
    }
    if (!form.department.trim()) {
      setError('Department is required.');
      setActiveTab('basic');
      return;
    }

    setError(null);
    setSaving(true);
    try {
      if (isEditing && candidate) {
        await updateCandidate(profile, candidate, form);
        notify('success', `Updated candidate record for ${form.name}.`);
      } else {
        await createCandidate(profile, form);
        notify('success', `Registered ${form.name} in Underprocess.`);
      }
      onClose();
    } catch (err) {
      setError(formatFriendlyFirestoreError(err));
    } finally {
      setSaving(false);
    }
  }

  async function handleConfirmTransfer() {
    if (!profile || !candidate) return;
    if (!transferJoinedDate.trim()) {
      setError('Actual Joining Date is required to transfer to Newly Joined.');
      return;
    }
    setError(null);
    setTransferring(true);
    try {
      await transferCandidateToNewlyJoined(profile, candidate, {
        joinedDate: transferJoinedDate.trim(),
        outstandingDocs: transferOutstandingDocs.trim(),
        status: transferStatus,
        finalStatus: 'Joined',
      });
      notify('success', `${candidate.name} has been transferred to Newly Joined.`);
      onClose();
    } catch (err) {
      setError(formatFriendlyFirestoreError(err));
    } finally {
      setTransferring(false);
    }
  }

  async function handleConfirmClose() {
    if (!profile || !candidate) return;
    if (!closureReason.trim()) {
      setError('Please enter a closure reason before moving to Closed Applicant.');
      return;
    }
    setError(null);
    setClosing(true);
    try {
      await closeCandidateApplicant(profile, candidate, closureReason.trim(), closureFinalStatus);
      notify('success', `${candidate.name} moved to Closed Applicant.`);
      onClose();
    } catch (err) {
      setError(formatFriendlyFirestoreError(err));
    } finally {
      setClosing(false);
    }
  }

  function renderSelectOrText(
    label: string,
    field: keyof CandidateBaseFields,
    category: MasterDataCategory,
    required = false
  ) {
    const val = String(form[field] ?? '');
    const options = getDropdownOptions(category, val);
    return (
      <div>
        <label className="block text-[11px] font-semibold text-[#334155] mb-1">
          {label} {required && <span className="text-[#DC2626]">*</span>}
        </label>
        {options.length > 0 ? (
          <select
            disabled={!canEdit}
            required={required}
            value={val}
            onChange={(e) => updateField(field, e.target.value as never)}
            className="w-full px-3 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#1D4ED8] disabled:bg-[#F8FAFC]"
          >
            <option value="">Select {label}...</option>
            {options.map((opt) => (
              <option key={opt} value={opt}>
                {opt}
              </option>
            ))}
          </select>
        ) : (
          <input
            type="text"
            disabled={!canEdit}
            required={required}
            value={val}
            onChange={(e) => updateField(field, e.target.value as never)}
            placeholder={`Enter ${label}`}
            className="w-full px-3 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#1D4ED8] disabled:bg-[#F8FAFC]"
          />
        )}
      </div>
    );
  }

  function renderInput(
    label: string,
    field: keyof CandidateBaseFields,
    type: 'text' | 'date' | 'number' = 'text',
    required = false
  ) {
    const val = form[field];
    return (
      <div>
        <label className="block text-[11px] font-semibold text-[#334155] mb-1">
          {label} {required && <span className="text-[#DC2626]">*</span>}
        </label>
        <input
          type={type}
          disabled={!canEdit}
          required={required}
          value={type === 'number' ? Number(val ?? 0) : String(val ?? '')}
          onChange={(e) =>
            updateField(
              field,
              (type === 'number' ? Number(e.target.value) : e.target.value) as never
            )
          }
          className="w-full px-3 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#1D4ED8] disabled:bg-[#F8FAFC] tabular-nums"
        />
      </div>
    );
  }

  const alerts = isEditing ? getCandidateOverdueAlerts(form, settings.overdueDaysThreshold) : [];

  return (
    <div
      className="fixed inset-0 z-50 bg-[#0B1629]/60 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="candidate-modal-title"
    >
      <div className="w-full max-w-5xl bg-white border border-[#DCE2EC] rounded-xl shadow-2xl my-auto flex flex-col max-h-[92vh] overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 border-b border-[#DCE2EC] flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-[11px] font-mono text-[#64748B] tabular-nums">
              {isEditing && candidate
                ? `ID: ${candidate.id} · SALT: ${form.salt || 'Pending'} · Days Passed: ${computeDaysPassed(form.interviewResultSentDate, form.daysPassed)}`
                : 'New Candidate Registration — Underprocess'}
            </p>
            <h2
              id="candidate-modal-title"
              className="font-display text-lg font-bold text-[#0F172A] mt-0.5 truncate"
            >
              {isEditing ? form.name || 'Candidate Profile' : 'Register Candidate'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close candidate modal"
            className="p-2 text-[#64748B] hover:text-[#0F172A] hover:bg-[#F1F5F9] rounded-lg cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Alerts Bar */}
        {alerts.length > 0 && (
          <div className="px-6 py-2.5 bg-[#FFFBEB] border-b border-[#FDE68A] flex items-center gap-2 text-xs text-[#92400E]">
            <AlertTriangle className="w-4 h-4 shrink-0 text-[#D97706]" />
            <span>
              <strong>Processing Alerts:</strong> {alerts.join(' · ')}
            </span>
          </div>
        )}

        {/* Candidate HR Folder Location Strip */}
        <div className="px-6 py-2.5 bg-[#EFF6FF]/70 border-b border-[#BFDBFE] flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex items-center gap-2 min-w-0">
            <FolderOpen className="w-4 h-4 text-[#1D4ED8] shrink-0" />
            <span className="font-semibold text-[#1E3A8A] shrink-0">Candidate Folder:</span>
            <code
              title={candidateFolderPath}
              className="px-2 py-0.5 bg-white border border-[#BFDBFE] rounded font-mono text-[11px] text-[#0F172A] truncate max-w-[460px]"
            >
              {candidateFolderPath}
            </code>
          </div>
          <div className="flex flex-wrap items-center gap-1.5 shrink-0">
            <a
              href={candidateFolderProtocolUrl}
              className="inline-flex items-center gap-1 px-3 py-1 text-[11px] font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded"
              title={`Open directly in Windows File Explorer: ${candidateFolderPath}`}
            >
              <ExternalLink className="w-3 h-3" />
              Open Folder
            </a>
            <button
              type="button"
              onClick={() => void handleCopyFolderPath()}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-semibold text-[#334155] bg-white hover:bg-[#F1F5F9] border border-[#CBD5E1] rounded cursor-pointer"
            >
              {copiedFolderPath ? <Check className="w-3 h-3 text-[#15803D]" /> : <Copy className="w-3 h-3" />}
              {copiedFolderPath ? 'Copied' : 'Copy Path'}
            </button>
            <button
              type="button"
              onClick={() => void handleCopySetupCommand()}
              className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium text-[#1D4ED8] hover:underline cursor-pointer"
              title="Run once in Windows PowerShell (no admin needed) so Open Folder launches Windows File Explorer in 1 click"
            >
              {copiedSetupCmd ? 'Setup Copied (Paste in PowerShell)' : 'First time? Enable 1-Click Open'}
            </button>
          </div>
        </div>

        {/* Tabs */}
        <div className="px-6 py-2.5 bg-[#F8FAFC] border-b border-[#DCE2EC] flex items-center gap-1.5 overflow-x-auto">
          {(
            [
              { key: 'basic', label: 'Basic & Sourcing' },
              { key: 'bi_medical', label: 'BI, Medical & Attestation' },
              { key: 'visa_travel', label: 'Biometric, Visa & Travel' },
              { key: 'status', label: 'E-Learning, Status & Remarks' },
              ...(isEditing ? [{ key: 'history' as TabKey, label: `History (${history.length})` }] : []),
            ] as Array<{ key: TabKey; label: string }>
          ).map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setActiveTab(t.key)}
              className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === t.key
                  ? 'bg-[#0F1E36] text-white'
                  : 'text-[#475569] hover:bg-[#E2E8F0] hover:text-[#0F172A]'
              }`}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1 space-y-5">
          {error && (
            <div
              role="alert"
              className="p-3 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-xs text-[#991B1B]"
            >
              {error}
            </div>
          )}

          {/* Controlled Transfer Confirmation Panel */}
          {showTransferConfirm && candidate && (
            <div className="p-5 bg-[#F0FDF4] border border-[#BBF7D0] rounded-xl space-y-4">
              <div>
                <p className="text-xs font-bold text-[#166534]">
                  Confirm Controlled Transfer to Newly Joined
                </p>
                <p className="text-xs text-[#15803D] mt-1">
                  This atomic action preserves all existing processing history, prevents duplicate
                  entries, logs your user ID & timestamp, and transitions {candidate.name} to Newly
                  Joined.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#166534] mb-1">
                    Actual Joined Date *
                  </label>
                  <input
                    type="date"
                    required
                    value={transferJoinedDate}
                    onChange={(e) => setTransferJoinedDate(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#86EFAC] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#166534] mb-1">
                    Employee Status
                  </label>
                  <input
                    type="text"
                    value={transferStatus}
                    onChange={(e) => setTransferStatus(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#86EFAC] rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-semibold text-[#166534] mb-1">
                    Outstanding Documentation
                  </label>
                  <input
                    type="text"
                    value={transferOutstandingDocs}
                    onChange={(e) => setTransferOutstandingDocs(e.target.value)}
                    placeholder="e.g. Iqama copy pending"
                    className="w-full px-3 py-2 text-xs bg-white border border-[#86EFAC] rounded-lg"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowTransferConfirm(false)}
                  className="px-3.5 py-1.5 text-xs font-medium text-[#334155] bg-white border border-[#CBD5E1] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={transferring}
                  onClick={() => void handleConfirmTransfer()}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-[#16A34A] hover:bg-[#15803D] disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {transferring ? 'Transferring...' : 'Confirm Transfer to Newly Joined'}
                </button>
              </div>
            </div>
          )}

          {/* Controlled Close Applicant Panel */}
          {showCloseConfirm && candidate && (
            <div className="p-5 bg-[#FEF2F2] border border-[#FECACA] rounded-xl space-y-4">
              <div>
                <p className="text-xs font-bold text-[#991B1B]">
                  Confirm Move to Closed Applicant
                </p>
                <p className="text-xs text-[#B91C1C] mt-1">
                  The record will NOT be permanently deleted. It will be archived under Closed
                  Applicant and can be reopened later by an authorized Manager or Administrator.
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-[#991B1B] mb-1">
                    Final Closure Status
                  </label>
                  <select
                    value={closureFinalStatus}
                    onChange={(e) => setClosureFinalStatus(e.target.value)}
                    className="w-full px-3 py-2 text-xs bg-white border border-[#FCA5A5] rounded-lg"
                  >
                    <option value="Backed Out">Backed Out</option>
                    <option value="Rejected">Rejected</option>
                    <option value="Medical Unfit">Medical Unfit</option>
                    <option value="Offer Declined">Offer Declined</option>
                    <option value="Position Cancelled">Position Cancelled</option>
                    <option value="Closed">Closed</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-semibold text-[#991B1B] mb-1">
                    Closure Reason *
                  </label>
                  <input
                    type="text"
                    required
                    value={closureReason}
                    onChange={(e) => setClosureReason(e.target.value)}
                    placeholder="Specify detailed reason for closing this applicant..."
                    className="w-full px-3 py-2 text-xs bg-white border border-[#FCA5A5] rounded-lg"
                  />
                </div>
              </div>
              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowCloseConfirm(false)}
                  className="px-3.5 py-1.5 text-xs font-medium text-[#334155] bg-white border border-[#CBD5E1] rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={closing}
                  onClick={() => void handleConfirmClose()}
                  className="px-4 py-1.5 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] disabled:opacity-50 rounded-lg cursor-pointer"
                >
                  {closing ? 'Closing...' : 'Confirm Close Applicant'}
                </button>
              </div>
            </div>
          )}

          {activeTab === 'history' ? (
            <div className="space-y-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-[#0F172A]">
                <Clock className="w-4 h-4 text-[#1D4ED8]" />
                Immutable Candidate Processing Timeline
              </div>
              {loadingHistory ? (
                <p className="text-xs text-[#64748B] py-6">Loading processing history...</p>
              ) : history.length === 0 ? (
                <p className="text-xs text-[#64748B] py-6">
                  No historical events logged for this candidate yet.
                </p>
              ) : (
                <div className="divide-y divide-[#E2E8F0] border border-[#DCE2EC] rounded-lg">
                  {history.map((h) => (
                    <div key={h.id} className="p-3.5">
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-[#0F172A]">{h.eventType}</span>
                        <span className="font-mono text-[11px] text-[#64748B] tabular-nums">
                          {h.createdAt ? new Date(h.createdAt).toLocaleString() : '—'}
                        </span>
                      </div>
                      <p className="text-xs text-[#475569] mt-1">{h.summary}</p>
                      <p className="text-[11px] text-[#64748B] mt-1">
                        By {h.performedByName || h.performedBy}
                        {h.fromModule && h.toModule ? ` · ${h.fromModule} → ${h.toModule}` : ''}
                      </p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          ) : (
            <form id="candidate-profile-form" onSubmit={handleSubmit} className="space-y-4">
              {activeTab === 'basic' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {renderInput('Sr. No', 'srNo', 'number')}
                  {renderInput('Candidate Name', 'name', 'text', true)}
                  {renderSelectOrText('Nationality', 'nationality', 'nationalities')}
                  {renderSelectOrText('Discipline', 'discipline', 'disciplines')}
                  {renderSelectOrText('Department', 'department', 'departments', true)}
                  {renderSelectOrText('Position Disc', 'positionDisc', 'positions')}
                  {renderInput('SALT Number', 'salt')}
                  {renderInput('Current Location', 'currentLocation')}
                  {renderSelectOrText('Source', 'source', 'sources')}
                  {renderSelectOrText('Process Method', 'processMethod', 'process_methods')}
                  {renderSelectOrText('Processing Agent', 'processingAgent', 'processing_agents')}
                  {renderSelectOrText('Project Proposed', 'projectProposed', 'projects')}
                  {renderSelectOrText('Driving License', 'drivingLicense', 'driving_license')}

                  <div className="sm:col-span-2">
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                      Linked Critical Position Requirement
                    </label>
                    <select
                      disabled={!canEdit}
                      value={form.criticalPositionId}
                      onChange={(e) => updateField('criticalPositionId', e.target.value)}
                      className="w-full px-3 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#1D4ED8] disabled:bg-[#F8FAFC]"
                    >
                      <option value="">Not linked to a Critical Position</option>
                      {criticalPositions.map((pos) => (
                        <option key={pos.id} value={pos.id}>
                          {pos.position} — {pos.department} ({pos.project || 'General'} · Bal{' '}
                          {pos.balance})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              )}

              {activeTab === 'bi_medical' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {renderInput(
                    'Interview Result Sent to Candidate / SRACO',
                    'interviewResultSentDate',
                    'date'
                  )}
                  {renderInput('No. of Days Passed', 'daysPassed', 'number')}
                  {renderSelectOrText('BI Status', 'biStatus', 'bi_status')}
                  {renderInput('BI Date Paid', 'biDatePaid', 'date')}
                  {renderInput('Medical Test Date', 'medicalTestDate', 'date')}
                  {renderSelectOrText('Medical Status', 'medicalStatus', 'medical_status')}
                  {renderSelectOrText('Medical Result', 'medicalResult', 'medical_result')}
                  {renderSelectOrText(
                    'Job Offer Attestation',
                    'jobOfferAttestation',
                    'job_offer_attestation'
                  )}
                  {renderSelectOrText(
                    'Degree/Diploma Attestation / Apostille',
                    'degreeAttestation',
                    'apostille_status'
                  )}
                </div>
              )}

              {activeTab === 'visa_travel' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  {renderSelectOrText('Biometric', 'biometric', 'biometric_status')}
                  {renderInput('Biometric Date', 'biometricDate', 'date')}
                  {renderSelectOrText('Biometric Done', 'biometricDone', 'biometric_status')}
                  {renderSelectOrText('Skill Test', 'skillTest', 'skill_test')}
                  {renderInput(
                    'Passport Submitted to Saudi Consulate',
                    'passportSubmittedConsulate'
                  )}
                  {renderSelectOrText('Visa Status', 'visaStatus', 'visa_status')}
                  {renderInput('Visa Stamped Date', 'visaStampedDate', 'date')}
                  {renderSelectOrText('OEC Clearance', 'oecClearance', 'oec_clearance')}
                  {renderSelectOrText(
                    'Immigration Clearance',
                    'immigrationClearance',
                    'immigration_clearance'
                  )}
                  {renderInput('Passport Dispatch to Candidate', 'passportDispatchDate', 'date')}
                  {renderInput('Tentative Date of Travel', 'tentativeTravelDate', 'date')}
                </div>
              )}

              {activeTab === 'status' && (
                <div className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                    {renderInput('E-Learning Sent Date', 'eLearningSentDate', 'date')}
                    {renderSelectOrText('E-Learning Done', 'eLearningDone', 'elearning_status')}
                    <div>
                      <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                        Expected / Planned Joined Date
                      </label>
                      <input
                        type="date"
                        disabled={!canEdit}
                        value={form.joinedDate}
                        onChange={(e) => updateField('joinedDate', e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#1D4ED8] disabled:bg-[#F8FAFC]"
                      />
                      <p className="text-[10px] text-[#64748B] mt-1">
                        Entering a date does NOT auto-transfer to Newly Joined. Use Transfer button.
                      </p>
                    </div>

                    <div>
                      <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                        Current Processing Stage
                      </label>
                      <select
                        disabled={!canEdit}
                        value={form.currentStage}
                        onChange={(e) => updateField('currentStage', e.target.value)}
                        className="w-full px-3 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#1D4ED8] disabled:bg-[#F8FAFC]"
                      >
                        {MOBILIZATION_STAGES.map((st) => (
                          <option key={st} value={st}>
                            {st}
                          </option>
                        ))}
                      </select>
                    </div>

                    {renderSelectOrText('Final Status', 'finalStatus', 'final_status')}
                  </div>

                  <div>
                    <label className="block text-[11px] font-semibold text-[#334155] mb-1">
                      Final Remarks
                    </label>
                    <textarea
                      rows={4}
                      disabled={!canEdit}
                      value={form.finalRemarks}
                      onChange={(e) => updateField('finalRemarks', e.target.value)}
                      placeholder="Operational mobilization notes, embassy feedback, travel instructions..."
                      className="w-full px-3 py-2 text-xs bg-white border border-[#CBD5E1] rounded-lg focus:outline-none focus:border-[#1D4ED8] disabled:bg-[#F8FAFC]"
                    />
                  </div>
                </div>
              )}
            </form>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#DCE2EC] bg-[#F8FAFC] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            {isEditing && candidate?.recordStatus === 'Underprocess' && permissions.canTransferCandidate && (
              <button
                type="button"
                onClick={() => {
                  setShowCloseConfirm(false);
                  setShowTransferConfirm((s) => !s);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#166534] bg-[#F0FDF4] hover:bg-[#DCFCE7] border border-[#BBF7D0] rounded-lg cursor-pointer whitespace-nowrap"
              >
                <ArrowRightCircle className="w-3.5 h-3.5" />
                Transfer to Newly Joined
              </button>
            )}
            {isEditing && candidate?.recordStatus === 'Underprocess' && permissions.canCloseCandidate && (
              <button
                type="button"
                onClick={() => {
                  setShowTransferConfirm(false);
                  setShowCloseConfirm((s) => !s);
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-[#991B1B] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-lg cursor-pointer whitespace-nowrap"
              >
                <UserMinus className="w-3.5 h-3.5" />
                Close Applicant
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5 ml-auto">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-xs font-semibold text-[#475569] hover:text-[#0F172A] cursor-pointer"
            >
              Close
            </button>
            {canEdit && activeTab !== 'history' && (
              <button
                type="submit"
                form="candidate-profile-form"
                disabled={saving}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] disabled:opacity-50 rounded-lg transition-colors cursor-pointer"
              >
                <Save className="w-3.5 h-3.5" />
                {saving ? 'Saving...' : isEditing ? 'Save Updates' : 'Register Candidate'}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
