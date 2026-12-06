import type {
  CandidateRecord,
  ClosedApplicantRecord,
  CriticalPositionRecord,
  CVTrackerRecord,
  NewlyJoinedRecord,
} from '../types/mobilization';

/**
 * Default start date matching VBA: DateSerial(2026, 6, 1)
 */
export const DEFAULT_CRITICAL_START_DATE = '2026-06-01';

/**
 * Default email recipients matching VBA SendMobilizationEmail
 */
export const URGENT_EMAIL_RECIPIENTS =
  'ali.alzaki@applus.com; Jebranuddin.N@e.applus.com; Abdulaziz.Alherz@applus.com';

export interface CriticalPositionDataSources {
  cvTracker: CVTrackerRecord[];
  activeUnderprocess: CandidateRecord[];
  newlyJoined: NewlyJoinedRecord[];
  closedApplicants: ClosedApplicantRecord[];
  startDate?: string;
  asOfDate?: Date;
}

export interface ComputedCriticalCounters {
  cvDevelop: number;
  cvSuitable: number;
  cvPending: number;
  cvShortlisted: number;
  pendingForInterview: number;
  cvRejected: number;
  startHiring: number;
  forClientInterview: number;
  pendingForInterviewByClient: number;
  rejected: number;
  recommendedToHire: number;
  underHiring: number;
  arrivedJoined: number;
  droppedBackout: number;
}

export interface CriticalPositionMatchBreakdown extends ComputedCriticalCounters {
  matchedCvTracker: CVTrackerRecord[];
  matchedSuitableCvTracker: CVTrackerRecord[];
  matchedUnderprocess: CandidateRecord[];
  matchedNewlyJoined: NewlyJoinedRecord[];
  matchedClosed: ClosedApplicantRecord[];
}

export const COMPUTED_COUNTER_KEYS: Array<keyof ComputedCriticalCounters> = [
  'cvDevelop',
  'cvSuitable',
  'cvPending',
  'cvShortlisted',
  'pendingForInterview',
  'cvRejected',
  'startHiring',
  'forClientInterview',
  'pendingForInterviewByClient',
  'rejected',
  'recommendedToHire',
  'underHiring',
  'arrivedJoined',
  'droppedBackout',
];

const MONTHS_SHORT = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec',
] as const;

const MONTH_INDEX: Record<string, number> = {
  jan: 0, january: 0,
  feb: 1, february: 1,
  mar: 2, march: 2,
  apr: 3, april: 3,
  may: 4,
  jun: 5, june: 5,
  jul: 6, july: 6,
  aug: 7, august: 7,
  sep: 8, sept: 8, september: 8,
  oct: 9, october: 9,
  nov: 10, november: 10,
  dec: 11, december: 11,
};

function norm(value: string | null | undefined): string {
  return (value ?? '').trim().toLowerCase();
}

/**
 * Parses YYYY-MM-DD, DD-MMM-YYYY, DD-MMM-YY, MM/DD/YYYY, or ISO strings into a local midnight Date.
 * Mirrors Excel VBA IsDate + CDate date-only comparison semantics.
 */
