import { useState } from 'react';
import {
  Building2,
  Calendar,
  Check,
  Clock,
  Copy,
  ExternalLink,
  FileText,
  Link2,
  Mail,
  MapPin,
  Phone,
  UserCheck,
  Video,
  X,
} from 'lucide-react';
import {
  resolveCandidateInterviewMode,
  resolveCandidateInterviewQueueStatus,
  resolveCandidateInterviewType,
  type CVTrackerRecord,
} from '../types/mobilization';
import { buildInterviewAlertItem } from '../utils/interviewReminders';
import type { CandidateDocSummary } from '../utils/localCandidateDocs';
import { copyTextReliably } from '../utils/requestPrintAndEmail';
import { CandidateAttachmentQuickBar } from './CandidateAttachmentQuickBar';

interface InterviewDetailsModalProps {
  record: CVTrackerRecord;
  hasResume?: boolean;
  docSummary?: CandidateDocSummary;
  onClose: () => void;
  onViewResume?: (record: CVTrackerRecord) => void;
  onOpenFolderModal?: (record: CVTrackerRecord) => void;
  onOpenFullProfile?: (record: CVTrackerRecord) => void;
}

function isHttpUrl(raw: string): boolean {
  return /^https?:\/\/\S+/i.test((raw || '').trim());
}

