import {
  isCandidateInInterviewQueue,
  resolveCandidateInterviewMode,
  resolveCandidateInterviewQueueStatus,
  resolveCandidateInterviewType,
  type CVTrackerRecord,
  type DepartmentDirectoryRecord,
  type UserProfile,
} from '../types/mobilization';
import {
  buildProbationMailtoUrl,
  buildProbationOutlookWebUrl,
  copyProbationEmailRichHtml,
  extractPlainEmailsString,
  normalizeProbationDepartment,
} from './probationReminders';
import { parseDepartmentList } from './textFormat';

export const INTERVIEW_REMINDER_WINDOW_MINUTES = 120;
export const INTERVIEW_REMINDER_GRACE_PAST_MINUTES = 30;

export type Interview2hBucket = 'due' | 'upcoming' | 'sent' | 'passed';

export interface Interview2hAlertItem {
  record: CVTrackerRecord;
  stageType: 'Internal Interview' | 'Client Interview';
  mode: 'Online' | 'Face-to-Face';
  departmentLabel: string;
  scheduledStart: Date;
  dateYmd: string;
  dateFormatted: string;
  timeWindow: string;
  startTimeFormatted: string;
  slotKey: string;
  diffMinutes: number;
  countdownLabel: string;
  bucket: Interview2hBucket;
}

export interface Interview2hAlertsSummary {
  due: Interview2hAlertItem[];
  upcoming: Interview2hAlertItem[];
  sent: Interview2hAlertItem[];
  passed: Interview2hAlertItem[];
  totalConfirmed: number;
}

const SHORT_MONTHS = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
];

const MONTH_INDEX_MAP: Record<string, number> = {
  jan: 0,
  january: 0,
  feb: 1,
  february: 1,
  mar: 2,
  march: 2,
  apr: 3,
  april: 3,
  may: 4,
  jun: 5,
  june: 5,
  jul: 6,
  july: 6,
  aug: 7,
  august: 7,
  sep: 8,
  sept: 8,
  september: 8,
  oct: 9,
  october: 9,
  nov: 10,
  november: 10,
  dec: 11,
  december: 11,
};

export function parseInterviewDate(raw: string | undefined | null): Date | null {
  const s = (raw || '').trim();
  if (!s) return null;

  // 1. YYYY-MM-DD (or ISO)
  const isoMatch = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (isoMatch) {
    const year = Number(isoMatch[1]);
    const month = Number(isoMatch[2]) - 1;
    const day = Number(isoMatch[3]);
    const d = new Date(year, month, day);
    if (d.getFullYear() === year && d.getMonth() === month && d.getDate() === day) {
      return d;
    }
    return null;
  }

  // 2. DD-MMM-YYYY or DD MMM YYYY
  const dmyTextMatch = s.match(/^(\d{1,2})[\s\-/]+([A-Za-z]+)[\s\-/,]+(\d{2,4})$/);
  if (dmyTextMatch) {
    const day = Number(dmyTextMatch[1]);
    const monthIdx = MONTH_INDEX_MAP[dmyTextMatch[2].toLowerCase()];
    let year = Number(dmyTextMatch[3]);
    if (year < 100) year += year >= 50 ? 1900 : 2000;
    if (monthIdx !== undefined) {
      const d = new Date(year, monthIdx, day);
      if (d.getFullYear() === year && d.getMonth() === monthIdx && d.getDate() === day) {
        return d;
      }
    }
    return null;
  }

  // 3. MMM DD, YYYY
  const mdyTextMatch = s.match(/^([A-Za-z]+)[\s\-]+(\d{1,2})[\s,]+(\d{2,4})$/);
  if (mdyTextMatch) {
    const monthIdx = MONTH_INDEX_MAP[mdyTextMatch[1].toLowerCase()];
    const day = Number(mdyTextMatch[2]);
    let year = Number(mdyTextMatch[3]);
    if (year < 100) year += year >= 50 ? 1900 : 2000;
    if (monthIdx !== undefined) {
      const d = new Date(year, monthIdx, day);
      if (d.getFullYear() === year && d.getMonth() === monthIdx && d.getDate() === day) {
        return d;
      }
    }
    return null;
  }

  // 4. DD/MM/YYYY
  const slashMatch = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (slashMatch) {
    const day = Number(slashMatch[1]);
    const month = Number(slashMatch[2]) - 1;
    const year = Number(slashMatch[3]);
    const d = new Date(year, month, day);
    if (d.getFullYear() === year && d.getMonth() === month && d.getDate() === day) {
      return d;
    }
    return null;
  }

  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return null;
  return new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
}

