/**
 * Splits a list of KPI cards into 1 row (when <= singleRowMax) or 2 balanced rows
 * so desktop and tablet layouts never leave awkward empty trailing columns.
 */
export function splitIntoBalancedKpiRows<T>(items: T[], singleRowMax = 4): T[][] {
  if (items.length === 0) return [];
  if (items.length <= singleRowMax) return [items];
  const topCount = Math.ceil(items.length / 2);
  return [items.slice(0, topCount), items.slice(topCount)];
}

/**
 * Returns responsive Tailwind grid column classes matched to the exact number
 * of cards in a single balanced KPI row (1..6).
 */
export function getKpiRowGridClass(rowLength: number): string {
  switch (rowLength) {
    case 1:
      return 'grid-cols-1';
    case 2:
      return 'grid-cols-1 sm:grid-cols-2';
    case 3:
      return 'grid-cols-1 sm:grid-cols-3';
    case 4:
      return 'grid-cols-2 lg:grid-cols-4';
    case 5:
      return 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 [&>*:last-child]:col-span-2 sm:[&>*:last-child]:col-span-1';
    default:
      return 'grid-cols-2 sm:grid-cols-3 lg:grid-cols-6';
  }
}
