import {
  deriveMasterHRAgentFromVisa,
  type DepartmentDirectoryRecord,
  type MasterHREmployeeRecord,
} from '../types/mobilization';

export const PROBATION_ALERT_DAYS = 15;
export const PROBATION_UPCOMING_MAX_DAYS = 45;
export const PROBATION_RECENT_PASSED_DAYS = 45;

export interface ProbationDeptRouting {
  deptName: string;
  toAddr: string;
  ccAddr: string;
}

export const GLOBAL_PROBATION_CC = [
  'Ali AlZaki <ali.alzaki@applus.com>',
  'Hussain AlMusalli <Hussain.AlMusalli@applus.com>',
  'Elham Al Mousa <Elham.almousa@applus.com>',
  'Mahdy Fraish <Mahdy.Fraish@applus.com>',
  'Nasser Almohammedali <Nasser.Almohammedali@applus.com>',
];

/**
 * Default To/CC routing per department migrated from the legacy Excel VBA macro.
 * Fixes the historical "RIG Servicesrecruitment" typo to "Rig Services".
 */
export const DEFAULT_PROBATION_DEPT_ROUTING: ProbationDeptRouting[] = [
  {
    deptName: 'TSS',
    toAddr: 'Mustafa Al Ali <Mustafa.alali@e.applus.com>',
    ccAddr: [
      ...GLOBAL_PROBATION_CC,
      'Mohammed Abu Shahin <m.abushahin@applus.com>',
      'Mon Estores <Mon.Estores@applus.com>',
      'Maitham Alsaeed <maitham.alsaeed@applus.com>',
      'John Robert Vea <j-vea@applus.com>',
    ].join('; '),
  },
  {
    deptName: 'NDT',
    toAddr: 'Gopal Vaidhiya <Gopal.vaidhiya@applus.com>',
    ccAddr: [
      ...GLOBAL_PROBATION_CC,
      'Moayad Hussain Al-Jeerani <moayad.aljeerani@applus.com>',
      'Paul Varghese <paul.varghese@applus.com>',
      'Praveen Jaganadhan <Praveen.Jaganadhan@applus.com>',
    ].join('; '),
  },
  {
    deptName: 'Power & Renewables',
    toAddr: 'Mallikarjun Rao <Mallikarjun.Rao@applus.com>',
    ccAddr: [...GLOBAL_PROBATION_CC, 'Fazlur Rahman <fazlur.rahman@applus.com>'].join('; '),
  },
  {
    deptName: 'Admin',
    toAddr: 'Raed Alsaljah <Raed.S@applus.com>',
    ccAddr: [
      ...GLOBAL_PROBATION_CC,
      'Arun Raveendran Nair <Arun.raveendran@applus.com>',
      'Majed Alshwaiky <Majed.Alshwaiky@applus.com>',
      'Nada Al-Hasan <Nada.Alhasan@applus.com>',
    ].join('; '),
  },
  {
    deptName: 'BD',
    toAddr: 'Hebbah Al Hammad <Hebbah.AlHammad@applus.com>',
    ccAddr: GLOBAL_PROBATION_CC.join('; '),
  },
  {
    deptName: 'HSE',
    toAddr: 'Mustafa Al Ali <Mustafa.alali@e.applus.com>',
    ccAddr: GLOBAL_PROBATION_CC.join('; '),
  },
  {
    deptName: 'VID',
    toAddr: 'Arun Kumar <arun.kumar@applus.com>',
    ccAddr: [
      ...GLOBAL_PROBATION_CC,
      'Zoeb Aktar <zoeb.aktar@applus.com>',
      'Mohammed Shafi Shaikh <Mohammed.Shafi@applus.com>',
      'Muhammed Ayyoob <Muhammed.Ayyoob@applus.com>',
    ].join('; '),
  },
  {
    deptName: 'Rig Services',
    toAddr: 'Hisham Ali <Hisham.Ali@applus.com>',
    ccAddr: GLOBAL_PROBATION_CC.join('; '),
  },
];

export type ProbationBucket = 'due' | 'upcoming' | 'sent' | 'passed' | 'renewed';