export function parseInterviewTime(
  raw: string | undefined | null
): { hours: number; minutes: number } | null {
  const s = (raw || '').trim();
  if (!s) return null;

  const fullMatch = s.match(/^(\d{1,2})[:.](\d{2})(?::\d{2})?\s*(AM|PM)?$/i);
  if (fullMatch) {
    let hours = Number(fullMatch[1]);
    const minutes = Number(fullMatch[2]);
    const period = fullMatch[3]?.toUpperCase();
    if (!Number.isFinite(hours) || !Number.isFinite(minutes) || minutes < 0 || minutes > 59) {
      return null;
    }
    if (period) {
      if (hours < 1 || hours > 12) return null;
      if (period === 'AM') {
        hours = hours === 12 ? 0 : hours;
      } else {
        hours = hours === 12 ? 12 : hours + 12;
      }
    } else if (hours < 0 || hours > 23) {
      return null;
    }
    return { hours, minutes };
  }

  const shortAmPm = s.match(/^(\d{1,2})\s*(AM|PM)$/i);
  if (shortAmPm) {
    let hours = Number(shortAmPm[1]);
    const period = shortAmPm[2].toUpperCase();
    if (hours < 1 || hours > 12) return null;
    if (period === 'AM') hours = hours === 12 ? 0 : hours;
    else hours = hours === 12 ? 12 : hours + 12;
    return { hours, minutes: 0 };
  }

  return null;
}

export function formatInterviewDateShort(date: Date): string {
  const day = String(date.getDate()).padStart(2, '0');
  return `${day}-${SHORT_MONTHS[date.getMonth()]}-${date.getFullYear()}`;
}

export function formatInterviewTime12h(hours: number, minutes: number): string {
  const period = hours >= 12 ? 'PM' : 'AM';
  const h12 = hours % 12 || 12;
  return `${h12}:${String(minutes).padStart(2, '0')} ${period}`;
}

