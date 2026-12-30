import { HttpParams } from '@angular/common/http';

import {
  academicYearOptions, currentAcademicYear, formatSize, fullName, statusKey, statusVariant,
  validAcademicYear, EMAIL_PATTERN,
} from './internship-display';
import { archiveNeedsWarning, canManageMeetings, INTERN_PERMS, INTERNS_PAGE, internshipActions } from './internship-access';
import { toParams } from './internship.service';
import { InternshipStatus } from './internship.model';

const hasAll = () => true;
const only = (...codes: string[]) => (c: string) => codes.includes(c);

function s(status: InternshipStatus, manualStatus: 'SUSPENDED' | 'CANCELLED' | null = null, closed = false) {
  return { status, manualStatus, closed };
}

describe('internships display rules', () => {
  it('gives each of the 5 statuses its badge variant and label key', () => {
    expect(statusVariant('PREPARATION')).toBe('info');
    expect(statusVariant('IN_PROGRESS')).toBe('success');
    expect(statusVariant('COMPLETED')).toBe('neutral');
    expect(statusVariant('SUSPENDED')).toBe('warning');
    expect(statusVariant('CANCELLED')).toBe('danger');
    expect(statusVariant(null)).toBe('neutral');
    expect(statusKey('IN_PROGRESS')).toBe('INTERNSHIPS.STATUS.IN_PROGRESS');
  });

  it('formats names and sizes', () => {
    expect(fullName('Amal', 'Ben Ali')).toBe('Amal Ben Ali');
    expect(fullName(null, 'Ben Ali')).toBe('Ben Ali');
    expect(formatSize(512)).toBe('512 o');
    expect(formatSize(1_258_291).replace(/\s/g, ' ')).toBe('1,2 Mo');
  });

  it('computes the academic year (September switches) and validates its format', () => {
    expect(currentAcademicYear(new Date(2026, 7, 31))).toBe('2025-2026');
    expect(currentAcademicYear(new Date(2026, 8, 1))).toBe('2026-2027');
    expect(academicYearOptions(new Date(2026, 11, 18))).toEqual(['2025-2026', '2026-2027', '2027-2028', '2028-2029']);
    expect(validAcademicYear('2026-2027')).toBe(true);
    expect(validAcademicYear('2026-2028')).toBe(false);
    expect(validAcademicYear('2026')).toBe(false);
  });

  it('checks the email like the server', () => {
    expect(EMAIL_PATTERN.test('a.b@ecole.tn')).toBe(true);
    expect(EMAIL_PATTERN.test('a.b@ecole')).toBe(false);
    expect(EMAIL_PATTERN.test('a b@ecole.tn')).toBe(false);
  });
});

describe('internships actions (rights x status)', () => {
  it('archived dossier: everything is off', () => {
    const a = internshipActions(s('IN_PROGRESS'), true, hasAll);
    expect(Object.values(a).every(v => v === false)).toBe(true);
  });

  it('in progress: edit, suspend, cancel, close — no resume, no reopen', () => {
    const a = internshipActions(s('IN_PROGRESS'), false, hasAll);
    expect(a).toMatchObject({ edit: true, suspend: true, cancel: true, close: true, resume: false, reopen: false });
  });

  it('suspended: resume and cancel, not suspend nor close', () => {
    const a = internshipActions(s('SUSPENDED', 'SUSPENDED'), false, hasAll);
    expect(a).toMatchObject({ resume: true, cancel: true, suspend: false, close: false });
  });

  it('cancelled: resume only among the status actions', () => {
    const a = internshipActions(s('CANCELLED', 'CANCELLED'), false, hasAll);
    expect(a).toMatchObject({ resume: true, cancel: false, suspend: false, close: false, reopen: false });
  });

  it('closed: reopen, not close; completed by dates: close is still offered', () => {
    expect(internshipActions(s('COMPLETED', null, true), false, hasAll)).toMatchObject({ reopen: true, close: false, suspend: false });
    expect(internshipActions(s('COMPLETED'), false, hasAll)).toMatchObject({ reopen: false, close: true, suspend: false, cancel: false });
  });

  it('END_DATE without MANAGE: only the actual end date', () => {
    const a = internshipActions(s('IN_PROGRESS'), false, only(INTERN_PERMS.END_DATE));
    expect(a.endDate).toBe(true);
    expect(Object.entries(a).filter(([k, v]) => k !== 'endDate' && v)).toEqual([]);
  });

  it('VIEW only: nothing', () => {
    const a = internshipActions(s('PREPARATION'), false, only(INTERN_PERMS.VIEW));
    expect(Object.values(a).some(Boolean)).toBe(false);
  });

  it('warns before archiving a live internship', () => {
    expect(archiveNeedsWarning('PREPARATION')).toBe(true);
    expect(archiveNeedsWarning('SUSPENDED')).toBe(true);
    expect(archiveNeedsWarning('COMPLETED')).toBe(false);
    expect(archiveNeedsWarning(null)).toBe(false);
  });
});

describe('internships query params', () => {
  it('drops empty values, repeats status and paysId, sends archived only when true', () => {
    const p: HttpParams = toParams({
      q: '  amal ', typeIds: [3], departmentIds: [], supervisorIds: [20, 21], status: ['PREPARATION', 'IN_PROGRESS'],
      from: '2026-03-01', to: '', archived: false, paysId: '179,64',
    });
    expect(p.get('q')).toBe('amal');
    expect(p.getAll('typeId')).toEqual(['3']);
    expect(p.getAll('supervisorId')).toEqual(['20', '21']);
    expect(p.has('departmentId')).toBe(false);
    expect(p.getAll('status')).toEqual(['PREPARATION', 'IN_PROGRESS']);
    expect(p.getAll('paysId')).toEqual(['179', '64']);
    expect(p.get('from')).toBe('2026-03-01');
    expect(p.has('to')).toBe(false);
    expect(p.has('archived')).toBe(false);
    expect(toParams({ archived: true }).get('archived')).toBe('true');
  });

  it('opens the meetings management with the dedicated right only, never archived / cancelled / closed (V1.1)', () => {
    const meetings = only(INTERN_PERMS.MEETINGS);
    expect(INTERNS_PAGE).toContain('RH_MANAGE_INTERN_MEETINGS');
    expect(canManageMeetings(s('IN_PROGRESS'), false, meetings)).toBe(true);
    expect(canManageMeetings(s('SUSPENDED', 'SUSPENDED'), false, meetings)).toBe(true);
    expect(canManageMeetings(s('IN_PROGRESS'), false, only(INTERN_PERMS.MANAGE))).toBe(false);
    expect(canManageMeetings(s('IN_PROGRESS'), true, meetings)).toBe(false);
    expect(canManageMeetings(s('CANCELLED', 'CANCELLED'), false, meetings)).toBe(false);
    expect(canManageMeetings(s('COMPLETED', null, true), false, meetings)).toBe(false);
  });
});
