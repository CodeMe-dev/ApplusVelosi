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