export function parseExcelLikeDate(raw: string | null | undefined): Date | null {
  const s = (raw ?? '').trim();
  if (!s) return null;

  // ISO YYYY-MM-DD (or YYYY/MM/DD)
  const isoMatch = /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/.exec(s);
  if (isoMatch) {
    const y = Number(isoMatch[1]);
    const m = Number(isoMatch[2]) - 1;
    const d = Number(isoMatch[3]);
    const dt = new Date(y, m, d);
    if (!Number.isNaN(dt.getTime()) && dt.getFullYear() === y && dt.getMonth() === m && dt.getDate() === d) {
      return dt;
    }
    return null;
  }

  // DD-MMM-YYYY or DD-MMM-YY (e.g., 16-Aug-2026 or 15-Sep-25)
  const dmyText = /^(\d{1,2})[-\s/]([A-Za-z]{3,9})[-\s/](\d{2,4})$/.exec(s);
  if (dmyText) {
    const d = Number(dmyText[1]);
    const mIdx = MONTH_INDEX[dmyText[2].toLowerCase()];
    let y = Number(dmyText[3]);
    if (y < 100) y += y >= 70 ? 1900 : 2000;
    if (mIdx !== undefined) {
      const dt = new Date(y, mIdx, d);
      if (!Number.isNaN(dt.getTime())) return dt;
    }
  }

  // MM/DD/YYYY (e.g., 6/15/2026)
  const mdySlash = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/.exec(s);
  if (mdySlash) {
    const m = Number(mdySlash[1]) - 1;
    const d = Number(mdySlash[2]);
    let y = Number(mdySlash[3]);
    if (y < 100) y += y >= 70 ? 1900 : 2000;
    const dt = new Date(y, m, d);
    if (!Number.isNaN(dt.getTime())) return dt;
  }

  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

/**
 * Computes all 14 VBA-derived funnel metrics and matching source rows for a single Critical Position.
 *
 * Exact VBA mapping:
 * - CV Tracker (submissionDate >= startDate AND submissionDate < tomorrow,
 *   Position Level == Position, Departments == Department, Priority == "Top"):
 *     - cvDevelop: count of matching rows
 *     - if Recruitment CV review result == "CV is Suitable":
 *         - cvSuitable++
 *         - Department Evaluation Result == "Department Evaluation - Accepted" -> cvShortlisted++
 *         - Department Evaluation Result == "Department Evaluation - Pending"  -> cvPending++
 *         - Interview Status (Dept) == "Pending for Interview"                 -> pendingForInterview++
 *         - Interview Status (Dept) == "Accepted for Mobilization"             -> startHiring++
 *         - Interview Status (Dept) == "Accepted for Client Interview"         -> forClientInterview++
 *         - Interview Status (Dept) == "Rejected"                              -> cvRejected++
 *         - Interview Status (Client) == "Recommended to Hire"                 -> recommendedToHire++
 *         - Interview Status (Client) == "Rejected"                            -> rejected++
 *         - Interview Status (Client) == "Pending for Interview"               -> pendingForInterviewByClient++
 * - Underprocess (Position Disc == Position AND Department == Department)     -> underHiring
 * - Newly Joined (Position Disc == Position AND Department == Department)     -> arrivedJoined
 * - Closed Applicant (Position Disc == Position AND Department == Department) -> droppedBackout
 */
export function computeCriticalPositionMetrics(
  position: Pick<CriticalPositionRecord, 'position' | 'department'>,
  sources: CriticalPositionDataSources
): CriticalPositionMatchBreakdown {
  const destPos = norm(position.position);
  const destDept = norm(position.department);

  const startDate =
    parseExcelLikeDate(sources.startDate || DEFAULT_CRITICAL_START_DATE) ??
    new Date(2026, 5, 1);
  const now = sources.asOfDate ?? new Date();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);

  const startMs = startDate.getTime();
  const tomorrowMs = tomorrow.getTime();

  const result: CriticalPositionMatchBreakdown = {
    cvDevelop: 0,
    cvSuitable: 0,
    cvPending: 0,
    cvShortlisted: 0,
    pendingForInterview: 0,
    cvRejected: 0,
    startHiring: 0,
    forClientInterview: 0,
    pendingForInterviewByClient: 0,
    rejected: 0,
    recommendedToHire: 0,
    underHiring: 0,
    arrivedJoined: 0,
    droppedBackout: 0,
    matchedCvTracker: [],
    matchedSuitableCvTracker: [],
    matchedUnderprocess: [],
    matchedNewlyJoined: [],
    matchedClosed: [],
  };

  if (!destPos || !destDept) {
    return result;
  }

  for (const row of sources.cvTracker) {
    if (norm(row.priority) !== 'top') continue;
    if (norm(row.positionLevel) !== destPos) continue;
    if (norm(row.departments) !== destDept) continue;

    const subDate = parseExcelLikeDate(row.submissionDate);
    if (!subDate) continue;
    const subMs = subDate.getTime();
    if (subMs < startMs || subMs >= tomorrowMs) continue;

    result.cvDevelop += 1;
    result.matchedCvTracker.push(row);

    if (norm(row.recruitmentCvReviewResult) === 'cv is suitable') {
      result.cvSuitable += 1;
      result.matchedSuitableCvTracker.push(row);

      const evalResult = norm(row.departmentEvaluationResult);
      if (evalResult === 'department evaluation - accepted') {
        result.cvShortlisted += 1;
      } else if (evalResult === 'department evaluation - pending') {
        result.cvPending += 1;
      }

      const deptStatus = norm(row.interviewStatusDept);
      if (deptStatus === 'pending for interview') {
        result.pendingForInterview += 1;
      } else if (deptStatus === 'accepted for mobilization') {
        result.startHiring += 1;
      } else if (deptStatus === 'accepted for client interview') {
        result.forClientInterview += 1;
      } else if (deptStatus === 'rejected') {
        result.cvRejected += 1;
      }

      const clientStatus = norm(row.interviewStatusClient);
      if (clientStatus === 'recommended to hire') {
        result.recommendedToHire += 1;
      } else if (clientStatus === 'rejected') {
        result.rejected += 1;
      } else if (clientStatus === 'pending for interview') {
        result.pendingForInterviewByClient += 1;
      }
    }
  }

  for (const u of sources.activeUnderprocess) {
    if (norm(u.positionDisc) === destPos && norm(u.department) === destDept) {
      result.underHiring += 1;
      result.matchedUnderprocess.push(u);
    }
  }

  for (const n of sources.newlyJoined) {
    if (norm(n.positionDisc) === destPos && norm(n.department) === destDept) {
      result.arrivedJoined += 1;
      result.matchedNewlyJoined.push(n);
    }
  }

  for (const c of sources.closedApplicants) {
    if (norm(c.positionDisc) === destPos && norm(c.department) === destDept) {
      result.droppedBackout += 1;
      result.matchedClosed.push(c);
    }
  }

  return result;
}

