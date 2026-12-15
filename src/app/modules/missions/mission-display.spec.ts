import { isOpenMission } from './mission-display';
import { billeterieStateLabel } from '../billeterie/sections/billeterie-cards-section.component';
import { Mission } from './mission.model';

describe('missions v2 display rules', () => {
  const t = (k: string) => k;

  it('a mission is open while requested, priced, awaiting finance, or approved and not over', () => {
    expect(isOpenMission({ status: 'PENDING_VALIDATION', endDate: '2026-01-01' }, '2026-12-15')).toBe(true);
    expect(isOpenMission({ status: 'PENDING_HR', endDate: '2026-01-01' }, '2026-12-15')).toBe(true);
    expect(isOpenMission({ status: 'PENDING_FINANCE', endDate: '2026-01-01' }, '2026-12-15')).toBe(true);
    expect(isOpenMission({ status: 'APPROVED', endDate: '2026-12-15' }, '2026-12-15')).toBe(true);
    expect(isOpenMission({ status: 'APPROVED', endDate: '2026-12-14' }, '2026-12-15')).toBe(false);
    expect(isOpenMission({ status: 'REJECTED_HR', endDate: '2027-01-01' }, '2026-12-15')).toBe(false);
    expect(isOpenMission({ status: 'CANCELLED', endDate: '2027-01-01' }, '2026-12-15')).toBe(false);
  });

  it('« À traiter » shows the pricing state, then the status once submitted', () => {
    const m = (status: Mission['status'], priced: boolean) =>
      ({ status, expenses: priced ? { totalEstimatedCost: 1 } : null }) as unknown as Mission;
    expect(billeterieStateLabel(m('PENDING_HR', false), t)).toBe('BILLETERIE.NOT_PRICED');
    expect(billeterieStateLabel(m('PENDING_HR', true), t)).toBe('BILLETERIE.PRICED');
    expect(billeterieStateLabel(m('PENDING_FINANCE', true), t)).toBe('MISSIONS.STATUS.PENDING_FINANCE');
    expect(billeterieStateLabel(m('APPROVED', true), t)).toBe('MISSIONS.STATUS.APPROVED');
  });
});
