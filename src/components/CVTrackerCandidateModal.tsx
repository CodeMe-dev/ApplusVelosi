import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRightCircle,
  Ban,
  Briefcase,
  Building2,
  Calendar,
  Car,
  CheckCircle2,
  Clock,
  Eye,
  EyeOff,
  FileText,
  FolderOpen,
  Globe,
  GraduationCap,
  History,
  Link2,
  Loader2,
  Mail,
  Pencil,
  Phone,
  ShieldCheck,
  Trash2,
  Upload,
  UserCheck,
  X,
} from 'lucide-react';
import {
  isRecruitmentCvReviewPending,
  type CVLineupHistoryEntry,
  type CVTrackerEditSection,
  type CVTrackerRecord,
} from '../types/mobilization';
import type { CandidateDocSummary } from '../utils/localCandidateDocs';
import { parseDepartmentList } from '../utils/textFormat';
import { SmartDroplistControl } from './SmartDroplistControl';

interface CVTrackerCandidateModalProps {
  record: CVTrackerRecord | null;
  docInfo?: CandidateDocSummary;
  lineupEntries: CVLineupHistoryEntry[];
  isDepartmentOnlyUser: boolean;
  canEdit: boolean;
  canTransfer: boolean;
  canDelete?: boolean;
  canManageLineups?: boolean;
  isSubModalOpen?: boolean;
  cvReviewOptions?: string[];
  coordinatorOptions?: string[];
  onQuickUpdateCvReviewStatus?: (
    record: CVTrackerRecord,
    nextStatus: string,
    nextCoordinator?: string
  ) => Promise<void>;
  onClose: () => void;
  onViewResume: (record: CVTrackerRecord) => void;
  onOpenFolder: (record: CVTrackerRecord) => void;
  onEdit: (record: CVTrackerRecord, section?: CVTrackerEditSection | 'Lineup History') => void;
  onDelete?: (record: CVTrackerRecord) => Promise<void> | void;
  onManageLineups?: (record: CVTrackerRecord) => void;
  onHideProfile?: (record: CVTrackerRecord) => void;
  onReject?: (record: CVTrackerRecord) => void;
  onRequestMobilize?: (record: CVTrackerRecord) => void;
  onNavigateToUnderprocess?: (candidateId: string) => void;
}

function getStatusBadgeClass(value: string): string {
  const v = (value || '').trim().toLowerCase();
  if (!v) return 'bg-[#F6F6F6] text-[#646469] border-[#E3E3E3]';
  if (
    v.includes('accept') ||
    v.includes('shortlist') ||
    v.includes('pass') ||
    v.includes('select') ||
    v.includes('mobiliz') ||
    v.includes('yes') ||
    v.includes('hired') ||
    v.includes('approv') ||
    v.includes('suit')
  ) {
    return 'bg-[#F0FDF4] text-[#15803D] border-[#BBF7D0]';
  }
  if (
    v.includes('reject') ||
    v.includes('declin') ||
    v.includes('not suit') ||
    v.includes('back') ||
    v.includes('cancel') ||
    v.includes('fail') ||
    v.includes('no')
  ) {
    return 'bg-[#FEF2F2] text-[#B91C1C] border-[#FECACA]';
  }
  if (
    v.includes('pending') ||
    v.includes('sched') ||
    v.includes('hold') ||
    v.includes('review') ||
    v.includes('progress') ||
    v.includes('urgent') ||
    v.includes('high') ||
    v.includes('lined up')
  ) {
    return 'bg-[#FFF4ED] text-[#C84D00] border-[#FFD2B3]';
  }
  return 'bg-[#F1F5F9] text-[#334155] border-[#CBD5E1]';
}

