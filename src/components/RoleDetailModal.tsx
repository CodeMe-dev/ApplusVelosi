import { useState, type FormEvent } from 'react';
import { Check, Copy, FileText, Upload, X } from 'lucide-react';
import { formatShortDate, submitApplication } from '../lib/api';
import type { JobPosting } from '../types/recruitment';

interface RoleDetailModalProps {
  job: JobPosting;
  onClose: () => void;
  onSubmitted: (referenceCode: string, email: string) => void;
}

export function RoleDetailModal({ job, onClose, onSubmitted }: RoleDetailModalProps) {
  const [activeTab, setActiveTab] = useState<'details' | 'apply'>('details');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [location, setLocation] = useState('');
  const [yearsExperience, setYearsExperience] = useState('3');
  const [currentRole, setCurrentRole] = useState('');
  const [linkedinUrl, setLinkedinUrl] = useState('');
  const [coverLetter, setCoverLetter] = useState('');
  const [resumeFile, setResumeFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmation, setConfirmation] = useState<{
    referenceCode: string;
    email: string;
    submittedAt: string;
  } | null>(null);
  const [copied, setCopied] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);

    try {
      const formData = new FormData();
      formData.append('jobId', String(job.id));
      formData.append('fullName', fullName.trim());
      formData.append('email', email.trim());
      formData.append('phone', phone.trim());
      formData.append('location', location.trim());
      formData.append('yearsExperience', yearsExperience);
      formData.append('currentRole', currentRole.trim());
      formData.append('linkedinUrl', linkedinUrl.trim());
      formData.append('coverLetter', coverLetter.trim());
      if (resumeFile) {
        formData.append('resume', resumeFile);
      }

      const result = await submitApplication(formData);
      setConfirmation({
        referenceCode: result.referenceCode,
        email: email.trim().toLowerCase(),
        submittedAt: result.submittedAt,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to submit application.');
    } finally {
      setSubmitting(false);
    }
  }

  function handleCopyCode() {
    if (!confirmation) return;
    navigator.clipboard?.writeText(confirmation.referenceCode).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#111315]/55 backdrop-blur-[2px] flex items-center justify-center p-4 sm:p-6 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="role-modal-title"
    >
      <div className="w-full max-w-3xl bg-white rounded-xl border border-[#E2E6EC] shadow-xl my-auto overflow-hidden flex flex-col max-h-[90vh]">
        {/* Modal Header */}
        <div className="px-6 py-5 border-b border-[#E2E6EC] flex items-start justify-between gap-4 bg-white">
          <div className="min-w-0">
            <p className="text-xs font-mono text-[#5B6472] tabular-nums">
              {job.requisitionCode} · {job.division} · {job.department}
            </p>
            <h2
              id="role-modal-title"
              className="font-display text-xl sm:text-2xl font-bold text-[#111315] mt-1 tracking-tight"
            >
              {job.title}
            </h2>
            <p className="text-sm text-[#4A5360] mt-1.5">
              {job.location} · {job.workMode} · {job.employmentType} · {job.salaryRange}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close role dialog"
            className="p-2 text-[#5B6472] hover:text-[#111315] hover:bg-[#F1F3F6] rounded-lg transition-colors cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Mode Tabs (hidden once submitted) */}
        {!confirmation && (
          <div className="px-6 py-3 bg-[#F7F8FA] border-b border-[#E2E6EC] flex items-center justify-between gap-4">
            <div className="flex items-center gap-1 p-1 bg-[#E9EDF2] rounded-lg">
              <button
                type="button"
                onClick={() => setActiveTab('details')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === 'details'
                    ? 'bg-white text-[#111315] shadow-xs'
                    : 'text-[#4A5360] hover:text-[#111315]'
                }`}
              >
                Role Specification
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('apply')}
                className={`px-3.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                  activeTab === 'apply'
                    ? 'bg-white text-[#111315] shadow-xs'
                    : 'text-[#4A5360] hover:text-[#111315]'
                }`}
              >
                Submit Application
              </button>
            </div>
            <span className="text-xs text-[#5B6472] hidden sm:inline tabular-nums">
              Posted {formatShortDate(job.createdAt)} · Experience: {job.experienceLevel}
            </span>
          </div>
        )}

        {/* Body */}
        <div className="p-6 overflow-y-auto flex-1">
          {confirmation ? (
            <div className="py-6 max-w-xl mx-auto">
              <p className="text-xs font-semibold text-[#16A34A]">Application Recorded</p>
              <h3 className="font-display text-2xl font-bold text-[#111315] mt-1">
                Thank you for applying to Applus+
              </h3>
              <p className="text-sm text-[#4A5360] mt-2 leading-relaxed">
                Your application for <strong className="text-[#111315]">{job.title}</strong> has
                been saved directly to our local recruitment database. Keep your reference code to
                check interview updates at any time.
              </p>

              <div className="mt-6 p-5 bg-[#F7F8FA] border border-[#E2E6EC] rounded-lg flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div>
                  <p className="text-xs text-[#5B6472]">Application Reference Code</p>
                  <p className="font-mono text-2xl font-semibold text-[#111315] mt-1 tabular-nums">
                    {confirmation.referenceCode}
                  </p>
                  <p className="text-xs text-[#5B6472] mt-1">
                    Registered email: {confirmation.email}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyCode}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#111315] bg-white border border-[#D4DAE3] hover:bg-[#F1F3F6] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-[#16A34A]" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copy Code
                    </>
                  )}
                </button>
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-3">
                <button
                  type="button"
                  onClick={() => onSubmitted(confirmation.referenceCode, confirmation.email)}
                  className="px-5 py-2.5 text-sm font-semibold text-white bg-[#FF6900] hover:bg-[#DC5500] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                >
                  Track Application Status
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-4 py-2.5 text-sm font-medium text-[#3A424D] hover:text-[#111315] cursor-pointer whitespace-nowrap shrink-0"
                >
                  Return to Open Roles
                </button>
              </div>
            </div>
          ) : activeTab === 'details' ? (
            <div className="space-y-6">
              <div>
                <h3 className="font-display text-sm font-bold text-[#111315] mb-2">
                  Role Overview
                </h3>
                <p className="text-sm text-[#3A424D] leading-relaxed">{job.summary}</p>
              </div>

              {job.responsibilities.length > 0 && (
                <div>
                  <h3 className="font-display text-sm font-bold text-[#111315] mb-2.5">
                    Key Responsibilities
                  </h3>
                  <ul className="space-y-2 text-sm text-[#3A424D] leading-relaxed list-disc pl-5">
                    {job.responsibilities.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}

              {job.requirements.length > 0 && (
                <div>
                  <h3 className="font-display text-sm font-bold text-[#111315] mb-2.5">
                    Qualifications & Experience
                  </h3>
                  <ul className="space-y-2 text-sm text-[#3A424D] leading-relaxed list-disc pl-5">
                    {job.requirements.map((item, idx) => (
                      <li key={idx}>{item}</li>
                    ))}
                  </ul>
                </div>
              )}

              {job.certifications.length > 0 && (
                <div className="pt-4 border-t border-[#E2E6EC]">
                  <h3 className="font-display text-sm font-bold text-[#111315] mb-1.5">
                    Relevant Standards & Certifications
                  </h3>
                  <p className="text-sm text-[#4A5360]">{job.certifications.join(' · ')}</p>
                </div>
              )}
            </div>
          ) : (
            <form id="candidate-apply-form" onSubmit={handleSubmit} className="space-y-5">
              {error && (
                <div
                  role="alert"
                  className="p-3.5 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C]"
                >
                  {error}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label
                    htmlFor="apply-fullName"
                    className="block text-xs font-semibold text-[#111315] mb-1.5"
                  >
                    Full Name *
                  </label>
                  <input
                    id="apply-fullName"
                    type="text"
                    required
                    value={fullName}
                    onChange={(e) => setFullName(e.target.value)}
                    placeholder="e.g. Elena Alvarez"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D4DAE3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="apply-email"
                    className="block text-xs font-semibold text-[#111315] mb-1.5"
                  >
                    Email Address *
                  </label>
                  <input
                    id="apply-email"
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="elena.alvarez@example.com"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D4DAE3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="apply-phone"
                    className="block text-xs font-semibold text-[#111315] mb-1.5"
                  >
                    Phone Number *
                  </label>
                  <input
                    id="apply-phone"
                    type="tel"
                    required
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+34 600 000 000"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D4DAE3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="apply-location"
                    className="block text-xs font-semibold text-[#111315] mb-1.5"
                  >
                    Current City & Country *
                  </label>
                  <input
                    id="apply-location"
                    type="text"
                    required
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Barcelona, Spain"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D4DAE3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="apply-currentRole"
                    className="block text-xs font-semibold text-[#111315] mb-1.5"
                  >
                    Current or Most Recent Role
                  </label>
                  <input
                    id="apply-currentRole"
                    type="text"
                    value={currentRole}
                    onChange={(e) => setCurrentRole(e.target.value)}
                    placeholder="Quality Assurance Engineer"
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D4DAE3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                  />
                </div>
                <div>
                  <label
                    htmlFor="apply-experience"
                    className="block text-xs font-semibold text-[#111315] mb-1.5"
                  >
                    Years of Experience *
                  </label>
                  <input
                    id="apply-experience"
                    type="number"
                    min={0}
                    max={50}
                    required
                    value={yearsExperience}
                    onChange={(e) => setYearsExperience(e.target.value)}
                    className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D4DAE3] rounded-lg focus:outline-none focus:border-[#FF6900] tabular-nums"
                  />
                </div>
              </div>

              <div>
                <label
                  htmlFor="apply-linkedin"
                  className="block text-xs font-semibold text-[#111315] mb-1.5"
                >
                  LinkedIn or Technical Portfolio URL
                </label>
                <input
                  id="apply-linkedin"
                  type="url"
                  value={linkedinUrl}
                  onChange={(e) => setLinkedinUrl(e.target.value)}
                  placeholder="https://www.linkedin.com/in/your-profile"
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D4DAE3] rounded-lg focus:outline-none focus:border-[#FF6900]"
                />
              </div>

              <div>
                <label
                  htmlFor="apply-resume"
                  className="block text-xs font-semibold text-[#111315] mb-1.5"
                >
                  Resume / CV (PDF, DOC, DOCX — max 5 MB)
                </label>
                <label
                  htmlFor="apply-resume"
                  className="flex items-center justify-between gap-3 px-4 py-3 border border-dashed border-[#C7D0DC] hover:border-[#FF6900] bg-[#F7F8FA] rounded-lg cursor-pointer transition-colors"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {resumeFile ? (
                      <FileText className="w-4 h-4 text-[#FF6900] shrink-0" />
                    ) : (
                      <Upload className="w-4 h-4 text-[#5B6472] shrink-0" />
                    )}
                    <span className="text-sm text-[#3A424D] truncate">
                      {resumeFile
                        ? `${resumeFile.name} (${(resumeFile.size / 1024).toFixed(0)} KB)`
                        : 'Select resume file from your computer'}
                    </span>
                  </div>
                  <span className="text-xs font-semibold text-[#FF6900] whitespace-nowrap shrink-0">
                    {resumeFile ? 'Change' : 'Browse'}
                  </span>
                </label>
                <input
                  id="apply-resume"
                  type="file"
                  accept=".pdf,.doc,.docx"
                  onChange={(e) => setResumeFile(e.target.files?.[0] ?? null)}
                  className="sr-only"
                />
              </div>

              <div>
                <label
                  htmlFor="apply-cover"
                  className="block text-xs font-semibold text-[#111315] mb-1.5"
                >
                  Certifications & Cover Note
                </label>
                <textarea
                  id="apply-cover"
                  rows={4}
                  value={coverLetter}
                  onChange={(e) => setCoverLetter(e.target.value)}
                  placeholder="Summarize your technical certifications, relevant industry experience, and availability..."
                  className="w-full px-3.5 py-2.5 text-sm bg-white border border-[#D4DAE3] rounded-lg focus:outline-none focus:border-[#FF6900] resize-y"
                />
              </div>
            </form>
          )}
        </div>

        {/* Modal Footer */}
        {!confirmation && (
          <div className="px-6 py-4 border-t border-[#E2E6EC] bg-[#F7F8FA] flex items-center justify-between gap-4">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 text-sm font-medium text-[#4A5360] hover:text-[#111315] cursor-pointer whitespace-nowrap shrink-0"
            >
              Close
            </button>
            {activeTab === 'details' ? (
              <button
                type="button"
                onClick={() => setActiveTab('apply')}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-[#FF6900] hover:bg-[#DC5500] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                Apply for this Role
              </button>
            ) : (
              <button
                type="submit"
                form="candidate-apply-form"
                disabled={submitting}
                className="px-5 py-2.5 text-sm font-semibold text-white bg-[#FF6900] hover:bg-[#DC5500] disabled:opacity-60 rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                {submitting ? 'Submitting...' : 'Submit Application'}
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