/**
 * Applies the live VBA computation across all Critical Positions in one fast indexed pass.
 * Preserves manual fields (required, balance, project, requiredProcess, status) exactly like the VBA.
 */
export function applyLiveMetricsToPositions(
  positions: CriticalPositionRecord[],
  sources: CriticalPositionDataSources
): CriticalPositionRecord[] {
  if (positions.length === 0) return [];

  const startDate =
    parseExcelLikeDate(sources.startDate || DEFAULT_CRITICAL_START_DATE) ??
    new Date(2026, 5, 1);
  const now = sources.asOfDate ?? new Date();
  const tomorrow = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const startMs = startDate.getTime();
  const tomorrowMs = tomorrow.getTime();

  const makeKey = (pos: string, dept: string) => `${norm(pos)}|||${norm(dept)}`;

  const counterMap = new Map<string, ComputedCriticalCounters>();
  const getOrCreate = (key: string): ComputedCriticalCounters => {
    let entry = counterMap.get(key);
    if (!entry) {
      entry = {
        cvDevelop: 0,
        cvSuitable: 0,
        cvPending: 0,
        cvShortlisted: 0,
        pendingForInterview: 0,
        cvRejected: 0,
        startHiring: 0,
        forClientInterview: 0,
        pendingForInterviewByClient: 0,
        rejected: 0,
        recommendedToHire: 0,
        underHiring: 0,
        arrivedJoined: 0,
        droppedBackout: 0,
      };
      counterMap.set(key, entry);
    }
    return entry;
  };

  // Pass 1: CV Tracker
  for (const row of sources.cvTracker) {
    if (norm(row.priority) !== 'top') continue;
    const posKey = norm(row.positionLevel);
    const deptKey = norm(row.departments);
    if (!posKey || !deptKey) continue;

    const subDate = parseExcelLikeDate(row.submissionDate);
    if (!subDate) continue;
    const subMs = subDate.getTime();
    if (subMs < startMs || subMs >= tomorrowMs) continue;

    const c = getOrCreate(`${posKey}|||${deptKey}`);
    c.cvDevelop += 1;

    if (norm(row.recruitmentCvReviewResult) === 'cv is suitable') {
      c.cvSuitable += 1;

      const evalResult = norm(row.departmentEvaluationResult);
      if (evalResult === 'department evaluation - accepted') {
        c.cvShortlisted += 1;
      } else if (evalResult === 'department evaluation - pending') {
        c.cvPending += 1;
      }

      const deptStatus = norm(row.interviewStatusDept);
      if (deptStatus === 'pending for interview') {
        c.pendingForInterview += 1;
      } else if (deptStatus === 'accepted for mobilization') {
        c.startHiring += 1;
      } else if (deptStatus === 'accepted for client interview') {
        c.forClientInterview += 1;
      } else if (deptStatus === 'rejected') {
        c.cvRejected += 1;
      }

      const clientStatus = norm(row.interviewStatusClient);
      if (clientStatus === 'recommended to hire') {
        c.recommendedToHire += 1;
      } else if (clientStatus === 'rejected') {
        c.rejected += 1;
      } else if (clientStatus === 'pending for interview') {
        c.pendingForInterviewByClient += 1;
      }
    }
  }

  // Pass 2: Underprocess
  for (const u of sources.activeUnderprocess) {
    const posKey = norm(u.positionDisc);
    const deptKey = norm(u.department);
    if (!posKey || !deptKey) continue;
    getOrCreate(`${posKey}|||${deptKey}`).underHiring += 1;
  }

  // Pass 3: Newly Joined
  for (const n of sources.newlyJoined) {
    const posKey = norm(n.positionDisc);
    const deptKey = norm(n.department);
    if (!posKey || !deptKey) continue;
    getOrCreate(`${posKey}|||${deptKey}`).arrivedJoined += 1;
  }

  // Pass 4: Closed Applicant
  for (const cl of sources.closedApplicants) {
    const posKey = norm(cl.positionDisc);
    const deptKey = norm(cl.department);
    if (!posKey || !deptKey) continue;
    getOrCreate(`${posKey}|||${deptKey}`).droppedBackout += 1;
  }

  return positions.map((pos) => {
    const key = makeKey(pos.position, pos.department);
    const computed = counterMap.get(key);
    const underHiring = computed?.underHiring ?? 0;
    const arrivedJoined = computed?.arrivedJoined ?? 0;
    const { balance, status } = computeLiveBalanceAndStatus({
      required: pos.required,
      underHiring,
      arrivedJoined,
      status: pos.status,
      allowNegativeBalance: pos.allowNegativeBalance,
    });
    return {
      ...pos,
      balance,
      status,
      cvDevelop: computed?.cvDevelop ?? 0,
      cvSuitable: computed?.cvSuitable ?? 0,
      cvPending: computed?.cvPending ?? 0,
      cvShortlisted: computed?.cvShortlisted ?? 0,
      pendingForInterview: computed?.pendingForInterview ?? 0,
      cvRejected: computed?.cvRejected ?? 0,
      startHiring: computed?.startHiring ?? 0,
      forClientInterview: computed?.forClientInterview ?? 0,
      pendingForInterviewByClient: computed?.pendingForInterviewByClient ?? 0,
      rejected: computed?.rejected ?? 0,
      recommendedToHire: computed?.recommendedToHire ?? 0,
      underHiring,
      arrivedJoined,
      droppedBackout: computed?.droppedBackout ?? 0,
    };
  });
}

