import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeft,
  Briefcase,
  Download,
  LayoutDashboard,
  LogOut,
  Pencil,
  Plus,
  Search,
  Trash2,
  Users,
} from 'lucide-react';
import {
  deleteAdminJob,
  fetchAdminApplications,
  fetchAdminJobs,
  fetchAdminOverview,
  formatDateTime,
  formatShortDate,
  updateAdminJob,
} from '../lib/api';
import {
  APPLICATION_STAGES,
  type ApplicationRecord,
  type ApplicationStage,
  type DashboardOverview,
  type HrUser,
  type JobPosting,
  type JobStatus,
} from '../types/recruitment';
import { CandidateEvaluationDrawer } from './CandidateEvaluationDrawer';
import { JobEditorModal } from './JobEditorModal';

interface HrDashboardProps {
  token: string;
  user: HrUser;
  onBackToCareers: () => void;
  onSignOut: () => void;
}

type AdminTab = 'overview' | 'candidates' | 'jobs';

function getStageTextColor(stage: ApplicationStage): string {
  switch (stage) {
    case 'Hired':
    case 'Offer':
      return 'text-[#15803D] font-semibold';
    case 'Technical Interview':
    case 'Final Review':
      return 'text-[#FF6900] font-semibold';
    case 'Rejected':
      return 'text-[#B91C1C] font-medium';
    default:
      return 'text-[#3A424D] font-medium';
  }
}

function getJobStatusColor(status: JobStatus): string {
  if (status === 'Open') return 'text-[#15803D] font-semibold';
  if (status === 'Draft') return 'text-[#B45309] font-semibold';
  return 'text-[#6B7482] font-medium';
}