export function getLocalTodayYmd(referenceDate: Date = new Date()): string {
  const y = referenceDate.getFullYear();
  const m = String(referenceDate.getMonth() + 1).padStart(2, '0');
  const d = String(referenceDate.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getLocalCurrentHm(referenceDate: Date = new Date()): string {
  const h = String(referenceDate.getHours()).padStart(2, '0');
  const m = String(referenceDate.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export function addMinutesToHm(rawTime: string | undefined | null, minutesToAdd = 30): string {
  const parsed = parseInterviewTime(rawTime);
  if (!parsed) return '';
  const totalMinutes = ((parsed.hours * 60 + parsed.minutes + minutesToAdd) % 1440 + 1440) % 1440;
  const h = String(Math.floor(totalMinutes / 60)).padStart(2, '0');
  const m = String(totalMinutes % 60).padStart(2, '0');
  return `${h}:${m}`;
}

export function toInputDateYmd(raw: string | undefined | null): string {
  const parsed = parseInterviewDate(raw);
  if (!parsed) return '';
  return getLocalTodayYmd(parsed);
}

export function toInputTimeHm(raw: string | undefined | null): string {
  const parsed = parseInterviewTime(raw);
  if (!parsed) return '';
  return `${String(parsed.hours).padStart(2, '0')}:${String(parsed.minutes).padStart(2, '0')}`;
}

export function formatInterviewCountdown(diffMinutes: number): string {
  if (diffMinutes > 60) {
    const wholeHours = Math.floor(diffMinutes / 60);
    const remMins = Math.round(diffMinutes % 60);
    if (remMins === 60) return `Starts in ${wholeHours + 1}h`;
    return remMins > 0 ? `Starts in ${wholeHours}h ${remMins}m` : `Starts in ${wholeHours}h`;
  }
  if (diffMinutes >= 1) {
    return `Starts in ${Math.ceil(diffMinutes)}m`;
  }
  if (diffMinutes >= -5) {
    return 'Starting now';
  }
  return `Started ${Math.abs(Math.round(diffMinutes))}m ago`;
}

export function buildInterviewSlotKey(record: CVTrackerRecord): string {
  const rawDate = (record.deptInterviewDate || record.interviewScheduledDate || '').trim();
  const parsedDate = parseInterviewDate(rawDate);
  const ymd = parsedDate
    ? `${parsedDate.getFullYear()}-${String(parsedDate.getMonth() + 1).padStart(2, '0')}-${String(parsedDate.getDate()).padStart(2, '0')}`
    : rawDate;
  const parsedTime = parseInterviewTime(record.timeStart);
  const hm = parsedTime
    ? `${String(parsedTime.hours).padStart(2, '0')}:${String(parsedTime.minutes).padStart(2, '0')}`
    : (record.timeStart || '').trim();
  const stageType = resolveCandidateInterviewType(record);
  return `${ymd}|${hm}|${stageType}`.slice(0, 120);
}

export function isInterviewReminderSentForSlot(
  record: Pick<
    CVTrackerRecord,
    'interviewReminder2hSentAt' | 'interviewReminder2hSlotKey'
  >,
  slotKey: string
): boolean {
  if (!(record.interviewReminder2hSentAt || '').trim()) return false;
  const stampedSlot = (record.interviewReminder2hSlotKey || '').trim();
  if (!stampedSlot) return true;
  return stampedSlot === slotKey;
}

export function buildInterviewAlertItem(
  record: CVTrackerRecord,
  referenceDate: Date = new Date()
): Interview2hAlertItem | null {
  const rawDate = (record.deptInterviewDate || record.interviewScheduledDate || '').trim();
  const parsedDate = parseInterviewDate(rawDate);
  const parsedTime = parseInterviewTime(record.timeStart);
  if (!parsedDate || !parsedTime) return null;

  const scheduledStart = new Date(
    parsedDate.getFullYear(),
    parsedDate.getMonth(),
    parsedDate.getDate(),
    parsedTime.hours,
    parsedTime.minutes,
    0,
    0
  );

  const stageType = resolveCandidateInterviewType(record);
  const mode = resolveCandidateInterviewMode(record);
  const dateYmd = `${parsedDate.getFullYear()}-${String(parsedDate.getMonth() + 1).padStart(2, '0')}-${String(parsedDate.getDate()).padStart(2, '0')}`;
  const dateFormatted = formatInterviewDateShort(parsedDate);
  const startTimeFormatted = formatInterviewTime12h(parsedTime.hours, parsedTime.minutes);

  const parsedEnd = parseInterviewTime(record.timeEnd);
  const endTimeFormatted = parsedEnd
    ? formatInterviewTime12h(parsedEnd.hours, parsedEnd.minutes)
    : (record.timeEnd || '').trim();
  const timeWindow = endTimeFormatted
    ? `${startTimeFormatted} – ${endTimeFormatted}`
    : startTimeFormatted;

  const slotKey = buildInterviewSlotKey(record);
  const diffMinutes = (scheduledStart.getTime() - referenceDate.getTime()) / 60_000;
  const countdownLabel = formatInterviewCountdown(diffMinutes);
  const departmentLabel = (record.departments || '').trim() || 'Department';

  let bucket: Interview2hBucket;
  if (isInterviewReminderSentForSlot(record, slotKey)) {
    bucket = 'sent';
  } else if (
    diffMinutes <= INTERVIEW_REMINDER_WINDOW_MINUTES &&
    diffMinutes >= -INTERVIEW_REMINDER_GRACE_PAST_MINUTES
  ) {
    bucket = 'due';
  } else if (diffMinutes > INTERVIEW_REMINDER_WINDOW_MINUTES) {
    bucket = 'upcoming';
  } else {
    bucket = 'passed';
  }

  return {
    record,
    stageType,
    mode,
    departmentLabel,
    scheduledStart,
    dateYmd,
    dateFormatted,
    timeWindow,
    startTimeFormatted,
    slotKey,
    diffMinutes,
    countdownLabel,
    bucket,
  };
}

/**
 * Evaluates all confirmed queued interviews against the 2-hour pre-interview window.
 * - `due`: <= 120 mins before start (up to 30 mins after start) and not yet stamped Sent for this slot
 * - `upcoming`: > 120 mins before start
 * - `sent`: already stamped Sent for the current scheduled slot
 * - `passed`: > 30 mins past scheduled start without being stamped Sent
 */
export function computeInterview2hAlerts(
  records: CVTrackerRecord[],
  referenceDate: Date = new Date()
): Interview2hAlertsSummary {
  const due: Interview2hAlertItem[] = [];
  const upcoming: Interview2hAlertItem[] = [];
  const sent: Interview2hAlertItem[] = [];
  const passed: Interview2hAlertItem[] = [];
  let totalConfirmed = 0;

  for (const record of records) {
    if (!isCandidateInInterviewQueue(record)) continue;
    const queueStatus = resolveCandidateInterviewQueueStatus(record);
    if (queueStatus !== 'Confirmed') continue;
    totalConfirmed += 1;

    const item = buildInterviewAlertItem(record, referenceDate);
    if (!item) continue;

    if (item.bucket === 'due') due.push(item);
    else if (item.bucket === 'upcoming') upcoming.push(item);
    else if (item.bucket === 'sent') sent.push(item);
    else passed.push(item);
  }

  due.sort((a, b) => a.scheduledStart.getTime() - b.scheduledStart.getTime());
  upcoming.sort((a, b) => a.scheduledStart.getTime() - b.scheduledStart.getTime());
  sent.sort((a, b) =>
    (b.record.interviewReminder2hSentAt || '').localeCompare(
      a.record.interviewReminder2hSentAt || ''
    )
  );
  passed.sort((a, b) => b.scheduledStart.getTime() - a.scheduledStart.getTime());

  return { due, upcoming, sent, passed, totalConfirmed };
}

function isRecruitmentDirectoryDept(department: string | undefined | null): boolean {
  const norm = (department || '').trim().toLowerCase();
  return (
    norm === 'recruitment' ||
    norm === 'recuitment' ||
    norm === 'recruitment directory' ||
    norm === 'hr recruitment'
  );
}

function extractPureEmail(entry: string): string {
  const angleMatch = entry.match(/<([^>]+)>/);
  const candidate = (angleMatch ? angleMatch[1] : entry).trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate) ? candidate : '';
}

function formatDirContact(name: string | undefined, email: string | undefined): string {
  const cleanEmail = (email || '').trim();
  if (!extractPureEmail(cleanEmail)) return '';
  const cleanName = (name || '').trim().replace(/[<>"]/g, '');
  return cleanName ? `${cleanName} <${cleanEmail}>` : cleanEmail;
}

function mergeUniqueContacts(entries: string[], excludeEmails: Set<string> = new Set()): string {
  const seen = new Set<string>(excludeEmails);
  const result: string[] = [];
  for (const raw of entries) {
    for (const part of raw.split(/[;,]/)) {
      const clean = part.trim();
      if (!clean) continue;
      const emailKey = extractPureEmail(clean);
      if (!emailKey || seen.has(emailKey)) continue;
      seen.add(emailKey);
      result.push(clean);
    }
  }
  return result.join('; ');
}

export function resolveInterviewReminderRecipients(options: {
  record: CVTrackerRecord;
  directory: DepartmentDirectoryRecord[];
  usersList?: UserProfile[];
  includeRecruitmentTeam?: boolean;
  includeDeptTeam?: boolean;
}): {
  toAddr: string;
  ccAddr: string;
  recruitmentCount: number;
  deptCount: number;
  candidateEmailMissing: boolean;
} {
  const {
    record,
    directory,
    usersList = [],
    includeRecruitmentTeam = true,
    includeDeptTeam = true,
  } = options;

  const candidateEmail = (record.email || '').trim();
  const candidatePureEmail = extractPureEmail(candidateEmail);
  const toAddr = candidatePureEmail
    ? formatDirContact(record.candidateName, candidateEmail)
    : candidateEmail;

  const recruitmentContacts: string[] = [];
  if (includeRecruitmentTeam) {
    for (const row of directory) {
      if (!isRecruitmentDirectoryDept(row.department)) continue;
      const formatted = formatDirContact(row.name, row.email);
      if (formatted) recruitmentContacts.push(formatted);
    }
    if (recruitmentContacts.length === 0) {
      for (const u of usersList) {
        if (u.status !== 'Active') continue;
        if (!isRecruitmentDirectoryDept(u.department) && u.role !== 'Super Admin') continue;
        const formatted = formatDirContact(u.displayName, u.email);
        if (formatted) recruitmentContacts.push(formatted);
      }
    }
  }

  const candidateDepts = parseDepartmentList(record.departments).map((d) =>
    normalizeProbationDepartment(d).toLowerCase()
  );
  const deptContacts: string[] = [];
  if (includeDeptTeam && candidateDepts.length > 0) {
    for (const row of directory) {
      if (isRecruitmentDirectoryDept(row.department)) continue;
      const rowDept = normalizeProbationDepartment(row.department).toLowerCase();
      if (!candidateDepts.includes(rowDept)) continue;
      const formatted = formatDirContact(row.name, row.email);
      if (formatted) deptContacts.push(formatted);
    }
  }

  const excludeSet = new Set<string>();
  if (candidatePureEmail) excludeSet.add(candidatePureEmail);

  const uniqueRecCount = mergeUniqueContacts(recruitmentContacts, excludeSet)
    .split(';')
    .filter((s) => s.trim()).length;
  const uniqueDeptCount = mergeUniqueContacts(deptContacts, excludeSet)
    .split(';')
    .filter((s) => s.trim()).length;

  const ccAddr = mergeUniqueContacts([...recruitmentContacts, ...deptContacts], excludeSet);

  return {
    toAddr,
    ccAddr,
    recruitmentCount: uniqueRecCount,
    deptCount: uniqueDeptCount,
    candidateEmailMissing: !candidatePureEmail,
  };
}

function escapeHtml(value: string): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function isHttpUrl(raw: string): boolean {
  return /^https?:\/\/\S+/i.test((raw || '').trim());
}

export function buildInterviewReminderSubject(item: Interview2hAlertItem): string {
  const r = item.record;
  const posPart = r.positionApplied ? ` – ${r.positionApplied}` : '';
  return `Interview Reminder: ${r.candidateName || 'Candidate'}${posPart} (${item.stageType} · ${item.dateFormatted} at ${item.startTimeFormatted})`;
}

export function buildInterviewReminderHtml(item: Interview2hAlertItem): string {
  const r = item.record;
  const linkOrVenue = (r.interviewLinkOrVenue || '').trim();
  const isUrl = isHttpUrl(linkOrVenue);
  const accessCellHtml = linkOrVenue
    ? isUrl
      ? `<a href="${escapeHtml(linkOrVenue)}" target="_blank" rel="noopener noreferrer" style="color:#0078D4;font-weight:bold;text-decoration:underline;word-break:break-all;">${escapeHtml(linkOrVenue)}</a>`
      : escapeHtml(linkOrVenue)
    : 'To be confirmed by Recruitment';

  const rows: Array<{ label: string; valueHtml: string; emphasize?: boolean }> = [
    { label: 'Candidate Name', valueHtml: escapeHtml(r.candidateName || '—'), emphasize: true },
    { label: 'Position Applied', valueHtml: escapeHtml(r.positionApplied || '—') },
    { label: 'Department', valueHtml: escapeHtml(item.departmentLabel) },
    { label: 'Interview Type', valueHtml: escapeHtml(item.stageType), emphasize: true },
    ...(item.stageType === 'Client Interview' && (r.interviewClientName || r.recruitmentInterviewSendCvTo)
      ? [
          {
            label: 'Client / Project',
            valueHtml: escapeHtml((r.interviewClientName || r.recruitmentInterviewSendCvTo || '').toUpperCase()),
            emphasize: true,
          },
        ]
      : []),
    { label: 'Interview Mode', valueHtml: escapeHtml(item.mode) },
    { label: 'Interview Date', valueHtml: escapeHtml(item.dateFormatted), emphasize: true },
    { label: 'Interview Time', valueHtml: escapeHtml(item.timeWindow), emphasize: true },
    {
      label: item.mode === 'Online' ? 'Meeting Link' : 'Interview Venue',
      valueHtml: accessCellHtml,
    },
    ...(r.interviewNotes
      ? [{ label: 'Notes / Instructions', valueHtml: escapeHtml(r.interviewNotes) }]
      : []),
  ];

  const rowsHtml = rows
    .map(
      (row) => `<tr bgcolor="#FFFFFF" style="background-color:#FFFFFF;">
        <th bgcolor="#F8FAFC" style="background-color:#F8FAFC;padding:8px 12px;border:1px solid #CBD5E1;text-align:left;font-family:Arial,sans-serif;font-size:12px;color:#334155;width:180px;white-space:nowrap;">${escapeHtml(row.label)}</th>
        <td bgcolor="#FFFFFF" style="background-color:#FFFFFF;padding:8px 12px;border:1px solid #CBD5E1;font-family:Arial,sans-serif;font-size:12px;color:${row.emphasize ? '#111111' : '#333333'};font-weight:${row.emphasize ? 'bold' : 'normal'};">${row.valueHtml}</td>
      </tr>`
    )
    .join('');

  return `<!DOCTYPE html>
<html>
<head><meta charset="UTF-8" /></head>
<body style="font-family:Arial,sans-serif;font-size:13px;color:#333333;line-height:1.5;margin:0;padding:12px;">
  <p style="margin:0 0 10px 0;">Dear <strong>${escapeHtml(r.candidateName || 'Candidate')}</strong>,</p>
  <p style="margin:0 0 10px 0;">This is a friendly reminder regarding your upcoming <strong style="color:#FF6900;">${escapeHtml(item.stageType)}</strong> scheduled for today (<strong>${escapeHtml(item.dateFormatted)}</strong> at <strong>${escapeHtml(item.timeWindow)}</strong>).</p>
  <p style="margin:0 0 10px 0;">Please review the confirmed interview details below and join or arrive <strong>10–15 minutes</strong> before the scheduled start time:</p>
  <table border="1" cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:100%;max-width:680px;font-size:12px;margin:14px 0;border:1px solid #CBD5E1;">
    <thead>
      <tr bgcolor="#1F4E79" style="background-color:#1F4E79;color:#FFFFFF;">
        <th colspan="2" bgcolor="#1F4E79" style="background-color:#1F4E79;color:#FFFFFF;font-weight:bold;padding:9px 12px;border:1px solid #1F4E79;text-align:left;font-family:Arial,sans-serif;font-size:12px;">
          Applus Velosi — Scheduled Interview Details
        </th>
      </tr>
    </thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <p style="margin:12px 0 8px 0;">If you have any questions or experience difficulty joining, please reply directly to this email so our Recruitment and interviewing team can assist immediately.</p>
  <p style="margin:0 0 14px 0;">Best regards,<br /><strong>Applus Velosi Recruitment Team</strong></p>
</body>
</html>`;
}

export function buildInterviewReminderPlainText(item: Interview2hAlertItem): string {
  const r = item.record;
  const linkOrVenue = (r.interviewLinkOrVenue || '').trim() || 'To be confirmed by Recruitment';
  const clientLine =
    item.stageType === 'Client Interview' && (r.interviewClientName || r.recruitmentInterviewSendCvTo)
      ? [`Client / Project: ${(r.interviewClientName || r.recruitmentInterviewSendCvTo || '').toUpperCase()}`]
      : [];

  return [
    `Dear ${r.candidateName || 'Candidate'},`,
    '',
    `This is a friendly reminder regarding your upcoming ${item.stageType} scheduled for ${item.dateFormatted} at ${item.timeWindow}.`,
    'Please join or arrive 10-15 minutes prior to the scheduled start time.',
    '',
    'Interview Details:',
    '------------------------------------------------------------',
    `Candidate Name:   ${r.candidateName || '—'}`,
    `Position Applied: ${r.positionApplied || '—'}`,
    `Department:       ${item.departmentLabel}`,
    `Interview Type:   ${item.stageType}`,
    ...clientLine,
    `Interview Mode:   ${item.mode}`,
    `Date:             ${item.dateFormatted}`,
    `Time:             ${item.timeWindow}`,
    `${item.mode === 'Online' ? 'Meeting Link' : 'Interview Venue'}: ${linkOrVenue}`,
    ...(r.interviewNotes ? [`Notes:            ${r.interviewNotes}`] : []),
    '------------------------------------------------------------',
    '',
    'If you have any questions or experience difficulty joining, please reply directly to this email.',
    '',
    'Best regards,',
    'Applus Velosi Recruitment Team',
  ].join('\n');
}

function toBase64Utf8(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function wrapBase64Lines(b64: string): string {
  const lines: string[] = [];
  for (let i = 0; i < b64.length; i += 76) {
    lines.push(b64.slice(i, i + 76));
  }
  return lines.join('\r\n');
}

function encodeMimeHeader(value: string): string {
  const clean = value.replace(/[\r\n]+/g, ' ').trim();
  if (/^[\x20-\x7E]*$/.test(clean)) return clean;
  return `=?UTF-8?B?${toBase64Utf8(clean)}?=`;
}

export function downloadInterviewReminderEml(options: {
  to: string;
  cc: string;
  subject: string;
  plainBody: string;
  htmlBody: string;
  candidateName: string;
}): string {
  const boundary = `----=_Part_Interview_${Date.now().toString(36)}`;
  const cleanTo = options.to.replace(/[\r\n]+/g, ' ').trim();
  const cleanCc = options.cc.replace(/[\r\n]+/g, ' ').trim();

  const headers = [
    `To: ${cleanTo}`,
    ...(cleanCc ? [`Cc: ${cleanCc}`] : []),
    `Subject: ${encodeMimeHeader(options.subject)}`,
    'X-Unsent: 1',
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
  ];

  const emlLines = [
    ...headers,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset="utf-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64Lines(toBase64Utf8(options.plainBody)),
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset="utf-8"',
    'Content-Transfer-Encoding: base64',
    '',
    wrapBase64Lines(toBase64Utf8(options.htmlBody)),
    '',
    `--${boundary}--`,
    '',
  ].join('\r\n');

  const safeName = (options.candidateName || 'Candidate')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  const today = new Date().toISOString().slice(0, 10);
  const fileName = `Interview-Reminder-${safeName}-${today}.eml`;

  const blob = new Blob([emlLines], { type: 'message/rfc822;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  return fileName;
}

export {
  buildProbationMailtoUrl as buildInterviewReminderMailtoUrl,
  buildProbationOutlookWebUrl as buildInterviewReminderOutlookWebUrl,
  copyProbationEmailRichHtml as copyInterviewReminderRichHtml,
  extractPlainEmailsString,
};