/**
 * Computes Balance = Required - Under Hiring - Arrived/Joined.
 * If Balance <= 0, Status automatically transitions to "Closed" (unless Cancelled).
 * If Balance > 0 and Status was "Closed" (or blank), Status reopens to "Open".
 */
export function computeLiveBalanceAndStatus(input: {
  required: number;
  underHiring: number;
  arrivedJoined: number;
  status: string;
  allowNegativeBalance?: boolean;
}): { balance: number; status: string } {
  const rawBalance =
    (input.required || 0) - (input.underHiring || 0) - (input.arrivedJoined || 0);
  const balance = input.allowNegativeBalance ? rawBalance : Math.max(0, rawBalance);
  const currentStatus = (input.status || '').trim();
  const lower = currentStatus.toLowerCase();

  if (lower === 'cancelled' || lower === 'canceled') {
    return { balance, status: currentStatus };
  }
  if (balance <= 0) {
    return { balance, status: 'Closed' };
  }
  if (!currentStatus || lower === 'closed') {
    return { balance, status: 'Open' };
  }
  return { balance, status: currentStatus };
}

/**
 * Checks whether a live-computed position differs from its stored Firestore snapshot on any funnel counter, balance, or status.
 */
export function hasCounterDrift(
  stored: CriticalPositionRecord,
  live: CriticalPositionRecord
): boolean {
  if ((stored.balance ?? 0) !== (live.balance ?? 0)) return true;
  if ((stored.status || '').trim() !== (live.status || '').trim()) return true;
  for (const key of COMPUTED_COUNTER_KEYS) {
    if ((stored[key] ?? 0) !== (live[key] ?? 0)) return true;
  }
  return false;
}

