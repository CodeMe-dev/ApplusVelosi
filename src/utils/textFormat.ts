/**
 * Capitalizes the first letter of each word in user-entered text while preserving
 * existing uppercase acronyms (e.g. KSA, SRACO, MAWRD, TSS, NDT, BI, OEC, QA/QC).
 * Should NOT be applied to email addresses, passwords, URLs, or strict ID/date codes.
 */
export function capitalizeUserText(value: string): string {
  if (!value) return '';
  return value.replace(
    /(^|[\s/(-])([a-z])/g,
    (_match, sep: string, ch: string) => `${sep}${ch.toUpperCase()}`
  );
}

export function capitalizeUserTextOnCommit(value: string): string {
  return capitalizeUserText(value).trim();
}

/**
 * Merges multiple string lists into a deduplicated array of droplist options.
 * Preserves first-seen casing (e.g. preferred catalog casing) and ignores blanks or placeholders.
 */
export function mergeUniqueDropdownOptions(
  ...lists: Array<ReadonlyArray<string | undefined | null> | undefined>
): string[] {
  const seen = new Map<string, string>();
  for (const list of lists) {
    if (!list) continue;
    for (const raw of list) {
      const trimmed = String(raw ?? '').trim();
      if (!trimmed || trimmed === '—' || trimmed === '-') continue;
      const key = trimmed.toLowerCase();
      if (!seen.has(key)) {
        seen.set(key, capitalizeUserText(trimmed));
      }
    }
  }
  return Array.from(seen.values());
}

/**
 * Splits a comma/semicolon/pipe-delimited departments string into deduplicated department names.
 */
export function parseDepartmentList(value: string | undefined | null): string[] {
  if (!value) return [];
  const seen = new Set<string>();
  const list: string[] = [];
  for (const part of String(value).split(/[,;|]+/)) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(trimmed);
  }
  return list;
}

/**
 * Formats an array of department names into a deduplicated comma-separated string.
 */
export function formatDepartmentList(list: ReadonlyArray<string>): string {
  const seen = new Set<string>();
  const cleaned: string[] = [];
  for (const raw of list) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    cleaned.push(trimmed);
  }
  return cleaned.join(', ');
}

/**
 * Returns the first assigned department (used for single-folder UNC paths or mobilization target).
 */
export function getPrimaryDepartment(value: string | undefined | null): string {
  return parseDepartmentList(value)[0] || '';
}

/**
 * Checks whether a single record department belongs to the active user's department scope.
 * Groups "Lifting" under "Rig Services" without changing the underlying record values.
 */
export function matchesDepartmentScope(
  recordDepartment: string | undefined | null,
  activeUserDepartment: string | undefined | null
): boolean {
  const userNorm = (activeUserDepartment || '').trim().toLowerCase();
  if (!userNorm) return false;
  const recNorm = (recordDepartment || '').trim().toLowerCase();
  if (!recNorm) return false;

  const isRigServicesUser =
    userNorm === 'rig services' || userNorm === 'rig';

  if (isRigServicesUser) {
    return (
      recNorm === 'rig services' ||
      recNorm === 'rig' ||
      recNorm === 'lifting' ||
      recNorm.includes('rig service') ||
      recNorm.includes('lifting')
    );
  }

  return recNorm === userNorm;
}

/**
 * Checks whether a comma/semicolon-delimited department string matches the active user's department scope.
 */
export function matchesDepartmentListScope(
  departmentListStr: string | undefined | null,
  activeUserDepartment: string | undefined | null
): boolean {
  const userNorm = (activeUserDepartment || '').trim().toLowerCase();
  if (!userNorm) return false;
  const depts = parseDepartmentList(departmentListStr);
  return depts.some((d) => {
    if (matchesDepartmentScope(d, userNorm)) return true;
    const dNorm = d.toLowerCase();
    return dNorm.includes(userNorm) || userNorm.includes(dNorm);
  });
}

const MONTH_NAME_MAP: Record<string, number> = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12,
};

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1900 || year > 2100 || month < 1 || month > 12 || day < 1 || day > 31) return false;
  const dt = new Date(Date.UTC(year, month - 1, day));
  return dt.getUTCFullYear() === year && dt.getUTCMonth() === month - 1 && dt.getUTCDate() === day;
}

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

