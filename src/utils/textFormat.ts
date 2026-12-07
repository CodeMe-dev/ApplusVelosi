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
