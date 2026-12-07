import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download, RotateCcw } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import {
  exportCandidatesToExcel,
  exportCriticalPositionsToExcel,
  exportGenericReportToExcel,
} from '../services/excelService';
import { recordActivityLog } from '../services/firestoreService';
import {
  computeDaysPassed,
  getCandidateOverdueAlerts,
  isCandidateAwaitingBiometric,
  isCandidateAwaitingMedical,
  isCandidateAwaitingTravel,
  isCandidateUnderVisa,
  MOBILIZATION_STAGES,
} from '../types/mobilization';
import { ScrollableTableWrapper } from './ScrollableTableWrapper';

type ReportId =
  | 'candidate_processing'
  | 'mobilization_status'
  | 'newly_joined'
  | 'closed_applicant'
  | 'critical_position'
  | 'department_performance'
  | 'agent_performance'
  | 'pending_action'
  | 'overdue_activity'
  | 'monthly_recruitment';

const REPORT_CATALOG: Array<{ id: ReportId; label: string; description: string }> = [
  {
    id: 'candidate_processing',
    label: 'Candidate Processing',
    description: 'Active candidates currently undergoing mobilization milestones and clearance.',
  },
  {
    id: 'mobilization_status',
    label: 'Mobilization Status',
    description: 'Stage-by-stage breakdown of candidate throughput across the pipeline.',
  },
  {
    id: 'newly_joined',
    label: 'Newly Joined Employee',
    description: 'Confirmed arrivals, joining dates, and pending onboarding documentation.',
  },
  {
    id: 'closed_applicant',
    label: 'Closed Applicant',
    description: 'Closed, backed-out, or rejected records with closure reasons and audit trail.',
  },
  {
    id: 'critical_position',
    label: 'Critical Position',
    description: 'Requisition fulfillment, CV pipeline counts, and remaining headcount balances.',
  },
  {
    id: 'department_performance',
    label: 'Department Performance',
    description: 'Cross-module hiring performance, active pipelines, and fill rates by department.',
  },
  {
    id: 'agent_performance',
    label: 'Processing Agent Performance',
    description: 'Candidate workloads, average days elapsed, and joining conversion by agent.',
  },
  {
    id: 'pending_action',
    label: 'Pending Action',
    description: 'Candidates with outstanding SALT, medical, biometric, visa, or travel clearances.',
  },
  {
    id: 'overdue_activity',
    label: 'Overdue Activity',
    description: 'Candidates exceeding elapsed processing thresholds or past tentative travel dates.',
  },
  {
    id: 'monthly_recruitment',
    label: 'Monthly Recruitment',
    description: 'Month-by-month registrations, joining confirmations, and closures.',
  },
];

function inDateRange(dateStr: string | undefined, from: string, to: string): boolean {
  if (!from && !to) return true;
  if (!dateStr) return false;
  const iso = dateStr.slice(0, 10);
  if (from && iso < from) return false;
  if (to && iso > to) return false;
  return true;
}

