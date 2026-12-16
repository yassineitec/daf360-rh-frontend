import {
  cardStatus, destination, durationDays, expenseStatusKey, expensesEditable, historyEventType,
  isLate, isUpcoming, statusKey, statusVariant, sumLines,
} from './mission-display';
import { missionActions } from './mission-access';
import { toParams } from './mission.service';
import { calendarRange, layoutWeek } from './missions-calendar.component';
import { MissionCalendarEvent } from './mission.model';
import { errorMessage } from './mission-display';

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

  it('hides « Refuser » when the expenses are already validated by finance', () => {
    const all = () => true;
    expect(missionActions({ status: 'PENDING_VALIDATION', expenseStatus: 'FINANCE_VALIDATED' }, all).refuse).toBe(false);
    expect(missionActions({ status: 'PENDING_VALIDATION', expenseStatus: 'DRAFT' }, all).refuse).toBe(true);
    expect(missionActions({ status: 'PENDING_VALIDATION', expenseStatus: null }, all).refuse).toBe(true);
    expect(missionActions({ status: 'PENDING_VALIDATION', expenseStatus: 'FINANCE_VALIDATED' }, all).validate).toBe(true);
  });

  it('reads the ProblemDetail `detail`, then `message`, then a status fallback', () => {
    const tr = { instant: (k: string) => k } as never;
    expect(errorMessage({ status: 422, error: { detail: 'Report impossible', code: 'X' } }, tr)).toBe('Report impossible');
    expect(errorMessage({ status: 400, error: { message: 'Old style' } }, tr)).toBe('Old style');
    expect(errorMessage({ status: 404, error: null }, tr)).toBe('MISSIONS.COMMON.ERROR_404');
    expect(errorMessage({ status: 403 }, tr)).toBe('MISSIONS.COMMON.ERROR_403');
    expect(errorMessage({ status: 500 }, tr)).toBe('MISSIONS.COMMON.ERROR');
  });

  it('shows whole weeks, Monday to Sunday, around the month', () => {
    // December 2026: Tue 1st → Thu 31st.
    const { from, to } = calendarRange(new Date(2026, 11, 16));
    expect([from.getFullYear(), from.getMonth(), from.getDate(), from.getDay()]).toEqual([2026, 10, 30, 1]);
    expect([to.getFullYear(), to.getMonth(), to.getDate(), to.getDay()]).toEqual([2027, 0, 3, 0]);
    // February 2027 starts on a Monday.
    const feb = calendarRange(new Date(2027, 1, 10));
    expect([feb.from.getMonth(), feb.from.getDate()]).toEqual([1, 1]);
  });

  it('cuts bars to the week and stacks overlapping ones in lanes', () => {
    const ev = (id: number, startDate: string, endDate: string): MissionCalendarEvent => ({
      id, title: 't', startDate, endDate, scope: 'NATIONAL', status: 'VALIDATED', city: 'Sfax',
      countryLabel: null, destinationLabel: 'Sfax', employeeUserId: id, employeeName: 'E' + id,
    });
    const monday = new Date(2026, 11, 14); // Mon 14 → Sun 20 Dec 2026
    const { bars, lanes } = layoutWeek(monday, [
      ev(1, '2026-12-10', '2026-12-15'),   // starts before the week: cut, Mon–Tue
      ev(2, '2026-12-15', '2026-12-17'),   // overlaps #1 on Tue → second lane
      ev(3, '2026-12-17', '2026-12-25'),   // Thu → cut at Sun; lane 0 free again
      ev(4, '2026-12-21', '2026-12-22'),   // next week: ignored
    ]);
    const byId = Object.fromEntries(bars.map(b => [b.event.id, b]));
    expect(bars.length).toBe(3);
    expect(lanes).toBe(2);
    expect(byId[1]).toMatchObject({ colStart: 1, colEnd: 3, lane: 0, startsHere: false, endsHere: true });
    expect(byId[2]).toMatchObject({ colStart: 2, colEnd: 5, lane: 1, startsHere: true, endsHere: true });
    expect(byId[3]).toMatchObject({ colStart: 4, colEnd: 8, lane: 0, startsHere: true, endsHere: false });
  });

  it('omits empty filters entirely', () => {
    const p = toParams({});
    expect(p.keys()).toEqual([]);
    const q = toParams({ employeeId: 42, scope: 'INTERNATIONAL', from: '2026-12-01', to: '2026-12-31' });
    expect(q.get('employeeId')).toBe('42');
    expect(q.get('scope')).toBe('INTERNATIONAL');
    expect(q.get('from')).toBe('2026-12-01');
    expect(q.get('to')).toBe('2026-12-31');
  });
});
