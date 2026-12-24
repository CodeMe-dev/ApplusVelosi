import { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Calendar } from 'lucide-react';
import { useAppData } from '../context/AppDataContext';
import { getAllowedModulesForDepartment } from '../config/departmentModules';
import { getKpiRowGridClass, splitIntoBalancedKpiRows } from '../utils/responsiveKpiGrid';
import { DEPARTMENT_DIRECTORY_SEED } from '../data/departmentDirectorySeed';
import {
  MASTER_HR_EMPLOYEES_SEED,
  MASTER_HR_TEMP_IDS_SEED,
} from '../data/masterHrSeed';
import { RECRUITMENT_PLAN_SEED_ROWS } from '../data/recruitmentPlanSeed';
import {
  buildDepartmentPipelineExclusionSets,
  buildPositionAppliedLookup,
  computeDaysPassed,
  getCandidateOverdueAlerts,
  isCandidateInInterviewQueue,
  isCVTrackerAvailableForDepartmentPipeline,
  resolveCandidateInterviewQueueStatus,
  resolveCandidatePositionApplied,
  type CandidateBaseFields,
  type CandidateModalTabKey,
  type ModuleKey,
} from '../types/mobilization';
import {
  matchesDepartmentListScope,
  matchesDepartmentScope,
} from '../utils/textFormat';

interface DepartmentDashboardModuleProps {
  onNavigate: (mod: ModuleKey) => void;
  onSelectRecord: (
    mod: ModuleKey,
    id: string,
    options?: {
      tab?: CandidateModalTabKey;
      highlightFields?: Array<keyof CandidateBaseFields>;
    }
  ) => void;
}

interface DynamicModuleKpi {
  key: ModuleKey;
  label: string;
  primaryValue: string | number;
  accentClass: string;
  metaLine: string;
}

function extractYearFromDateText(raw?: string): string | null {
  const s = (raw || '').trim();
  if (!s) return null;

  const fourDigitMatches = s.match(/\b(20[1-3]\d)\b/g);
  if (fourDigitMatches && fourDigitMatches.length > 0) {
    return fourDigitMatches[fourDigitMatches.length - 1];
  }

  const shortYearMatch = s.match(
    /(?:^|[\s\-/])(\d{1,2})[\-/\s]([A-Za-z]{3,9}|\d{1,2})[\-/\s](\d{2})(?:\b|$)/
  );
  if (shortYearMatch) {
    const yy = Number(shortYearMatch[3]);
    if (yy >= 15 && yy <= 39) {
      return `20${shortYearMatch[3]}`;
    }
  }

  const parsed = Date.parse(s);
  if (!Number.isNaN(parsed)) {
    const yr = new Date(parsed).getFullYear();
    if (yr >= 2015 && yr <= 2039) return String(yr);
  }

  return null;
}

function resolveRecordYear(candidates: Array<string | undefined>): string | null {
  for (const val of candidates) {
    const yr = extractYearFromDateText(val);
    if (yr) return yr;
  }
  return null;
}