function getInitials(name: string): string {
  const parts = (name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'CV';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function parseNumericAmount(raw: string): number {
  if (!raw) return 0;
  const cleaned = raw.replace(/[^0-9.-]/g, '');
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : 0;
}

function InfoRow({
  label,
  value,
  mono = false,
  badge = false,
}: {
  label: string;
  value?: string | number | null;
  mono?: boolean;
  badge?: boolean;
}) {
  const str = value === undefined || value === null ? '' : String(value).trim();
  return (
    <div className="flex flex-col gap-0.5 min-w-0">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
        {label}
      </span>
      {str ? (
        badge ? (
          <div>
            <span
              className={`inline-block px-2 py-0.5 text-[11px] font-semibold border rounded ${getStatusBadgeClass(
                str
              )}`}
            >
              {str}
            </span>
          </div>
        ) : (
          <span
            className={`text-xs font-semibold text-[#0F172A] break-words ${
              mono ? 'font-mono tabular-nums' : ''
            }`}
          >
            {str}
          </span>
        )
      ) : (
        <span className="text-xs text-[#94A3B8]">—</span>
      )}
    </div>
  );
}

export function CVTrackerCandidateModal({
  record,
  docInfo,
  lineupEntries,
  isDepartmentOnlyUser,
  canEdit,
  canTransfer,
  canDelete = false,
  canManageLineups = false,
  isSubModalOpen = false,
  cvReviewOptions = ['CV is Suitable', 'Shortlisted', 'Suitable', 'Pending Review', 'On Hold', 'Rejected', 'CV Not Suitable'],
  coordinatorOptions = [],
  onQuickUpdateCvReviewStatus,
  onClose,
  onViewResume,
  onOpenFolder,
  onEdit,
  onDelete,
  onManageLineups,
  onHideProfile,
  onReject,
  onRequestMobilize,
  onNavigateToUnderprocess,
}: CVTrackerCandidateModalProps) {
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [quickReviewStatus, setQuickReviewStatus] = useState('CV is Suitable');
  const [quickCoordinator, setQuickCoordinator] = useState('');
  const [savingQuickReview, setSavingQuickReview] = useState(false);

  useEffect(() => {
    setConfirmDelete(false);
    setDeleting(false);
    setSavingQuickReview(false);
    const current = (record?.recruitmentCvReviewResult || '').trim();
    setQuickReviewStatus(
      current && !isRecruitmentCvReviewPending({ recruitmentCvReviewResult: current })
        ? current
        : 'CV is Suitable'
    );
    setQuickCoordinator((record?.coordinator || '').trim());
  }, [record?.id, record?.recruitmentCvReviewResult, record?.coordinator]);

  useEffect(() => {
    if (!record || isSubModalOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !deleting) {
        onClose();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [record, isSubModalOpen, deleting, onClose]);

  const departments = useMemo(
    () => (record ? parseDepartmentList(record.departments) : []),
    [record]
  );

  const salarySummary = useMemo(() => {
    if (!record) return { hasAny: false, total: 0 };
    const fields = [
      record.basicSalary,
      record.housing,
      record.transportation,
      record.food,
      record.otherAllowance,
    ];
    const hasAny = fields.some((v) => Boolean(v && v.trim()));
    const total = fields.reduce((acc, v) => acc + parseNumericAmount(v || ''), 0);
    return { hasAny, total };
  }, [record]);

  if (!record) return null;

  const hasResume = Boolean(docInfo?.hasResume);
  const folderCount = docInfo?.totalCount ?? 0;
  const isPendingMobilizationApproval =
    !record.mobilizedCandidateId &&
    (record.proceedToMobilization || '').trim().toLowerCase() === 'pending recruitment approval';
  const needsCvReviewStatus =
    !isDepartmentOnlyUser &&
    !record.mobilizedCandidateId &&
    isRecruitmentCvReviewPending(record);
  const deptTimeWindow = [record.timeStart, record.timeEnd].filter(Boolean).join(' – ');
  const primaryStatus = isDepartmentOnlyUser
    ? record.statusOfHiringProcess || record.departmentEvaluationResult || ''
    : record.candidateFinalStatus ||
      record.statusOfHiringProcess ||
      record.interviewStatusClient ||
      record.interviewStatusDept ||
      record.recruitmentCvReviewResult ||
      '';

  const hasOfferOrMobilizationInfo = Boolean(
    record.jobOfferIssuedDate ||
      (!isDepartmentOnlyUser && record.offerStatus) ||
      record.offerAcceptance ||
      record.eta ||
      record.offerFeedback ||
      (!isDepartmentOnlyUser && record.proceedToMobilization) ||
      record.processingAgent ||
      record.processDate ||
      (!isDepartmentOnlyUser && record.candidateFinalStatus) ||
      record.finalStatusDate ||
      (!isDepartmentOnlyUser && salarySummary.hasAny)
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-[#1E1E22]/65 backdrop-blur-[2px] flex items-center justify-center p-3 sm:p-5 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cv-candidate-info-title"
    >
      <div className="w-full max-w-4xl bg-white border border-[#E3E3E3] rounded-2xl shadow-2xl my-auto flex flex-col max-h-[92vh] overflow-hidden">
        {/* Dark Slate Brand Header */}
        <div className="px-6 py-4 bg-[#1E1E22] text-white flex flex-wrap items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-11 h-11 rounded-xl bg-[#FF6900]/15 border border-[#FF6900]/40 text-[#FF8C3B] font-display font-bold text-sm flex items-center justify-center shrink-0">
              {getInitials(record.candidateName)}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3
                  id="cv-candidate-info-title"
                  className="font-display text-base sm:text-lg font-bold truncate"
                >
                  {record.candidateName}
                </h3>
                {record.srNo > 0 && (
                  <span className="px-2 py-0.5 text-[10px] font-mono bg-white/10 text-[#E4E4E7] rounded">
                    SR #{record.srNo}
                  </span>
                )}
                {record.saltNumber && (
                  <span className="px-2 py-0.5 text-[10px] font-mono bg-[#FF6900]/20 text-[#FFD2B3] border border-[#FF6900]/30 rounded">
                    SALT: {record.saltNumber}
                  </span>
                )}
                {record.priority && (
                  <span className="px-2 py-0.5 text-[10px] font-semibold bg-white/10 text-white rounded">
                    {record.priority}
                  </span>
                )}
                {record.mobilizedCandidateId && (
                  <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-semibold bg-[#16A34A]/20 text-[#86EFAC] border border-[#16A34A]/40 rounded">
                    <CheckCircle2 className="w-3 h-3" />
                    Mobilized
                  </span>
                )}
              </div>
              <p className="text-xs text-[#D4D4D8] mt-0.5 truncate">
                {[
                  record.positionApplied || 'Position Not Specified',
                  record.positionLevel,
                  record.submissionDate ? `Submitted ${record.submissionDate}` : '',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {(!isDepartmentOnlyUser || hasResume) && (
              <button
                type="button"
                onClick={() => onViewResume(record)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg transition-colors whitespace-nowrap cursor-pointer shadow-xs"
              >
                {hasResume ? (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    View Resume
                  </>
                ) : (
                  <>
                    <Upload className="w-3.5 h-3.5" />
                    Upload Resume
                  </>
                )}
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              aria-label="Close candidate overview"
              className="p-1.5 text-[#A1A1AA] hover:text-white hover:bg-white/10 rounded-lg cursor-pointer"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Scrollable Overview Body */}
        <div className="flex-1 overflow-y-auto bg-[#F8FAFC] p-5 sm:p-6 space-y-5">
          {needsCvReviewStatus && (
            <div className="bg-[#FFFBEB] border-2 border-[#F59E0B] rounded-xl p-4 space-y-3">
              <div className="flex items-start gap-2.5 min-w-0">
                <AlertTriangle className="w-4 h-4 text-[#B45309] shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-[#92400E]">
                    CV Review Status Not Set — Hidden from Department CV Tracker
                    {departments.length > 0 ? ` (${departments.join(', ')})` : ''}
                  </p>
                  <p className="text-[11px] text-[#B45309] mt-0.5">
                    Update Recruitment CV review result and Coordinator below to complete screening and release this candidate to the assigned department(s).
                  </p>
                </div>
              </div>

              {canEdit && (
                <div className="flex flex-wrap items-end gap-2.5">
                  {onQuickUpdateCvReviewStatus && (
                    <>
                      <div className="min-w-[170px] flex-1 sm:flex-initial">
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-[#92400E] mb-1">
                          CV Review Result
                        </label>
                        <select
                          value={quickReviewStatus}
                          disabled={savingQuickReview}
                          onChange={(e) => setQuickReviewStatus(e.target.value)}
                          aria-label="Select Recruitment CV review result"
                          className="w-full px-2.5 py-1.5 text-xs font-semibold bg-white border border-[#F59E0B] rounded-lg text-[#0F172A] focus:outline-none focus:ring-2 focus:ring-[#F59E0B]/30"
                        >
                          {cvReviewOptions.map((opt) => (
                            <option key={opt} value={opt}>
                              {opt}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div className="min-w-[190px] flex-1 sm:flex-initial">
                        <label className="block text-[10px] font-bold uppercase tracking-wider text-[#92400E] mb-1">
                          Coordinator {!quickCoordinator.trim() && <span className="text-[#DC2626]">(Missing)</span>}
                        </label>
                        <SmartDroplistControl
                          disabled={savingQuickReview}
                          value={quickCoordinator}
                          options={coordinatorOptions}
                          onChange={setQuickCoordinator}
                          placeholder="Select Coordinator..."
                          customPlaceholder="Enter coordinator..."
                          allowSingleDropdown
                          allowCustom
                          inputClassName={`px-2.5 py-1.5 text-xs ${
                            quickCoordinator.trim()
                              ? 'bg-white border-[#F59E0B]'
                              : 'bg-[#FFFDF5] border-[#DC2626]/60'
                          }`}
                        />
                      </div>

                      <button
                        type="button"
                        disabled={savingQuickReview || !quickReviewStatus.trim()}
                        onClick={async () => {
                          setSavingQuickReview(true);
                          try {
                            await onQuickUpdateCvReviewStatus(
                              record,
                              quickReviewStatus.trim(),
                              quickCoordinator.trim()
                            );
                          } finally {
                            setSavingQuickReview(false);
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-[#18181B] bg-[#F59E0B] hover:bg-[#D97706] rounded-lg cursor-pointer disabled:opacity-50"
                      >
                        {savingQuickReview ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <CheckCircle2 className="w-3.5 h-3.5" />
                        )}
                        {savingQuickReview ? 'Updating...' : 'Update & Finish'}
                      </button>
                    </>
                  )}
                  <button
                    type="button"
                    onClick={() => onEdit(record, 'CV Review Status')}
                    className="px-2.5 py-1.5 text-[11px] font-semibold text-[#92400E] bg-white hover:bg-[#FEF3C7] border border-[#FCD34D] rounded-lg cursor-pointer"
                  >
                    Open CV Review Tab
                  </button>
                </div>
              )}
            </div>
          )}

          {/* Top 4 Quick Snapshot Cards */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-3.5">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                <Briefcase className="w-3.5 h-3.5 text-[#FF6900]" />
                Experience
              </div>
              <p className="text-sm font-bold text-[#0F172A] mt-1 truncate" title={record.totalYearsExperience}>
                {record.totalYearsExperience || '—'}
              </p>
              {record.positionLevel && (
                <p className="text-[11px] text-[#64748B] truncate mt-0.5">{record.positionLevel}</p>
              )}
            </div>

            <div className="bg-white border border-[#E2E8F0] rounded-xl p-3.5">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                <Globe className="w-3.5 h-3.5 text-[#FF6900]" />
                Nationality
              </div>
              <p className="text-sm font-bold text-[#0F172A] mt-1 truncate" title={record.nationality}>
                {record.nationality || '—'}
              </p>
              {record.age && (
                <p className="text-[11px] text-[#64748B] mt-0.5">Age: {record.age}</p>
              )}
            </div>

            <div className="bg-white border border-[#E2E8F0] rounded-xl p-3.5">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                <GraduationCap className="w-3.5 h-3.5 text-[#FF6900]" />
                Education
              </div>
              <p className="text-sm font-bold text-[#0F172A] mt-1 line-clamp-2" title={record.education}>
                {record.education || '—'}
              </p>
            </div>

            <div className="bg-white border border-[#E2E8F0] rounded-xl p-3.5">
              <div className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#FF6900]" />
                Current Status
              </div>
              <div className="mt-1.5">
                {primaryStatus ? (
                  <span
                    className={`inline-block px-2 py-0.5 text-[11px] font-semibold border rounded ${getStatusBadgeClass(
                      primaryStatus
                    )}`}
                  >
                    {primaryStatus}
                  </span>
                ) : (
                  <span className="text-sm font-bold text-[#94A3B8]">—</span>
                )}
              </div>
              {record.statusOfHiringProcess &&
                record.statusOfHiringProcess !== primaryStatus && (
                  <p className="text-[11px] text-[#64748B] truncate mt-1">
                    {record.statusOfHiringProcess}
                  </p>
                )}
            </div>
          </div>

          {/* Candidate Summary: CV Review Remarks (Auto-Summary) */}
          {record.recruitmentCvReviewRemarks && (
            <div className="bg-white border border-[#E2E8F0] border-l-4 border-l-[#FF6900] rounded-xl px-4 py-3.5 space-y-1">
              <div className="flex items-center gap-2">
                <FileText className="w-3.5 h-3.5 text-[#FF6900] shrink-0" />
                <h4 className="font-display text-[11px] font-bold uppercase tracking-wider text-[#1E293B]">
                  CV Review Remarks (Auto-Summary)
                </h4>
              </div>
              <p className="text-xs leading-relaxed text-[#334155] whitespace-pre-wrap">
                {record.recruitmentCvReviewRemarks}
              </p>
            </div>
          )}

          {/* Dedicated View / Upload Resume Callout Banner */}
          {(!isDepartmentOnlyUser || hasResume || folderCount > 0) && (
            <div className="bg-[#FFF8F3] border border-[#FFD9BE] rounded-xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-10 h-10 rounded-lg bg-[#FF6900]/15 text-[#C84D00] flex items-center justify-center shrink-0">
                  <FileText className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <p className="text-xs font-bold text-[#111111]">
                      Full Candidate Resume &amp; Supporting Documents
                    </p>
                    {hasResume && (
                      <span className="px-1.5 py-0.5 text-[10px] font-semibold bg-[#F0FDF4] text-[#15803D] border border-[#BBF7D0] rounded">
                        Resume Ready
                      </span>
                    )}
                  </div>
                  <p className="text-[11px] text-[#646469] truncate mt-0.5">
                    {hasResume && docInfo?.resumeName
                      ? `Attached file: ${docInfo.resumeName} — click View Resume to inspect full details.`
                      : hasResume
                        ? 'Click View Resume to check full work history, certifications, and detailed qualifications.'
                        : !isDepartmentOnlyUser
                          ? 'No resume attached yet — click Upload Resume to attach a CV file.'
                          : `${folderCount} supporting document${folderCount === 1 ? '' : 's'} attached in folder.`}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {(!isDepartmentOnlyUser || hasResume) && (
                  <button
                    type="button"
                    onClick={() => onViewResume(record)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg transition-colors cursor-pointer"
                  >
                    {hasResume ? (
                      <>
                        <Eye className="w-3.5 h-3.5" />
                        View Resume
                      </>
                    ) : (
                      <>
                        <Upload className="w-3.5 h-3.5" />
                        Upload Resume
                      </>
                    )}
                  </button>
                )}
                {folderCount > 0 && (
                  <button
                    type="button"
                    onClick={() => onOpenFolder(record)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#323233] bg-white hover:bg-[#F6F6F6] border border-[#E3E3E3] rounded-lg transition-colors cursor-pointer"
                  >
                    <FolderOpen className="w-3.5 h-3.5 text-[#C84D00]" />
                    Folder ({folderCount})
                  </button>
                )}
              </div>
            </div>
          )}

          {/* 2-Column Detailed Information Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Candidate & Contact Details */}
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 space-y-4">
              <div className="flex items-center gap-2 pb-2.5 border-b border-[#F1F5F9]">
                <UserCheck className="w-4 h-4 text-[#FF6900]" />
                <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[#1E293B]">
                  Candidate &amp; Contact Profile
                </h4>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <InfoRow label="Position Applied" value={record.positionApplied} />
                <InfoRow label="SALT Number" value={record.saltNumber} mono />

                <div className="sm:col-span-2 flex flex-col gap-1">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] inline-flex items-center gap-1">
                    <Building2 className="w-3 h-3" />
                    Departments
                  </span>
                  {departments.length > 0 ? (
                    <div className="flex flex-wrap gap-1.5">
                      {departments.map((dept) => (
                        <span
                          key={dept}
                          className="px-2 py-0.5 text-[11px] font-semibold bg-[#F6F6F6] text-[#1E293B] border border-[#E2E8F0] rounded"
                        >
                          {dept}
                        </span>
                      ))}
                    </div>
                  ) : (
                    <span className="text-xs text-[#94A3B8]">—</span>
                  )}
                </div>

                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] inline-flex items-center gap-1">
                    <Mail className="w-3 h-3" />
                    Email
                  </span>
                  {record.email ? (
                    <a
                      href={`mailto:${record.email}`}
                      className="text-xs font-semibold text-[#C84D00] hover:underline truncate"
                      title={record.email}
                    >
                      {record.email}
                    </a>
                  ) : (
                    <span className="text-xs text-[#94A3B8]">—</span>
                  )}
                </div>

                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] inline-flex items-center gap-1">
                    <Phone className="w-3 h-3" />
                    Contact Number
                  </span>
                  {record.contactNumber ? (
                    <span className="text-xs font-mono font-semibold text-[#0F172A]">
                      {record.contactNumber}
                    </span>
                  ) : (
                    <span className="text-xs text-[#94A3B8]">—</span>
                  )}
                </div>

                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] inline-flex items-center gap-1">
                    <Car className="w-3 h-3" />
                    Driver License
                  </span>
                  <span className="text-xs font-semibold text-[#0F172A]">
                    {record.driverLicense || '—'}
                  </span>
                </div>

                <InfoRow label="Submission Date" value={record.submissionDate} mono />
                <InfoRow label="Recruiter" value={record.recruiter} />
                <div className="flex flex-col gap-0.5 min-w-0">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                    Coordinator
                  </span>
                  {record.coordinator?.trim() ? (
                    <span className="text-xs font-semibold text-[#0F172A] break-words">
                      {record.coordinator}
                    </span>
                  ) : !isDepartmentOnlyUser && !record.mobilizedCandidateId ? (
                    <div className="space-y-1.5">
                      <span className="inline-flex items-center px-2 py-0.5 text-[11px] font-bold bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B] rounded">
                        Not Set — Missing
                      </span>
                      {canEdit && onQuickUpdateCvReviewStatus && !needsCvReviewStatus && (
                        <div className="flex items-center gap-1.5">
                          <SmartDroplistControl
                            disabled={savingQuickReview}
                            value={quickCoordinator}
                            options={coordinatorOptions}
                            onChange={setQuickCoordinator}
                            placeholder="Assign coordinator..."
                            customPlaceholder="Enter coordinator..."
                            allowSingleDropdown
                            allowCustom
                            inputClassName="px-2 py-1 text-[11px] bg-white border-[#F59E0B]"
                          />
                          <button
                            type="button"
                            disabled={savingQuickReview || !quickCoordinator.trim()}
                            onClick={async () => {
                              setSavingQuickReview(true);
                              try {
                                await onQuickUpdateCvReviewStatus(
                                  record,
                                  record.recruitmentCvReviewResult || '',
                                  quickCoordinator.trim()
                                );
                              } finally {
                                setSavingQuickReview(false);
                              }
                            }}
                            className="px-2 py-1 text-[11px] font-bold text-[#18181B] bg-[#F59E0B] hover:bg-[#D97706] rounded cursor-pointer disabled:opacity-50 shrink-0"
                          >
                            Save
                          </button>
                        </div>
                      )}
                    </div>
                  ) : (
                    <span className="text-xs text-[#94A3B8]">—</span>
                  )}
                </div>
                <InfoRow label="Source / Agent" value={record.sourceAgent} />
              </div>
            </div>

            {/* Recruitment & Interview Stages */}
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 space-y-4">
              <div className="flex items-center gap-2 pb-2.5 border-b border-[#F1F5F9]">
                <Calendar className="w-4 h-4 text-[#FF6900]" />
                <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[#1E293B]">
                  Screening &amp; Interview Progress
                </h4>
              </div>

              <div className="space-y-3.5">
                <div className="grid grid-cols-2 gap-3">
                  {!isDepartmentOnlyUser && (
                    <div className="flex flex-col gap-0.5 min-w-0">
                      <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                        CV Review Result
                      </span>
                      <div>
                        {needsCvReviewStatus ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold bg-[#FEF3C7] text-[#92400E] border border-[#F59E0B] rounded">
                            {record.recruitmentCvReviewResult?.trim() || 'Not Set — Required'}
                          </span>
                        ) : record.recruitmentCvReviewResult?.trim() ? (
                          <span
                            className={`inline-block px-2 py-0.5 text-[11px] font-semibold border rounded ${getStatusBadgeClass(
                              record.recruitmentCvReviewResult
                            )}`}
                          >
                            {record.recruitmentCvReviewResult}
                          </span>
                        ) : (
                          <span className="text-xs text-[#94A3B8]">—</span>
                        )}
                      </div>
                    </div>
                  )}
                  <InfoRow label="Recruitment Interview" value={record.recruitmentInterviewResult} badge />
                </div>

                {(record.recruitmentInterviewSendCvTo || record.recruitmentInterviewRemarks) && (
                  <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg p-3 space-y-2 text-xs">
                    {record.recruitmentInterviewSendCvTo && (
                      <div>
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                          CV Sent To:{' '}
                        </span>
                        <span className="font-semibold text-[#0F172A]">
                          {record.recruitmentInterviewSendCvTo}
                        </span>
                      </div>
                    )}
                    {record.recruitmentInterviewRemarks && (
                      <div>
                        <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                          Interview Remarks:{' '}
                        </span>
                        <span className="text-[#334155]">{record.recruitmentInterviewRemarks}</span>
                      </div>
                    )}
                  </div>
                )}

                <div className="pt-2 border-t border-[#F1F5F9] grid grid-cols-2 gap-3">
                  <InfoRow label="Dept Evaluation" value={record.departmentEvaluationResult} badge />
                  {!isDepartmentOnlyUser && (
                    <InfoRow label="Dept Interview Status" value={record.interviewStatusDept} badge />
                  )}
                  <InfoRow
                    label="Dept Interview Date"
                    value={
                      record.deptInterviewDate
                        ? `${record.deptInterviewDate}${deptTimeWindow ? ` (${deptTimeWindow})` : ''}`
                        : ''
                    }
                    mono
                  />
                  <InfoRow label="Dept Shortlisting Date" value={record.departmentShortlistingDate} mono />
                </div>

                <div className="pt-2 border-t border-[#F1F5F9] grid grid-cols-2 gap-3">
                  {!isDepartmentOnlyUser && (
                    <InfoRow label="Client Interview Status" value={record.interviewStatusClient} badge />
                  )}
                  <InfoRow label="Client Scheduled Date" value={record.interviewScheduledDate} mono />
                  <InfoRow label="Client Feedback Date" value={record.interviewFeedbackDate} mono />
                  <InfoRow label="Result Provided Date" value={record.candidateResultProvidedDate} mono />
                </div>
              </div>
            </div>
          </div>

          {/* Offer & Mobilization Section */}
          {hasOfferOrMobilizationInfo && (
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 space-y-3.5">
              <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[#1E293B] pb-2 border-b border-[#F1F5F9]">
                Offer &amp; Mobilization Summary
              </h4>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5">
                {!isDepartmentOnlyUser && (
                  <InfoRow label="Offer Status" value={record.offerStatus} badge />
                )}
                <InfoRow label="Offer Acceptance" value={record.offerAcceptance} badge />
                <InfoRow label="Offer Issued Date" value={record.jobOfferIssuedDate} mono />
                <InfoRow label="ETA" value={record.eta} />
                {!isDepartmentOnlyUser && (
                  <InfoRow label="Proceed to Mobilization" value={record.proceedToMobilization} badge />
                )}
                <InfoRow label="Processing Agent" value={record.processingAgent} />
                <InfoRow label="Process Date" value={record.processDate} mono />
                {!isDepartmentOnlyUser && (
                  <InfoRow label="Final Status" value={record.candidateFinalStatus} badge />
                )}
                <InfoRow label="Final Status Date" value={record.finalStatusDate} mono />
              </div>

              {record.offerFeedback && (
                <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg px-3 py-2 text-xs">
                  <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B]">
                    Offer / Final Remarks:{' '}
                  </span>
                  <span className="text-[#334155]">{record.offerFeedback}</span>
                </div>
              )}

              {!isDepartmentOnlyUser && salarySummary.hasAny && (
                <div className="pt-2 border-t border-[#F1F5F9] flex flex-wrap items-center gap-4 text-xs">
                  {record.basicSalary && (
                    <div>
                      <span className="text-[#64748B]">Basic: </span>
                      <span className="font-mono font-semibold text-[#0F172A]">{record.basicSalary}</span>
                    </div>
                  )}
                  {record.housing && (
                    <div>
                      <span className="text-[#64748B]">Housing: </span>
                      <span className="font-mono font-semibold text-[#0F172A]">{record.housing}</span>
                    </div>
                  )}
                  {record.transportation && (
                    <div>
                      <span className="text-[#64748B]">Transport: </span>
                      <span className="font-mono font-semibold text-[#0F172A]">{record.transportation}</span>
                    </div>
                  )}
                  {record.food && (
                    <div>
                      <span className="text-[#64748B]">Food: </span>
                      <span className="font-mono font-semibold text-[#0F172A]">{record.food}</span>
                    </div>
                  )}
                  {record.otherAllowance && (
                    <div>
                      <span className="text-[#64748B]">Other: </span>
                      <span className="font-mono font-semibold text-[#0F172A]">{record.otherAllowance}</span>
                    </div>
                  )}
                  {salarySummary.total > 0 && (
                    <div className="ml-auto px-2.5 py-1 bg-[#FFF4ED] border border-[#FFD2B3] rounded-md">
                      <span className="text-[#C84D00] font-semibold">Total Package: </span>
                      <span className="font-mono font-bold text-[#111111]">
                        {salarySummary.total.toLocaleString()}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Online Application Intake Details (62-Column Form Data) */}
          {record.onlineApplication && (
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[#F1F5F9]">
                <div className="flex items-center gap-2">
                  <FileText className="w-4 h-4 text-[#FF6900]" />
                  <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[#1E293B]">
                    Online Application Details
                  </h4>
                </div>
                <div className="flex flex-wrap items-center gap-2 text-[11px]">
                  {record.onlineApplication.preferredLanguage && (
                    <span className="px-2 py-0.5 bg-[#F6F6F6] border border-[#E2E8F0] rounded text-[#334155] font-medium">
                      Lang: {record.onlineApplication.preferredLanguage}
                    </span>
                  )}
                  {record.onlineApplication.englishRating && (
                    <span className="px-2 py-0.5 bg-[#F6F6F6] border border-[#E2E8F0] rounded text-[#334155] font-semibold">
                      English: {record.onlineApplication.englishRating}/10
                    </span>
                  )}
                </div>
              </div>

              {record.onlineApplication.aramcoBlockedStatus === 'Yes' && (
                <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-lg px-3.5 py-2.5 flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-[#DC2626] shrink-0 mt-0.5" />
                  <div className="text-xs text-[#991B1B]">
                    <p className="font-bold">Aramco System Block / Issue Declared</p>
                    {record.onlineApplication.aramcoBlockedDetails && (
                      <p className="mt-0.5">{record.onlineApplication.aramcoBlockedDetails}</p>
                    )}
                  </div>
                </div>
              )}

              {/* Contacts, Physical, Visa & Regulatory Credentials */}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-3.5">
                <InfoRow label="Current Location" value={record.onlineApplication.currentLocation} />
                <InfoRow label="GCC / KSA Mobile" value={record.onlineApplication.gccKsaMobile} mono />
                <InfoRow label="Home Country Mobile" value={record.onlineApplication.homeCountryMobile} mono />
                <InfoRow label="WhatsApp / IMO" value={record.onlineApplication.whatsappImoNumber} mono />
                <InfoRow label="IQAMA Status" value={record.onlineApplication.iqamaStatus} />
                <InfoRow label="Need Visa for Hiring" value={record.onlineApplication.needVisaForHiring} badge />
                <InfoRow label="Notice Period / Availability" value={record.onlineApplication.noticePeriod} />
                <InfoRow
                  label="Height / Weight"
                  value={
                    [
                      record.onlineApplication.heightCm ? `${record.onlineApplication.heightCm} cm` : '',
                      record.onlineApplication.weightKg ? `${record.onlineApplication.weightKg} kg` : '',
                    ]
                      .filter(Boolean)
                      .join(' · ')
                  }
                />
                <InfoRow
                  label="Saudi Council of Engineers"
                  value={
                    record.onlineApplication.sceRegistered === 'Yes' && record.onlineApplication.sceDetails
                      ? `Yes — ${record.onlineApplication.sceDetails}`
                      : record.onlineApplication.sceRegistered
                  }
                />
                <InfoRow
                  label="Aramco SAP #"
                  value={
                    record.onlineApplication.aramcoSapStatus === 'Yes' && record.onlineApplication.aramcoSapNumber
                      ? record.onlineApplication.aramcoSapNumber
                      : record.onlineApplication.aramcoSapStatus
                  }
                  mono
                />
                <InfoRow
                  label="Aramco CBT"
                  value={
                    record.onlineApplication.aramcoCbtStatus === 'Yes' && record.onlineApplication.aramcoCbtDetails
                      ? record.onlineApplication.aramcoCbtDetails
                      : record.onlineApplication.aramcoCbtStatus
                  }
                />
                <InfoRow
                  label="Ex-Velosi Employee"
                  value={
                    record.onlineApplication.exVelosiEmployee === 'Yes'
                      ? `Yes${record.onlineApplication.exVelosiBadgeNumber ? ` (Badge: ${record.onlineApplication.exVelosiBadgeNumber})` : ''}`
                      : record.onlineApplication.exVelosiEmployee
                  }
                />
              </div>

              {record.onlineApplication.exVelosiEmployee === 'Yes' &&
                record.onlineApplication.reasonLeavingVelosi && (
                  <div className="bg-[#FFFBEB] border border-[#FDE68A] rounded-lg px-3 py-2 text-xs text-[#92400E]">
                    <strong>Reason Leaving Velosi:</strong>{' '}
                    {record.onlineApplication.reasonLeavingVelosi}
                  </div>
                )}

              {/* Academic & Certifications Breakdown */}
              {(record.onlineApplication.highestQualification ||
                record.onlineApplication.majorIn ||
                record.onlineApplication.schoolName ||
                record.onlineApplication.certificationsAndTrainings ||
                record.onlineApplication.clientApprovals ||
                (record.onlineApplication.certificationsList &&
                  record.onlineApplication.certificationsList.length > 0)) && (
                <div className="pt-3 border-t border-[#F1F5F9] space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
                    <InfoRow label="Highest Qualification" value={record.onlineApplication.highestQualification} />
                    <InfoRow label="Major In" value={record.onlineApplication.majorIn} />
                    <InfoRow label="School / University" value={record.onlineApplication.schoolName} />
                    <InfoRow label="Graduation Date / Year" value={record.onlineApplication.graduationDate} mono />
                    {record.onlineApplication.clientApprovals && (
                      <div className="sm:col-span-2">
                        <InfoRow label="Client Approvals" value={record.onlineApplication.clientApprovals} />
                      </div>
                    )}
                    {record.onlineApplication.certificationsAndTrainings && (
                      <div className="sm:col-span-2">
                        <InfoRow
                          label="Additional Trainings & Seminars"
                          value={record.onlineApplication.certificationsAndTrainings}
                        />
                      </div>
                    )}
                  </div>

                  {record.onlineApplication.certificationsList &&
                    record.onlineApplication.certificationsList.length > 0 && (
                      <div className="border border-[#E2E8F0] rounded-lg overflow-hidden">
                        <div className="px-3 py-2 bg-[#F8FAFC] border-b border-[#E2E8F0] text-[10px] font-bold uppercase tracking-wider text-[#334155]">
                          List of Certifications ({record.onlineApplication.certificationsList.length})
                        </div>
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="bg-[#F1F5F9]/60 border-b border-[#E2E8F0] text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                                <th className="px-3 py-1.5 w-10 text-center">No.</th>
                                <th className="px-3 py-1.5">Type of Certificate</th>
                                <th className="px-3 py-1.5">Certificate No.</th>
                                <th className="px-3 py-1.5">Issued Date</th>
                                <th className="px-3 py-1.5">Expiry Date</th>
                                <th className="px-3 py-1.5">Years After Cert</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-[#F1F5F9]">
                              {record.onlineApplication.certificationsList.map((cert, idx) => (
                                <tr key={`${cert.certificateType}-${cert.certificateNo}-${idx}`}>
                                  <td className="px-3 py-1.5 text-center font-mono text-[#64748B]">
                                    {idx + 1}
                                  </td>
                                  <td className="px-3 py-1.5 font-semibold text-[#0F172A]">
                                    {cert.certificateType || '—'}
                                  </td>
                                  <td className="px-3 py-1.5 font-mono text-[#334155]">
                                    {cert.certificateNo || '—'}
                                  </td>
                                  <td className="px-3 py-1.5 font-mono text-[#475569]">
                                    {cert.issuedDate || '—'}
                                  </td>
                                  <td className="px-3 py-1.5 font-mono text-[#475569]">
                                    {cert.expiryDate || '—'}
                                  </td>
                                  <td className="px-3 py-1.5 font-medium text-[#0F172A]">
                                    {cert.yearsAfterCertification || '—'}
                                  </td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    )}
                </div>
              )}

              {/* Experience & Employment History */}
              {(record.onlineApplication.aramcoQaQcYears ||
                record.onlineApplication.nonAramcoQaQcYears ||
                (record.onlineApplication.workHistory &&
                  record.onlineApplication.workHistory.length > 0)) && (
                <div className="pt-3 border-t border-[#F1F5F9] space-y-2.5">
                  <div className="flex flex-wrap gap-4 text-xs">
                    {record.onlineApplication.aramcoQaQcYears && (
                      <span>
                        <span className="text-[#64748B]">Aramco QA/QC Exp: </span>
                        <strong className="text-[#0F172A]">
                          {record.onlineApplication.aramcoQaQcYears}
                        </strong>
                      </span>
                    )}
                    {record.onlineApplication.nonAramcoQaQcYears && (
                      <span>
                        <span className="text-[#64748B]">Non-Aramco QA/QC Exp: </span>
                        <strong className="text-[#0F172A]">
                          {record.onlineApplication.nonAramcoQaQcYears}
                        </strong>
                      </span>
                    )}
                  </div>
                  {record.onlineApplication.workHistory &&
                    record.onlineApplication.workHistory.length > 0 && (
                      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                        {record.onlineApplication.workHistory.map((wh, idx) => (
                          <div
                            key={`${wh.companyName}-${idx}`}
                            className="p-2.5 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] text-xs space-y-0.5"
                          >
                            <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                              Employer #{idx + 1}
                            </p>
                            <p className="font-bold text-[#0F172A] truncate" title={wh.companyName}>
                              {wh.companyName || '—'}
                            </p>
                            <p className="text-[#334155] truncate" title={wh.position}>
                              {wh.position || '—'}
                            </p>
                            <p className="text-[11px] text-[#64748B]">
                              {[wh.country, [wh.startDate, wh.endDate].filter(Boolean).join(' – ')]
                                .filter(Boolean)
                                .join(' · ') || '—'}
                            </p>
                          </div>
                        ))}
                      </div>
                    )}
                </div>
              )}

              {/* Candidate Current vs Expected Monthly Package */}
              {!isDepartmentOnlyUser &&
                (record.onlineApplication.totalCurrentPackage ||
                  record.onlineApplication.currentBasicSalary ||
                  record.onlineApplication.totalExpectedPackage ||
                  record.onlineApplication.expectedBasicSalary) && (
                  <div className="pt-3 border-t border-[#F1F5F9] grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div className="p-3 rounded-lg bg-[#F8FAFC] border border-[#E2E8F0] space-y-1">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#64748B]">
                        Candidate Current / Last Package
                      </p>
                      <p className="text-sm font-mono font-bold text-[#0F172A]">
                        Total: {record.onlineApplication.totalCurrentPackage || '—'}
                      </p>
                      <p className="text-[11px] text-[#475569]">
                        {[
                          record.onlineApplication.currentBasicSalary
                            ? `Basic: ${record.onlineApplication.currentBasicSalary}`
                            : '',
                          record.onlineApplication.currentAccommodation
                            ? `Housing: ${record.onlineApplication.currentAccommodation}`
                            : '',
                          record.onlineApplication.currentTransportation
                            ? `Transp: ${record.onlineApplication.currentTransportation}`
                            : '',
                          record.onlineApplication.currentOtherAllowance
                            ? `Other: ${record.onlineApplication.currentOtherAllowance}`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'No breakdown provided'}
                      </p>
                    </div>
                    <div className="p-3 rounded-lg bg-[#FFFBF7] border border-[#FFD2B3] space-y-1">
                      <p className="text-[10px] font-bold uppercase tracking-wider text-[#C84D00]">
                        Candidate Expected Package
                      </p>
                      <p className="text-sm font-mono font-bold text-[#9A3412]">
                        Total: {record.onlineApplication.totalExpectedPackage || '—'}
                      </p>
                      <p className="text-[11px] text-[#475569]">
                        {[
                          record.onlineApplication.expectedBasicSalary
                            ? `Basic: ${record.onlineApplication.expectedBasicSalary}`
                            : '',
                          record.onlineApplication.expectedHousingAllowance
                            ? `Housing: ${record.onlineApplication.expectedHousingAllowance}`
                            : '',
                          record.onlineApplication.expectedOtherAllowance
                            ? `Other: ${record.onlineApplication.expectedOtherAllowance}`
                            : '',
                        ]
                          .filter(Boolean)
                          .join(' · ') || 'No breakdown provided'}
                      </p>
                    </div>
                  </div>
                )}

              {/* External Document Storage / Filenames Metadata */}
              {(record.onlineApplication.submittedFileNames ||
                record.onlineApplication.externalCvUrl ||
                record.onlineApplication.storageStatus) && (
                <div className="pt-3 border-t border-[#F1F5F9] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="space-y-0.5">
                    <span className="text-[10px] font-semibold uppercase tracking-wider text-[#64748B] block">
                      Uploaded Document Reference ({record.onlineApplication.storageStatus || 'Pending External Storage'})
                    </span>
                    <p className="text-[#334155]">
                      {record.onlineApplication.submittedFileNames || 'No filenames attached'}
                    </p>
                  </div>
                  {record.onlineApplication.externalCvUrl && (
                    <a
                      href={record.onlineApplication.externalCvUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] rounded-lg"
                    >
                      <Link2 className="w-3.5 h-3.5" />
                      Open External CV Link
                    </a>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Lineup History Section */}
          {(lineupEntries.length > 0 || (!isDepartmentOnlyUser && canManageLineups)) && (
            <div className="bg-white border border-[#E2E8F0] rounded-xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#F1F5F9]">
                <div className="flex items-center gap-2">
                  <History className="w-4 h-4 text-[#FF6900]" />
                  <h4 className="font-display text-xs font-bold uppercase tracking-wider text-[#1E293B]">
                    Lineup History ({lineupEntries.length})
                  </h4>
                </div>
                {!isDepartmentOnlyUser && (canEdit || canManageLineups) && (
                  <button
                    type="button"
                    onClick={() =>
                      onManageLineups
                        ? onManageLineups(record)
                        : onEdit(record, 'Lineup History')
                    }
                    className="text-[11px] font-semibold text-[#C84D00] hover:underline cursor-pointer"
                  >
                    {lineupEntries.length > 0 ? 'Manage Lineups' : '+ Line Up'}
                  </button>
                )}
              </div>

              {lineupEntries.length === 0 ? (
                <p className="text-xs text-[#64748B]">
                  No lineup history recorded yet for this candidate.
                </p>
              ) : (
                <div className="space-y-2">
                  {lineupEntries.map((entry) => (
                    <div
                      key={entry.id}
                      className="p-3 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] flex flex-wrap items-start justify-between gap-2"
                    >
                      <div className="space-y-0.5 min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-xs font-bold text-[#0F172A]">
                            {entry.department}
                            {entry.clientName ? ` / ${entry.clientName}` : ''}
                          </span>
                          <span
                            className={`px-1.5 py-0.5 text-[10px] font-semibold border rounded ${getStatusBadgeClass(
                              entry.outcome
                            )}`}
                          >
                            {entry.outcome}
                          </span>
                          {entry.positionApplied && (
                            <span className="text-[11px] text-[#64748B]">· {entry.positionApplied}</span>
                          )}
                        </div>
                        {entry.rejectionReason && (
                          <p className="text-[11px] text-[#B91C1C]">
                            <strong className="font-semibold">Rejection Reason:</strong>{' '}
                            {entry.rejectionReason}
                          </p>
                        )}
                        {entry.remarks && (
                          <p className="text-[11px] text-[#475569]">{entry.remarks}</p>
                        )}
                      </div>
                      {entry.lineupDate && (
                        <span className="text-[11px] font-mono text-[#64748B] shrink-0">
                          {entry.lineupDate}
                        </span>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-3.5 bg-white border-t border-[#E3E3E3] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-[11px] text-[#64748B]">
            {isPendingMobilizationApproval ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#B45309]">
                <Clock className="w-3.5 h-3.5" />
                Mobilization requested — awaiting Recruitment approval before Underprocess
              </span>
            ) : record.updatedBy ? (
              <span>
                Last updated by <strong className="text-[#334155]">{record.updatedBy}</strong>
                {record.updatedAt ? ` · ${new Date(record.updatedAt).toLocaleDateString()}` : ''}
              </span>
            ) : (
              <span>CV Tracker Candidate Summary</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {isDepartmentOnlyUser ? (
              <>
                {onHideProfile && (
                  <button
                    type="button"
                    onClick={() => onHideProfile(record)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#475569] bg-[#F8FAFC] hover:bg-[#F1F5F9] border border-[#CBD5E1] rounded-lg cursor-pointer"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                    Hide Profile
                  </button>
                )}

                {onReject && (
                  <button
                    type="button"
                    onClick={() => onReject(record)}
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#DC2626] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-lg cursor-pointer"
                  >
                    <Ban className="w-3.5 h-3.5" />
                    Reject
                  </button>
                )}

                {isPendingMobilizationApproval ? (
                  <span
                    className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#B45309] bg-[#FFFBEB] border border-[#FDE68A] rounded-lg"
                    title="Recruitment approval is required before this candidate appears in Underprocess"
                  >
                    <Clock className="w-3.5 h-3.5" />
                    Pending Approval
                  </span>
                ) : (
                  onRequestMobilize && (
                    <button
                      type="button"
                      onClick={() => onRequestMobilize(record)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE6D5] border border-[#FFD2B3] rounded-lg cursor-pointer"
                    >
                      <ArrowRightCircle className="w-3.5 h-3.5" />
                      Mobilize
                    </button>
                  )
                )}
              </>
            ) : record.mobilizedCandidateId ? (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onNavigateToUnderprocess?.(record.mobilizedCandidateId);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#15803D] bg-[#F0FDF4] hover:bg-[#DCFCE7] border border-[#BBF7D0] rounded-lg cursor-pointer"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                View in Underprocess
              </button>
            ) : (
              canTransfer && (
                <button
                  type="button"
                  onClick={() => onEdit(record, 'Mobilization Status')}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold rounded-lg cursor-pointer border ${
                    isPendingMobilizationApproval
                      ? 'text-[#92400E] bg-[#FEF3C7] hover:bg-[#FDE68A] border-[#F59E0B]'
                      : 'text-[#C84D00] bg-[#FFF4ED] hover:bg-[#FFE6D5] border-[#FFD2B3]'
                  }`}
                >
                  <ArrowRightCircle className="w-3.5 h-3.5" />
                  {isPendingMobilizationApproval ? 'Approve Mobilize' : 'Mobilize'}
                </button>
              )
            )}

            {canEdit && (
              <button
                type="button"
                onClick={() => onEdit(record, 'Edit Candidate Info')}
                className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#323233] bg-[#F6F6F6] hover:bg-[#EAEAEA] border border-[#E3E3E3] rounded-lg cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                Edit Details
              </button>
            )}

            {(!isDepartmentOnlyUser || hasResume) && (
              <button
                type="button"
                disabled={deleting}
                onClick={() => onViewResume(record)}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer disabled:opacity-50"
              >
                {hasResume ? (
                  <>
                    <Eye className="w-3.5 h-3.5" />
                    View Resume
                  </>
                ) : (
                  <>
                    <Upload className="w-3.5 h-3.5" />
                    Upload Resume
                  </>
                )}
              </button>
            )}

            {canDelete && onDelete && (
              confirmDelete ? (
                <div className="inline-flex items-center gap-1.5 px-2 py-1 bg-[#FEF2F2] border border-[#FECACA] rounded-lg">
                  <span className="text-[11px] font-semibold text-[#991B1B] px-1">
                    Delete profile?
                  </span>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={async () => {
                      setDeleting(true);
                      try {
                        await onDelete(record);
                      } finally {
                        setDeleting(false);
                        setConfirmDelete(false);
                      }
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-md cursor-pointer disabled:opacity-60"
                  >
                    {deleting ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Trash2 className="w-3 h-3" />
                    )}
                    {deleting ? 'Deleting...' : 'Confirm'}
                  </button>
                  <button
                    type="button"
                    disabled={deleting}
                    onClick={() => setConfirmDelete(false)}
                    className="px-2 py-1 text-[11px] font-semibold text-[#475569] hover:text-[#0F172A] bg-white border border-[#E2E8F0] rounded-md cursor-pointer disabled:opacity-60"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#DC2626] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded-lg cursor-pointer"
                  title="Permanently delete this candidate profile (Super Admin only)"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  Delete
                </button>
              )
            )}

            <button
              type="button"
              disabled={deleting}
              onClick={onClose}
              className="px-3.5 py-2 text-xs font-semibold text-[#475569] hover:text-[#0F172A] bg-white hover:bg-[#F8FAFC] border border-[#E2E8F0] rounded-lg cursor-pointer disabled:opacity-50"
            >
              Close
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