export interface ProbationAlertItem {
  record: MasterHREmployeeRecord;
  normalizedAgent: string;
  normalizedDept: string;
  dojDate: Date;
  dojFormatted: string;
  probationEndDate: Date;
  probationEndFormatted: string;
  daysLeft: number;
  bucket: ProbationBucket;
}

export interface ProbationAlertsSummary {
  due: ProbationAlertItem[];
  upcoming: ProbationAlertItem[];
  sent: ProbationAlertItem[];
  passed: ProbationAlertItem[];
  renewed: ProbationAlertItem[];
  totalTrackedAgents: number;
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

function startOfLocalDay(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

export function formatShortProbationDate(date: Date): string {
  const day = String(date.getDate()).padStart(2, '0');
  return `${day}-${SHORT_MONTHS[date.getMonth()]}-${date.getFullYear()}`;
}

export function formatSentTimestamp(iso: string): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  const hours24 = d.getHours();
  const period = hours24 >= 12 ? 'PM' : 'AM';
  const hours12 = hours24 % 12 || 12;
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${d.getDate()} ${SHORT_MONTHS[d.getMonth()]} ${d.getFullYear()}, ${hours12}:${minutes} ${period}`;
}

/**
 * Matches SRACO, MAWRD, and MARWD spelling variants from agent (with visa fallback).
 */
export function resolveProbationAgent(record: Pick<MasterHREmployeeRecord, 'agent' | 'visa'>): string {
  const raw = (record.agent || deriveMasterHRAgentFromVisa(record.visa) || '').trim();
  const upper = raw.toUpperCase();
  if (upper.includes('SRACO')) return 'SRACO';
  if (upper.includes('MAWRD') || upper.includes('MARWD')) return 'MAWRD';
  return '';
}

export function isTargetProbationAgent(record: Pick<MasterHREmployeeRecord, 'agent' | 'visa'>): boolean {
  return Boolean(resolveProbationAgent(record));
}

/**
 * Normalizes known department aliases so employees map cleanly to department email lists.
 */
export function normalizeProbationDepartment(rawDept: string): string {
  const clean = (rawDept || '').trim().replace(/\s+/g, ' ');
  if (!clean) return 'Unassigned';
  const lower = clean.toLowerCase();
  if (lower === 'tss') return 'TSS';
  if (lower === 'ndt') return 'NDT';
  if (lower === 'vid') return 'VID';
  if (lower === 'bd' || lower === 'business development') return 'BD';
  if (lower === 'hse') return 'HSE';
  if (lower === 'admin' || lower === 'administration') return 'Admin';
  if (lower.startsWith('power') && lower.includes('renew')) return 'Power & Renewables';
  if (lower.includes('rig services')) return 'Rig Services';
  return clean;
}

/**
 * Parses common HR DOJ string formats into a local midnight Date.
 * Supports: "21-Sep-2026", "9-Jul-2008", "2026-09-21", "21/09/2026", ISO strings.
 */
export function parseEmployeeDOJ(raw: string): Date | null {
  const s = (raw || '').trim();
  if (!s) return null;

  // 1. YYYY-MM-DD (or ISO starting with YYYY-MM-DD)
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

  // 2. DD-MMM-YYYY or DD MMM YYYY (e.g. "21-Sep-2026")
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

  // 3. MMM DD, YYYY (e.g. "Sep 21, 2026")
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

  // 4. DD/MM/YYYY fallback
  const slashMatch = s.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/);
  if (slashMatch) {
    const p1 = Number(slashMatch[1]);
    const p2 = Number(slashMatch[2]);
    const year = Number(slashMatch[3]);
    const day = p1 > 12 ? p1 : p1;
    const month = (p1 > 12 ? p2 : p2) - 1;
    const d = new Date(year, month, day);
    if (d.getFullYear() === year && d.getMonth() === month && d.getDate() === day) {
      return d;
    }
    return null;
  }

  const parsed = new Date(s);
  if (Number.isNaN(parsed.getTime())) return null;
  return startOfLocalDay(parsed);
}

/**
 * Adds 3 calendar months (matching the legacy VBA DateAdd("m", 3, joinDate) rule),
 * clamping month-end overflow cleanly (e.g. Nov 30 + 3m -> Feb 28).
 */
export function addThreeCalendarMonths(doj: Date): Date {
  const year = doj.getFullYear();
  const targetMonth = doj.getMonth() + 3;
  const targetYear = year + Math.floor(targetMonth / 12);
  const normalizedMonth = targetMonth % 12;
  const lastDayOfTargetMonth = new Date(targetYear, normalizedMonth + 1, 0).getDate();
  const clampedDay = Math.min(doj.getDate(), lastDayOfTargetMonth);
  return new Date(targetYear, normalizedMonth, clampedDay);
}

/**
 * Categorizes all SRACO & MAWRD employees against the 15-day probation window.
 * - `due`: 0 <= daysLeft <= 15, NOT renewed, NOT already sent (triggers notification & draft)
 * - `sent`: already stamped with probation15DaySentAt (never sent twice)
 * - `passed`: daysLeft < 0 within recent window (skipped per policy — no email sent)
 * - `renewed`: marked renewed/confirmed (skipped per policy)
 * - `upcoming`: 16 <= daysLeft <= 45 (advance heads-up only)
 */
export function computeProbationAlerts(
  employees: MasterHREmployeeRecord[],
  referenceDate: Date = new Date()
): ProbationAlertsSummary {
  const today = startOfLocalDay(referenceDate);
  const due: ProbationAlertItem[] = [];
  const upcoming: ProbationAlertItem[] = [];
  const sent: ProbationAlertItem[] = [];
  const passed: ProbationAlertItem[] = [];
  const renewed: ProbationAlertItem[] = [];
  let totalTrackedAgents = 0;

  for (const record of employees) {
    const normalizedAgent = resolveProbationAgent(record);
    if (!normalizedAgent) continue;
    totalTrackedAgents += 1;

    const dojDate = parseEmployeeDOJ(record.doj);
    if (!dojDate) continue;

    const probationEndDate = addThreeCalendarMonths(dojDate);
    const diffMs = probationEndDate.getTime() - today.getTime();
    const daysLeft = Math.round(diffMs / 86_400_000);
    const normalizedDept = normalizeProbationDepartment(record.department);

    const itemBase = {
      record,
      normalizedAgent,
      normalizedDept,
      dojDate,
      dojFormatted: formatShortProbationDate(dojDate),
      probationEndDate,
      probationEndFormatted: formatShortProbationDate(probationEndDate),
      daysLeft,
    };

    if ((record.probationRenewed || '').trim()) {
      renewed.push({ ...itemBase, bucket: 'renewed' });
      continue;
    }

    if ((record.probation15DaySentAt || '').trim()) {
      sent.push({ ...itemBase, bucket: 'sent' });
      continue;
    }

    if (daysLeft >= 0 && daysLeft <= PROBATION_ALERT_DAYS) {
      due.push({ ...itemBase, bucket: 'due' });
    } else if (daysLeft > PROBATION_ALERT_DAYS && daysLeft <= PROBATION_UPCOMING_MAX_DAYS) {
      upcoming.push({ ...itemBase, bucket: 'upcoming' });
    } else if (daysLeft < 0 && daysLeft >= -PROBATION_RECENT_PASSED_DAYS) {
      passed.push({ ...itemBase, bucket: 'passed' });
    }
  }

  due.sort((a, b) => a.daysLeft - b.daysLeft || a.normalizedDept.localeCompare(b.normalizedDept));
  upcoming.sort((a, b) => a.daysLeft - b.daysLeft);
  sent.sort((a, b) =>
    (b.record.probation15DaySentAt || '').localeCompare(a.record.probation15DaySentAt || '')
  );
  passed.sort((a, b) => b.daysLeft - a.daysLeft);
  renewed.sort((a, b) => b.probationEndDate.getTime() - a.probationEndDate.getTime());

  return { due, upcoming, sent, passed, renewed, totalTrackedAgents };
}

function extractPureEmail(entry: string): string {
  const angleMatch = entry.match(/<([^>]+)>/);
  const candidate = (angleMatch ? angleMatch[1] : entry).trim().toLowerCase();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate) ? candidate : '';
}

function mergeAddressLists(lists: Array<string | undefined>): string {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const rawList of lists) {
    if (!rawList) continue;
    for (const part of rawList.split(/[;,]/)) {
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

/**
 * Preserves the exact VBA self-exclusion rule:
 * Removes sender email from To/CC, except keeps ali.alzaki@applus.com in CC if he is the sender.
 */
export function removeSenderFromAddressList(
  addrList: string,
  senderEmail: string,
  keepAliInCc = false
): string {
  const cleanSender = (senderEmail || '').trim().toLowerCase();
  if (!addrList.trim() || !cleanSender) return addrList.trim();
  if (keepAliInCc && cleanSender === 'ali.alzaki@applus.com') {
    return addrList.trim();
  }
  return addrList
    .split(/[;,]/)
    .map((e) => e.trim())
    .filter((entry) => entry && !entry.toLowerCase().includes(cleanSender))
    .join('; ');
}

/**
 * Extracts raw email addresses only (e.g. for mailto / Outlook Web / Microsoft Graph API).
 */
export function extractPlainEmailsString(addrList: string): string {
  const seen = new Set<string>();
  const emails: string[] = [];
  for (const entry of (addrList || '').split(/[;,]/)) {
    const email = extractPureEmail(entry);
    if (email && !seen.has(email)) {
      seen.add(email);
      emails.push(email);
    }
  }
  return emails.join('; ');
}

/**
 * Extracts raw email addresses joined with commas (no spaces) for URL deeplinks
 * (Outlook Web compose and mailto:), which expect RFC-compliant comma separation.
 */
export function extractPlainEmailsCsv(addrList: string): string {
  const seen = new Set<string>();
  const emails: string[] = [];
  for (const entry of (addrList || '').split(/[;,]/)) {
    const email = extractPureEmail(entry);
    if (email && !seen.has(email)) {
      seen.add(email);
      emails.push(email);
    }
  }
  return emails.join(',');
}

/**
 * Resolves To & CC recipients for a department (or 'ALL') by merging the seeded VBA
 * routing defaults, Department Directory contacts, and employee manager emails.
 */
export function resolveProbationRecipients(options: {
  deptKey: string;
  items: ProbationAlertItem[];
  directory: DepartmentDirectoryRecord[];
  senderEmail?: string;
}): { toAddr: string; ccAddr: string } {
  const { deptKey, items, directory, senderEmail = '' } = options;

  let baseTo = '';
  let baseCc = '';

  if (deptKey === 'ALL') {
    const uniqueDepts = Array.from(new Set(items.map((i) => i.normalizedDept)));
    const toLists: string[] = [];
    const ccLists: string[] = [GLOBAL_PROBATION_CC.join('; ')];
    for (const d of uniqueDepts) {
      const rule = DEFAULT_PROBATION_DEPT_ROUTING.find(
        (r) => r.deptName.toLowerCase() === d.toLowerCase()
      );
      if (rule) {
        toLists.push(rule.toAddr);
        ccLists.push(rule.ccAddr);
      } else {
        const dirRows = directory.filter(
          (row) => normalizeProbationDepartment(row.department).toLowerCase() === d.toLowerCase()
        );
        dirRows.forEach((row) => {
          if (!row.email) return;
          const formatted = row.name ? `${row.name} <${row.email}>` : row.email;
          if (row.role === 'HOD') toLists.push(formatted);
          else ccLists.push(formatted);
        });
      }
    }
    baseTo = mergeAddressLists(toLists);
    baseCc = mergeAddressLists(ccLists);
  } else {
    const rule = DEFAULT_PROBATION_DEPT_ROUTING.find(
      (r) => r.deptName.toLowerCase() === deptKey.toLowerCase()
    );
    const dirRows = directory.filter(
      (row) => normalizeProbationDepartment(row.department).toLowerCase() === deptKey.toLowerCase()
    );
    const dirHod = dirRows
      .filter((r) => r.role === 'HOD' && r.email)
      .map((r) => (r.name ? `${r.name} <${r.email}>` : r.email));
    const dirMembers = dirRows
      .filter((r) => r.role !== 'HOD' && r.email)
      .map((r) => (r.name ? `${r.name} <${r.email}>` : r.email));
    const managerEmails = items
      .map((i) => (i.record.managerEmail || '').trim())
      .filter(Boolean);

    baseTo = mergeAddressLists([rule?.toAddr, ...dirHod]);
    baseCc = mergeAddressLists([
      rule?.ccAddr || GLOBAL_PROBATION_CC.join('; '),
      ...dirMembers,
      ...managerEmails,
    ]);
  }

  return {
    toAddr: removeSenderFromAddressList(baseTo, senderEmail, false),
    ccAddr: removeSenderFromAddressList(baseCc, senderEmail, true),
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

export function buildProbationEmailSubject(deptKey: string): string {
  if (deptKey === 'ALL') {
    return 'Reminder: Probationary Period Expiring as per below details - All Departments';
  }
  return `Reminder: Probationary Period Expiring as per below details - ${deptKey} Department`;
}

export function buildProbationEmailHtml(deptKey: string, items: ProbationAlertItem[]): string {
  const managerLabel = deptKey === 'ALL' ? 'Department Managers' : `${deptKey} Manager`;
  const headers = [
    { label: 'Sr.', align: 'left' },
    { label: 'Employee Name', align: 'left' },
    { label: 'Department', align: 'left' },
    { label: 'Position', align: 'left' },
    { label: 'Badge No.', align: 'left' },
    { label: 'Location', align: 'left' },
    { label: 'DOJ', align: 'left' },
    { label: 'Probation End', align: 'left' },
    { label: 'Nationality', align: 'left' },
    { label: 'Agent', align: 'left' },
    { label: 'Days Left', align: 'center' },
  ];

  const headerHtml = `<tr bgcolor="#1F4E79" style="background-color:#1F4E79;color:#FFFFFF;font-weight:bold;">
    ${headers
      .map(
        (h) =>
          `<th bgcolor="#1F4E79" style="background-color:#1F4E79;color:#FFFFFF;font-weight:bold;padding:8px 12px;border:1px solid #1F4E79;text-align:${h.align};white-space:nowrap;font-family:Arial,sans-serif;font-size:12px;">${escapeHtml(
            h.label
          )}</th>`
      )
      .join('')}
  </tr>`;

  const rowsHtml = items
    .map((item, idx) => {
      const r = item.record;
      const cells = [
        { val: String(idx + 1), bold: false, color: '#333333' },
        { val: r.name || '—', bold: true, color: '#111111' },
        { val: item.normalizedDept, bold: false, color: '#333333' },
        { val: r.position || '—', bold: false, color: '#333333' },
        { val: r.badgeNo || '—', bold: false, color: '#333333' },
        { val: r.location || '—', bold: false, color: '#333333' },
        { val: item.dojFormatted, bold: false, color: '#333333' },
        { val: item.probationEndFormatted, bold: false, color: '#333333' },
        { val: r.nationality || '—', bold: false, color: '#333333' },
        { val: item.normalizedAgent, bold: true, color: '#111111' },
      ];
      return `<tr bgcolor="#FFFFFF" style="background-color:#FFFFFF;">
        ${cells
          .map(
            (c) =>
              `<td bgcolor="#FFFFFF" style="background-color:#FFFFFF;padding:8px 12px;border:1px solid #CBD5E1;color:${
                c.color
              };font-weight:${
                c.bold ? 'bold' : 'normal'
              };white-space:nowrap;font-family:Arial,sans-serif;font-size:12px;">${escapeHtml(
                c.val
              )}</td>`
          )
          .join('')}
        <td bgcolor="#FFFFFF" style="background-color:#FFFFFF;padding:8px 12px;border:1px solid #CBD5E1;color:#EA580C;font-weight:bold;text-align:center;white-space:nowrap;font-family:Arial,sans-serif;font-size:12px;">${
          item.daysLeft
        }</td>
      </tr>`;
    })
    .join('');

  return `<!DOCTYPE html>
<html>
<head><meta charset="UTF-8" /></head>
<body style="font-family:Arial,sans-serif;font-size:13px;color:#333333;line-height:1.5;margin:0;padding:12px;">
  <p style="margin:0 0 10px 0;">Dear <strong>${escapeHtml(managerLabel)}</strong>,</p>
  <p style="margin:0 0 10px 0;">Please be advised that the probationary period for the employee(s) listed in the table below will be ending within the days <strong style="color:#FF6900;">indicated</strong>.</p>
  <p style="margin:0 0 10px 0;">Kindly inform HR (<strong>Hussain AlMusalli</strong>) whether you wish to confirm the employee(s) for continued employment upon successful completion of the probation period or if you do not intend to proceed with his/their employment after the probation period ends.</p>
  <table border="1" cellspacing="0" cellpadding="0" style="border-collapse:collapse;width:100%;font-size:12px;margin:14px 0;border:1px solid #CBD5E1;">
    <thead>${headerHtml}</thead>
    <tbody>${rowsHtml}</tbody>
  </table>
  <p style="margin:12px 0 8px 0;">Your timely feedback is appreciated to ensure the necessary HR actions are taken.</p>
  <p style="margin:0 0 14px 0;">Thank you</p>
  <p style="margin:0;font-size:11px;color:#64748B;border-top:1px solid #CBD5E1;padding-top:8px;">
    <em>This is an automated probation reminder notification. If you have concerns regarding renewal, please coordinate with the <strong>HR Department</strong>. To add new members to the To/CC list, please coordinate with the <strong>Recruitment Department</strong>.</em>
  </p>
</body>
</html>`;
}

export function buildProbationEmailPlainText(deptKey: string, items: ProbationAlertItem[]): string {
  const managerLabel = deptKey === 'ALL' ? 'Department Managers' : `${deptKey} Manager`;
  const lines = [
    `Dear ${managerLabel},`,
    '',
    'Please be advised that the probationary period for the employee(s) listed below will be ending within the days indicated.',
    '',
    'Kindly inform HR (Hussain AlMusalli) whether you wish to confirm the employee(s) for continued employment upon successful completion of the probation period or if you do not intend to proceed with his/their employment after the probation period ends.',
    '',
    'Your timely feedback is appreciated to ensure the necessary HR actions are taken.',
    '',
    'Employee Probation Summary:',
    '------------------------------------------------------------',
  ];

  items.forEach((item, idx) => {
    const r = item.record;
    lines.push(
      `${idx + 1}. ${r.name || '—'}`,
      `   Dept: ${item.normalizedDept} | Position: ${r.position || '—'} | Badge: ${r.badgeNo || '—'}`,
      `   Location: ${r.location || '—'} | DOJ: ${item.dojFormatted} | Probation End: ${item.probationEndFormatted}`,
      `   Nationality: ${r.nationality || '—'} | Agent: ${item.normalizedAgent} | Visa: ${r.visa || '—'} | Days Left: ${item.daysLeft}`
    );
    if (idx < items.length - 1) lines.push('');
  });

  lines.push(
    '------------------------------------------------------------',
    '',
    'Thank you',
    '',
    '--',
    'This is an automated probation reminder notification. If you have concerns regarding renewal, please coordinate with the HR Department. To add new members to the To/CC list, please coordinate with the Recruitment Department.'
  );

  return lines.join('\n');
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

function sanitizeFileSegment(raw: string): string {
  return (raw || 'probation')
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
}

/**
 * Downloads an RFC-822 .eml email draft (X-Unsent: 1) containing both plain text
 * and the formatted HTML table so Classic Desktop Outlook opens it ready to send.
 */
export function downloadProbationEmailEml(options: {
  to: string;
  cc: string;
  subject: string;
  plainBody: string;
  htmlBody: string;
  deptKey: string;
}): string {
  const boundary = `----=_Part_Probation_${Date.now().toString(36)}`;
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

  const today = new Date().toISOString().slice(0, 10);
  const fileName = `Probation-15Day-${sanitizeFileSegment(options.deptKey)}-${today}.eml`;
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

function extractProbationHtmlFragment(htmlBody: string): string {
  const bodyMatch = htmlBody.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
  const htmlFragment = bodyMatch ? bodyMatch[1].trim() : htmlBody;
  return `<div style="font-family:Arial,sans-serif;font-size:13px;color:#333333;line-height:1.5;">${htmlFragment}</div>`;
}

/**
 * Synchronously copies the styled HTML email body (navy table header, bold text,
 * orange Highlights) during a click gesture so Outlook Web can open in a new tab
 * without popup blocking.
 */
export function copyProbationEmailRichHtmlSync(htmlBody: string): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return false;
  const wrappedHtml = extractProbationHtmlFragment(htmlBody);
  const container = document.createElement('div');
  container.style.position = 'fixed';
  container.style.left = '-9999px';
  container.style.top = '0';
  container.style.opacity = '0';
  container.style.backgroundColor = '#ffffff';
  container.setAttribute('contenteditable', 'true');
  container.innerHTML = wrappedHtml;

  try {
    document.body.appendChild(container);
    const selection = window.getSelection();
    const range = document.createRange();
    range.selectNodeContents(container);
    selection?.removeAllRanges();
    selection?.addRange(range);
    const ok = document.execCommand('copy');
    selection?.removeAllRanges();
    return Boolean(ok);
  } catch {
    return false;
  } finally {
    if (container.parentNode) {
      container.parentNode.removeChild(container);
    }
  }
}

/**
 * Copies the formatted HTML email body (styled table + colors) to the clipboard
 * alongside a plain-text fallback so users can paste (Ctrl+V) directly into
 * Outlook Web and match the downloaded .eml draft.
 */
export async function copyProbationEmailRichHtml(
  htmlBody: string,
  plainBody: string
): Promise<'html' | 'text' | 'failed'> {
  const wrappedHtml = extractProbationHtmlFragment(htmlBody);

  if (
    typeof navigator !== 'undefined' &&
    navigator.clipboard &&
    typeof navigator.clipboard.write === 'function' &&
    typeof ClipboardItem !== 'undefined'
  ) {
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([wrappedHtml], { type: 'text/html' }),
          'text/plain': new Blob([plainBody], { type: 'text/plain' }),
        }),
      ]);
      return 'html';
    } catch {
      // Fall through to legacy selection copy for iframe/browser restrictions
    }
  }

  return copyProbationEmailRichHtmlSync(htmlBody) ? 'html' : 'failed';
}

export function buildProbationOutlookWebUrl(
  to: string,
  cc: string,
  subject: string,
  plainBody?: string
): string {
  const toEmails = extractPlainEmailsCsv(to);
  const ccEmails = extractPlainEmailsCsv(cc);

  // Build manually with encodeURIComponent so spaces encode as %20 (never '+').
  // URLSearchParams uses form-encoding ('+'), which Outlook Web renders literally.
  const parts: string[] = [];
  if (toEmails) parts.push(`to=${encodeURIComponent(toEmails)}`);
  if (ccEmails) parts.push(`cc=${encodeURIComponent(ccEmails)}`);
  parts.push(`subject=${encodeURIComponent(subject.trim())}`);

  if (plainBody && plainBody.trim().length > 0) {
    const cappedBody =
      plainBody.length > 1500
        ? `${plainBody.slice(0, 1440).trimEnd()}\n\n[Truncated — press Ctrl+V for the full formatted table]`
        : plainBody;
    parts.push(`body=${encodeURIComponent(cappedBody.replace(/\r?\n/g, '\n'))}`);
  }

  return `https://outlook.office.com/mail/deeplink/compose?${parts.join('&')}`;
}

export function buildProbationMailtoUrl(
  to: string,
  cc: string,
  subject: string,
  plainBody: string
): string {
  const toEmails = extractPlainEmailsCsv(to);
  const ccEmails = extractPlainEmailsCsv(cc);
  const cappedBody =
    plainBody.length > 1300
      ? `${plainBody.slice(0, 1240).trimEnd()}\n\n[See full table in portal]`
      : plainBody;
  const normalizedBody = cappedBody.replace(/\r?\n/g, '\r\n');
  const params: string[] = [];
  if (ccEmails) params.push(`cc=${encodeURIComponent(ccEmails)}`);
  params.push(`subject=${encodeURIComponent(subject.trim())}`);
  params.push(`body=${encodeURIComponent(normalizedBody)}`);
  return `mailto:${encodeURIComponent(toEmails)}?${params.join('&')}`;
}