/**
 * Formats a Date as DD-MMM-YYYY (e.g., 06-Dec-2026) matching VBA Format(Date, "DD-MMM-YYYY").
 */
export function formatDDMMMYYYY(date: Date = new Date()): string {
  const day = String(date.getDate()).padStart(2, '0');
  const mon = MONTHS_SHORT[date.getMonth()];
  const year = date.getFullYear();
  return `${day}-${mon}-${year}`;
}

/**
 * Computes the next scheduled Sunday / Tuesday / Thursday 09:30 AM run label,
 * matching VBA GetNextRunTime (Weekday 1=Sun, 3=Tue, 5=Thu at 09:30:00).
 */
export function getNextScheduledRunLabel(now: Date = new Date()): string {
  const targetDays = new Set([0, 2, 4]); // JS getDay(): 0=Sun, 2=Tue, 4=Thu
  for (let offset = 0; offset <= 7; offset++) {
    const candidate = new Date(
      now.getFullYear(),
      now.getMonth(),
      now.getDate() + offset,
      9,
      30,
      0,
      0
    );
    if (targetDays.has(candidate.getDay()) && candidate.getTime() > now.getTime()) {
      const weekday = candidate.toLocaleDateString('en-US', { weekday: 'short' });
      return `${weekday}, ${formatDDMMMYYYY(candidate)} at 09:30 AM`;
    }
  }
  return 'Sun / Tue / Thu at 09:30 AM';
}