export function DepartmentDashboardModule({
  onNavigate,
  onSelectRecord,
}: DepartmentDashboardModuleProps) {
  const {
    profile,
    cvTracker,
    cvLineupHistory,
    recruitmentPlan,
    activeUnderprocess,
    newlyJoined,
    closedApplicants,
    criticalPositions,
    employeeRequests,
    departmentDirectory,
    masterHrEmployees,
    masterHrTempIds,
    sampleTables,
    sampleDocumentTemplates,
    settings,
    dataLoading,
  } = useAppData();

  const userDept = (profile?.department || '').trim();
  const [pipelineYear, setPipelineYear] = useState<string>('all');
  const activeFeatureModules = useMemo<ModuleKey[]>(
    () =>
      getAllowedModulesForDepartment(userDept, settings.navAccessJson).filter(
        (m) => m !== 'dashboard'
      ),
    [userDept, settings.navAccessJson]
  );
  const hasModule = (mod: ModuleKey) => activeFeatureModules.includes(mod);

  // Scoped datasets strictly for the active department
  const lineupByCandidateId = useMemo(() => {
    const map = new Map<string, typeof cvLineupHistory>();
    for (const entry of cvLineupHistory) {
      const list = map.get(entry.cvTrackerId);
      if (list) list.push(entry);
      else map.set(entry.cvTrackerId, [entry]);
    }
    return map;
  }, [cvLineupHistory]);

  const positionAppliedLookup = useMemo(
    () => buildPositionAppliedLookup(cvTracker),
    [cvTracker]
  );

  const deptPipelineExclusionSets = useMemo(
    () =>
      buildDepartmentPipelineExclusionSets({
        candidates: activeUnderprocess,
        newlyJoined,
        closedApplicants,
      }),
    [activeUnderprocess, newlyJoined, closedApplicants]
  );

  const deptCvRows = useMemo(() => {
    let hiddenIds: string[] = [];
    if (typeof window !== 'undefined') {
      try {
        const saved = localStorage.getItem(
          `hidden_candidates_${userDept.toLowerCase() || 'general'}`
        );
        hiddenIds = saved ? (JSON.parse(saved) as string[]) : [];
      } catch {
        hiddenIds = [];
      }
    }

    return cvTracker.filter((r) => {
      if (hiddenIds.includes(r.id)) return false;

      const rowLineups = lineupByCandidateId.get(r.id) ?? [];
      const deptLineups = rowLineups.filter((e) =>
        matchesDepartmentScope(e.department, userDept)
      );
      const matchedLineup = deptLineups.length > 0;
      const matchedDept = matchesDepartmentListScope(r.departments, userDept);
      if (!matchedDept && !matchedLineup) return false;

      return isCVTrackerAvailableForDepartmentPipeline(
        r,
        deptPipelineExclusionSets,
        deptLineups
      );
    });
  }, [cvTracker, lineupByCandidateId, userDept, deptPipelineExclusionSets]);

  const deptInterviewRows = useMemo(() => {
    return cvTracker.filter((r) => {
      if (!isCandidateInInterviewQueue(r)) return false;
      const rowLineups = lineupByCandidateId.get(r.id) ?? [];
      const matchedLineup = rowLineups.some((e) =>
        matchesDepartmentScope(e.department, userDept)
      );
      const matchedDept = matchesDepartmentListScope(r.departments, userDept);
      return matchedDept || matchedLineup;
    });
  }, [cvTracker, lineupByCandidateId, userDept]);

  const interviewMetrics = useMemo(() => {
    let pending = 0;
    let confirmed = 0;
    let completed = 0;
    for (const r of deptInterviewRows) {
      const st = resolveCandidateInterviewQueueStatus(r);
      if (st === 'Confirmed') confirmed += 1;
      else if (st === 'Completed') completed += 1;
      else pending += 1;
    }
    return {
      total: deptInterviewRows.length,
      pending,
      confirmed,
      completed,
    };
  }, [deptInterviewRows]);

  const deptSaltRows = useMemo(() => {
    const source =
      recruitmentPlan.length > 0 ? recruitmentPlan : RECRUITMENT_PLAN_SEED_ROWS;
    let lastDept = '';
    let lastSaltNo = '';
    let lastSaltPosition = '';
    let lastDateReqRaised = '';

    const results: Array<{
      id: string;
      saltNo: string;
      dateReqRaised: string;
      position: string;
      name: string;
      status: string;
      joiningDate: string;
      department: string;
      createdAt: string;
    }> = [];

    source.forEach((row, idx) => {
      const ownDept = (row.department || '').trim();
      if (ownDept) lastDept = ownDept;
      const effDept = ownDept || lastDept;

      if ((row.saltNo || '').trim()) lastSaltNo = row.saltNo.trim();
      if ((row.saltPosition || '').trim()) lastSaltPosition = row.saltPosition.trim();
      if ((row.dateReqRaised || '').trim()) lastDateReqRaised = row.dateReqRaised.trim();

      if (matchesDepartmentScope(effDept, userDept)) {
        const recId =
          'id' in row && typeof row.id === 'string' && row.id ? row.id : `seed-${idx}`;
        const recCreatedAt =
          'createdAt' in row && typeof row.createdAt === 'string' ? row.createdAt : '';
        results.push({
          id: recId,
          saltNo: (row.saltNo || '').trim() || lastSaltNo,
          dateReqRaised: (row.dateReqRaised || '').trim() || lastDateReqRaised,
          position: (row.actualPosition || '').trim() || (row.saltPosition || '').trim() || lastSaltPosition,
          name: (row.name || '').trim(),
          status: (row.status || '').trim(),
          joiningDate: (row.joiningDate || '').trim(),
          department: effDept,
          createdAt: recCreatedAt,
        });
      }
    });

    return results;
  }, [recruitmentPlan, userDept]);

  const deptUnderprocess = useMemo(
    () =>
      activeUnderprocess.filter((c) => matchesDepartmentScope(c.department, userDept)),
    [activeUnderprocess, userDept]
  );

  const deptNewlyJoined = useMemo(
    () => newlyJoined.filter((n) => matchesDepartmentScope(n.department, userDept)),
    [newlyJoined, userDept]
  );

  const deptClosed = useMemo(
    () =>
      closedApplicants.filter(
        (c) => !c.isReopened && matchesDepartmentScope(c.department, userDept)
      ),
    [closedApplicants, userDept]
  );

  // Ready-to-sync scoped datasets for any future assigned modules
  const deptCriticalPositions = useMemo(
    () =>
      criticalPositions.filter(
        (p) =>
          p.status.toLowerCase() !== 'closed' &&
          matchesDepartmentScope(p.department, userDept)
      ),
    [criticalPositions, userDept]
  );

  const deptRequests = useMemo(
    () =>
      employeeRequests.filter(
        (r) =>
          matchesDepartmentScope(r.employeeDepartment, userDept) ||
          matchesDepartmentScope(r.concernedDepartment, userDept) ||
          matchesDepartmentScope(r.requestedServiceDepartment, userDept)
      ),
    [employeeRequests, userDept]
  );

  const deptDirectoryRows = useMemo(() => {
    const source =
      departmentDirectory.length > 0 ? departmentDirectory : DEPARTMENT_DIRECTORY_SEED;
    return source.filter((d) => matchesDepartmentScope(d.department, userDept));
  }, [departmentDirectory, userDept]);

  const deptMasterHrCount = useMemo(() => {
    const empSrc =
      masterHrEmployees.length > 0 ? masterHrEmployees : MASTER_HR_EMPLOYEES_SEED;
    const tmpSrc =
      masterHrTempIds.length > 0 ? masterHrTempIds : MASTER_HR_TEMP_IDS_SEED;
    const empCount = empSrc.filter((e) => matchesDepartmentScope(e.department, userDept)).length;
    const tmpCount = tmpSrc.filter((t) => matchesDepartmentScope(t.department, userDept)).length;
    return { empCount, tmpCount, total: empCount + tmpCount };
  }, [masterHrEmployees, masterHrTempIds, userDept]);

  const deptSampleTables = useMemo(
    () =>
      sampleTables.filter((t) =>
        matchesDepartmentScope(t.department || 'Recruitment', userDept)
      ),
    [sampleTables, userDept]
  );

  const deptSampleTemplates = useMemo(
    () =>
      sampleDocumentTemplates.filter((tmpl) =>
        matchesDepartmentScope(tmpl.department || 'Recruitment', userDept)
      ),
    [sampleDocumentTemplates, userDept]
  );

  // Derived metrics per module
  const cvMetrics = useMemo(() => {
    let interviewing = 0;
    let pendingDept = 0;
    let offers = 0;
    let readyToMobilize = 0;

    for (const r of deptCvRows) {
      const review = (r.recruitmentCvReviewResult || '').toLowerCase();
      const deptEval = (r.departmentEvaluationResult || '').toLowerCase();
      const deptInt = (r.interviewStatusDept || '').toLowerCase();
      const clientInt = (r.interviewStatusClient || '').toLowerCase();
      const hiring = (r.statusOfHiringProcess || '').toLowerCase();
      const offerSt = (r.offerStatus || '').toLowerCase();
      const offerAcc = (r.offerAcceptance || '').toLowerCase();
      const proceed = (r.proceedToMobilization || '').toLowerCase();

      if (
        r.mobilizedCandidateId ||
        proceed === 'yes' ||
        proceed.includes('proceed') ||
        proceed.includes('mobiliz')
      ) {
        readyToMobilize += 1;
      }
      if (
        r.jobOfferIssuedDate ||
        offerSt.includes('issued') ||
        offerSt.includes('accept') ||
        offerSt.includes('sent') ||
        offerAcc.includes('accept') ||
        offerAcc === 'yes'
      ) {
        offers += 1;
      }
      if (
        review.includes('shortlist') ||
        review.includes('suit') ||
        deptEval.includes('shortlist') ||
        deptInt.includes('sched') ||
        deptInt.includes('shortlist') ||
        deptInt.includes('pass') ||
        clientInt.includes('sched') ||
        clientInt.includes('shortlist') ||
        hiring.includes('interview') ||
        hiring.includes('shortlist')
      ) {
        interviewing += 1;
      }
      if (!deptInt || deptInt.includes('pending') || deptInt.includes('sched')) {
        pendingDept += 1;
      }
    }

    return {
      total: deptCvRows.length,
      interviewing,
      pendingDept,
      offers,
      readyToMobilize,
    };
  }, [deptCvRows]);

  const saltMetrics = useMemo(() => {
    let joined = 0;
    let underprocess = 0;
    let removed = 0;
    let openSlots = 0;

    for (const row of deptSaltRows) {
      const st = row.status.toLowerCase();
      if (st === 'joined') joined += 1;
      else if (st === 'underprocess') underprocess += 1;
      else if (st.includes('removed')) removed += 1;
      else openSlots += 1;
    }

    const total = deptSaltRows.length;
    const fillRate = total > 0 ? Math.round((joined / total) * 100) : 0;

    return { total, joined, underprocess, removed, openSlots, fillRate };
  }, [deptSaltRows]);

  const underprocessMetrics = useMemo(() => {
    let overdue = 0;
    let withTravelDate = 0;
    const stageMap = new Map<string, number>();

    for (const c of deptUnderprocess) {
      if (getCandidateOverdueAlerts(c, settings.overdueDaysThreshold).length > 0) {
        overdue += 1;
      }
      if (c.tentativeTravelDate || c.joinedDate) {
        withTravelDate += 1;
      }
      const stage = (c.currentStage || 'In Processing').trim();
      stageMap.set(stage, (stageMap.get(stage) ?? 0) + 1);
    }

    const upcoming = [...deptUnderprocess]
      .sort((a, b) => {
        const da = a.tentativeTravelDate || a.joinedDate || '9999-12-31';
        const db = b.tentativeTravelDate || b.joinedDate || '9999-12-31';
        return da.localeCompare(db);
      })
      .slice(0, 6);

    const stages = Array.from(stageMap.entries())
      .map(([stage, count]) => ({ stage, count }))
      .sort((a, b) => b.count - a.count);

    return {
      total: deptUnderprocess.length,
      overdue,
      withTravelDate,
      upcoming,
      stages,
    };
  }, [deptUnderprocess, settings.overdueDaysThreshold]);

  const newlyJoinedMetrics = useMemo(() => {
    const docsPending = deptNewlyJoined.filter((n) => Boolean(n.outstandingDocs?.trim())).length;
    const recent = [...deptNewlyJoined]
      .sort((a, b) => (b.joinedDate || '').localeCompare(a.joinedDate || ''))
      .slice(0, 6);
    return { total: deptNewlyJoined.length, docsPending, recent };
  }, [deptNewlyJoined]);

  const closedMetrics = useMemo(() => {
    const reasonMap = new Map<string, number>();
    for (const c of deptClosed) {
      const reason = (c.closureReason || c.finalStatus || 'Closed').trim();
      reasonMap.set(reason, (reasonMap.get(reason) ?? 0) + 1);
    }
    const topReason =
      Array.from(reasonMap.entries()).sort((a, b) => b[1] - a[1])[0]?.[0] || '';
    const recent = [...deptClosed]
      .sort((a, b) => (b.closedAt || '').localeCompare(a.closedAt || ''))
      .slice(0, 6);
    return { total: deptClosed.length, topReason, recent };
  }, [deptClosed]);

  // Dynamically assembled top KPI cards — only show modules that actually have data
  const dynamicKpis: DynamicModuleKpi[] = useMemo(() => {
    const cards: DynamicModuleKpi[] = [];

    for (const mod of activeFeatureModules) {
      switch (mod) {
        case 'cv_tracker':
          if (cvMetrics.total > 0) {
            cards.push({
              key: mod,
              label: 'CV Tracker',
              primaryValue: cvMetrics.total,
              accentClass: 'text-[#111111]',
              metaLine: `${cvMetrics.interviewing} active · ${cvMetrics.offers} offers`,
            });
          }
          break;
        case 'candidate_interview':
          if (interviewMetrics.total > 0) {
            cards.push({
              key: mod,
              label: 'Candidate for Interview',
              primaryValue: interviewMetrics.total,
              accentClass: 'text-[#C84D00]',
              metaLine: `${interviewMetrics.pending} pending · ${interviewMetrics.confirmed} confirmed`,
            });
          }
          break;
        case 'recruitment_plan':
          if (saltMetrics.total > 0) {
            cards.push({
              key: mod,
              label: 'SALT Status',
              primaryValue: saltMetrics.total,
              accentClass: 'text-[#C84D00]',
              metaLine: `${saltMetrics.fillRate}% filled · ${saltMetrics.openSlots} open`,
            });
          }
          break;
        case 'underprocess':
          if (underprocessMetrics.total > 0) {
            cards.push({
              key: mod,
              label: 'Underprocess',
              primaryValue: underprocessMetrics.total,
              accentClass: 'text-[#111111]',
              metaLine:
                underprocessMetrics.overdue > 0
                  ? `${underprocessMetrics.overdue} overdue · ${underprocessMetrics.withTravelDate} scheduled`
                  : `${underprocessMetrics.withTravelDate} with travel date`,
            });
          }
          break;
        case 'newly_joined':
          if (newlyJoinedMetrics.total > 0) {
            cards.push({
              key: mod,
              label: 'Newly Joined',
              primaryValue: newlyJoinedMetrics.total,
              accentClass: 'text-[#15803D]',
              metaLine:
                newlyJoinedMetrics.docsPending > 0
                  ? `${newlyJoinedMetrics.docsPending} pending docs`
                  : 'Onboarding complete',
            });
          }
          break;
        case 'closed_applicant':
          if (closedMetrics.total > 0) {
            cards.push({
              key: mod,
              label: 'Closed Applicants',
              primaryValue: closedMetrics.total,
              accentClass: 'text-[#52525B]',
              metaLine: closedMetrics.topReason
                ? `Top: ${closedMetrics.topReason}`
                : 'Archived records',
            });
          }
          break;
        case 'critical_position': {
          if (deptCriticalPositions.length > 0) {
            const remaining = deptCriticalPositions.reduce(
              (sum, p) => sum + Math.max(0, p.balance),
              0
            );
            cards.push({
              key: mod,
              label: 'Critical Positions',
              primaryValue: deptCriticalPositions.length,
              accentClass: 'text-[#C84D00]',
              metaLine: `${remaining} remaining slots`,
            });
          }
          break;
        }
        case 'request_forms': {
          if (deptRequests.length > 0) {
            const openReq = deptRequests.filter(
              (r) => r.status !== 'Completed' && r.status !== 'Rejected'
            ).length;
            cards.push({
              key: mod,
              label: 'Request Forms',
              primaryValue: deptRequests.length,
              accentClass: 'text-[#111111]',
              metaLine: `${openReq} active requests`,
            });
          }
          break;
        }
        case 'department_directory':
          if (deptDirectoryRows.length > 0) {
            cards.push({
              key: mod,
              label: 'Department Team',
              primaryValue: deptDirectoryRows.length,
              accentClass: 'text-[#111111]',
              metaLine: 'Registered contacts',
            });
          }
          break;
        case 'master_hr_record':
          if (deptMasterHrCount.total > 0) {
            cards.push({
              key: mod,
              label: 'Master HR Record',
              primaryValue: deptMasterHrCount.total,
              accentClass: 'text-[#111111]',
              metaLine: `${deptMasterHrCount.empCount} employees · ${deptMasterHrCount.tmpCount} temp`,
            });
          }
          break;
        case 'sample':
          if (deptSampleTables.length > 0 || deptSampleTemplates.length > 0) {
            cards.push({
              key: mod,
              label: 'Customize Table & Form',
              primaryValue: deptSampleTables.length || deptSampleTemplates.length,
              accentClass: 'text-[#111111]',
              metaLine: `${deptSampleTables.length} table${
                deptSampleTables.length === 1 ? '' : 's'
              } · ${deptSampleTemplates.length} form${
                deptSampleTemplates.length === 1 ? '' : 's'
              }`,
            });
          }
          break;
        default:
          break;
      }
    }

    return cards;
  }, [
    activeFeatureModules,
    cvMetrics,
    interviewMetrics,
    saltMetrics,
    underprocessMetrics,
    newlyJoinedMetrics,
    closedMetrics,
    deptCriticalPositions,
    deptRequests,
    deptDirectoryRows.length,
    deptMasterHrCount,
    deptSampleTables.length,
    deptSampleTemplates.length,
  ]);

  // Discover available years across the department's assigned pipeline modules
  const availablePipelineYears = useMemo(() => {
    const years = new Set<string>();

    if (hasModule('cv_tracker')) {
      for (const r of deptCvRows) {
        const yr = resolveRecordYear([
          r.submissionDate,
          r.departmentShortlistingDate,
          r.deptInterviewDate,
          r.interviewScheduledDate,
          r.jobOfferIssuedDate,
          r.processDate,
          r.finalStatusDate,
          r.createdAt,
          r.updatedAt,
        ]);
        if (yr) years.add(yr);
      }
    }
    if (hasModule('recruitment_plan')) {
      for (const r of deptSaltRows) {
        const st = r.status.toLowerCase();
        if (st === 'joined' || st === 'underprocess' || st.includes('removed')) continue;
        const yr = resolveRecordYear([r.dateReqRaised, r.joiningDate, r.createdAt]);
        if (yr) years.add(yr);
      }
    }
    if (hasModule('underprocess')) {
      for (const c of deptUnderprocess) {
        const yr = resolveRecordYear([
          c.interviewResultSentDate,
          c.biDatePaid,
          c.medicalTestDate,
          c.visaStampedDate,
          c.tentativeTravelDate,
          c.joinedDate,
          c.createdAt,
          c.updatedAt,
        ]);
        if (yr) years.add(yr);
      }
    }
    if (hasModule('newly_joined')) {
      for (const n of deptNewlyJoined) {
        const yr = resolveRecordYear([
          n.joinedDate,
          n.transferredAt,
          n.interviewResultSentDate,
          n.createdAt,
        ]);
        if (yr) years.add(yr);
      }
    }
    if (hasModule('closed_applicant')) {
      for (const cl of deptClosed) {
        const yr = resolveRecordYear([cl.closedAt, cl.interviewResultSentDate, cl.createdAt]);
        if (yr) years.add(yr);
      }
    }
    if (hasModule('critical_position')) {
      for (const p of deptCriticalPositions) {
        const yr = resolveRecordYear([p.createdAt, p.updatedAt]);
        if (yr) years.add(yr);
      }
    }

    return Array.from(years).sort((a, b) => Number(b) - Number(a));
  }, [
    activeFeatureModules,
    deptCvRows,
    deptSaltRows,
    deptUnderprocess,
    deptNewlyJoined,
    deptClosed,
    deptCriticalPositions,
  ]);

  const effectivePipelineYear =
    pipelineYear === 'all' || availablePipelineYears.includes(pipelineYear)
      ? pipelineYear
      : 'all';

  const hasBasePipelineData =
    (hasModule('cv_tracker') && cvMetrics.total > 0) ||
    (hasModule('candidate_interview') && interviewMetrics.total > 0) ||
    (hasModule('recruitment_plan') && saltMetrics.openSlots > 0) ||
    (hasModule('underprocess') && underprocessMetrics.total > 0) ||
    (hasModule('newly_joined') && newlyJoinedMetrics.total > 0) ||
    (hasModule('closed_applicant') && closedMetrics.total > 0) ||
    (hasModule('critical_position') && deptCriticalPositions.length > 0);

  // Dynamic Pipeline Bar Chart synced with whichever pipeline modules have data (+ optional year filter)
  const pipelineChartData = useMemo(() => {
    const bars: Array<{ name: string; count: number; color: string; target: ModuleKey }> = [];
    const matchesYear = (dates: Array<string | undefined>) =>
      effectivePipelineYear === 'all' || resolveRecordYear(dates) === effectivePipelineYear;

    if (hasModule('cv_tracker') && cvMetrics.total > 0) {
      const count =
        effectivePipelineYear === 'all'
          ? cvMetrics.total
          : deptCvRows.filter((r) =>
              matchesYear([
                r.submissionDate,
                r.departmentShortlistingDate,
                r.deptInterviewDate,
                r.interviewScheduledDate,
                r.jobOfferIssuedDate,
                r.processDate,
                r.finalStatusDate,
                r.createdAt,
                r.updatedAt,
              ])
            ).length;
      bars.push({
        name: 'CVs Tracked',
        count,
        color: '#1E1E22',
        target: 'cv_tracker',
      });
    }
    if (hasModule('candidate_interview') && interviewMetrics.total > 0) {
      const count =
        effectivePipelineYear === 'all'
          ? interviewMetrics.total
          : deptInterviewRows.filter((r) =>
              matchesYear([
                r.deptInterviewDate,
                r.interviewScheduledDate,
                r.updatedAt,
                r.createdAt,
              ])
            ).length;
      bars.push({
        name: 'For Interview',
        count,
        color: '#2563EB',
        target: 'candidate_interview',
      });
    }
    if (hasModule('recruitment_plan') && saltMetrics.openSlots > 0) {
      const count =
        effectivePipelineYear === 'all'
          ? saltMetrics.openSlots
          : deptSaltRows.filter((r) => {
              const st = r.status.toLowerCase();
              if (st === 'joined' || st === 'underprocess' || st.includes('removed')) {
                return false;
              }
              return matchesYear([r.dateReqRaised, r.joiningDate, r.createdAt]);
            }).length;
      bars.push({
        name: 'SALT Open',
        count,
        color: '#FF6900',
        target: 'recruitment_plan',
      });
    }
    if (hasModule('underprocess') && underprocessMetrics.total > 0) {
      const count =
        effectivePipelineYear === 'all'
          ? underprocessMetrics.total
          : deptUnderprocess.filter((c) =>
              matchesYear([
                c.interviewResultSentDate,
                c.biDatePaid,
                c.medicalTestDate,
                c.visaStampedDate,
                c.tentativeTravelDate,
                c.joinedDate,
                c.createdAt,
                c.updatedAt,
              ])
            ).length;
      bars.push({
        name: 'Underprocess',
        count,
        color: '#D97706',
        target: 'underprocess',
      });
    }
    if (hasModule('newly_joined') && newlyJoinedMetrics.total > 0) {
      const count =
        effectivePipelineYear === 'all'
          ? newlyJoinedMetrics.total
          : deptNewlyJoined.filter((n) =>
              matchesYear([
                n.joinedDate,
                n.transferredAt,
                n.interviewResultSentDate,
                n.createdAt,
              ])
            ).length;
      bars.push({
        name: 'Newly Joined',
        count,
        color: '#15803D',
        target: 'newly_joined',
      });
    }
    if (hasModule('closed_applicant') && closedMetrics.total > 0) {
      const count =
        effectivePipelineYear === 'all'
          ? closedMetrics.total
          : deptClosed.filter((cl) =>
              matchesYear([cl.closedAt, cl.interviewResultSentDate, cl.createdAt])
            ).length;
      bars.push({
        name: 'Closed',
        count,
        color: '#71717A',
        target: 'closed_applicant',
      });
    }
    if (hasModule('critical_position') && deptCriticalPositions.length > 0) {
      const count =
        effectivePipelineYear === 'all'
          ? deptCriticalPositions.length
          : deptCriticalPositions.filter((p) => matchesYear([p.createdAt, p.updatedAt])).length;
      bars.push({
        name: 'Critical Open',
        count,
        color: '#C84D00',
        target: 'critical_position',
      });
    }

    return bars;
  }, [
    activeFeatureModules,
    effectivePipelineYear,
    cvMetrics.total,
    deptCvRows,
    interviewMetrics.total,
    deptInterviewRows,
    saltMetrics.openSlots,
    deptSaltRows,
    underprocessMetrics.total,
    deptUnderprocess,
    newlyJoinedMetrics.total,
    deptNewlyJoined,
    closedMetrics.total,
    deptClosed,
    deptCriticalPositions,
  ]);

  const pipelineFilteredTotal = useMemo(
    () => pipelineChartData.reduce((sum, item) => sum + item.count, 0),
    [pipelineChartData]
  );

  const recentCvs = useMemo(
    () =>
      [...deptCvRows]
        .sort((a, b) => (b.srNo || 0) - (a.srNo || 0))
        .slice(0, 6),
    [deptCvRows]
  );

  const openSaltPositions = useMemo(() => {
    const grouped = new Map<
      string,
      {
        key: string;
        position: string;
        total: number;
        underprocess: number;
        open: number;
      }
    >();

    for (const r of deptSaltRows) {
      const st = r.status.toLowerCase();
      if (st === 'joined' || st.includes('removed')) continue;

      const rawPos = (r.position || 'Open Position').trim().replace(/\s+/g, ' ');
      const normKey = rawPos.toLowerCase();
      const existing = grouped.get(normKey);
      const isUnderprocess = st === 'underprocess';

      if (existing) {
        existing.total += 1;
        if (isUnderprocess) existing.underprocess += 1;
        else existing.open += 1;
      } else {
        grouped.set(normKey, {
          key: normKey,
          position: rawPos,
          total: 1,
          underprocess: isUnderprocess ? 1 : 0,
          open: isUnderprocess ? 0 : 1,
        });
      }
    }

    return Array.from(grouped.values()).sort(
      (a, b) => b.total - a.total || a.position.localeCompare(b.position)
    );
  }, [deptSaltRows]);

  // Balanced 2-row responsive KPI layout (matches main dashboard across all departments)
  const dynamicKpiRows = useMemo(
    () => splitIntoBalancedKpiRows(dynamicKpis),
    [dynamicKpis]
  );

  const visibleOpenSaltPositions = openSaltPositions.slice(0, 6);
  const openSaltGridClass =
    visibleOpenSaltPositions.length <= 1
      ? 'grid-cols-1'
      : visibleOpenSaltPositions.length === 2
        ? 'grid-cols-1 sm:grid-cols-2'
        : visibleOpenSaltPositions.length === 3
          ? 'grid-cols-1 sm:grid-cols-3'
          : visibleOpenSaltPositions.length === 4
            ? 'grid-cols-2'
            : 'grid-cols-2 sm:grid-cols-3';

  const showSaltPanel = hasModule('recruitment_plan') && saltMetrics.total > 0;
  const showCvPanel = hasModule('cv_tracker') && recentCvs.length > 0;
  const showUnderprocessPanel =
    hasModule('underprocess') && underprocessMetrics.upcoming.length > 0;
  const showNewlyJoinedPanel =
    hasModule('newly_joined') && newlyJoinedMetrics.recent.length > 0;
  const showClosedPanel =
    hasModule('closed_applicant') && closedMetrics.recent.length > 0;
  const showCriticalPanel =
    hasModule('critical_position') && deptCriticalPositions.length > 0;
  const showRequestFormsPanel =
    hasModule('request_forms') && deptRequests.length > 0;
  const showCustomTablesPanel =
    hasModule('sample') && deptSampleTables.length > 0;

  const activeHighlightPanelsCount = [
    showCvPanel,
    showUnderprocessPanel,
    showNewlyJoinedPanel,
    showClosedPanel,
    showCriticalPanel,
    showRequestFormsPanel,
    showCustomTablesPanel,
  ].filter(Boolean).length;

  const hasAnyDashboardData =
    dynamicKpis.length > 0 ||
    pipelineChartData.length > 0 ||
    showSaltPanel ||
    activeHighlightPanelsCount > 0;

  return (
    <div className="space-y-6">
      {/* Department Overview Header */}
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3">
        <div>
          <h2 className="font-display text-xl font-bold text-[#111111] tracking-tight">
            {userDept} Department Dashboard
          </h2>
          <p className="text-xs text-[#646469] mt-0.5">
            Live core overview showing only active modules with data for {userDept}
            {userDept.toLowerCase() === 'rig services'
              ? ' · Includes Rig Services & Lifting records'
              : ''}
          </p>
        </div>
        {hasModule('cv_tracker') && (
          <button
            type="button"
            onClick={() => onNavigate('cv_tracker')}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-[#18181B] bg-[#FF6900] hover:bg-[#E55E00] rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer self-start sm:self-auto"
          >
            Open CV Tracker
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        )}
      </div>

      {/* Compact Empty State when department has zero data across all modules */}
      {!dataLoading && !hasAnyDashboardData && (
        <div className="bg-white border border-[#E3E3E3] rounded-xl p-6 text-center">
          <p className="text-sm font-semibold text-[#111111]">
            No active dashboard records yet for {userDept}
          </p>
          <p className="text-xs text-[#646469] mt-1">
            KPI cards and highlights will appear automatically as soon as data is recorded in your
            assigned modules.
          </p>
        </div>
      )}

      {/* Dynamic Module KPI Strip — automatically divides into 2 balanced responsive rows */}
      {dynamicKpiRows.length > 0 && (
        <section aria-label="Department module summary metrics" className="space-y-3.5">
          {dynamicKpiRows.map((row, rowIndex) => (
            <div key={rowIndex} className={`grid ${getKpiRowGridClass(row.length)} gap-3.5`}>
              {row.map((kpi) => (
                <button
                  key={kpi.key}
                  type="button"
                  onClick={() => onNavigate(kpi.key)}
                  className="group h-full text-left bg-white border border-[#E3E3E3] hover:border-[#FF6900] rounded-xl p-4 transition-colors cursor-pointer flex flex-col justify-between"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#646469] truncate">
                      {kpi.label}
                    </span>
                    <ArrowRight className="w-3.5 h-3.5 text-[#A1A1AA] group-hover:text-[#FF6900] transition-colors shrink-0" />
                  </div>
                  <p
                    className={`font-mono text-2xl font-extrabold mt-2.5 tabular-nums ${kpi.accentClass}`}
                  >
                    {dataLoading ? '—' : kpi.primaryValue}
                  </p>
                  <p className="text-[11px] text-[#646469] mt-1.5 truncate tabular-nums">
                    {kpi.metaLine}
                  </p>
                </button>
              ))}
            </div>
          ))}
        </section>
      )}

      {/* Dynamic Core Analytics Row: Pipeline Overview + SALT Progress */}
      {(hasBasePipelineData || showSaltPanel) && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {hasBasePipelineData && (
            <section
              className={`${
                showSaltPanel ? 'lg:col-span-7' : 'lg:col-span-12'
              } bg-white border border-[#E3E3E3] rounded-xl p-5 flex flex-col`}
            >
              <div className="flex flex-wrap items-start justify-between gap-3 mb-4">
                <div>
                  <h3 className="font-display text-sm font-bold text-[#111111]">
                    Department Recruitment Pipeline
                  </h3>
                  <p className="text-xs text-[#646469] mt-0.5">
                    {effectivePipelineYear === 'all'
                      ? 'Real-time counts across your assigned modules'
                      : `Counts for ${effectivePipelineYear} across your assigned modules`}
                  </p>
                </div>

                {availablePipelineYears.length > 0 && (
                  <div className="flex items-center gap-2 shrink-0">
                    <div className="relative flex items-center">
                      <Calendar className="w-3.5 h-3.5 text-[#646469] absolute left-2.5 pointer-events-none" />
                      <select
                        value={effectivePipelineYear}
                        onChange={(e) => setPipelineYear(e.target.value)}
                        aria-label="Filter Department Recruitment Pipeline by year"
                        className="pl-7 pr-7 py-1.5 text-xs font-semibold text-[#111111] bg-[#F6F6F6] hover:bg-[#EFEFEF] border border-[#E3E3E3] rounded-lg focus:bg-white focus:outline-none focus:border-[#FF6900] cursor-pointer transition-colors"
                      >
                        <option value="all">All Years</option>
                        {availablePipelineYears.map((yr) => (
                          <option key={yr} value={yr}>
                            {yr}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}
              </div>

              {pipelineFilteredTotal === 0 && effectivePipelineYear !== 'all' ? (
                <div className="h-60 w-full flex flex-col items-center justify-center text-center bg-[#FAFAFA] border border-dashed border-[#E3E3E3] rounded-lg px-4">
                  <p className="text-xs font-semibold text-[#111111]">
                    No pipeline records found for {effectivePipelineYear}
                  </p>
                  <button
                    type="button"
                    onClick={() => setPipelineYear('all')}
                    className="mt-2 text-xs font-semibold text-[#C84D00] hover:underline cursor-pointer"
                  >
                    Show All Years
                  </button>
                </div>
              ) : (
                <div className="h-60 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={pipelineChartData}
                      margin={{ top: 8, right: 12, left: -16, bottom: 4 }}
                    >
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#EFEFEF" />
                      <XAxis
                        dataKey="name"
                        tick={{ fontSize: 11, fill: '#52525B' }}
                        axisLine={{ stroke: '#E3E3E3' }}
                        tickLine={false}
                      />
                      <YAxis
                        allowDecimals={false}
                        tick={{ fontSize: 11, fill: '#646469' }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        cursor={{ fill: '#F6F6F6' }}
                        contentStyle={{
                          backgroundColor: '#FFFFFF',
                          borderColor: '#E3E3E3',
                          borderRadius: '8px',
                          fontSize: '12px',
                        }}
                      />
                      <Bar
                        dataKey="count"
                        radius={[6, 6, 0, 0]}
                        maxBarSize={48}
                        className="cursor-pointer"
                        onClick={(barData) => {
                          const target = (barData as { target?: ModuleKey })?.target;
                          if (target) onNavigate(target);
                        }}
                      >
                        {pipelineChartData.map((entry) => (
                          <Cell key={entry.name} fill={entry.color} />
                        ))}
                      </Bar>
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              )}
            </section>
          )}

          {showSaltPanel && (
            <section
              className={`${
                hasBasePipelineData ? 'lg:col-span-5' : 'lg:col-span-12'
              } bg-white border border-[#E3E3E3] rounded-xl p-5 flex flex-col justify-between`}
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="font-display text-sm font-bold text-[#111111]">
                      SALT Status Progress
                    </h3>
                    <p className="text-xs text-[#646469] mt-0.5">
                      Allocated slots & fill completion for {userDept}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => onNavigate('recruitment_plan')}
                    className="text-xs font-semibold text-[#C84D00] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    View all
                  </button>
                </div>

                {/* Fill Progress Bar */}
                <div className="mt-4">
                  <div className="flex items-baseline justify-between text-xs mb-1.5">
                    <span className="font-medium text-[#323233]">Fill Rate</span>
                    <span className="font-mono font-bold text-[#111111] tabular-nums">
                      {saltMetrics.fillRate}% ({saltMetrics.joined}/{saltMetrics.total})
                    </span>
                  </div>
                  <div className="h-2.5 w-full bg-[#F1F1F2] rounded-full overflow-hidden flex">
                    {saltMetrics.total > 0 && (
                      <>
                        <div
                          className="bg-[#15803D] h-full"
                          style={{
                            width: `${(saltMetrics.joined / saltMetrics.total) * 100}%`,
                          }}
                        />
                        <div
                          className="bg-[#FF6900] h-full"
                          style={{
                            width: `${(saltMetrics.underprocess / saltMetrics.total) * 100}%`,
                          }}
                        />
                      </>
                    )}
                  </div>
                </div>

                {/* Structured 4-Row Breakdown with Hairline Dividers */}
                <div className="mt-4 divide-y divide-[#EFEFEF] border-t border-[#EFEFEF] text-xs">
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-[#323233]">Joined</span>
                    <span className="font-mono font-bold text-[#15803D] tabular-nums">
                      {saltMetrics.joined}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-[#323233]">Underprocess</span>
                    <span className="font-mono font-bold text-[#C84D00] tabular-nums">
                      {saltMetrics.underprocess}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-[#323233]">Open / Pending Slots</span>
                    <span className="font-mono font-bold text-[#B45309] tabular-nums">
                      {saltMetrics.openSlots}
                    </span>
                  </div>
                  <div className="py-2.5 flex items-center justify-between">
                    <span className="text-[#323233]">Removed from Mobilization</span>
                    <span className="font-mono font-bold text-[#52525B] tabular-nums">
                      {saltMetrics.removed}
                    </span>
                  </div>
                </div>
              </div>

              {openSaltPositions.length > 0 && (
                <div className="mt-3 pt-3 border-t border-[#E3E3E3]">
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <p className="text-[11px] font-semibold text-[#646469]">
                      Active / Open SALT Positions ({openSaltPositions.length})
                    </p>
                    {openSaltPositions.length > 6 && (
                      <button
                        type="button"
                        onClick={() => onNavigate('recruitment_plan')}
                        className="text-[11px] font-semibold text-[#C84D00] hover:underline cursor-pointer"
                      >
                        +{openSaltPositions.length - 6} more
                      </button>
                    )}
                  </div>
                  <div className={`grid ${openSaltGridClass} gap-2`}>
                    {visibleOpenSaltPositions.map((item) => {
                      const statusLine =
                        item.underprocess > 0 && item.open > 0
                          ? `${item.open} open · ${item.underprocess} proc`
                          : item.underprocess > 0
                            ? 'Underprocess'
                            : 'Open';
                      return (
                        <button
                          key={item.key}
                          type="button"
                          onClick={() => onNavigate('recruitment_plan')}
                          title={`${item.position} (${item.total}) — ${statusLine}`}
                          className="group text-left bg-[#FAFAFA] hover:bg-[#FFF8F3] border border-[#E3E3E3] hover:border-[#FF6900] rounded-lg px-2.5 py-2 transition-colors cursor-pointer flex flex-col justify-between min-w-0"
                        >
                          <div className="flex items-baseline justify-between gap-1">
                            <span className="font-mono text-base font-extrabold text-[#C84D00] tabular-nums leading-none">
                              {item.total}
                            </span>
                            <span className="font-mono text-[10px] text-[#646469] truncate">
                              {statusLine}
                            </span>
                          </div>
                          <span className="mt-1.5 text-xs font-semibold text-[#111111] group-hover:text-[#C84D00] leading-snug line-clamp-2">
                            {item.position}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>
          )}
        </div>
      )}

      {/* Dynamic Operational Highlights Grid — only renders panels that have data */}
      {activeHighlightPanelsCount > 0 && (
      <div
        className={`grid grid-cols-1 ${
          activeHighlightPanelsCount > 1
            ? activeHighlightPanelsCount % 2 === 1
              ? 'lg:grid-cols-2 [&>*:last-child]:lg:col-span-2'
              : 'lg:grid-cols-2'
            : ''
        } gap-5`}
      >
        {/* CV Tracker Highlights */}
        {showCvPanel && (
          <section className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-[#E3E3E3] flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-[#111111]">
                  CV Tracker Highlights
                </h3>
                <p className="text-xs text-[#646469] mt-0.5 tabular-nums">
                  {cvMetrics.total} active · {cvMetrics.interviewing} shortlisted / interviewing ·{' '}
                  {cvMetrics.readyToMobilize} ready to mobilize
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('cv_tracker')}
                className="text-xs font-semibold text-[#C84D00] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open tracker
              </button>
            </div>

            {recentCvs.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#646469]">
                No active CVs currently assigned to {userDept}.
              </div>
            ) : (
              <div className="divide-y divide-[#EFEFEF]">
                {recentCvs.map((cv) => (
                  <button
                    key={cv.id}
                    type="button"
                    onClick={() => onSelectRecord('cv_tracker', cv.id)}
                    className="w-full text-left px-5 py-3 hover:bg-[#FAFAFA] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#111111] truncate">
                        {cv.candidateName || 'Unnamed Candidate'}
                      </p>
                      <p className="text-[11px] text-[#646469] truncate mt-0.5">
                        {cv.positionApplied || 'Position N/A'}
                        {cv.nationality ? ` · ${cv.nationality}` : ''}
                        {cv.totalYearsExperience ? ` · ${cv.totalYearsExperience} exp` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="text-[11px] font-semibold text-[#C84D00] whitespace-nowrap">
                        {cv.statusOfHiringProcess ||
                          cv.departmentEvaluationResult ||
                          'Available'}
                      </p>
                      {cv.priority && (
                        <p className="text-[11px] text-[#646469] whitespace-nowrap">
                          {cv.priority}
                        </p>
                      )}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Underprocess Mobilization Highlights */}
        {showUnderprocessPanel && (
          <section className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-[#E3E3E3] flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-[#111111]">
                  Underprocess Mobilization
                </h3>
                <p className="text-xs text-[#646469] mt-0.5 tabular-nums">
                  {underprocessMetrics.total} in mobilization
                  {underprocessMetrics.overdue > 0
                    ? ` · ${underprocessMetrics.overdue} require follow-up`
                    : ' · On schedule'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('underprocess')}
                className="text-xs font-semibold text-[#C84D00] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                View all
              </button>
            </div>

            {underprocessMetrics.upcoming.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#646469]">
                No candidates currently under mobilization for {userDept}.
              </div>
            ) : (
              <div className="divide-y divide-[#EFEFEF]">
                {underprocessMetrics.upcoming.map((c) => {
                  const days = computeDaysPassed(c.interviewResultSentDate, c.daysPassed);
                  const isOverdue =
                    getCandidateOverdueAlerts(c, settings.overdueDaysThreshold).length > 0;
                  return (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() => onSelectRecord('underprocess', c.id)}
                      className="w-full text-left px-5 py-3 hover:bg-[#FAFAFA] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#111111] truncate">
                          {c.name}
                        </p>
                        <p className="text-[11px] text-[#646469] truncate mt-0.5">
                          {resolveCandidatePositionApplied(c, positionAppliedLookup) || 'Position N/A'}
                          {c.currentStage ? ` · ${c.currentStage}` : ''}
                        </p>
                      </div>
                      <div className="text-right shrink-0">
                        <p
                          className={`font-mono text-[11px] font-semibold tabular-nums whitespace-nowrap ${
                            isOverdue ? 'text-[#DC2626]' : 'text-[#111111]'
                          }`}
                        >
                          {c.tentativeTravelDate || c.joinedDate || `${days}d elapsed`}
                        </p>
                        <p className="text-[11px] text-[#646469] whitespace-nowrap">
                          {c.finalStatus || c.visaStatus || 'Processing'}
                        </p>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* Newly Joined Highlights */}
        {showNewlyJoinedPanel && (
          <section className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-[#E3E3E3] flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-[#111111]">
                  Newly Joined Employees
                </h3>
                <p className="text-xs text-[#646469] mt-0.5 tabular-nums">
                  {newlyJoinedMetrics.total} onboarded
                  {newlyJoinedMetrics.docsPending > 0
                    ? ` · ${newlyJoinedMetrics.docsPending} with outstanding docs`
                    : ' · All onboarding docs complete'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('newly_joined')}
                className="text-xs font-semibold text-[#C84D00] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                View all
              </button>
            </div>

            {newlyJoinedMetrics.recent.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#646469]">
                No newly joined employees recorded for {userDept} yet.
              </div>
            ) : (
              <div className="divide-y divide-[#EFEFEF]">
                {newlyJoinedMetrics.recent.map((nj) => (
                  <button
                    key={nj.id}
                    type="button"
                    onClick={() => onSelectRecord('newly_joined', nj.id)}
                    className="w-full text-left px-5 py-3 hover:bg-[#FAFAFA] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#111111] truncate">
                        {nj.name}
                      </p>
                      <p className="text-[11px] text-[#646469] truncate mt-0.5">
                        {nj.positionDisc || 'Position N/A'}
                        {nj.salt ? ` · ${nj.salt}` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0">
                      <p className="font-mono text-[11px] font-semibold text-[#15803D] tabular-nums whitespace-nowrap">
                        {nj.joinedDate || 'Joined'}
                      </p>
                      <p
                        className={`text-[11px] whitespace-nowrap ${
                          nj.outstandingDocs?.trim() ? 'text-[#B45309]' : 'text-[#646469]'
                        }`}
                      >
                        {nj.outstandingDocs?.trim() ? 'Docs Pending' : 'Complete'}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Closed Applicants Highlights */}
        {showClosedPanel && (
          <section className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-[#E3E3E3] flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-[#111111]">
                  Closed Applicants
                </h3>
                <p className="text-xs text-[#646469] mt-0.5 tabular-nums">
                  {closedMetrics.total} archived applicant{closedMetrics.total === 1 ? '' : 's'}
                  {closedMetrics.topReason ? ` · Primary: ${closedMetrics.topReason}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('closed_applicant')}
                className="text-xs font-semibold text-[#C84D00] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                View all
              </button>
            </div>

            {closedMetrics.recent.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#646469]">
                No closed applicants recorded for {userDept}.
              </div>
            ) : (
              <div className="divide-y divide-[#EFEFEF]">
                {closedMetrics.recent.map((cl) => (
                  <button
                    key={cl.id}
                    type="button"
                    onClick={() => onSelectRecord('closed_applicant', cl.id)}
                    className="w-full text-left px-5 py-3 hover:bg-[#FAFAFA] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#111111] truncate">
                        {cl.name}
                      </p>
                      <p className="text-[11px] text-[#646469] truncate mt-0.5">
                        {cl.positionDisc || 'Position N/A'}
                        {cl.projectProposed ? ` · ${cl.projectProposed}` : ''}
                      </p>
                    </div>
                    <div className="text-right shrink-0 max-w-[180px]">
                      <p className="text-[11px] font-semibold text-[#991B1B] truncate">
                        {cl.closureReason || cl.finalStatus || 'Closed'}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Auto-Synced Optional Module Panel: Critical Positions */}
        {showCriticalPanel && (
          <section className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-[#E3E3E3] flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-[#111111]">
                  Critical Positions
                </h3>
                <p className="text-xs text-[#646469] mt-0.5 tabular-nums">
                  {deptCriticalPositions.length} open priority requirement
                  {deptCriticalPositions.length === 1 ? '' : 's'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('critical_position')}
                className="text-xs font-semibold text-[#C84D00] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                View all
              </button>
            </div>
            {deptCriticalPositions.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#646469]">
                No open critical positions for {userDept}.
              </div>
            ) : (
              <div className="divide-y divide-[#EFEFEF]">
                {deptCriticalPositions.slice(0, 6).map((pos) => (
                  <button
                    key={pos.id}
                    type="button"
                    onClick={() => onSelectRecord('critical_position', pos.id)}
                    className="w-full text-left px-5 py-3 hover:bg-[#FAFAFA] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#111111] truncate">
                        {pos.position}
                      </p>
                      <p className="text-[11px] text-[#646469] truncate mt-0.5">
                        {pos.project || 'General'} · Required {pos.required}
                      </p>
                    </div>
                    <span className="font-mono text-[11px] font-bold text-[#C84D00] tabular-nums shrink-0">
                      Bal: {Math.max(0, pos.balance)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}

        {/* Auto-Synced Optional Module Panel: Request Forms */}
        {showRequestFormsPanel && (
          <section className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-[#E3E3E3] flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-[#111111]">
                  Request Forms
                </h3>
                <p className="text-xs text-[#646469] mt-0.5 tabular-nums">
                  {deptRequests.length} department request{deptRequests.length === 1 ? '' : 's'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('request_forms')}
                className="text-xs font-semibold text-[#C84D00] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                View all
              </button>
            </div>
            {deptRequests.length === 0 ? (
              <div className="p-6 text-center text-xs text-[#646469]">
                No request forms logged for {userDept}.
              </div>
            ) : (
              <div className="divide-y divide-[#EFEFEF]">
                {deptRequests.slice(0, 6).map((req) => (
                  <button
                    key={req.id}
                    type="button"
                    onClick={() => onSelectRecord('request_forms', req.id)}
                    className="w-full text-left px-5 py-3 hover:bg-[#FAFAFA] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-[#111111] truncate">
                        {req.requestCode} · {req.employeeName}
                      </p>
                      <p className="text-[11px] text-[#646469] truncate mt-0.5">
                        {req.formTitle || req.requestType}
                      </p>
                    </div>
                    <span className="text-[11px] font-semibold text-[#323233] shrink-0">
                      {req.status}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </section>
        )}
        {/* Auto-Synced Optional Module Panel: Customize Table & Form */}
        {showCustomTablesPanel && (
          <section className="bg-white border border-[#E3E3E3] rounded-xl overflow-hidden flex flex-col">
            <div className="px-5 py-4 border-b border-[#E3E3E3] flex items-center justify-between gap-2">
              <div>
                <h3 className="font-display text-sm font-bold text-[#111111]">
                  Customize Table & Form
                </h3>
                <p className="text-xs text-[#646469] mt-0.5 tabular-nums">
                  {deptSampleTables.length} custom table{deptSampleTables.length === 1 ? '' : 's'} ·{' '}
                  {deptSampleTemplates.length} form template
                  {deptSampleTemplates.length === 1 ? '' : 's'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('sample')}
                className="text-xs font-semibold text-[#C84D00] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              >
                Open module
              </button>
            </div>
            <div className="divide-y divide-[#EFEFEF]">
              {deptSampleTables.slice(0, 6).map((tbl) => (
                <button
                  key={tbl.id}
                  type="button"
                  onClick={() => onNavigate('sample')}
                  className="w-full text-left px-5 py-3 hover:bg-[#FAFAFA] transition-colors flex items-center justify-between gap-3 cursor-pointer"
                >
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-[#111111] truncate">
                      {tbl.name}
                    </p>
                    <p className="text-[11px] text-[#646469] truncate mt-0.5">
                      {tbl.description || `${tbl.columns.length} columns`}
                    </p>
                  </div>
                  <span className="text-[11px] font-semibold text-[#646469] uppercase shrink-0">
                    {tbl.tableKind === 'main' ? 'Main' : 'Sub'}
                  </span>
                </button>
              ))}
            </div>
          </section>
        )}
      </div>
      )}
    </div>
  );
}