/**
 * Normalizes common birthday / DOB strings into ISO YYYY-MM-DD when a full valid date is present.
 * Returns empty string if the input cannot be parsed as a valid full date.
 */
export function normalizeBirthdayToIso(raw: string | undefined | null): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';

  // YYYY-MM-DD or YYYY/MM/DD
  let m = s.match(/^(\d{4})[-/.\s](\d{1,2})[-/.\s](\d{1,2})$/);
  if (m) {
    const y = Number(m[1]);
    const mo = Number(m[2]);
    const d = Number(m[3]);
    if (isValidCalendarDate(y, mo, d)) return `${y}-${pad2(mo)}-${pad2(d)}`;
    return '';
  }

  // DD MMM YYYY (e.g. 18 May 1994, 5-Sep-1990)
  m = s.match(/^(\d{1,2})[-/.\s,]+([A-Za-z]+)[-/. ,\s]+(\d{4})$/);
  if (m) {
    const d = Number(m[1]);
    const mo = MONTH_NAME_MAP[m[2].toLowerCase()];
    const y = Number(m[3]);
    if (mo && isValidCalendarDate(y, mo, d)) return `${y}-${pad2(mo)}-${pad2(d)}`;
    return '';
  }

  // MMM DD, YYYY (e.g. May 18, 1994)
  m = s.match(/^([A-Za-z]+)[-/. ,\s]+(\d{1,2})(?:st|nd|rd|th)?[-/. ,\s]+(\d{4})$/i);
  if (m) {
    const mo = MONTH_NAME_MAP[m[1].toLowerCase()];
    const d = Number(m[2]);
    const y = Number(m[3]);
    if (mo && isValidCalendarDate(y, mo, d)) return `${y}-${pad2(mo)}-${pad2(d)}`;
    return '';
  }

  // DD/MM/YYYY or MM/DD/YYYY (prefer DD/MM/YYYY when ambiguous, standard for KSA/international CVs)
  m = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const y = Number(m[3]);
    if (a > 12 && isValidCalendarDate(y, b, a)) return `${y}-${pad2(b)}-${pad2(a)}`;
    if (b > 12 && isValidCalendarDate(y, a, b)) return `${y}-${pad2(a)}-${pad2(b)}`;
    if (isValidCalendarDate(y, b, a)) return `${y}-${pad2(b)}-${pad2(a)}`;
  }

  return '';
}

/**
 * Calculates completed age in years from a birthday string relative to today's date.
 * Returns empty string if blank, invalid, future, or outside realistic working-age range (14-95).
 */
export function calculateAgeFromBirthday(birthday: string | undefined | null): string {
  const iso = normalizeBirthdayToIso(birthday);
  if (!iso) return '';
  const [yStr, mStr, dStr] = iso.split('-');
  const birthYear = Number(yStr);
  const birthMonth = Number(mStr);
  const birthDay = Number(dStr);
  const now = new Date();
  let age = now.getFullYear() - birthYear;
  const currentMonth = now.getMonth() + 1;
  const currentDay = now.getDate();
  if (currentMonth < birthMonth || (currentMonth === birthMonth && currentDay < birthDay)) {
    age -= 1;
  }
  if (age < 14 || age > 95) return '';
  return String(age);
}

/**
 * Allowed Status of Hiring Process choices across CV Tracker & Multi-CV Upload.
 */
export const HIRING_PROCESS_STATUS_OPTIONS = ['Local Transfer', 'Overseas', 'Saudi'] as const;

/**
 * Returns true when a nationality string refers to Saudi / Saudi Arabian / KSA.
 */
export function isSaudiNationality(nationality: string | undefined | null): boolean {
  const clean = String(nationality ?? '').trim().toLowerCase();
  if (!clean) return false;
  return (
    clean === 'saudi' ||
    clean === 'saudi arabia' ||
    clean === 'saudi arabian' ||
    clean === 'ksa' ||
    /\bsaudi\b/.test(clean)
  );
}


