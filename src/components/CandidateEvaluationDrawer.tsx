import { useState, type FormEvent } from 'react';
import { Download, ExternalLink, Star, Trash2, X } from 'lucide-react';
import {
  deleteAdminApplication,
  downloadCandidateResume,
  formatShortDate,
  updateAdminApplication,
} from '../lib/api';
import {
  APPLICATION_STAGES,
  type ApplicationRecord,
  type ApplicationStage,
} from '../types/recruitment';

interface CandidateEvaluationDrawerProps {
  token: string;
  application: ApplicationRecord;
  onClose: () => void;
  onUpdated: (updated: ApplicationRecord) => void;
  onDeleted: (deletedId: number) => void;
}

function isSafeExternalUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    return u.protocol === 'http:' || u.protocol === 'https:';
  } catch {
    return false;
  }
}

export function CandidateEvaluationDrawer({
  token,
  application,
  onClose,
  onUpdated,
  onDeleted,
}: CandidateEvaluationDrawerProps) {
  const [stage, setStage] = useState<ApplicationStage>(application.stage);
  const [rating, setRating] = useState<number | null>(application.rating);
  const [interviewDate, setInterviewDate] = useState(application.interviewDate ?? '');
  const [interviewLocation, setInterviewLocation] = useState(application.interviewLocation ?? '');
  const [hrNotes, setHrNotes] = useState(application.hrNotes);
  const [candidateMessage, setCandidateMessage] = useState(application.candidateMessage);

  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savedNotice, setSavedNotice] = useState(false);

  async function handleSave(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSavedNotice(false);
    setSaving(true);
    try {
      const res = await updateAdminApplication(token, application.id, {
        stage,
        rating,
        interviewDate: interviewDate.trim() || null,
        interviewLocation: interviewLocation.trim() || null,
        hrNotes,
        candidateMessage,
      });
      onUpdated(res.application);
      setSavedNotice(true);
      setTimeout(() => setSavedNotice(false), 2500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save evaluation.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDownloadResume() {
    setError(null);
    setDownloading(true);
    try {
      await downloadCandidateResume(
        token,
        application.id,
        application.resumeOriginalName || `${application.referenceCode}-resume.pdf`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to download resume.');
    } finally {
      setDownloading(false);
    }
  }

  async function handleDelete() {
    setError(null);
    setDeleting(true);
    try {
      await deleteAdminApplication(token, application.id);
      onDeleted(application.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete application.');
      setDeleting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#111315]/50 backdrop-blur-[2px] flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-labelledby="candidate-drawer-title"
    >
      <div className="w-full max-w-2xl bg-white h-full border-l border-[#E2E6EC] shadow-2xl flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-6 py-5 border-b border-[#E2E6EC] flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="font-mono text-xs text-[#5B6472] tabular-nums">
              {application.referenceCode} · {application.jobRequisitionCode} ·{' '}
              {application.jobDivision}
            </p>
            <h2
              id="candidate-drawer-title"
              className="font-display text-xl font-bold text-[#111315] mt-1"
            >
              {application.fullName}
            </h2>
            <p className="text-sm text-[#4A5360] mt-0.5">
              Applying for <strong className="text-[#111315]">{application.jobTitle}</strong>
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close candidate evaluation panel"
            className="p-2 text-[#5B6472] hover:text-[#111315] hover:bg-[#F1F3F6] rounded-lg cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-6 overflow-y-auto flex-1 space-y-6">
          {error && (
            <div
              role="alert"
              className="p-3 text-sm text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-lg"
            >
              {error}
            </div>
          )}

          {savedNotice && (
            <div
              role="status"
              className="p-3 text-sm text-[#15803D] bg-[#F0FDF4] border border-[#BBF7D0] rounded-lg"
            >
              Evaluation updated in local database. Candidate tracker reflects latest stage and
              message.
            </div>
          )}

          {/* Candidate Profile Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pb-6 border-b border-[#E2E6EC] text-sm">
            <div>
              <p className="text-xs text-[#5B6472]">Email</p>
              <p className="font-medium text-[#111315] mt-0.5 break-all">{application.email}</p>
            </div>
            <div>
              <p className="text-xs text-[#5B6472]">Phone</p>
              <p className="font-medium text-[#111315] mt-0.5 tabular-nums">{application.phone}</p>
            </div>
            <div>
              <p className="text-xs text-[#5B6472]">Location & Experience</p>
              <p className="font-medium text-[#111315] mt-0.5 tabular-nums">
                {application.location} · {application.yearsExperience} yrs
              </p>
            </div>
            <div>
              <p className="text-xs text-[#5B6472]">Submitted</p>
              <p className="font-medium text-[#111315] mt-0.5 tabular-nums">
                {formatShortDate(application.createdAt)}
              </p>
            </div>
            {application.currentRole && (
              <div className="sm:col-span-2">
                <p className="text-xs text-[#5B6472]">Current / Recent Position</p>
                <p className="font-medium text-[#111315] mt-0.5">{application.currentRole}</p>
              </div>
            )}
            <div className="sm:col-span-2 flex flex-wrap items-center gap-4 pt-1">
              {application.hasResume ? (
                <button
                  type="button"
                  onClick={handleDownloadResume}
                  disabled={downloading}
                  className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-semibold text-[#111315] bg-[#F7F8FA] hover:bg-[#ECEFF4] border border-[#D4DAE3] rounded-lg transition-colors cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5 text-[#FF6900]" />
                  {downloading
                    ? 'Downloading...'
                    : `Download CV (${application.resumeOriginalName || 'Resume'})`}
                </button>
              ) : (
                <span className="text-xs text-[#6B7482]">No CV file attached</span>
              )}

              {application.linkedinUrl && isSafeExternalUrl(application.linkedinUrl) && (
                <a
                  href={application.linkedinUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#111315] hover:text-[#FF6900] underline underline-offset-4"
                >
                  LinkedIn / Portfolio
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              )}
            </div>
          </div>

          {/* Cover Note */}
          {application.coverLetter && (
            <div className="pb-6 border-b border-[#E2E6EC]">
              <h3 className="text-xs font-semibold text-[#5B6472] mb-2">
                Candidate Summary & Certifications
              </h3>
              <p className="text-sm text-[#3A424D] leading-relaxed whitespace-pre-line">
                {application.coverLetter}
              </p>
            </div>
          )}

          {/* Evaluation Form */}
          <form id="candidate-eval-form" onSubmit={handleSave} className="space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label
                  htmlFor="eval-stage"
                  className="block text-xs font-semibold text-[#111315] mb-1.5"
                >
                  Hiring Pipeline Stage
                </label>
                <select
                  id="eval-stage"
                  value={stage}
                  onChange={(e) => setStage(e.target.value as ApplicationStage)}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D4DAE3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                >
                  {APPLICATION_STAGES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <span className="block text-xs font-semibold text-[#111315] mb-1.5">
                  Technical Evaluation Rating
                </span>
                <div className="flex items-center gap-1.5 h-[42px]">
                  {[1, 2, 3, 4, 5].map((value) => {
                    const active = rating !== null && value <= rating;
                    return (
                      <button
                        key={value}
                        type="button"
                        onClick={() => setRating(rating === value ? null : value)}
                        aria-label={`Rate ${value} out of 5`}
                        className="p-1.5 rounded-md hover:bg-[#F1F3F6] cursor-pointer transition-colors"
                      >
                        <Star
                          className={`w-5 h-5 ${
                            active ? 'fill-[#FF6900] text-[#FF6900]' : 'text-[#CBD3DF]'
                          }`}
                        />
                      </button>
                    );
                  })}
                  <span className="text-xs text-[#5B6472] ml-2 tabular-nums">
                    {rating ? `${rating}/5` : 'Unrated'}
                  </span>
                </div>
              </div>

              <div>
                <label
                  htmlFor="eval-interview-date"
                  className="block text-xs font-semibold text-[#111315] mb-1.5"
                >
                  Interview Date & Time
                </label>
                <input
                  id="eval-interview-date"
                  type="datetime-local"
                  value={interviewDate}
                  onChange={(e) => setInterviewDate(e.target.value)}
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D4DAE3] rounded-lg focus:outline-none focus:border-[#FF6900] tabular-nums"
                />
              </div>

              <div>
                <label
                  htmlFor="eval-interview-location"
                  className="block text-xs font-semibold text-[#111315] mb-1.5"
                >
                  Interview Room / Video Link
                </label>
                <input
                  id="eval-interview-location"
                  type="text"
                  value={interviewLocation}
                  onChange={(e) => setInterviewLocation(e.target.value)}
                  placeholder="e.g. Madrid Lab Room 3 or MS Teams"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D4DAE3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                />
              </div>
            </div>

            <div>
              <label
                htmlFor="eval-candidate-msg"
                className="block text-xs font-semibold text-[#111315] mb-1.5"
              >
                Candidate-Facing Status Message (Visible in Public Tracker)
              </label>
              <textarea
                id="eval-candidate-msg"
                rows={3}
                value={candidateMessage}
                onChange={(e) => setCandidateMessage(e.target.value)}
                placeholder="Write a clear update shown when the applicant tracks their reference code..."
                className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D4DAE3] rounded-lg focus:outline-none focus:border-[#FF6900]"
              />
            </div>

            <div>
              <label
                htmlFor="eval-hr-notes"
                className="block text-xs font-semibold text-[#111315] mb-1.5"
              >
                Internal HR & Hiring Panel Notes (Private)
              </label>
              <textarea
                id="eval-hr-notes"
                rows={3}
                value={hrNotes}
                onChange={(e) => setHrNotes(e.target.value)}
                placeholder="Certification verification, salary expectations, interview feedback..."
                className="w-full px-3.5 py-2.5 text-sm bg-[#F7F8FA] border border-[#D4DAE3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
              />
            </div>
          </form>

          {/* Delete Record Section */}
          <div className="pt-4 border-t border-[#E2E6EC]">
            {!confirmDelete ? (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#B91C1C] hover:underline cursor-pointer"
              >
                <Trash2 className="w-3.5 h-3.5" />
                Remove candidate record
              </button>
            ) : (
              <div className="p-3.5 bg-[#FEF2F2] border border-[#FECACA] rounded-lg flex flex-wrap items-center justify-between gap-3">
                <p className="text-xs text-[#991B1B]">
                  Permanently delete this application and any uploaded CV file?
                </p>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="px-3 py-1.5 text-xs font-medium text-[#3A424D] bg-white border border-[#D4DAE3] rounded-md cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    onClick={handleDelete}
                    disabled={deleting}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-[#DC2626] hover:bg-[#B91C1C] rounded-md cursor-pointer"
                  >
                    {deleting ? 'Deleting...' : 'Confirm Delete'}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="px-6 py-4 border-t border-[#E2E6EC] bg-[#F7F8FA] flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-[#4A5360] hover:text-[#111315] cursor-pointer"
          >
            Close
          </button>
          <button
            type="submit"
            form="candidate-eval-form"
            disabled={saving}
            className="px-5 py-2 text-sm font-semibold text-white bg-[#FF6900] hover:bg-[#DC5500] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
          >
            {saving ? 'Saving...' : 'Save Evaluation'}
          </button>
        </div>
      </div>
    </div>
  );
}