export function InterviewDetailsModal({
  record,
  hasResume = false,
  docSummary,
  onClose,
  onViewResume,
  onOpenFolderModal,
  onOpenFullProfile,
}: InterviewDetailsModalProps) {
  const [copiedLink, setCopiedLink] = useState(false);

  const stageType = resolveCandidateInterviewType(record);
  const mode = resolveCandidateInterviewMode(record);
  const queueStatus = resolveCandidateInterviewQueueStatus(record);
  const alertItem = buildInterviewAlertItem(record);

  const dateVal =
    alertItem?.dateFormatted ||
    record.deptInterviewDate ||
    record.interviewScheduledDate ||
    'Date TBD';
  const timeWindow =
    alertItem?.timeWindow ||
    [record.timeStart, record.timeEnd].filter(Boolean).join(' – ') ||
    'Time TBD';
  const linkOrVenue = (record.interviewLinkOrVenue || '').trim();
  const linkIsUrl = isHttpUrl(linkOrVenue);
  const clientName = (
    record.interviewClientName ||
    record.recruitmentInterviewSendCvTo ||
    ''
  ).trim();
  const isDueSoon = alertItem?.bucket === 'due';

  async function handleCopyLink() {
    if (!linkOrVenue) return;
    const ok = await copyTextReliably(linkOrVenue);
    if (ok) {
      setCopiedLink(true);
      window.setTimeout(() => setCopiedLink(false), 2000);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
      <div className="bg-white border border-[#E3E3E3] rounded-2xl w-full max-w-lg shadow-2xl overflow-hidden">
        {/* Header */}
        <div className="px-6 py-4 bg-[#1E1E22] text-white flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 mb-1.5">
              <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold rounded-md bg-[#FF6900] text-[#18181B]">
                {stageType === 'Client Interview' ? (
                  <Building2 className="w-3 h-3" />
                ) : (
                  <Calendar className="w-3 h-3" />
                )}
                {stageType}
              </span>
              <span
                className={`inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold rounded-md ${
                  mode === 'Online'
                    ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                    : 'bg-[#F0FDF4] text-[#15803D]'
                }`}
              >
                {mode === 'Online' ? <Video className="w-3 h-3" /> : <MapPin className="w-3 h-3" />}
                {mode}
              </span>
              {isDueSoon && alertItem && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-bold rounded-md bg-[#DC2626] text-white">
                  <Clock className="w-3 h-3" />
                  {alertItem.countdownLabel}
                </span>
              )}
            </div>
            <h3 className="font-display text-lg font-bold truncate">
              {record.candidateName || 'Candidate'}
            </h3>
            <p className="text-xs text-zinc-300 truncate mt-0.5">
              {record.positionApplied || 'Position TBD'} · {record.departments || 'Unassigned'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close interview details"
            className="p-1.5 text-zinc-400 hover:text-white rounded-lg cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {/* Date, Time & Status Card */}
          <div className="grid grid-cols-2 gap-3 bg-[#FFF8F3] border border-[#FFD2B3] rounded-xl p-3.5">
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#9A3412]">
                Interview Date
              </p>
              <p className="text-sm font-mono font-bold text-[#111111] mt-0.5">{dateVal}</p>
            </div>
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#9A3412]">
                Scheduled Time
              </p>
              <p className="text-sm font-mono font-bold text-[#111111] mt-0.5">{timeWindow}</p>
            </div>
            {stageType === 'Client Interview' && clientName && (
              <div className="col-span-2 pt-2 border-t border-[#FED7AA]">
                <p className="text-[10px] font-bold uppercase tracking-wider text-[#9A3412]">
                  Client / Project
                </p>
                <p className="text-xs font-bold text-[#111111] uppercase mt-0.5">{clientName}</p>
              </div>
            )}
          </div>

          {/* Meeting Link or Venue */}
          <div className="bg-[#F8FAFC] border border-[#E2E8F0] rounded-xl p-3.5 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[#475569]">
                {mode === 'Online' ? 'Online Meeting Link' : 'Interview Venue / Location'}
              </span>
              {linkOrVenue && (
                <button
                  type="button"
                  onClick={() => void handleCopyLink()}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#C84D00] hover:underline cursor-pointer"
                >
                  {copiedLink ? (
                    <Check className="w-3 h-3 text-emerald-600" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                  {copiedLink ? 'Copied' : mode === 'Online' ? 'Copy Link' : 'Copy Venue'}
                </button>
              )}
            </div>

            {linkOrVenue ? (
              linkIsUrl ? (
                <div className="space-y-2">
                  <p className="text-xs font-mono text-[#334155] break-all">{linkOrVenue}</p>
                  <a
                    href={linkOrVenue}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white bg-[#1D4ED8] hover:bg-[#1E40AF] rounded-lg"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    Join Interview Meeting
                    <ExternalLink className="w-3 h-3" />
                  </a>
                </div>
              ) : (
                <p className="text-xs font-medium text-[#111111]">{linkOrVenue}</p>
              )
            ) : (
              <p className="text-xs italic text-[#94A3B8]">
                Meeting link / venue pending confirmation by Recruitment.
              </p>
            )}
          </div>

          {/* Candidate Quick Contact & Background */}
          <div className="grid grid-cols-2 gap-3 text-xs border border-[#E3E3E3] rounded-xl p-3.5">
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] block">
                Candidate Email
              </span>
              <span className="inline-flex items-center gap-1 font-medium text-[#111111] mt-0.5 break-all">
                <Mail className="w-3 h-3 text-[#64748B] shrink-0" />
                {record.email || '—'}
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] block">
                Contact Number
              </span>
              <span className="inline-flex items-center gap-1 font-mono text-[#111111] mt-0.5">
                <Phone className="w-3 h-3 text-[#64748B] shrink-0" />
                {record.contactNumber || '—'}
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] block">
                Nationality
              </span>
              <span className="font-medium text-[#111111] mt-0.5 block">
                {record.nationality || '—'}
              </span>
            </div>
            <div>
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] block">
                Experience / SALT
              </span>
              <span className="font-medium text-[#111111] mt-0.5 block">
                {[record.totalYearsExperience ? `${record.totalYearsExperience} yrs` : '', record.saltNumber]
                  .filter(Boolean)
                  .join(' · ') || '—'}
              </span>
            </div>
          </div>

          <CandidateAttachmentQuickBar
            record={record}
            docSummary={docSummary}
            onPreviewResume={onViewResume}
            onOpenFolderModal={onOpenFolderModal}
          />

          {/* Notes & Confirmation Info */}
          {(record.interviewNotes || record.interviewArrangedBy || record.interviewRequestedBy) && (
            <div className="border border-[#E3E3E3] rounded-xl p-3.5 space-y-2 text-xs">
              {record.interviewNotes && (
                <div>
                  <span className="text-[10px] font-bold uppercase tracking-wider text-[#64748B] block">
                    Interview Notes / Panel Details
                  </span>
                  <p className="text-[#334155] mt-0.5 whitespace-pre-wrap leading-relaxed">
                    {record.interviewNotes}
                  </p>
                </div>
              )}
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#64748B] pt-1 border-t border-[#F1F5F9]">
                <span className="inline-flex items-center gap-1">
                  <UserCheck className="w-3.5 h-3.5 text-[#15803D]" />
                  Status: <strong className="text-[#111111]">{queueStatus}</strong>
                </span>
                {record.interviewArrangedBy && (
                  <span>Confirmed by {record.interviewArrangedBy}</span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-6 py-3.5 bg-[#F8FAFC] border-t border-[#E3E3E3] flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2">
            {hasResume && onViewResume && (
              <button
                type="button"
                onClick={() => onViewResume(record)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#111111] bg-white hover:bg-[#FFF4ED] border border-[#E3E3E3] hover:border-[#FF6900] rounded-lg cursor-pointer"
              >
                <FileText className="w-3.5 h-3.5 text-[#C84D00]" />
                Preview Resume
              </button>
            )}
            {onOpenFullProfile && (
              <button
                type="button"
                onClick={() => onOpenFullProfile(record)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold text-[#334155] bg-white hover:bg-[#F1F5F9] border border-[#CBD5E1] rounded-lg cursor-pointer"
              >
                Full Candidate Profile
              </button>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 text-xs font-bold text-white bg-[#1E1E22] hover:bg-[#2C2C31] rounded-lg cursor-pointer"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