function escapeCsvCell(value: string | number | null | undefined): string {
  const str = String(value ?? '');
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function HrDashboard({ token, user, onBackToCareers, onSignOut }: HrDashboardProps) {
  const [activeTab, setActiveTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<DashboardOverview | null>(null);
  const [jobs, setJobs] = useState<JobPosting[]>([]);
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Candidate Filters
  const [candidateStage, setCandidateStage] = useState<string>('All');
  const [candidateJobId, setCandidateJobId] = useState<string>('');
  const [candidateQuery, setCandidateQuery] = useState<string>('');

  // Modals / Drawers
  const [editingJob, setEditingJob] = useState<JobPosting | null | undefined>(undefined);
  const [selectedCandidate, setSelectedCandidate] = useState<ApplicationRecord | null>(null);
  const [confirmDeleteJobId, setConfirmDeleteJobId] = useState<number | null>(null);

  const loadAll = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const [ov, jobRes, appRes] = await Promise.all([
        fetchAdminOverview(token),
        fetchAdminJobs(token),
        fetchAdminApplications(token, {
          stage: candidateStage,
          jobId: candidateJobId ? Number(candidateJobId) : null,
          q: candidateQuery.trim() || undefined,
        }),
      ]);
      setOverview(ov);
      setJobs(jobRes.jobs);
      setApplications(appRes.applications);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load HR dashboard data.');
    } finally {
      setLoading(false);
    }
  }, [token, candidateStage, candidateJobId, candidateQuery]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void loadAll();
    }, 120);
    return () => clearTimeout(timer);
  }, [loadAll]);

  async function handleQuickJobStatus(job: JobPosting, nextStatus: JobStatus) {
    try {
      await updateAdminJob(token, job.id, { status: nextStatus });
      void loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update job status.');
    }
  }

  async function handleDeleteJob(jobId: number) {
    try {
      await deleteAdminJob(token, jobId);
      setConfirmDeleteJobId(null);
      void loadAll();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to delete job requisition.');
    }
  }

  function handleExportCsv() {
    const headers = [
      'Reference Code',
      'Candidate Name',
      'Email',
      'Phone',
      'Location',
      'Experience (Years)',
      'Requisition',
      'Role Title',
      'Division',
      'Stage',
      'Rating',
      'Interview Date',
      'Submitted Date',
    ];
    const lines = [
      headers.map(escapeCsvCell).join(','),
      ...applications.map((a) =>
        [
          a.referenceCode,
          a.fullName,
          a.email,
          a.phone,
          a.location,
          a.yearsExperience,
          a.jobRequisitionCode,
          a.jobTitle,
          a.jobDivision,
          a.stage,
          a.rating ?? '',
          a.interviewDate ?? '',
          a.createdAt,
        ]
          .map(escapeCsvCell)
          .join(',')
      ),
    ];
    const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `applus-recruitment-candidates-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  }

  const tabLabels: Record<AdminTab, string> = {
    overview: 'Overview',
    candidates: 'Candidate Pipeline',
    jobs: 'Job Requisitions',
  };

  return (
    <div className="min-h-screen bg-[#F7F8FA] text-[#111315] flex flex-col lg:flex-row">
      {/* Sidebar */}
      <aside className="w-full lg:w-64 bg-[#111315] text-white shrink-0 flex flex-col justify-between">
        <div>
          <div className="h-16 px-6 flex items-center border-b border-white/10">
            <span className="font-display text-base font-extrabold tracking-tight whitespace-nowrap">
              Applus<span className="text-[#FF6900]">+</span> HR Portal
            </span>
          </div>

          <nav aria-label="HR workspace navigation" className="p-3 space-y-1">
            <button
              type="button"
              onClick={() => setActiveTab('overview')}
              className={`w-full flex items-center gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                activeTab === 'overview'
                  ? 'bg-[#FF6900] text-white font-semibold'
                  : 'text-white/75 hover:bg-white/10 hover:text-white'
              }`}
            >
              <LayoutDashboard className="w-4 h-4 shrink-0" />
              Overview
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('candidates')}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                activeTab === 'candidates'
                  ? 'bg-[#FF6900] text-white font-semibold'
                  : 'text-white/75 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3">
                <Users className="w-4 h-4 shrink-0" />
                Candidate Pipeline
              </span>
              {overview && (
                <span className="font-mono text-xs tabular-nums opacity-85">
                  {overview.totalApplications}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('jobs')}
              className={`w-full flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm font-medium rounded-lg transition-colors cursor-pointer ${
                activeTab === 'jobs'
                  ? 'bg-[#FF6900] text-white font-semibold'
                  : 'text-white/75 hover:bg-white/10 hover:text-white'
              }`}
            >
              <span className="flex items-center gap-3">
                <Briefcase className="w-4 h-4 shrink-0" />
                Job Requisitions
              </span>
              {overview && (
                <span className="font-mono text-xs tabular-nums opacity-85">
                  {overview.openJobs}
                </span>
              )}
            </button>
          </nav>
        </div>

        <div className="p-4 border-t border-white/10 space-y-3">
          <div className="px-2">
            <p className="text-xs font-semibold text-white truncate">{user.name}</p>
            <p className="text-xs text-white/55 truncate">{user.email}</p>
          </div>
          <div className="flex flex-col gap-1">
            <button
              type="button"
              onClick={onBackToCareers}
              className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-white/75 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              View Public Careers Site
            </button>
            <button
              type="button"
              onClick={onSignOut}
              className="w-full flex items-center gap-2 px-3 py-2 text-xs font-medium text-white/75 hover:text-white hover:bg-white/10 rounded-lg transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              Sign Out
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on Left, Single Primary Action on Right */}
        <header className="h-16 bg-white border-b border-[#E2E6EC] px-6 flex items-center justify-between gap-6 sticky top-0 z-30">
          <div className="flex items-center gap-2 text-sm min-w-0">
            <span className="text-[#5B6472] whitespace-nowrap">Recruitment System</span>
            <span className="text-[#B4BDCB]" aria-hidden="true">
              /
            </span>
            <h1 className="font-display font-bold text-[#111315] truncate">
              {tabLabels[activeTab]}
            </h1>
          </div>

          <button
            type="button"
            onClick={() => setEditingJob(null)}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#FF6900] hover:bg-[#DC5500] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            New Requisition
          </button>
        </header>

        <main className="p-6 max-w-[1320px] w-full mx-auto space-y-6 flex-1">
          {error && (
            <div
              role="alert"
              className="p-4 rounded-lg bg-[#FEF2F2] border border-[#FECACA] text-sm text-[#B91C1C] flex items-center justify-between gap-4"
            >
              <span>{error}</span>
              <button
                type="button"
                onClick={() => void loadAll()}
                className="text-xs font-semibold underline cursor-pointer shrink-0"
              >
                Retry
              </button>
            </div>
          )}

          {/* OVERVIEW TAB */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {/* 4-Column Flat KPI Grid */}
              <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-[#E2E6EC] rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-[#E2E6EC]">
                <div className="p-5">
                  <p className="text-xs font-medium text-[#5B6472]">Open Requisitions</p>
                  <p className="font-display text-3xl font-extrabold text-[#111315] mt-2 tabular-nums">
                    {overview ? overview.openJobs : '—'}
                  </p>
                  <p className="text-xs text-[#6B7482] mt-1 tabular-nums">
                    {overview ? `${overview.totalJobs} total records` : 'Loading'}
                  </p>
                </div>
                <div className="p-5">
                  <p className="text-xs font-medium text-[#5B6472]">Total Applicants</p>
                  <p className="font-display text-3xl font-extrabold text-[#111315] mt-2 tabular-nums">
                    {overview ? overview.totalApplications : '—'}
                  </p>
                  <p className="text-xs text-[#6B7482] mt-1">Stored in local SQLite</p>
                </div>
                <div className="p-5">
                  <p className="text-xs font-medium text-[#5B6472]">Active Interviews</p>
                  <p className="font-display text-3xl font-extrabold text-[#FF6900] mt-2 tabular-nums">
                    {overview ? overview.inInterview : '—'}
                  </p>
                  <p className="text-xs text-[#6B7482] mt-1">Technical & Final review</p>
                </div>
                <div className="p-5">
                  <p className="text-xs font-medium text-[#5B6472]">Offers & Hired</p>
                  <p className="font-display text-3xl font-extrabold text-[#15803D] mt-2 tabular-nums">
                    {overview ? overview.offersAndHired : '—'}
                  </p>
                  <p className="text-xs text-[#6B7482] mt-1">Completed selections</p>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                {/* Pipeline Breakdown */}
                <section className="lg:col-span-6 bg-white border border-[#E2E6EC] rounded-xl p-6">
                  <div className="flex items-center justify-between mb-5">
                    <h2 className="font-display text-base font-bold text-[#111315]">
                      Pipeline Stage Breakdown
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('candidates')}
                      className="text-xs font-semibold text-[#FF6900] hover:underline cursor-pointer"
                    >
                      Open Pipeline
                    </button>
                  </div>
                  <div className="space-y-3.5">
                    {APPLICATION_STAGES.map((stage) => {
                      const count = overview?.stageCounts[stage] ?? 0;
                      const pct =
                        overview && overview.totalApplications > 0
                          ? Math.round((count / overview.totalApplications) * 100)
                          : 0;
                      return (
                        <div key={stage}>
                          <div className="flex items-center justify-between text-xs mb-1">
                            <span className="font-medium text-[#111315]">{stage}</span>
                            <span className="font-mono text-[#5B6472] tabular-nums">
                              {count} ({pct}%)
                            </span>
                          </div>
                          <div className="h-2 bg-[#ECEFF4] rounded-full overflow-hidden">
                            <div
                              className={`h-full rounded-full ${
                                stage === 'Rejected'
                                  ? 'bg-[#94A3B8]'
                                  : stage === 'Offer' || stage === 'Hired'
                                    ? 'bg-[#16A34A]'
                                    : 'bg-[#FF6900]'
                              }`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </section>

                {/* Division Breakdown Table */}
                <section className="lg:col-span-6 bg-white border border-[#E2E6EC] rounded-xl overflow-hidden">
                  <div className="px-6 py-5 border-b border-[#E2E6EC] flex items-center justify-between">
                    <h2 className="font-display text-base font-bold text-[#111315]">
                      Hiring Activity by Division
                    </h2>
                    <button
                      type="button"
                      onClick={() => setActiveTab('jobs')}
                      className="text-xs font-semibold text-[#FF6900] hover:underline cursor-pointer"
                    >
                      Manage Roles
                    </button>
                  </div>
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#E2E6EC] bg-[#F7F8FA] text-xs text-[#5B6472]">
                        <th className="text-left font-semibold px-6 py-3">Division</th>
                        <th className="text-right font-semibold px-6 py-3">Open Roles</th>
                        <th className="text-right font-semibold px-6 py-3">Applicants</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E6EC]">
                      {(overview?.divisionCounts ?? []).map((row) => (
                        <tr key={row.division} className="hover:bg-[#FAFBFD]">
                          <td className="px-6 py-3.5 font-medium text-[#111315]">{row.division}</td>
                          <td className="px-6 py-3.5 text-right font-mono tabular-nums text-[#3A424D]">
                            {row.openJobs}
                          </td>
                          <td className="px-6 py-3.5 text-right font-mono tabular-nums text-[#111315] font-semibold">
                            {row.applications}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              </div>

              {/* Recent Applications */}
              <section className="bg-white border border-[#E2E6EC] rounded-xl overflow-hidden">
                <div className="px-6 py-5 border-b border-[#E2E6EC] flex items-center justify-between">
                  <h2 className="font-display text-base font-bold text-[#111315]">
                    Recent Candidate Submissions
                  </h2>
                  <button
                    type="button"
                    onClick={() => setActiveTab('candidates')}
                    className="text-xs font-semibold text-[#111315] hover:text-[#FF6900] cursor-pointer"
                  >
                    View All Candidates
                  </button>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#E2E6EC] bg-[#F7F8FA] text-xs text-[#5B6472]">
                        <th className="text-left font-semibold px-6 py-3">Candidate</th>
                        <th className="text-left font-semibold px-6 py-3">Role</th>
                        <th className="text-left font-semibold px-6 py-3">Stage</th>
                        <th className="text-left font-semibold px-6 py-3">Interview</th>
                        <th className="text-right font-semibold px-6 py-3">Submitted</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E6EC]">
                      {(overview?.recentApplications ?? []).map((app) => (
                        <tr
                          key={app.id}
                          onClick={() => setSelectedCandidate(app)}
                          className="hover:bg-[#FAFBFD] cursor-pointer transition-colors"
                        >
                          <td className="px-6 py-3.5">
                            <p className="font-semibold text-[#111315]">{app.fullName}</p>
                            <p className="font-mono text-xs text-[#5B6472] tabular-nums">
                              {app.referenceCode}
                            </p>
                          </td>
                          <td className="px-6 py-3.5">
                            <p className="text-[#111315] font-medium">{app.jobTitle}</p>
                            <p className="text-xs text-[#5B6472]">{app.jobDivision}</p>
                          </td>
                          <td className={`px-6 py-3.5 text-xs ${getStageTextColor(app.stage)}`}>
                            {app.stage}
                          </td>
                          <td className="px-6 py-3.5 text-xs text-[#4A5360] tabular-nums">
                            {app.interviewDate ? formatDateTime(app.interviewDate) : '—'}
                          </td>
                          <td className="px-6 py-3.5 text-right text-xs text-[#5B6472] tabular-nums">
                            {formatShortDate(app.createdAt)}
                          </td>
                        </tr>
                      ))}
                      {overview && overview.recentApplications.length === 0 && (
                        <tr>
                          <td colSpan={5} className="px-6 py-10 text-center text-sm text-[#5B6472]">
                            No candidate applications submitted yet.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </section>
            </div>
          )}

          {/* CANDIDATE PIPELINE TAB */}
          {activeTab === 'candidates' && (
            <div className="space-y-4">
              <div className="bg-white border border-[#E2E6EC] rounded-xl p-4 space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                  <div className="md:col-span-5 relative">
                    <Search className="w-4 h-4 text-[#6B7482] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="search"
                      value={candidateQuery}
                      onChange={(e) => setCandidateQuery(e.target.value)}
                      placeholder="Search candidate name, email, or reference code..."
                      className="w-full pl-10 pr-3.5 py-2 text-sm bg-[#F7F8FA] border border-[#D4DAE3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                    />
                  </div>
                  <div className="md:col-span-4">
                    <select
                      aria-label="Filter candidates by job requisition"
                      value={candidateJobId}
                      onChange={(e) => setCandidateJobId(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-[#F7F8FA] border border-[#D4DAE3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900]"
                    >
                      <option value="">All Job Requisitions</option>
                      {jobs.map((j) => (
                        <option key={j.id} value={j.id}>
                          {j.requisitionCode} — {j.title}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="md:col-span-3 flex justify-end">
                    <button
                      type="button"
                      onClick={handleExportCsv}
                      disabled={applications.length === 0}
                      className="w-full md:w-auto inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-semibold text-[#111315] bg-[#F7F8FA] hover:bg-[#ECEFF4] disabled:opacity-50 border border-[#D4DAE3] rounded-lg transition-colors cursor-pointer whitespace-nowrap shrink-0"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Download CSV
                    </button>
                  </div>
                </div>

                {/* Stage Segmented Filter */}
                <div className="flex items-center gap-1.5 flex-wrap pt-1">
                  {(['All', ...APPLICATION_STAGES] as const).map((st) => {
                    const active = candidateStage === st;
                    return (
                      <button
                        key={st}
                        type="button"
                        onClick={() => setCandidateStage(st)}
                        className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                          active
                            ? 'bg-[#111315] text-white'
                            : 'bg-[#F1F3F6] text-[#4A5360] hover:bg-[#E4E8EE] hover:text-[#111315]'
                        }`}
                      >
                        {st}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="bg-white border border-[#E2E6EC] rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-[#E2E6EC] bg-[#F7F8FA] text-xs text-[#5B6472]">
                        <th className="text-left font-semibold px-5 py-3">Candidate</th>
                        <th className="text-left font-semibold px-5 py-3">Requisition & Role</th>
                        <th className="text-right font-semibold px-5 py-3">Exp.</th>
                        <th className="text-left font-semibold px-5 py-3">Stage</th>
                        <th className="text-right font-semibold px-5 py-3">Rating</th>
                        <th className="text-right font-semibold px-5 py-3">Submitted</th>
                        <th className="text-right font-semibold px-5 py-3">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E6EC]">
                      {loading ? (
                        <tr>
                          <td colSpan={7} className="px-5 py-10 text-center text-sm text-[#5B6472]">
                            Loading candidate pipeline...
                          </td>
                        </tr>
                      ) : applications.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="px-5 py-12 text-center text-sm text-[#5B6472]">
                            No candidates match the active filters.
                          </td>
                        </tr>
                      ) : (
                        applications.map((app) => (
                          <tr
                            key={app.id}
                            className="hover:bg-[#FAFBFD] transition-colors"
                          >
                            <td className="px-5 py-3.5">
                              <p className="font-semibold text-[#111315]">{app.fullName}</p>
                              <p className="text-xs text-[#5B6472]">
                                <span className="font-mono tabular-nums">{app.referenceCode}</span>{' '}
                                · {app.location}
                              </p>
                            </td>
                            <td className="px-5 py-3.5">
                              <p className="font-medium text-[#111315]">{app.jobTitle}</p>
                              <p className="text-xs text-[#5B6472]">
                                <span className="font-mono">{app.jobRequisitionCode}</span> ·{' '}
                                {app.jobDivision}
                              </p>
                            </td>
                            <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-[#3A424D]">
                              {app.yearsExperience}y
                            </td>
                            <td className={`px-5 py-3.5 text-xs ${getStageTextColor(app.stage)}`}>
                              {app.stage}
                            </td>
                            <td className="px-5 py-3.5 text-right font-mono text-xs tabular-nums text-[#3A424D]">
                              {app.rating ? `${app.rating}/5` : '—'}
                            </td>
                            <td className="px-5 py-3.5 text-right text-xs text-[#5B6472] tabular-nums">
                              {formatShortDate(app.createdAt)}
                            </td>
                            <td className="px-5 py-3.5 text-right">
                              <button
                                type="button"
                                onClick={() => setSelectedCandidate(app)}
                                className="px-3 py-1.5 text-xs font-semibold text-[#111315] bg-white border border-[#D4DAE3] hover:border-[#111315] rounded-md transition-colors cursor-pointer whitespace-nowrap"
                              >
                                Evaluate
                              </button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* JOB REQUISITIONS TAB */}
          {activeTab === 'jobs' && (
            <div className="bg-white border border-[#E2E6EC] rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-[#E2E6EC] bg-[#F7F8FA] text-xs text-[#5B6472]">
                      <th className="text-left font-semibold px-5 py-3">Requisition & Role</th>
                      <th className="text-left font-semibold px-5 py-3">Division</th>
                      <th className="text-left font-semibold px-5 py-3">Location</th>
                      <th className="text-right font-semibold px-5 py-3">Applicants</th>
                      <th className="text-left font-semibold px-5 py-3">Status</th>
                      <th className="text-right font-semibold px-5 py-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E2E6EC]">
                    {jobs.map((job) => (
                      <tr key={job.id} className="hover:bg-[#FAFBFD]">
                        <td className="px-5 py-4">
                          <p className="font-mono text-xs text-[#5B6472] tabular-nums">
                            {job.requisitionCode} · {job.employmentType}
                          </p>
                          <p className="font-semibold text-[#111315] mt-0.5">{job.title}</p>
                        </td>
                        <td className="px-5 py-4 text-xs text-[#3A424D]">{job.division}</td>
                        <td className="px-5 py-4 text-xs text-[#3A424D]">
                          {job.location} · {job.workMode}
                        </td>
                        <td className="px-5 py-4 text-right font-mono text-sm font-semibold tabular-nums text-[#111315]">
                          {job.applicantCount ?? 0}
                        </td>
                        <td className="px-5 py-4">
                          <select
                            aria-label={`Status for ${job.title}`}
                            value={job.status}
                            onChange={(e) =>
                              void handleQuickJobStatus(job, e.target.value as JobStatus)
                            }
                            className={`text-xs bg-transparent border border-[#D4DAE3] rounded-md px-2 py-1 focus:outline-none focus:border-[#FF6900] cursor-pointer ${getJobStatusColor(
                              job.status
                            )}`}
                          >
                            <option value="Open">Open</option>
                            <option value="Draft">Draft</option>
                            <option value="Closed">Closed</option>
                          </select>
                        </td>
                        <td className="px-5 py-4 text-right">
                          {confirmDeleteJobId === job.id ? (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteJobId(null)}
                                className="px-2.5 py-1 text-xs text-[#4A5360] border border-[#D4DAE3] rounded cursor-pointer"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteJob(job.id)}
                                className="px-2.5 py-1 text-xs font-semibold text-white bg-[#DC2626] rounded cursor-pointer"
                              >
                                Delete
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => setEditingJob(job)}
                                aria-label={`Edit ${job.title}`}
                                className="p-2 text-[#4A5360] hover:text-[#111315] hover:bg-[#F1F3F6] rounded-md cursor-pointer"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteJobId(job.id)}
                                aria-label={`Delete ${job.title}`}
                                className="p-2 text-[#5B6472] hover:text-[#B91C1C] hover:bg-[#FEF2F2] rounded-md cursor-pointer"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    ))}
                    {jobs.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-5 py-12 text-center text-sm text-[#5B6472]">
                          No requisitions created yet. Click New Requisition to publish your first
                          open role.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </main>
      </div>

      {/* Job Create / Edit Modal */}
      {editingJob !== undefined && (
        <JobEditorModal
          token={token}
          job={editingJob}
          onClose={() => setEditingJob(undefined)}
          onSaved={() => {
            setEditingJob(undefined);
            void loadAll();
          }}
        />
      )}

      {/* Candidate Evaluation Drawer */}
      {selectedCandidate && (
        <CandidateEvaluationDrawer
          token={token}
          application={selectedCandidate}
          onClose={() => setSelectedCandidate(null)}
          onUpdated={(updated) => {
            setSelectedCandidate(updated);
            void loadAll();
          }}
          onDeleted={() => {
            setSelectedCandidate(null);
            void loadAll();
          }}
        />
      )}
    </div>
  );
}