export function ReportsModule() {
  const {
    activeUnderprocess,
    newlyJoined,
    closedApplicants,
    criticalPositions,
    settings,
    profile,
    permissions,
    notify,
  } = useAppData();

  const [activeReport, setActiveReport] = useState<ReportId>('candidate_processing');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [departmentFilter, setDepartmentFilter] = useState('');
  const [projectFilter, setProjectFilter] = useState('');
  const [agentFilter, setAgentFilter] = useState('');

  const filterOptions = useMemo(() => {
    const depts = new Set<string>();
    const projs = new Set<string>();
    const agents = new Set<string>();

    [...activeUnderprocess, ...newlyJoined, ...closedApplicants].forEach((r) => {
      if (r.department) depts.add(r.department);
      if (r.projectProposed) projs.add(r.projectProposed);
      if (r.processingAgent) agents.add(r.processingAgent);
    });
    criticalPositions.forEach((p) => {
      if (p.department) depts.add(p.department);
      if (p.project) projs.add(p.project);
    });

    return {
      departments: Array.from(depts).sort(),
      projects: Array.from(projs).sort(),
      agents: Array.from(agents).sort(),
    };
  }, [activeUnderprocess, newlyJoined, closedApplicants, criticalPositions]);

  const filteredUnderprocess = useMemo(
    () =>
      activeUnderprocess.filter((c) => {
        if (departmentFilter && c.department !== departmentFilter) return false;
        if (projectFilter && c.projectProposed !== projectFilter) return false;
        if (agentFilter && c.processingAgent !== agentFilter) return false;
        const refDate = c.interviewResultSentDate || c.createdAt;
        if (!inDateRange(refDate, dateFrom, dateTo)) return false;
        return true;
      }),
    [activeUnderprocess, departmentFilter, projectFilter, agentFilter, dateFrom, dateTo]
  );

  const filteredJoined = useMemo(
    () =>
      newlyJoined.filter((n) => {
        if (departmentFilter && n.department !== departmentFilter) return false;
        if (projectFilter && n.projectProposed !== projectFilter) return false;
        if (agentFilter && n.processingAgent !== agentFilter) return false;
        const refDate = n.joinedDate || n.transferredAt;
        if (!inDateRange(refDate, dateFrom, dateTo)) return false;
        return true;
      }),
    [newlyJoined, departmentFilter, projectFilter, agentFilter, dateFrom, dateTo]
  );

  const filteredClosed = useMemo(
    () =>
      closedApplicants.filter((cl) => {
        if (cl.isReopened) return false;
        if (departmentFilter && cl.department !== departmentFilter) return false;
        if (projectFilter && cl.projectProposed !== projectFilter) return false;
        if (agentFilter && cl.processingAgent !== agentFilter) return false;
        const refDate = cl.closedAt || cl.updatedAt;
        if (!inDateRange(refDate, dateFrom, dateTo)) return false;
        return true;
      }),
    [closedApplicants, departmentFilter, projectFilter, agentFilter, dateFrom, dateTo]
  );

  const filteredPositions = useMemo(
    () =>
      criticalPositions.filter((p) => {
        if (departmentFilter && p.department !== departmentFilter) return false;
        if (projectFilter && p.project !== projectFilter) return false;
        return true;
      }),
    [criticalPositions, departmentFilter, projectFilter]
  );

  // Aggregated datasets
  const mobilizationStatusRows = useMemo(() => {
    const total = filteredUnderprocess.length || 1;
    return MOBILIZATION_STAGES.map((stage) => {
      const matches = filteredUnderprocess.filter((c) => c.currentStage === stage);
      const avgDays = matches.length
        ? Math.round(
            matches.reduce((s, c) => s + computeDaysPassed(c.interviewResultSentDate, c.daysPassed), 0) /
              matches.length
          )
        : 0;
      return {
        stage,
        count: matches.length,
        sharePct: Math.round((matches.length / total) * 100),
        avgDays,
      };
    });
  }, [filteredUnderprocess]);

  const departmentPerfRows = useMemo(() => {
    const map = new Map<
      string,
      {
        department: string;
        underprocess: number;
        newlyJoined: number;
        closed: number;
        required: number;
        balance: number;
        overdue: number;
      }
    >();
    const ensure = (dept: string) => {
      const key = dept || 'Unassigned';
      if (!map.has(key)) {
        map.set(key, {
          department: key,
          underprocess: 0,
          newlyJoined: 0,
          closed: 0,
          required: 0,
          balance: 0,
          overdue: 0,
        });
      }
      return map.get(key)!;
    };

    filteredUnderprocess.forEach((c) => {
      const row = ensure(c.department);
      row.underprocess += 1;
      if (getCandidateOverdueAlerts(c, settings.overdueDaysThreshold).length > 0) {
        row.overdue += 1;
      }
    });
    filteredJoined.forEach((n) => {
      ensure(n.department).newlyJoined += 1;
    });
    filteredClosed.forEach((cl) => {
      ensure(cl.department).closed += 1;
    });
    filteredPositions.forEach((p) => {
      const row = ensure(p.department);
      row.required += p.required;
      row.balance += Math.max(0, p.balance);
    });

    return Array.from(map.values()).sort(
      (a, b) => b.underprocess + b.newlyJoined - (a.underprocess + a.newlyJoined)
    );
  }, [filteredUnderprocess, filteredJoined, filteredClosed, filteredPositions, settings.overdueDaysThreshold]);

  const agentPerfRows = useMemo(() => {
    const map = new Map<
      string,
      {
        agent: string;
        underprocess: number;
        joined: number;
        closed: number;
        awaitingMedical: number;
        underVisa: number;
        totalDays: number;
      }
    >();
    const ensure = (agent: string) => {
      const key = agent || 'Unassigned';
      if (!map.has(key)) {
        map.set(key, {
          agent: key,
          underprocess: 0,
          joined: 0,
          closed: 0,
          awaitingMedical: 0,
          underVisa: 0,
          totalDays: 0,
        });
      }
      return map.get(key)!;
    };

    filteredUnderprocess.forEach((c) => {
      const row = ensure(c.processingAgent);
      row.underprocess += 1;
      if (isCandidateAwaitingMedical(c)) row.awaitingMedical += 1;
      if (isCandidateUnderVisa(c)) row.underVisa += 1;
      row.totalDays += computeDaysPassed(c.interviewResultSentDate, c.daysPassed);
    });
    filteredJoined.forEach((n) => {
      ensure(n.processingAgent).joined += 1;
    });
    filteredClosed.forEach((cl) => {
      ensure(cl.processingAgent).closed += 1;
    });

    return Array.from(map.values())
      .map((r) => ({
        ...r,
        avgDays: r.underprocess > 0 ? Math.round(r.totalDays / r.underprocess) : 0,
      }))
      .sort((a, b) => b.underprocess + b.joined - (a.underprocess + a.joined));
  }, [filteredUnderprocess, filteredJoined, filteredClosed]);

  const pendingActionRows = useMemo(
    () =>
      filteredUnderprocess
        .map((c) => {
          const pending: string[] = [];
          if (!c.salt) pending.push('Missing SALT');
          if (isCandidateAwaitingMedical(c)) pending.push('Medical');
          if (isCandidateAwaitingBiometric(c)) pending.push('Biometric');
          if (isCandidateUnderVisa(c)) pending.push('Visa Processing');
          if (isCandidateAwaitingTravel(c)) pending.push('Awaiting Travel');
          return { candidate: c, pending };
        })
        .filter((item) => item.pending.length > 0),
    [filteredUnderprocess]
  );

  const overdueRows = useMemo(
    () =>
      filteredUnderprocess
        .map((c) => ({
          candidate: c,
          days: computeDaysPassed(c.interviewResultSentDate, c.daysPassed),
          alerts: getCandidateOverdueAlerts(c, settings.overdueDaysThreshold),
        }))
        .filter((item) => item.alerts.length > 0)
        .sort((a, b) => b.days - a.days),
    [filteredUnderprocess, settings.overdueDaysThreshold]
  );

  const monthlyRows = useMemo(() => {
    const map = new Map<
      string,
      { month: string; registered: number; joined: number; closed: number }
    >();
    const ensure = (iso: string | undefined) => {
      const m = iso && iso.length >= 7 ? iso.slice(0, 7) : 'Undated';
      if (!map.has(m)) {
        map.set(m, { month: m, registered: 0, joined: 0, closed: 0 });
      }
      return map.get(m)!;
    };

    filteredUnderprocess.forEach((c) => {
      ensure(c.interviewResultSentDate || c.createdAt).registered += 1;
    });
    filteredJoined.forEach((n) => {
      ensure(n.joinedDate || n.transferredAt).joined += 1;
    });
    filteredClosed.forEach((cl) => {
      ensure(cl.closedAt || cl.updatedAt).closed += 1;
    });

    return Array.from(map.values()).sort((a, b) => a.month.localeCompare(b.month));
  }, [filteredUnderprocess, filteredJoined, filteredClosed]);

  const currentMeta = REPORT_CATALOG.find((r) => r.id === activeReport)!;

  function resetFilters() {
    setDateFrom('');
    setDateTo('');
    setDepartmentFilter('');
    setProjectFilter('');
    setAgentFilter('');
  }

  function handleExport() {
    if (!permissions.canExportExcel) return;

    switch (activeReport) {
      case 'candidate_processing':
        exportCandidatesToExcel(filteredUnderprocess, 'Candidate Processing', 'report-candidate-processing');
        break;
      case 'mobilization_status':
        exportGenericReportToExcel(
          mobilizationStatusRows.map((r) => ({
            Stage: r.stage,
            Candidates: r.count,
            'Share (%)': r.sharePct,
            'Avg Days Elapsed': r.avgDays,
          })),
          'Mobilization Status',
          'report-mobilization-status'
        );
        break;
      case 'newly_joined':
        exportCandidatesToExcel(filteredJoined, 'Newly Joined', 'report-newly-joined', (r) => {
          const nj = filteredJoined.find((x) => x.name === r.name && x.salt === r.salt);
          return {
            'Outstanding Docs': nj?.outstandingDocs || '',
            'Transferred By': nj?.transferredByName || '',
          };
        });
        break;
      case 'closed_applicant':
        exportCandidatesToExcel(filteredClosed, 'Closed Applicant', 'report-closed-applicant', (r) => {
          const cl = filteredClosed.find((x) => x.name === r.name && x.salt === r.salt);
          return {
            'Closure Reason': cl?.closureReason || '',
            'Closed By': cl?.closedByName || '',
          };
        });
        break;
      case 'critical_position':
        exportCriticalPositionsToExcel(filteredPositions, 'report-critical-positions');
        break;
      case 'department_performance':
        exportGenericReportToExcel(
          departmentPerfRows.map((d) => ({
            Department: d.department,
            Underprocess: d.underprocess,
            'Newly Joined': d.newlyJoined,
            Closed: d.closed,
            'Required Positions': d.required,
            'Remaining Balance': d.balance,
            'Overdue Candidates': d.overdue,
          })),
          'Department Performance',
          'report-department-performance'
        );
        break;
      case 'agent_performance':
        exportGenericReportToExcel(
          agentPerfRows.map((a) => ({
            'Processing Agent': a.agent,
            Underprocess: a.underprocess,
            'Newly Joined': a.joined,
            Closed: a.closed,
            'Awaiting Medical': a.awaitingMedical,
            'Under Visa': a.underVisa,
            'Avg Days Elapsed': a.avgDays,
          })),
          'Agent Performance',
          'report-agent-performance'
        );
        break;
      case 'pending_action':
        exportGenericReportToExcel(
          pendingActionRows.map((p) => ({
            Name: p.candidate.name,
            SALT: p.candidate.salt,
            Department: p.candidate.department,
            Position: p.candidate.positionDisc,
            'Processing Agent': p.candidate.processingAgent,
            'Current Stage': p.candidate.currentStage,
            'Pending Actions': p.pending.join(', '),
          })),
          'Pending Actions',
          'report-pending-actions'
        );
        break;
      case 'overdue_activity':
        exportGenericReportToExcel(
          overdueRows.map((o) => ({
            Name: o.candidate.name,
            SALT: o.candidate.salt,
            Department: o.candidate.department,
            'Processing Agent': o.candidate.processingAgent,
            'Days Passed': o.days,
            'Tentative Travel': o.candidate.tentativeTravelDate,
            'Overdue Reasons': o.alerts.join('; '),
          })),
          'Overdue Activities',
          'report-overdue-activities'
        );
        break;
      case 'monthly_recruitment':
        exportGenericReportToExcel(
          monthlyRows.map((m) => ({
            Month: m.month,
            'Candidates Registered': m.registered,
            'Newly Joined': m.joined,
            'Closed Applicants': m.closed,
          })),
          'Monthly Recruitment',
          'report-monthly-recruitment'
        );
        break;
    }

    if (profile) {
      void recordActivityLog(profile, {
        action: 'Report Exported',
        module: 'Reports & Analytics',
        recordRef: currentMeta.label,
        updatedValue: `Exported ${currentMeta.label} to Excel`,
      });
    }
    notify('success', `Exported ${currentMeta.label} Report to Excel.`);
  }

  return (
    <div className="space-y-5">
      {/* Header & Export */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-[#111111]">
            Reports & Operational Analytics
          </h2>
          <p className="text-xs text-[#64748B] mt-0.5">
            Live database reports across recruitment, mobilization stages, and headcount fulfillment.
          </p>
        </div>
        {permissions.canExportExcel && (
          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-white bg-[#2C2C31] hover:bg-[#1E1E22] rounded-lg cursor-pointer self-start sm:self-auto"
          >
            <Download className="w-3.5 h-3.5 text-[#FF6900]" />
            Export Current Report (.xlsx)
          </button>
        )}
      </div>

      {/* Report Selector Tabs */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl p-2 flex flex-wrap gap-1.5">
        {REPORT_CATALOG.map((rep) => {
          const active = rep.id === activeReport;
          return (
            <button
              key={rep.id}
              type="button"
              onClick={() => setActiveReport(rep.id)}
              className={`px-3 py-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                active
                  ? 'bg-[#FF6900] text-[#18181B] font-bold'
                  : 'text-[#323233] hover:bg-[#F6F6F6]'
              }`}
            >
              {rep.label}
            </button>
          );
        })}
      </div>

      {/* Filter Bar */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl p-4 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#64748B] mb-1">
            Date From
          </label>
          <input
            type="date"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#64748B] mb-1">
            Date To
          </label>
          <input
            type="date"
            value={dateTo}
            onChange={(e) => setDateTo(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-[#E3E3E3] rounded-lg focus:outline-none focus:border-[#FF6900]"
          />
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#64748B] mb-1">
            Department
          </label>
          <select
            value={departmentFilter}
            onChange={(e) => setDepartmentFilter(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-[#E3E3E3] rounded-lg bg-white focus:outline-none focus:border-[#FF6900]"
          >
            <option value="">All Departments</option>
            {filterOptions.departments.map((d) => (
              <option key={d} value={d}>
                {d}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#64748B] mb-1">
            Project
          </label>
          <select
            value={projectFilter}
            onChange={(e) => setProjectFilter(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-[#E3E3E3] rounded-lg bg-white focus:outline-none focus:border-[#FF6900]"
          >
            <option value="">All Projects</option>
            {filterOptions.projects.map((p) => (
              <option key={p} value={p}>
                {p}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-[11px] font-semibold uppercase tracking-wider text-[#64748B] mb-1">
            Processing Agent
          </label>
          <select
            value={agentFilter}
            onChange={(e) => setAgentFilter(e.target.value)}
            className="w-full px-3 py-2 text-xs border border-[#E3E3E3] rounded-lg bg-white focus:outline-none focus:border-[#FF6900]"
          >
            <option value="">All Agents</option>
            {filterOptions.agents.map((a) => (
              <option key={a} value={a}>
                {a}
              </option>
            ))}
          </select>
        </div>
        <div>
          <button
            type="button"
            onClick={resetFilters}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-semibold text-[#323233] border border-[#E3E3E3] hover:bg-[#F6F6F6] rounded-lg cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Filters
          </button>
        </div>
      </div>

      {/* Report Body */}
      <div className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E3E3E3] flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="font-display text-sm font-bold text-[#111111]">
              {currentMeta.label} Report
            </h3>
            <p className="text-xs text-[#64748B] mt-0.5">{currentMeta.description}</p>
          </div>
          <p className="text-xs font-mono text-[#475569] tabular-nums">
            Generated {new Date().toLocaleDateString()}
          </p>
        </div>

        {/* Visual Chart Panel for analytical reports */}
        {activeReport === 'mobilization_status' && (
          <div className="p-5 border-b border-[#E3E3E3] h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={mobilizationStatusRows}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E3E3E3" />
                <XAxis dataKey="stage" tick={{ fontSize: 10, fill: '#475569' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip />
                <Bar dataKey="count" name="Candidates" fill="#FF6900" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        {activeReport === 'department_performance' && departmentPerfRows.length > 0 && (
          <div className="p-5 border-b border-[#E3E3E3] h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={departmentPerfRows.slice(0, 10)}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E3E3E3" />
                <XAxis dataKey="department" tick={{ fontSize: 10, fill: '#475569' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip />
                <Bar dataKey="underprocess" name="Underprocess" fill="#FF6900" radius={[3, 3, 0, 0]} />
                <Bar dataKey="newlyJoined" name="Newly Joined" fill="#15803D" radius={[3, 3, 0, 0]} />
                <Bar dataKey="balance" name="Remaining Req" fill="#2C2C31" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        {activeReport === 'monthly_recruitment' && monthlyRows.length > 0 && (
          <div className="p-5 border-b border-[#E3E3E3] h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={monthlyRows}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E3E3E3" />
                <XAxis dataKey="month" tick={{ fontSize: 11, fill: '#475569' }} />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#475569' }} />
                <Tooltip />
                <Bar dataKey="registered" name="Registered" fill="#FF6900" radius={[3, 3, 0, 0]} />
                <Bar dataKey="joined" name="Newly Joined" fill="#15803D" radius={[3, 3, 0, 0]} />
                <Bar dataKey="closed" name="Closed" fill="#746661" radius={[3, 3, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        )}

        {/* Tabular Views */}
        <ScrollableTableWrapper
          watchKey={`${activeReport}-${filteredUnderprocess.length}-${filteredJoined.length}-${filteredClosed.length}-${filteredPositions.length}`}
          ariaLabel="Reports table horizontal scrollbar"
        >
          {activeReport === 'candidate_processing' && (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-20">
                <tr className="bg-[#F8FAFC] border-b border-[#DCE2EC] text-[11px] uppercase tracking-wider text-[#64748B]">
                  <th className="py-2.5 px-4">Candidate</th>
                  <th className="py-2.5 px-4">Department · Position</th>
                  <th className="py-2.5 px-4">SALT</th>
                  <th className="py-2.5 px-4">Agent</th>
                  <th className="py-2.5 px-4">Stage</th>
                  <th className="py-2.5 px-4">Medical</th>
                  <th className="py-2.5 px-4">Visa</th>
                  <th className="py-2.5 px-4 text-right">Days</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F7] text-xs">
                {filteredUnderprocess.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-[#64748B]">
                      No underprocess records match the selected filters.
                    </td>
                  </tr>
                ) : (
                  filteredUnderprocess.map((c) => (
                    <tr key={c.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 px-4 font-semibold text-[#0F172A]">{c.name}</td>
                      <td className="py-2.5 px-4 text-[#475569]">
                        {c.department} · {c.positionDisc || '—'}
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[#334155]">{c.salt || '—'}</td>
                      <td className="py-2.5 px-4 text-[#475569]">{c.processingAgent || '—'}</td>
                      <td className="py-2.5 px-4 font-medium text-[#C84D00]">{c.currentStage}</td>
                      <td className="py-2.5 px-4 text-[#475569]">
                        {c.medicalResult || c.medicalStatus || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-[#475569]">{c.visaStatus || '—'}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {computeDaysPassed(c.interviewResultSentDate, c.daysPassed)}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {activeReport === 'mobilization_status' && (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-20">
                <tr className="bg-[#F8FAFC] border-b border-[#DCE2EC] text-[11px] uppercase tracking-wider text-[#64748B]">
                  <th className="py-2.5 px-4">Mobilization Stage</th>
                  <th className="py-2.5 px-4 text-right">Candidates</th>
                  <th className="py-2.5 px-4 text-right">Pipeline Share</th>
                  <th className="py-2.5 px-4 text-right">Avg Days Elapsed</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F7] text-xs">
                {mobilizationStatusRows.map((row) => (
                  <tr key={row.stage} className="hover:bg-[#F8FAFC]">
                    <td className="py-2.5 px-4 font-semibold text-[#0F172A]">{row.stage}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">{row.count}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {row.sharePct}%
                    </td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {row.avgDays} d
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {activeReport === 'newly_joined' && (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-20">
                <tr className="bg-[#F8FAFC] border-b border-[#DCE2EC] text-[11px] uppercase tracking-wider text-[#64748B]">
                  <th className="py-2.5 px-4">Employee</th>
                  <th className="py-2.5 px-4">Department · Position</th>
                  <th className="py-2.5 px-4">Nationality</th>
                  <th className="py-2.5 px-4">Joined Date</th>
                  <th className="py-2.5 px-4">Transferred By</th>
                  <th className="py-2.5 px-4">Outstanding Docs</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F7] text-xs">
                {filteredJoined.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-[#64748B]">
                      No newly joined records match the selected filters.
                    </td>
                  </tr>
                ) : (
                  filteredJoined.map((n) => (
                    <tr key={n.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 px-4 font-semibold text-[#0F172A]">{n.name}</td>
                      <td className="py-2.5 px-4 text-[#475569]">
                        {n.department} · {n.positionDisc || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-[#475569]">{n.nationality || '—'}</td>
                      <td className="py-2.5 px-4 font-mono tabular-nums text-[#15803D] font-semibold">
                        {n.joinedDate || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-[#475569]">{n.transferredByName || '—'}</td>
                      <td className="py-2.5 px-4 text-[#475569]">
                        {n.outstandingDocs || 'Complete'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {activeReport === 'closed_applicant' && (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-20">
                <tr className="bg-[#F8FAFC] border-b border-[#DCE2EC] text-[11px] uppercase tracking-wider text-[#64748B]">
                  <th className="py-2.5 px-4">Applicant</th>
                  <th className="py-2.5 px-4">Department · Position</th>
                  <th className="py-2.5 px-4">Project Proposed</th>
                  <th className="py-2.5 px-4">Closure Reason</th>
                  <th className="py-2.5 px-4">Final Status</th>
                  <th className="py-2.5 px-4">Closed By</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F7] text-xs">
                {filteredClosed.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-[#64748B]">
                      No closed applicant records match the selected filters.
                    </td>
                  </tr>
                ) : (
                  filteredClosed.map((cl) => (
                    <tr key={cl.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 px-4 font-semibold text-[#0F172A]">{cl.name}</td>
                      <td className="py-2.5 px-4 text-[#475569]">
                        {cl.department} · {cl.positionDisc || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-[#475569]">{cl.projectProposed || '—'}</td>
                      <td className="py-2.5 px-4 text-[#991B1B]">{cl.closureReason}</td>
                      <td className="py-2.5 px-4 text-[#475569]">{cl.finalStatus}</td>
                      <td className="py-2.5 px-4 text-[#475569]">{cl.closedByName || '—'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {activeReport === 'critical_position' && (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-20">
                <tr className="bg-[#F8FAFC] border-b border-[#DCE2EC] text-[11px] uppercase tracking-wider text-[#64748B]">
                  <th className="py-2.5 px-4">Position</th>
                  <th className="py-2.5 px-4">Department · Project</th>
                  <th className="py-2.5 px-4 text-right">Required</th>
                  <th className="py-2.5 px-4 text-right">Shortlisted</th>
                  <th className="py-2.5 px-4 text-right">Under Hiring</th>
                  <th className="py-2.5 px-4 text-right">Arrived/Joined</th>
                  <th className="py-2.5 px-4 text-right">Balance</th>
                  <th className="py-2.5 px-4">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F7] text-xs">
                {filteredPositions.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-10 text-center text-[#64748B]">
                      No critical positions match the selected filters.
                    </td>
                  </tr>
                ) : (
                  filteredPositions.map((p) => (
                    <tr key={p.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 px-4 font-semibold text-[#0F172A]">{p.position}</td>
                      <td className="py-2.5 px-4 text-[#475569]">
                        {p.department}
                        {p.project ? ` · ${p.project}` : ''}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {p.required}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {p.cvShortlisted}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {p.underHiring}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#15803D] font-semibold">
                        {p.arrivedJoined}
                      </td>
                      <td
                        className={`py-2.5 px-4 text-right font-mono tabular-nums font-bold ${
                          p.balance < 0
                            ? 'text-[#DC2626]'
                            : p.balance === 0
                              ? 'text-[#15803D]'
                              : 'text-[#0F172A]'
                        }`}
                      >
                        {p.balance}
                      </td>
                      <td className="py-2.5 px-4 text-[#334155]">{p.status}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {activeReport === 'department_performance' && (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-20">
                <tr className="bg-[#F8FAFC] border-b border-[#DCE2EC] text-[11px] uppercase tracking-wider text-[#64748B]">
                  <th className="py-2.5 px-4">Department</th>
                  <th className="py-2.5 px-4 text-right">Underprocess</th>
                  <th className="py-2.5 px-4 text-right">Newly Joined</th>
                  <th className="py-2.5 px-4 text-right">Closed</th>
                  <th className="py-2.5 px-4 text-right">Required Pos.</th>
                  <th className="py-2.5 px-4 text-right">Remaining Bal.</th>
                  <th className="py-2.5 px-4 text-right">Overdue</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F7] text-xs">
                {departmentPerfRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-[#64748B]">
                      No department data available for the selected filters.
                    </td>
                  </tr>
                ) : (
                  departmentPerfRows.map((d) => (
                    <tr key={d.department} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 px-4 font-semibold text-[#0F172A]">{d.department}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {d.underprocess}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#15803D] font-semibold">
                        {d.newlyJoined}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{d.closed}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {d.required}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{d.balance}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#DC2626]">
                        {d.overdue}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {activeReport === 'agent_performance' && (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-20">
                <tr className="bg-[#F8FAFC] border-b border-[#DCE2EC] text-[11px] uppercase tracking-wider text-[#64748B]">
                  <th className="py-2.5 px-4">Processing Agent</th>
                  <th className="py-2.5 px-4 text-right">Underprocess</th>
                  <th className="py-2.5 px-4 text-right">Joined</th>
                  <th className="py-2.5 px-4 text-right">Closed</th>
                  <th className="py-2.5 px-4 text-right">Awaiting Medical</th>
                  <th className="py-2.5 px-4 text-right">Under Visa</th>
                  <th className="py-2.5 px-4 text-right">Avg Days</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F7] text-xs">
                {agentPerfRows.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-10 text-center text-[#64748B]">
                      No processing agent data available for the selected filters.
                    </td>
                  </tr>
                ) : (
                  agentPerfRows.map((a) => (
                    <tr key={a.agent} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 px-4 font-semibold text-[#0F172A]">{a.agent}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {a.underprocess}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#15803D] font-semibold">
                        {a.joined}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{a.closed}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {a.awaitingMedical}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {a.underVisa}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {a.avgDays} d
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {activeReport === 'pending_action' && (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-20">
                <tr className="bg-[#F8FAFC] border-b border-[#DCE2EC] text-[11px] uppercase tracking-wider text-[#64748B]">
                  <th className="py-2.5 px-4">Candidate</th>
                  <th className="py-2.5 px-4">Department</th>
                  <th className="py-2.5 px-4">Processing Agent</th>
                  <th className="py-2.5 px-4">Current Stage</th>
                  <th className="py-2.5 px-4">Pending Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F7] text-xs">
                {pendingActionRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[#64748B]">
                      No pending actions found for the selected filters.
                    </td>
                  </tr>
                ) : (
                  pendingActionRows.map((item) => (
                    <tr key={item.candidate.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 px-4 font-semibold text-[#0F172A]">
                        {item.candidate.name}
                      </td>
                      <td className="py-2.5 px-4 text-[#475569]">{item.candidate.department}</td>
                      <td className="py-2.5 px-4 text-[#475569]">
                        {item.candidate.processingAgent || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-[#C84D00] font-medium">
                        {item.candidate.currentStage}
                      </td>
                      <td className="py-2.5 px-4 text-[#B45309] font-medium">
                        {item.pending.join(' · ')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {activeReport === 'overdue_activity' && (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-20">
                <tr className="bg-[#F8FAFC] border-b border-[#DCE2EC] text-[11px] uppercase tracking-wider text-[#64748B]">
                  <th className="py-2.5 px-4">Candidate</th>
                  <th className="py-2.5 px-4">Department · Agent</th>
                  <th className="py-2.5 px-4 text-right">Days Elapsed</th>
                  <th className="py-2.5 px-4">Tentative Travel</th>
                  <th className="py-2.5 px-4">Overdue Flags</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F7] text-xs">
                {overdueRows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-10 text-center text-[#64748B]">
                      No overdue activities exceed the {settings.overdueDaysThreshold}-day threshold.
                    </td>
                  </tr>
                ) : (
                  overdueRows.map((o) => (
                    <tr key={o.candidate.id} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 px-4 font-semibold text-[#0F172A]">
                        {o.candidate.name}
                      </td>
                      <td className="py-2.5 px-4 text-[#475569]">
                        {o.candidate.department} · {o.candidate.processingAgent || 'Unassigned'}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums font-bold text-[#DC2626]">
                        {o.days} d
                      </td>
                      <td className="py-2.5 px-4 font-mono text-[#475569]">
                        {o.candidate.tentativeTravelDate || '—'}
                      </td>
                      <td className="py-2.5 px-4 text-[#DC2626] font-medium">
                        {o.alerts.join(' · ')}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}

          {activeReport === 'monthly_recruitment' && (
            <table className="w-full text-left border-collapse">
              <thead className="sticky top-0 z-20">
                <tr className="bg-[#F8FAFC] border-b border-[#DCE2EC] text-[11px] uppercase tracking-wider text-[#64748B]">
                  <th className="py-2.5 px-4">Month (YYYY-MM)</th>
                  <th className="py-2.5 px-4 text-right">Candidates Registered</th>
                  <th className="py-2.5 px-4 text-right">Newly Joined</th>
                  <th className="py-2.5 px-4 text-right">Closed Applicants</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEF2F7] text-xs">
                {monthlyRows.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-10 text-center text-[#64748B]">
                      No monthly activity data matches the selected filters.
                    </td>
                  </tr>
                ) : (
                  monthlyRows.map((m) => (
                    <tr key={m.month} className="hover:bg-[#F8FAFC]">
                      <td className="py-2.5 px-4 font-mono font-semibold text-[#0F172A]">
                        {m.month}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                        {m.registered}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums text-[#15803D] font-semibold">
                        {m.joined}
                      </td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{m.closed}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          )}
        </ScrollableTableWrapper>
      </div>
    </div>
  );
}
