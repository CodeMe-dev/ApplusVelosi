import { useState, type FormEvent } from 'react';
import { X } from 'lucide-react';
import { createAdminJob, updateAdminJob, type JobInputPayload } from '../lib/api';
import {
  DIVISIONS,
  type Division,
  type EmploymentType,
  type JobPosting,
  type JobStatus,
  type WorkMode,
} from '../types/recruitment';

interface JobEditorModalProps {
  token: string;
  job?: JobPosting | null;
  onClose: () => void;
  onSaved: (job: JobPosting) => void;
}

export function JobEditorModal({ token, job, onClose, onSaved }: JobEditorModalProps) {
  const isEditing = Boolean(job);
  const [title, setTitle] = useState(job?.title ?? '');
  const [division, setDivision] = useState<Division>(job?.division ?? 'Energy & Industry');
  const [department, setDepartment] = useState(job?.department ?? '');
  const [location, setLocation] = useState(job?.location ?? '');
  const [country, setCountry] = useState(job?.country ?? '');
  const [workMode, setWorkMode] = useState<WorkMode>(job?.workMode ?? 'On-site');
  const [employmentType, setEmploymentType] = useState<EmploymentType>(
    job?.employmentType ?? 'Full-time'
  );
  const [experienceLevel, setExperienceLevel] = useState(job?.experienceLevel ?? '3+ years');
  const [salaryRange, setSalaryRange] = useState(job?.salaryRange ?? '');
  const [status, setStatus] = useState<JobStatus>(job?.status ?? 'Open');
  const [summary, setSummary] = useState(job?.summary ?? '');
  const [responsibilitiesText, setResponsibilitiesText] = useState(
    job?.responsibilities.join('\n') ?? ''
  );
  const [requirementsText, setRequirementsText] = useState(job?.requirements.join('\n') ?? '');
  const [certificationsText, setCertificationsText] = useState(
    job?.certifications.join('\n') ?? ''
  );
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSaving(true);

    const payload: JobInputPayload = {
      title: title.trim(),
      division,
      department: department.trim() || division,
      location: location.trim(),
      country: country.trim() || location.split(',').pop()?.trim() || 'International',
      workMode,
      employmentType,
      experienceLevel: experienceLevel.trim() || '3+ years',
      salaryRange: salaryRange.trim() || 'Competitive',
      summary: summary.trim(),
      responsibilities: responsibilitiesText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      requirements: requirementsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      certifications: certificationsText
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      status,
    };

    try {
      const result = isEditing && job
        ? await updateAdminJob(token, job.id, payload)
        : await createAdminJob(token, payload);
      onSaved(result.job);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save requisition.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 bg-[#111315]/55 backdrop-blur-[2px] flex items-center justify-center p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="job-editor-title"
    >
      <div className="w-full max-w-3xl bg-white border border-[#E2E6EC] rounded-xl shadow-xl my-auto flex flex-col max-h-[90vh] overflow-hidden">
        <div className="px-6 py-4 border-b border-[#E2E6EC] flex items-center justify-between gap-4">
          <div>
            <p className="text-xs font-mono text-[#5B6472]">
              {isEditing && job ? job.requisitionCode : 'New Job Requisition'}
            </p>
            <h2 id="job-editor-title" className="font-display text-lg font-bold text-[#111315]">
              {isEditing ? 'Edit Requisition' : 'Create Open Role'}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close requisition editor"
            className="p-2 text-[#5B6472] hover:text-[#111315] hover:bg-[#F1F3F6] rounded-lg cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form id="job-editor-form" onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5">
          {error && (
            <div
              role="alert"
              className="p-3 text-sm text-[#B91C1C] bg-[#FEF2F2] border border-[#FECACA] rounded-lg"
            >
              {error}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2">
              <label htmlFor="job-title" className="block text-xs font-semibold text-[#111315] mb-1.5">
                Position Title *
              </label>
              <input
                id="job-title"
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. Senior Electrical Safety Test Engineer"
                className="w-full px-3.5 py-2.5 text-sm border border-[#D4DAE3] rounded-lg focus:outline-none focus:border-[#FF6900]"
              />
            </div>

            <div>
              <label htmlFor="job-division" className="block text-xs font-semibold text-[#111315] mb-1.5">
                Applus+ Division *
              </label>
              <select
                id="job-division"
                value={division}
                onChange={(e) => setDivision(e.target.value as Division)}
                className="w-full px-3.5 py-2.5 text-sm border border-[#D4DAE3] rounded-lg bg-white focus:outline-none focus:border-[#FF6900]"
              >
                {DIVISIONS.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="job-department" className="block text-xs font-semibold text-[#111315] mb-1.5">
                Department / Unit
              </label>
              <input
                id="job-department"
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="e.g. EMC & Electrical Testing"
                className="w-full px-3.5 py-2.5 text-sm border border-[#D4DAE3] rounded-lg focus:outline-none focus:border-[#FF6900]"
              />
            </div>

            <div>
              <label htmlFor="job-location" className="block text-xs font-semibold text-[#111315] mb-1.5">
                Location (City, Country) *
              </label>
              <input
                id="job-location"
                type="text"
                required
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="e.g. Madrid, Spain"
                className="w-full px-3.5 py-2.5 text-sm border border-[#D4DAE3] rounded-lg focus:outline-none focus:border-[#FF6900]"
              />
            </div>

            <div>
              <label htmlFor="job-country" className="block text-xs font-semibold text-[#111315] mb-1.5">
                Country
              </label>
              <input
                id="job-country"
                type="text"
                value={country}
                onChange={(e) => setCountry(e.target.value)}
                placeholder="e.g. Spain"
                className="w-full px-3.5 py-2.5 text-sm border border-[#D4DAE3] rounded-lg focus:outline-none focus:border-[#FF6900]"
              />
            </div>

            <div>
              <label htmlFor="job-workMode" className="block text-xs font-semibold text-[#111315] mb-1.5">
                Work Mode
              </label>
              <select
                id="job-workMode"
                value={workMode}
                onChange={(e) => setWorkMode(e.target.value as WorkMode)}
                className="w-full px-3.5 py-2.5 text-sm border border-[#D4DAE3] rounded-lg bg-white focus:outline-none focus:border-[#FF6900]"
              >
                <option value="On-site">On-site</option>
                <option value="Hybrid">Hybrid</option>
                <option value="Remote">Remote</option>
              </select>
            </div>

            <div>
              <label htmlFor="job-type" className="block text-xs font-semibold text-[#111315] mb-1.5">
                Employment Type
              </label>
              <select
                id="job-type"
                value={employmentType}
                onChange={(e) => setEmploymentType(e.target.value as EmploymentType)}
                className="w-full px-3.5 py-2.5 text-sm border border-[#D4DAE3] rounded-lg bg-white focus:outline-none focus:border-[#FF6900]"
              >
                <option value="Full-time">Full-time</option>
                <option value="Contract">Contract</option>
                <option value="Graduate Program">Graduate Program</option>
              </select>
            </div>

            <div>
              <label htmlFor="job-exp" className="block text-xs font-semibold text-[#111315] mb-1.5">
                Experience Level
              </label>
              <input
                id="job-exp"
                type="text"
                value={experienceLevel}
                onChange={(e) => setExperienceLevel(e.target.value)}
                placeholder="e.g. 4+ years"
                className="w-full px-3.5 py-2.5 text-sm border border-[#D4DAE3] rounded-lg focus:outline-none focus:border-[#FF6900]"
              />
            </div>

            <div>
              <label htmlFor="job-salary" className="block text-xs font-semibold text-[#111315] mb-1.5">
                Compensation Range
              </label>
              <input
                id="job-salary"
                type="text"
                value={salaryRange}
                onChange={(e) => setSalaryRange(e.target.value)}
                placeholder="e.g. €52,000 – €65,000 / year"
                className="w-full px-3.5 py-2.5 text-sm border border-[#D4DAE3] rounded-lg focus:outline-none focus:border-[#FF6900]"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="job-status" className="block text-xs font-semibold text-[#111315] mb-1.5">
                Requisition Status
              </label>
              <select
                id="job-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as JobStatus)}
                className="w-full px-3.5 py-2.5 text-sm border border-[#D4DAE3] rounded-lg bg-white focus:outline-none focus:border-[#FF6900]"
              >
                <option value="Open">Open (Visible on Careers Portal)</option>
                <option value="Draft">Draft (Internal Only)</option>
                <option value="Closed">Closed (No Longer Accepting Applications)</option>
              </select>
            </div>
          </div>

          <div>
            <label htmlFor="job-summary" className="block text-xs font-semibold text-[#111315] mb-1.5">
              Role Summary *
            </label>
            <textarea
              id="job-summary"
              rows={3}
              required
              value={summary}
              onChange={(e) => setSummary(e.target.value)}
              placeholder="Concise overview of the mission and technical impact of this role..."
              className="w-full px-3.5 py-2.5 text-sm border border-[#D4DAE3] rounded-lg focus:outline-none focus:border-[#FF6900]"
            />
          </div>

          <div>
            <label htmlFor="job-resp" className="block text-xs font-semibold text-[#111315] mb-1.5">
              Key Responsibilities (one per line)
            </label>
            <textarea
              id="job-resp"
              rows={4}
              value={responsibilitiesText}
              onChange={(e) => setResponsibilitiesText(e.target.value)}
              placeholder="Execute accredited inspections according to ISO standards..."
              className="w-full px-3.5 py-2.5 text-sm border border-[#D4DAE3] rounded-lg focus:outline-none focus:border-[#FF6900]"
            />
          </div>

          <div>
            <label htmlFor="job-req" className="block text-xs font-semibold text-[#111315] mb-1.5">
              Qualifications & Requirements (one per line)
            </label>
            <textarea
              id="job-req"
              rows={4}
              value={requirementsText}
              onChange={(e) => setRequirementsText(e.target.value)}
              placeholder="B.Sc. in Mechanical or Electrical Engineering..."
              className="w-full px-3.5 py-2.5 text-sm border border-[#D4DAE3] rounded-lg focus:outline-none focus:border-[#FF6900]"
            />
          </div>

          <div>
            <label htmlFor="job-certs" className="block text-xs font-semibold text-[#111315] mb-1.5">
              Preferred Certifications (one per line)
            </label>
            <textarea
              id="job-certs"
              rows={2}
              value={certificationsText}
              onChange={(e) => setCertificationsText(e.target.value)}
              placeholder="ISO 9712 Level II&#10;ISO/IEC 17025"
              className="w-full px-3.5 py-2.5 text-sm border border-[#D4DAE3] rounded-lg focus:outline-none focus:border-[#FF6900]"
            />
          </div>
        </form>

        <div className="px-6 py-4 border-t border-[#E2E6EC] bg-[#F7F8FA] flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-medium text-[#4A5360] hover:text-[#111315] cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            form="job-editor-form"
            disabled={saving}
            className="px-5 py-2 text-sm font-semibold text-white bg-[#FF6900] hover:bg-[#DC5500] disabled:opacity-60 rounded-lg transition-colors cursor-pointer"
          >
            {saving ? 'Saving...' : isEditing ? 'Save Changes' : 'Publish Requisition'}
          </button>
        </div>
      </div>
    </div>
  );
}
