import { PlanningItem } from '../internship.model';
import { monthBounds, monthTimeline } from './planning-timeline';

function item(id: number, start: string, end: string, actual: string | null = null, name = `Stagiaire ${id}`): PlanningItem {
  return {
    internshipId: id, reference: `ST-2026-000${id}`, internId: id, matricule: `STG-2026-000${id}`, internName: name,
    typeLabel: 'PFE', departmentLabel: 'IT', supervisorName: 'Encadrant', startDate: start, endDate: end,
    actualEndDate: actual, effectiveEndDate: actual ?? end, status: 'IN_PROGRESS', archived: false,
  };
}

describe('planning monthTimeline', () => {
  const march = new Date(2026, 2, 1);

  it('draws an internship fully inside the month', () => {
    const { days, bars } = monthTimeline([item(1, '2026-03-05', '2026-03-20')], march);
    expect(days).toBe(31);
    expect(bars).toHaveLength(1);
    expect(bars[0]).toMatchObject({ startCol: 5, endCol: 20, startsBefore: false, endsAfter: false });
  });

  it('cuts an internship that started the month before', () => {
    const { bars } = monthTimeline([item(1, '2026-02-10', '2026-03-12')], march);
    expect(bars[0]).toMatchObject({ startCol: 1, endCol: 12, startsBefore: true, endsAfter: false });
  });

  it('cuts an internship that ends after the month', () => {
    const { bars } = monthTimeline([item(1, '2026-03-25', '2026-06-30')], march);
    expect(bars[0]).toMatchObject({ startCol: 25, endCol: 31, startsBefore: false, endsAfter: true });
  });

  it('leaves out an internship outside the month', () => {
    const { bars } = monthTimeline([item(1, '2026-04-01', '2026-04-30'), item(2, '2026-01-01', '2026-02-28')], march);
    expect(bars).toHaveLength(0);
  });

  it('ends the bar on the effective end date', () => {
    const { bars } = monthTimeline([item(1, '2026-03-02', '2026-05-31', '2026-03-15')], march);
    expect(bars[0]).toMatchObject({ startCol: 2, endCol: 15, endsAfter: false });
  });

  it('knows a leap February (2028 → 29 days)', () => {
    const { days, bars } = monthTimeline([item(1, '2028-02-20', '2028-03-10')], new Date(2028, 1, 1));
    expect(days).toBe(29);
    expect(bars[0]).toMatchObject({ startCol: 20, endCol: 29, endsAfter: true });
  });

  it('sorts bars by start day then name', () => {
    const { bars } = monthTimeline([
      item(1, '2026-03-10', '2026-03-20', null, 'Zied'),
      item(2, '2026-03-03', '2026-03-20', null, 'Yasmine'),
      item(3, '2026-03-10', '2026-03-20', null, 'Amal'),
    ], march);
    expect(bars.map(b => b.item.internName)).toEqual(['Yasmine', 'Amal', 'Zied']);
  });

  it('gives the month bounds as local dates', () => {
    const { from, to } = monthBounds(new Date(2026, 1, 14));
    expect(from.getDate()).toBe(1);
    expect(to.getDate()).toBe(28);
    expect(to.getMonth()).toBe(1);
  });
});
