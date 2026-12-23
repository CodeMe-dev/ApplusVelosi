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
import { AlertTriangle, ArrowRight, Calendar, FileSpreadsheet, FileUp } from 'lucide-react';
import { isDepartmentOnlyUserProfile } from '../config/departmentModules';
import { useAppData } from '../context/AppDataContext';
import { MultiResumeUploadModal } from './MultiResumeUploadModal';
import {
  computeDaysPassed,
  getCandidateOverdueActionItems,
  getCandidateOverdueAlerts,
  getPrimaryOverdueAction,
  isCandidateAwaitingBiometric,
  isCandidateAwaitingMedical,
  isCandidateAwaitingTravel,
  isCandidateUnderVisa,
  MOBILIZATION_STAGES,
  type CandidateBaseFields,
  type CandidateModalTabKey,
  type ModuleKey,
} from '../types/mobilization';

interface DashboardModuleProps {
  onNavigate: (mod: ModuleKey) => void;
  onOpenImport: () => void;
  onSelectCandidate: (
    id: string,
    options?: {
      tab?: CandidateModalTabKey;
      highlightFields?: Array<keyof CandidateBaseFields>;
    }
  ) => void;
}

export function DashboardModule({
  onNavigate,
  onOpenImport,
  onSelectCandidate,
}: DashboardModuleProps) {
  const {
    profile,
    activeUnderprocess,
    newlyJoined,
    closedApplicants,
    criticalPositions,
    activityLogs,
    settings,
    permissions,
    dataLoading,
  } = useAppData();

  const isDepartmentOnlyUser = isDepartmentOnlyUserProfile(profile);
  const [multiResumeModalOpen, setMultiResumeModalOpen] = useState(false);

  const metrics = useMemo(() => {
    const openPositions = criticalPositions.filter(
      (p) => p.status.toLowerCase() !== 'closed' && p.status.toLowerCase() !== 'filled'
    );
    const totalRequired = criticalPositions.reduce((sum, p) => sum + p.required, 0);
    const totalRemaining = criticalPositions.reduce((sum, p) => sum + Math.max(0, p.balance), 0);

    const awaitingMedical = activeUnderprocess.filter(isCandidateAwaitingMedical).length;
    const awaitingBiometric = activeUnderprocess.filter(isCandidateAwaitingBiometric).length;
    const underVisa = activeUnderprocess.filter(isCandidateUnderVisa).length;
    const awaitingTravel = activeUnderprocess.filter(isCandidateAwaitingTravel).length;

    const overdueList = activeUnderprocess
      .map((c) => {
        const actionItems = getCandidateOverdueActionItems(c, settings.overdueDaysThreshold);
        return {
          candidate: c,
          alerts: actionItems.map((item) => item.label),
          actionItems,
          daysPassed: computeDaysPassed(c.interviewResultSentDate, c.daysPassed),
        };
      })
      .filter((item) => item.alerts.length > 0)
      .sort((a, b) => b.daysPassed - a.daysPassed);

    return {
      totalUnderprocess: activeUnderprocess.length,
      totalNewlyJoined: newlyJoined.length,
      totalClosed: closedApplicants.filter((c) => !c.isReopened).length,
      openCriticalCount: openPositions.length,
      totalRequired,
      totalRemaining,
      awaitingMedical,
      awaitingBiometric,
      underVisa,
      awaitingTravel,
      overdueCount: overdueList.length,
      overdueList,
    };
  }, [activeUnderprocess, newlyJoined, closedApplicants, criticalPositions, settings.overdueDaysThreshold]);

  // A & B: Candidate Processing Stage & Mobilization Pipeline
  const stageChartData = useMemo(() => {
    const counts = new Map<string, number>();
    MOBILIZATION_STAGES.forEach((s) => counts.set(s, 0));
    activeUnderprocess.forEach((c) => {
      const key = c.currentStage || 'Initial Documentation';
      counts.set(key, (counts.get(key) ?? 0) + 1);
    });
    return Array.from(counts.entries()).map(([stage, count]) => ({
      stage: stage.replace(' & ', '/').replace('Clearance', '').trim(),
      fullStage: stage,
      count,
    }));
  }, [activeUnderprocess]);

  // C: Department Overview
  const departmentSummary = useMemo(() => {
    const map = new Map<
      string,
      { department: string; underprocess: number; joined: number; required: number; balance: number }
    >();
    const ensure = (dept: string) => {
      const key = dept || 'Unassigned';
      if (!map.has(key)) {
        map.set(key, { department: key, underprocess: 0, joined: 0, required: 0, balance: 0 });
      }
      return map.get(key)!;
    };
    activeUnderprocess.forEach((c) => {
      ensure(c.department).underprocess += 1;
    });
    newlyJoined.forEach((n) => {
      ensure(n.department).joined += 1;
    });
    criticalPositions.forEach((p) => {
      const row = ensure(p.department);
      row.required += p.required;
      row.balance += p.balance;
    });
    return Array.from(map.values()).sort(
      (a, b) => b.underprocess + b.required - (a.underprocess + a.required)
    );
  }, [activeUnderprocess, newlyJoined, criticalPositions]);

  // D: Processing Agent Workload
  const agentSummary = useMemo(() => {
    const map = new Map<
      string,
      { agent: string; total: number; visaReady: number; overdue: number }
    >();
    activeUnderprocess.forEach((c) => {
      const key = c.processingAgent || 'Unassigned';
      if (!map.has(key)) {
        map.set(key, { agent: key, total: 0, visaReady: 0, overdue: 0 });
      }
      const row = map.get(key)!;
      row.total += 1;
      if (isCandidateAwaitingTravel(c)) row.visaReady += 1;
      if (getCandidateOverdueAlerts(c, settings.overdueDaysThreshold).length > 0) row.overdue += 1;
    });
    return Array.from(map.values()).sort((a, b) => b.total - a.total);
  }, [activeUnderprocess, settings.overdueDaysThreshold]);

  // E: Upcoming Mobilizations
  const upcomingMobilizations = useMemo(() => {
    return activeUnderprocess
      .filter((c) => c.tentativeTravelDate || c.joinedDate)
      .sort((a, b) =>
        (a.tentativeTravelDate || a.joinedDate).localeCompare(b.tentativeTravelDate || b.joinedDate)
      )
      .slice(0, 8);
  }, [activeUnderprocess]);

  const kpiCards = [
    { label: 'Candidates Underprocess', value: metrics.totalUnderprocess, accent: 'text-[#111111]', target: 'underprocess' as ModuleKey },
    { label: 'Newly Joined Employees', value: metrics.totalNewlyJoined, accent: 'text-[#15803D]', target: 'newly_joined' as ModuleKey },
    { label: 'Closed Applicants', value: metrics.totalClosed, accent: 'text-[#52525B]', target: 'closed_applicant' as ModuleKey },
    { label: 'Open Critical Positions', value: metrics.openCriticalCount, accent: 'text-[#C84D00]', target: 'critical_position' as ModuleKey },
    { label: 'Total Required Positions', value: metrics.totalRequired, accent: 'text-[#111111]', target: 'critical_position' as ModuleKey },
    { label: 'Remaining Requirements', value: metrics.totalRemaining, accent: 'text-[#B45309]', target: 'critical_position' as ModuleKey },
    { label: 'Awaiting Medical', value: metrics.awaitingMedical, accent: 'text-[#111111]', target: 'underprocess' as ModuleKey },
    { label: 'Awaiting Biometric', value: metrics.awaitingBiometric, accent: 'text-[#111111]', target: 'underprocess' as ModuleKey },
    { label: 'Under Visa Processing', value: metrics.underVisa, accent: 'text-[#C84D00]', target: 'underprocess' as ModuleKey },
    { label: 'Awaiting Travel', value: metrics.awaitingTravel, accent: 'text-[#15803D]', target: 'underprocess' as ModuleKey },
    { label: 'Overdue Actions', value: metrics.overdueCount, accent: 'text-[#DC2626]', target: 'underprocess' as ModuleKey },
  ];

  const visibleKpiCards = useMemo(
    () => (dataLoading ? kpiCards : kpiCards.filter((kpi) => kpi.value > 0)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [dataLoading, metrics]
  );

  const kpiDesktopColsClass = useMemo(() => {
    const DESKTOP_GRID_COLS: Record<number, string> = {
      1: 'lg:grid-cols-1',
      2: 'lg:grid-cols-2',
      3: 'lg:grid-cols-3',
      4: 'lg:grid-cols-4',
      5: 'lg:grid-cols-5',
      6: 'lg:grid-cols-6',
    };
    const count = visibleKpiCards.length;
    const cols = count <= 4 ? Math.max(1, count) : Math.min(6, Math.ceil(count / 2));
    return DESKTOP_GRID_COLS[cols] ?? 'lg:grid-cols-5';
  }, [visibleKpiCards.length]);

  const isEmptyDatabase =
    !dataLoading &&
    activeUnderprocess.length === 0 &&
    newlyJoined.length === 0 &&
    criticalPositions.length === 0;

  return (
    <div className="space-y-6">
      {/* Empty Database Onboarding Banner (No fake demo data seeded!) */}
      {isEmptyDatabase && (
        <div className="bg-white border border-[#E3E3E3] rounded-xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div>
            <p className="text-xs font-semibold text-[#C84D00]">Live Cloud Firestore Connected</p>
            <h2 className="font-display text-lg font-bold text-[#111111] mt-1">
              Ready to migrate Mobilization(3).xlsm or register candidates
            </h2>
            <p className="text-xs text-[#64748B] mt-1 max-w-2xl">
              Your database contains zero placeholder records so all KPIs remain 100% real. Import
              your existing Excel workbook or add your first Underprocess candidate and Critical
              Position directly.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5 shrink-0">
            {!isDepartmentOnlyUser && permissions.canCreateCandidate && (
              <button
                type="button"
                onClick={() => setMultiResumeModalOpen(true)}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
              >
                <FileUp className="w-4 h-4" />
                Upload Resumes / CVs (Auto-Fill)
              </button>
            )}
            {permissions.canImportExcel && (
              <button
                type="button"
                onClick={onOpenImport}
                className="inline-flex items-center gap-2 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg cursor-pointer"
              >
                <FileSpreadsheet className="w-4 h-4" />
                Import Mobilization(3).xlsm
              </button>
            )}
            <button
              type="button"
              onClick={() => onNavigate('underprocess')}
              className="px-4 py-2 text-xs font-semibold text-[#111111] bg-[#F6F6F6] hover:bg-[#EFEFEF] border border-[#E3E3E3] rounded-lg cursor-pointer"
            >
              Open Underprocess
            </button>
          </div>
        </div>
      )}

      {/* Real-Time KPI Cards — only displays KPIs that have data */}
      {visibleKpiCards.length > 0 && (
        <section aria-label="Key recruitment and mobilization metrics">
          <div className={`grid grid-cols-2 sm:grid-cols-3 ${kpiDesktopColsClass} gap-3`}>
            {visibleKpiCards.map((kpi) => (
              <button
                key={kpi.label}
                type="button"
                onClick={() => onNavigate(kpi.target)}
                className="h-full flex flex-col justify-between text-left bg-white border border-[#E3E3E3] hover:border-[#FF6900] rounded-xl p-4 transition-colors cursor-pointer"
              >
                <p className="text-[11px] font-medium text-[#64748B] leading-snug">{kpi.label}</p>
                <p className={`font-display text-2xl font-extrabold mt-2 tabular-nums ${kpi.accent}`}>
                  {dataLoading ? '—' : kpi.value}
                </p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Row 2: Processing Overview Chart + Mobilization Funnel */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-7 bg-white border border-[#E3E3E3] rounded-xl p-5">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h2 className="font-display text-sm font-bold text-[#111111]">
                Candidate Processing Overview
              </h2>
              <p className="text-xs text-[#64748B]">
                Live distribution of Underprocess candidates by mobilization stage
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('underprocess')}
              className="inline-flex items-center gap-1 text-xs font-semibold text-[#C84D00] hover:underline cursor-pointer"
            >
              View All
              <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="h-64 w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={stageChartData} margin={{ top: 8, right: 12, left: -16, bottom: 20 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#E2E8F0" vertical={false} />
                <XAxis
                  dataKey="stage"
                  tick={{ fontSize: 10, fill: '#475569' }}
                  interval={0}
                  angle={-18}
                  textAnchor="end"
                  height={48}
                />
                <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: '#64748B' }} />
                <Tooltip
                  contentStyle={{
                    borderRadius: 8,
                    border: '1px solid #E3E3E3',
                    fontSize: 12,
                  }}
                />
                <Bar dataKey="count" name="Candidates" fill="#FF6900" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* B. Mobilization Pipeline Funnel */}
        <section className="lg:col-span-5 bg-white border border-[#E3E3E3] rounded-xl p-5">
          <h2 className="font-display text-sm font-bold text-[#111111]">Mobilization Pipeline</h2>
          <p className="text-xs text-[#64748B] mb-4">
            Progression from active processing to employee joining
          </p>
          <div className="space-y-3">
            {[
              { label: 'Active Underprocess', value: metrics.totalUnderprocess, color: 'bg-[#2C2C31]' },
              {
                label: 'Medical Cleared / Fit',
                value: metrics.totalUnderprocess - metrics.awaitingMedical,
                color: 'bg-[#FF6900]',
              },
              {
                label: 'Biometric Completed',
                value: metrics.totalUnderprocess - metrics.awaitingBiometric,
                color: 'bg-[#FF8533]',
              },
              { label: 'Under Visa Processing', value: metrics.underVisa, color: 'bg-[#746661]' },
              { label: 'Visa Stamped / Awaiting Travel', value: metrics.awaitingTravel, color: 'bg-[#0D9488]' },
              { label: 'Newly Joined Employees', value: metrics.totalNewlyJoined, color: 'bg-[#16A34A]' },
            ].map((row) => {
              const denom = Math.max(1, metrics.totalUnderprocess + metrics.totalNewlyJoined);
              const pct = Math.min(100, Math.round((row.value / denom) * 100));
              return (
                <div key={row.label}>
                  <div className="flex items-center justify-between text-xs mb-1">
                    <span className="font-medium text-[#323233]">{row.label}</span>
                    <span className="font-mono text-[#111111] font-semibold tabular-nums">
                      {row.value} ({pct}%)
                    </span>
                  </div>
                  <div className="h-2 bg-[#EFEFEF] rounded-full overflow-hidden">
                    <div className={`h-full rounded-full ${row.color}`} style={{ width: `${pct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>

      {/* Row 3: Department Overview + Processing Agent Overview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-6 bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E3E3E3] flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-[#111111]">Department Overview</h2>
            <button
              type="button"
              onClick={() => onNavigate('critical_position')}
              className="text-xs font-semibold text-[#C84D00] hover:underline cursor-pointer"
            >
              Critical Positions
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-[#F6F6F6] border-b border-[#E3E3E3] text-[#64748B]">
                  <th className="text-left font-semibold px-5 py-2.5">Department</th>
                  <th className="text-right font-semibold px-4 py-2.5">Underprocess</th>
                  <th className="text-right font-semibold px-4 py-2.5">Joined</th>
                  <th className="text-right font-semibold px-4 py-2.5">Required</th>
                  <th className="text-right font-semibold px-5 py-2.5">Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E3E3]">
                {departmentSummary.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-5 py-8 text-center text-[#64748B]">
                      No department records yet.
                    </td>
                  </tr>
                ) : (
                  departmentSummary.slice(0, 8).map((d) => (
                    <tr key={d.department} className="hover:bg-[#F6F6F6]">
                      <td className="px-5 py-2.5 font-semibold text-[#111111]">{d.department}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{d.underprocess}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#15803D]">
                        {d.joined}
                      </td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{d.required}</td>
                      <td className="px-5 py-2.5 text-right font-mono tabular-nums font-semibold text-[#B45309]">
                        {d.balance}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>

        <section className="lg:col-span-6 bg-white border border-[#E3E3E3] rounded-xl overflow-hidden">
          <div className="px-5 py-4 border-b border-[#E3E3E3] flex items-center justify-between">
            <h2 className="font-display text-sm font-bold text-[#111111]">
              Processing Agent Overview
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('reports')}
              className="text-xs font-semibold text-[#C84D00] hover:underline cursor-pointer"
            >
              Agent Report
            </button>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead>
                <tr className="bg-[#F6F6F6] border-b border-[#E3E3E3] text-[#64748B]">
                  <th className="text-left font-semibold px-5 py-2.5">Processing Agent</th>
                  <th className="text-right font-semibold px-4 py-2.5">Active Workload</th>
                  <th className="text-right font-semibold px-4 py-2.5">Travel Ready</th>
                  <th className="text-right font-semibold px-5 py-2.5">Overdue Alerts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E3E3E3]">
                {agentSummary.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-5 py-8 text-center text-[#64748B]">
                      No processing agent workloads recorded yet.
                    </td>
                  </tr>
                ) : (
                  agentSummary.slice(0, 8).map((a) => (
                    <tr key={a.agent} className="hover:bg-[#F6F6F6]">
                      <td className="px-5 py-2.5 font-semibold text-[#111111]">{a.agent}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums">{a.total}</td>
                      <td className="px-4 py-2.5 text-right font-mono tabular-nums text-[#15803D]">
                        {a.visaReady}
                      </td>
                      <td className="px-5 py-2.5 text-right font-mono tabular-nums text-[#DC2626] font-semibold">
                        {a.overdue}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </section>
      </div>

      {/* Row 4: Upcoming Mobilizations + Overdue Activities + Recent Activities */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <section className="lg:col-span-4 bg-white border border-[#E3E3E3] rounded-xl p-5">
          <div className="flex items-center gap-2 mb-3">
            <Calendar className="w-4 h-4 text-[#FF6900]" />
            <h2 className="font-display text-sm font-bold text-[#111111]">Upcoming Mobilizations</h2>
          </div>
          {upcomingMobilizations.length === 0 ? (
            <p className="text-xs text-[#64748B] py-6 text-center">
              No tentative travel or expected joining dates scheduled.
            </p>
          ) : (
            <div className="divide-y divide-[#E3E3E3]">
              {upcomingMobilizations.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => onSelectCandidate(c.id)}
                  className="w-full text-left py-2.5 hover:bg-[#F6F6F6] -mx-2 px-2 rounded cursor-pointer"
                >
                  <p className="text-xs font-semibold text-[#111111]">{c.name}</p>
                  <p className="text-[11px] text-[#64748B] mt-0.5 tabular-nums">
                    {c.department} · Travel: {c.tentativeTravelDate || '—'} · Join:{' '}
                    {c.joinedDate || '—'}
                  </p>
                </button>
              ))}
            </div>
          )}
        </section>

        <section className="lg:col-span-4 bg-white border border-[#E3E3E3] rounded-xl p-5">
          <div className="flex items-center justify-between gap-2 mb-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-[#DC2626]" />
              <h2 className="font-display text-sm font-bold text-[#111111]">
                Overdue & Pending Actions
              </h2>
            </div>
            {metrics.overdueList.length > 0 && (
              <span className="text-[11px] font-medium text-[#64748B]">
                Click to jump
              </span>
            )}
          </div>
          {metrics.overdueList.length === 0 ? (
            <p className="text-xs text-[#64748B] py-6 text-center">
              No overdue candidate actions flagged.
            </p>
          ) : (
            <div className="divide-y divide-[#E3E3E3]">
              {metrics.overdueList.slice(0, 7).map(({ candidate, actionItems }) => {
                const primaryTarget = getPrimaryOverdueAction(
                  candidate,
                  settings.overdueDaysThreshold
                );
                return (
                  <div
                    key={candidate.id}
                    role="button"
                    tabIndex={0}
                    onClick={() => onSelectCandidate(candidate.id, primaryTarget)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        onSelectCandidate(candidate.id, primaryTarget);
                      }
                    }}
                    className="w-full text-left py-2.5 hover:bg-[#FEF2F2]/50 -mx-2 px-2 rounded cursor-pointer transition-colors"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs font-semibold text-[#111111] truncate">
                        {candidate.name}
                      </p>
                      <ArrowRight className="w-3.5 h-3.5 text-[#DC2626] shrink-0 opacity-75" />
                    </div>
                    <div className="flex flex-wrap items-center gap-1.5 mt-1.5">
                      {actionItems.slice(0, 3).map((item) => (
                        <button
                          key={item.label}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onSelectCandidate(candidate.id, {
                              tab: item.tab,
                              highlightFields: item.highlightFields,
                            });
                          }}
                          title={`Jump to ${item.label} (optional update)`}
                          className="inline-flex items-center px-1.5 py-0.5 text-[10px] font-semibold text-[#B91C1C] bg-[#FEF2F2] hover:bg-[#FEE2E2] border border-[#FECACA] rounded cursor-pointer"
                        >
                          {item.label}
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>

        <section className="lg:col-span-4 bg-white border border-[#E3E3E3] rounded-xl p-5">
          <div className="flex items-center justify-between mb-3">
            <h2 className="font-display text-sm font-bold text-[#111111]">Recent Activities</h2>
            {permissions.canViewActivityLogs && (
              <button
                type="button"
                onClick={() => onNavigate('activity_logs')}
                className="text-xs font-semibold text-[#C84D00] hover:underline cursor-pointer"
              >
                Full Log
              </button>
            )}
          </div>
          {activityLogs.length === 0 ? (
            <p className="text-xs text-[#64748B] py-6 text-center">No logged activities yet.</p>
          ) : (
            <div className="divide-y divide-[#E2E8F0]">
              {activityLogs.slice(0, 7).map((log) => (
                <div key={log.id} className="py-2.5">
                  <p className="text-xs font-semibold text-[#0F172A]">
                    {log.action} · <span className="font-normal text-[#475569]">{log.recordRef}</span>
                  </p>
                  <p className="text-[11px] text-[#64748B] mt-0.5 tabular-nums">
                    {log.userName} · {log.module} ·{' '}
                    {log.createdAt ? new Date(log.createdAt).toLocaleString() : 'Just now'}
                  </p>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {multiResumeModalOpen && (
        <MultiResumeUploadModal
          onClose={() => setMultiResumeModalOpen(false)}
          onOpenCVTracker={() => onNavigate('cv_tracker')}
        />
      )}
    </div>
  );
}
