import {
  cardStatus, destination, durationDays, expenseStatusKey, expensesEditable, historyEventType,
  isLate, isUpcoming, statusKey, statusVariant, sumLines,
} from './mission-display';
import { missionActions } from './mission-access';
import { toParams } from './mission.service';

describe('missions v3 display rules', () => {
  it('labels the 4 mission statuses and the legacy history codes, never raw', () => {
    expect(statusKey('VALIDATED')).toBe('MISSIONS.STATUS.VALIDATED');
    expect(statusKey('PENDING_HR')).toBe('MISSIONS.STATUS.PENDING_HR');
    expect(statusVariant('PENDING_VALIDATION')).toBe('warning');
    expect(statusVariant('REFUSED')).toBe('danger');
    expect(statusVariant('APPROVED')).toBe('success');
    expect(statusVariant('UNKNOWN')).toBe('neutral');
  });

  it('expense status null reads « Non saisis »', () => {
    expect(expenseStatusKey(null)).toBe('MISSIONS.EXPENSE_STATUS.NONE');
    expect(expenseStatusKey('PENDING_FINANCE')).toBe('MISSIONS.EXPENSE_STATUS.PENDING_FINANCE');
  });

  it('maps history rows to events (creation, postponement, expenses, legacy)', () => {
    expect(historyEventType({ kind: 'MISSION', fromStatus: null, toStatus: 'PENDING_VALIDATION' })).toBe('CREATED');
    expect(historyEventType({ kind: 'MISSION', fromStatus: 'VALIDATED', toStatus: 'PENDING_VALIDATION' })).toBe('POSTPONED');
    expect(historyEventType({ kind: 'MISSION', fromStatus: 'PENDING_VALIDATION', toStatus: 'VALIDATED' })).toBe('VALIDATED');
    expect(historyEventType({ kind: 'EXPENSES', fromStatus: 'PENDING_FINANCE', toStatus: 'DRAFT' })).toBe('EXP_RETURNED');
    expect(historyEventType({ kind: 'EXPENSES', fromStatus: 'FINANCE_VALIDATED', toStatus: 'DRAFT' })).toBe('EXP_REOPENED');
    expect(historyEventType({ kind: 'EXPENSES', fromStatus: 'DRAFT', toStatus: 'PENDING_FINANCE' })).toBe('EXP_PENDING_FINANCE');
    expect(historyEventType({ kind: 'MISSION', fromStatus: 'PENDING_HR', toStatus: 'APPROVED' })).toBe('APPROVED');
  });

  it('upcoming / late / card look', () => {
    expect(isUpcoming({ status: 'VALIDATED', startDate: '2026-12-20' }, '2026-12-16')).toBe(true);
    expect(isUpcoming({ status: 'PENDING_VALIDATION', startDate: '2026-12-20' }, '2026-12-16')).toBe(false);
    expect(isLate({ status: 'PENDING_VALIDATION', startDate: '2026-12-10' }, '2026-12-16')).toBe(true);
    expect(isLate({ status: 'VALIDATED', startDate: '2026-12-10' }, '2026-12-16')).toBe(false);
    expect(cardStatus('VALIDATED')).toBe('active');
    expect(cardStatus('PENDING_VALIDATION')).toBe('pending');
    expect(cardStatus('COMPLETED')).toBe('inactive');
  });

  it('destination, duration and expense totals', () => {
    expect(destination({ destinationLabel: 'Sfax, Tunisie', city: 'Sfax', countryLabel: null })).toBe('Sfax, Tunisie');
    expect(destination({ destinationLabel: null, city: 'Paris', countryLabel: 'France' })).toBe('Paris, France');
    expect(durationDays('2026-12-01', '2026-12-03')).toBe(3);
    expect(sumLines([{ amount: 10.5 }, { amount: 4.5 }])).toBe(15);
    expect(expensesEditable({ status: 'VALIDATED', expenseStatus: 'FINANCE_VALIDATED' })).toBe(true);
    expect(expensesEditable({ status: 'COMPLETED', expenseStatus: 'PENDING_FINANCE' })).toBe(false);
    expect(expensesEditable({ status: 'REFUSED', expenseStatus: null })).toBe(false);
  });

  it('offers actions from rights AND status', () => {
    const all = () => true;
    const none = () => false;
    expect(missionActions({ status: 'PENDING_VALIDATION' }, all))
      .toEqual({ validate: true, refuse: true, postpone: true, edit: true });
    expect(missionActions({ status: 'VALIDATED' }, all))
      .toEqual({ validate: false, refuse: false, postpone: true, edit: true });
    expect(missionActions({ status: 'REFUSED' }, all))
      .toEqual({ validate: false, refuse: false, postpone: false, edit: false });
    expect(missionActions({ status: 'PENDING_VALIDATION' }, none))
      .toEqual({ validate: false, refuse: false, postpone: false, edit: false });
    expect(missionActions({ status: 'PENDING_VALIDATION' }, c => c === 'RH_VALIDATE_MISSION').validate).toBe(true);
  });

  it('builds query params, dropping empty values and repeating lists', () => {
    const p = toParams({ paysId: '179,64', status: ['PENDING_VALIDATION', 'VALIDATED'], scope: undefined, from: '' });
    expect(p.getAll('paysId')).toEqual(['179', '64']);
    expect(p.getAll('status')).toEqual(['PENDING_VALIDATION', 'VALIDATED']);
    expect(p.has('scope')).toBe(false);
    expect(p.has('from')).toBe(false);
  });
});
