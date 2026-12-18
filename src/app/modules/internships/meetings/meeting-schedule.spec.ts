import {
  addMonthsClamped, atTime, MAX_MEETINGS, meetingLabelKey, naive, previewSchedule, scheduleErrors, todayIn, zonedInstant,
} from './meeting-schedule';

const days = (list: Date[]) => list.map(x => `${x.getUTCDate()}/${x.getUTCMonth() + 1} ${x.getUTCHours()}:${x.getUTCMinutes()}`);

describe('meeting schedule preview (country wall clock)', () => {
  it('WEEKLY from Monday 4/01/2027 10:00 to 1/02 → 5 dates at 10:00', () => {
    expect(days(previewSchedule('WEEKLY', naive(2027, 1, 4, 10), '2027-02-01')))
      .toEqual(['4/1 10:0', '11/1 10:0', '18/1 10:0', '25/1 10:0', '1/2 10:0']);
  });

  it('BIWEEKLY on the same window → 3 dates', () => {
    expect(days(previewSchedule('BIWEEKLY', naive(2027, 1, 4, 10), '2027-02-01')))
      .toEqual(['4/1 10:0', '18/1 10:0', '1/2 10:0']);
  });

  it('MONTHLY from 31/01 keeps the day, clamped to the last day of the month', () => {
    expect(days(previewSchedule('MONTHLY', naive(2027, 1, 31, 10), '2027-05-31')))
      .toEqual(['31/1 10:0', '28/2 10:0', '31/3 10:0', '30/4 10:0', '31/5 10:0']);
    expect(addMonthsClamped(naive(2028, 1, 31), 1).getUTCDate()).toBe(29);   // leap year
  });

  it('keeps the wall clock across a DST change (Paris, March 2027)', () => {
    const list = previewSchedule('WEEKLY', naive(2027, 3, 22, 10), '2027-04-05');
    expect(days(list)).toEqual(['22/3 10:0', '29/3 10:0', '5/4 10:0']);
    expect(zonedInstant(list[0], 'Europe/Paris').toISOString()).toBe('2027-03-22T09:00:00.000Z');   // UTC+1
    expect(zonedInstant(list[1], 'Europe/Paris').toISOString()).toBe('2027-03-29T08:00:00.000Z');   // UTC+2
  });

  it('turns a wall clock into the instant of the country zone, not the browser', () => {
    expect(zonedInstant(naive(2027, 1, 4, 10), 'Africa/Tunis').toISOString()).toBe('2027-01-04T09:00:00.000Z');
    expect(zonedInstant(naive(2027, 1, 4, 10), 'Africa/Cairo').toISOString()).toBe('2027-01-04T08:00:00.000Z');
  });

  it('CUSTOM sorts and drops duplicates', () => {
    const a = naive(2027, 3, 1, 10), b = naive(2027, 3, 8, 10);
    expect(previewSchedule('CUSTOM', null, '2027-12-31', [b, a, new Date(a)])).toEqual([a, b]);
  });

  it('stops at MAX_MEETINGS + 1 so the screen can say « 60 at most »', () => {
    expect(previewSchedule('WEEKLY', naive(2027, 1, 4, 10), '2029-01-04').length).toBe(MAX_MEETINGS + 1);
  });

  it('gives nothing without a first date', () => {
    expect(previewSchedule('WEEKLY', null, '2027-02-01')).toEqual([]);
  });

  it('checks the dates against now (country zone) and the internship period', () => {
    const now = new Date('2027-01-10T11:00:00Z');   // 12:00 in Tunis
    const z = 'Africa/Tunis';
    expect(scheduleErrors([], '2027-01-01', '2027-06-30', z, now)).toEqual(['INTERNSHIPS.MEETINGS.NO_DATE']);
    expect(scheduleErrors([naive(2027, 1, 10, 11, 45)], '2027-01-01', '2027-06-30', z, now)).toEqual(['INTERNSHIPS.MEETINGS.IN_PAST']);
    expect(scheduleErrors([naive(2027, 1, 10, 12, 15)], '2027-01-01', '2027-06-30', z, now)).toEqual([]);
    expect(scheduleErrors([naive(2027, 2, 1, 10)], '2027-02-02', '2027-06-30', z, now)).toEqual(['INTERNSHIPS.MEETINGS.BEFORE_START']);
    expect(scheduleErrors([naive(2027, 6, 30, 18)], '2027-01-01', '2027-06-30', z, now)).toEqual([]);   // end day included
    expect(scheduleErrors([naive(2027, 7, 1, 10)], '2027-01-01', '2027-06-30', z, now)).toEqual(['INTERNSHIPS.MEETINGS.AFTER_END']);
  });

  it('builds a wall clock from a picked day, gives today in a zone and labels the final meeting', () => {
    expect(atTime(new Date(2027, 2, 5), 14, 30)).toEqual(naive(2027, 3, 5, 14, 30));
    const t = todayIn('Pacific/Kiritimati', new Date('2027-01-10T20:00:00Z'));   // UTC+14 → already the 11th
    expect([t.getFullYear(), t.getMonth() + 1, t.getDate()]).toEqual([2027, 1, 11]);
    expect(meetingLabelKey({ isFinal: true })).toBe('INTERNSHIPS.MEETINGS.FINAL');
    expect(meetingLabelKey({ isFinal: false })).toBe('INTERNSHIPS.MEETINGS.NUMBER');
  });
});
