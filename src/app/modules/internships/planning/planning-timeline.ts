import { PlanningItem } from '../internship.model';
import { parseIsoDate } from '../internship-display';

export interface TimelineBar {
  item: PlanningItem;
  /** 1-based day columns, end included. */
  startCol: number;
  endCol: number;
  /** The internship starts before / ends after the month: that end is cut, not rounded. */
  startsBefore: boolean;
  endsAfter: boolean;
}

/**
 * Days of the month (1..n) and one bar per internship overlapping it, cut at the month's
 * edges. The bar ends on the EFFECTIVE end date (actual end when set, §4.5).
 */
export function monthTimeline(items: PlanningItem[], month: Date): { days: number; bars: TimelineBar[] } {
  const first = new Date(month.getFullYear(), month.getMonth(), 1);
  const last = new Date(month.getFullYear(), month.getMonth() + 1, 0);
  const bars: TimelineBar[] = [];
  for (const item of items) {
    const start = parseIsoDate(item.startDate);
    const end = parseIsoDate(item.effectiveEndDate || item.endDate);
    if (!start || !end || start > last || end < first) continue;
    const from = start < first ? first : start;
    const to = end > last ? last : end;
    bars.push({ item, startCol: from.getDate(), endCol: to.getDate(), startsBefore: start < first, endsAfter: end > last });
  }
  bars.sort((a, b) => a.startCol - b.startCol || a.item.internName.localeCompare(b.item.internName));
  return { days: last.getDate(), bars };
}

/** First and last day of the month, as local dates. */
export function monthBounds(month: Date): { from: Date; to: Date } {
  return {
    from: new Date(month.getFullYear(), month.getMonth(), 1),
    to: new Date(month.getFullYear(), month.getMonth() + 1, 0),
  };
}