function escapeHtml(text: string | number): string {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export interface UrgentPositionEmailDraft {
  to: string;
  subject: string;
  fileName: string;
  formattedDate: string;
  htmlBody: string;
  htmlTable: string;
  plainTextBody: string;
  plainTable: string;
}

const EMAIL_TABLE_HEADERS = [
  'Sr. No',
  'Position',
  'Department',
  'Project',
  'Required Process',
  'Required',
  'Balance',
  'CV Develop',
  'CV Suitable',
  'CV Pending',
  'CV Shortlisted',
  'Pending for Interview',
  'CV Rejected',
  'Start Hiring',
  'For Client Interview',
  'Pending for Interview by Client',
  'Rejected',
  'Recommended to Hire',
  'Under Hiring',
  'Arrived/Joined',
  'Dropped/Backout',
  'Status',
];

/**
 * Builds the exact Urgent Position email report matching VBA SendMobilizationEmail
 * and PasteCriticalPositionIntoEmail.
 */
export function buildUrgentPositionEmailDraft(
  positions: CriticalPositionRecord[],
  options?: { to?: string; date?: Date }
): UrgentPositionEmailDraft {
  const reportDate = options?.date ?? new Date();
  const formattedDate = formatDDMMMYYYY(reportDate);
  const to = options?.to ?? URGENT_EMAIL_RECIPIENTS;
  const subject = `Top Urgent Position - ( Dated: ${formattedDate} )`;
  const fileName = `Critical Position - ${formattedDate}.xlsx`;

  const totals = positions.reduce(
    (acc, p) => {
      acc.required += p.required;
      acc.balance += p.balance;
      acc.cvDevelop += p.cvDevelop;
      acc.cvSuitable += p.cvSuitable;
      acc.cvPending += p.cvPending;
      acc.cvShortlisted += p.cvShortlisted;
      acc.pendingForInterview += p.pendingForInterview;
      acc.cvRejected += p.cvRejected;
      acc.startHiring += p.startHiring;
      acc.forClientInterview += p.forClientInterview;
      acc.pendingForInterviewByClient += p.pendingForInterviewByClient;
      acc.rejected += p.rejected;
      acc.recommendedToHire += p.recommendedToHire;
      acc.underHiring += p.underHiring;
      acc.arrivedJoined += p.arrivedJoined;
      acc.droppedBackout += p.droppedBackout;
      return acc;
    },
    {
      required: 0,
      balance: 0,
      cvDevelop: 0,
      cvSuitable: 0,
      cvPending: 0,
      cvShortlisted: 0,
      pendingForInterview: 0,
      cvRejected: 0,
      startHiring: 0,
      forClientInterview: 0,
      pendingForInterviewByClient: 0,
      rejected: 0,
      recommendedToHire: 0,
      underHiring: 0,
      arrivedJoined: 0,
      droppedBackout: 0,
    }
  );

  const headerCells = EMAIL_TABLE_HEADERS.map(
    (h) =>
      `<th style="border:1px solid #cbd5e1;background:#0f172a;color:#ffffff;padding:6px 8px;font-size:11px;font-weight:700;text-align:center;white-space:nowrap;">${escapeHtml(h)}</th>`
  ).join('');

  const bodyRows = positions
    .map((p, idx) => {
      const bg = idx % 2 === 1 ? '#f8fafc' : '#ffffff';
      const numCell = (v: number, bold = false, color = '#0f172a') =>
        `<td style="border:1px solid #cbd5e1;padding:5px 7px;font-size:11px;text-align:center;color:${color};${bold ? 'font-weight:700;' : ''}">${v}</td>`;
      return `<tr style="background:${bg};">
        <td style="border:1px solid #cbd5e1;padding:5px 7px;font-size:11px;text-align:center;">${p.srNo || idx + 1}</td>
        <td style="border:1px solid #cbd5e1;padding:5px 7px;font-size:11px;font-weight:600;text-align:left;white-space:nowrap;">${escapeHtml(p.position)}</td>
        <td style="border:1px solid #cbd5e1;padding:5px 7px;font-size:11px;text-align:left;white-space:nowrap;">${escapeHtml(p.department)}</td>
        <td style="border:1px solid #cbd5e1;padding:5px 7px;font-size:11px;text-align:left;">${escapeHtml(p.project)}</td>
        <td style="border:1px solid #cbd5e1;padding:5px 7px;font-size:11px;text-align:left;white-space:nowrap;">${escapeHtml(p.requiredProcess)}</td>
        ${numCell(p.required, true)}
        ${numCell(p.balance, true, p.balance > 0 ? '#b45309' : p.balance < 0 ? '#dc2626' : '#15803d')}
        ${numCell(p.cvDevelop)}
        ${numCell(p.cvSuitable)}
        ${numCell(p.cvPending)}
        ${numCell(p.cvShortlisted)}
        ${numCell(p.pendingForInterview)}
        ${numCell(p.cvRejected)}
        ${numCell(p.startHiring)}
        ${numCell(p.forClientInterview)}
        ${numCell(p.pendingForInterviewByClient)}
        ${numCell(p.rejected)}
        ${numCell(p.recommendedToHire)}
        ${numCell(p.underHiring, true, '#1d4ed8')}
        ${numCell(p.arrivedJoined, true, '#15803d')}
        ${numCell(p.droppedBackout)}
        <td style="border:1px solid #cbd5e1;padding:5px 7px;font-size:11px;font-weight:600;text-align:center;">${escapeHtml(p.status)}</td>
      </tr>`;
    })
    .join('');

  const totalsRow = `<tr style="background:#e2e8f0;font-weight:700;">
    <td colspan="5" style="border:1px solid #cbd5e1;padding:6px 8px;font-size:11px;text-align:right;">Total (${positions.length} Positions)</td>
    <td style="border:1px solid #cbd5e1;padding:6px 7px;font-size:11px;text-align:center;">${totals.required}</td>
    <td style="border:1px solid #cbd5e1;padding:6px 7px;font-size:11px;text-align:center;">${totals.balance}</td>
    <td style="border:1px solid #cbd5e1;padding:6px 7px;font-size:11px;text-align:center;">${totals.cvDevelop}</td>
    <td style="border:1px solid #cbd5e1;padding:6px 7px;font-size:11px;text-align:center;">${totals.cvSuitable}</td>
    <td style="border:1px solid #cbd5e1;padding:6px 7px;font-size:11px;text-align:center;">${totals.cvPending}</td>
    <td style="border:1px solid #cbd5e1;padding:6px 7px;font-size:11px;text-align:center;">${totals.cvShortlisted}</td>
    <td style="border:1px solid #cbd5e1;padding:6px 7px;font-size:11px;text-align:center;">${totals.pendingForInterview}</td>
    <td style="border:1px solid #cbd5e1;padding:6px 7px;font-size:11px;text-align:center;">${totals.cvRejected}</td>
    <td style="border:1px solid #cbd5e1;padding:6px 7px;font-size:11px;text-align:center;">${totals.startHiring}</td>
    <td style="border:1px solid #cbd5e1;padding:6px 7px;font-size:11px;text-align:center;">${totals.forClientInterview}</td>
    <td style="border:1px solid #cbd5e1;padding:6px 7px;font-size:11px;text-align:center;">${totals.pendingForInterviewByClient}</td>
    <td style="border:1px solid #cbd5e1;padding:6px 7px;font-size:11px;text-align:center;">${totals.rejected}</td>
    <td style="border:1px solid #cbd5e1;padding:6px 7px;font-size:11px;text-align:center;">${totals.recommendedToHire}</td>
    <td style="border:1px solid #cbd5e1;padding:6px 7px;font-size:11px;text-align:center;">${totals.underHiring}</td>
    <td style="border:1px solid #cbd5e1;padding:6px 7px;font-size:11px;text-align:center;">${totals.arrivedJoined}</td>
    <td style="border:1px solid #cbd5e1;padding:6px 7px;font-size:11px;text-align:center;">${totals.droppedBackout}</td>
    <td style="border:1px solid #cbd5e1;padding:6px 7px;font-size:11px;text-align:center;"></td>
  </tr>`;

  const htmlTable = `<table style="border-collapse:collapse;width:100%;font-family:Calibri,Arial,sans-serif;">
    <thead><tr>${headerCells}</tr></thead>
    <tbody>${bodyRows}${totalsRow}</tbody>
  </table>`;

  const htmlBody = `<div style="font-family:Calibri,Arial,sans-serif;font-size:13px;color:#0f172a;line-height:1.5;">
  <p>Dear Team,</p>
  <p>The below positions are urgent; please prioritize sourcing for these positions below.</p>
  ${htmlTable}
  <p style="margin-top:16px;"><strong>This is an automatically generated email. If you have any urgent positions that need support from the team, please feel free to share them so we can add them to our priority list.</strong></p>
</div>`;

  const plainTableLines = [
    EMAIL_TABLE_HEADERS.join('\t'),
    ...positions.map((p, idx) =>
      [
        p.srNo || idx + 1,
        p.position,
        p.department,
        p.project,
        p.requiredProcess,
        p.required,
        p.balance,
        p.cvDevelop,
        p.cvSuitable,
        p.cvPending,
        p.cvShortlisted,
        p.pendingForInterview,
        p.cvRejected,
        p.startHiring,
        p.forClientInterview,
        p.pendingForInterviewByClient,
        p.rejected,
        p.recommendedToHire,
        p.underHiring,
        p.arrivedJoined,
        p.droppedBackout,
        p.status,
      ].join('\t')
    ),
  ];

  const plainTable = plainTableLines.join('\n');

  const plainLines = [
    'Dear Team,',
    '',
    'The below positions are urgent; please prioritize sourcing for these positions below.',
    '',
    ...plainTableLines,
    '',
    'This is an automatically generated email. If you have any urgent positions that need support from the team, please feel free to share them so we can add them to our priority list.',
  ];

  return {
    to,
    subject,
    fileName,
    formattedDate,
    htmlBody,
    htmlTable,
    plainTextBody: plainLines.join('\n'),
    plainTable,
  };
}

function utf8ToBase64(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

function wrapBase64(b64: string, lineLength = 76): string {
  const clean = b64.replace(/\r?\n/g, '');
  const lines: string[] = [];
  for (let i = 0; i < clean.length; i += lineLength) {
    lines.push(clean.slice(i, i + lineLength));
  }
  return lines.join('\r\n');
}

function sanitizeHeaderValue(value: string): string {
  return value.replace(/[\r\n]+/g, ' ').trim();
}

function encodeSubjectHeader(subject: string): string {
  const clean = sanitizeHeaderValue(subject);
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${utf8ToBase64(clean)}?=`;
}

function formatAddressList(raw: string): string {
  return raw
    .split(/[;,]/)
    .map((addr) => sanitizeHeaderValue(addr))
    .filter(Boolean)
    .join(', ');
}

export interface ClassicOutlookDraftOptions {
  to: string;
  cc?: string;
  subject: string;
  htmlBody: string;
  plainTextBody: string;
  attachmentFileName?: string;
  attachmentBase64?: string;
  draftFileName?: string;
}

/**
 * Generates an RFC 5322 MIME .eml file with `X-Unsent: 1` so Classic Microsoft Outlook
 * opens it directly in Compose/Send mode with To, CC, Subject, formatted HTML table,
 * and the Excel workbook already attached.
 */
export function buildClassicOutlookDraftEml(options: ClassicOutlookDraftOptions): string {
  const ts = Date.now().toString(36).toUpperCase();
  const mixedBoundary = `----=_NextPart_MIXED_${ts}`;
  const altBoundary = `----=_NextPart_ALT_${ts}`;

  const toHeader = formatAddressList(options.to);
  const ccHeader = formatAddressList(options.cc ?? '');

  const fullHtmlDoc = [
    '<!DOCTYPE html>',
    '<html>',
    '<head>',
    '<meta charset="utf-8">',
    '<meta http-equiv="Content-Type" content="text/html; charset=utf-8">',
    '</head>',
    '<body style="margin:0;padding:12px;font-family:Calibri,Arial,sans-serif;font-size:13px;color:#0f172a;">',
    options.htmlBody,
    '</body>',
    '</html>',
  ].join('\r\n');

  const headers: string[] = [
    `To: ${toHeader}`,
    ...(ccHeader ? [`Cc: ${ccHeader}`] : []),
    `Subject: ${encodeSubjectHeader(options.subject)}`,
    'X-Unsent: 1',
    'MIME-Version: 1.0',
  ];

  const hasAttachment = Boolean(options.attachmentBase64 && options.attachmentFileName);

  const altBodyParts = [
    `--${altBoundary}`,
    'Content-Type: text/plain; charset="utf-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(utf8ToBase64(options.plainTextBody)),
    '',
    `--${altBoundary}`,
    'Content-Type: text/html; charset="utf-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64(utf8ToBase64(fullHtmlDoc)),
    '',
    `--${altBoundary}--`,
  ];

  if (!hasAttachment) {
    return [
      ...headers,
      `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
      '',
      ...altBodyParts,
      '',
    ].join('\r\n');
  }

  const safeAttachmentName = sanitizeHeaderValue(options.attachmentFileName!).replace(/"/g, '');

  return [
    ...headers,
    `Content-Type: multipart/mixed; boundary="${mixedBoundary}"`,
    '',
    `--${mixedBoundary}`,
    `Content-Type: multipart/alternative; boundary="${altBoundary}"`,
    '',
    ...altBodyParts,
    '',
    `--${mixedBoundary}`,
    `Content-Type: application/vnd.openxmlformats-officedocument.spreadsheetml.sheet; name="${safeAttachmentName}"`,
    'Content-Transfer-Encoding: base64',
    `Content-Disposition: attachment; filename="${safeAttachmentName}"`,
    '',
    wrapBase64(options.attachmentBase64!),
    '',
    `--${mixedBoundary}--`,
    '',
  ].join('\r\n');
}

export function downloadClassicOutlookDraftEml(options: ClassicOutlookDraftOptions): string {
  const emlContent = buildClassicOutlookDraftEml(options);
  const fileName =
    options.draftFileName || `Top Urgent Position - ${formatDDMMMYYYY()}.eml`;

  const blob = new Blob([emlContent], { type: 'message/rfc822;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  setTimeout(() => URL.revokeObjectURL(url), 1000);

  return fileName;
}

