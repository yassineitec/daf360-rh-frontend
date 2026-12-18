import { addMonthsClamped, atTime, MAX_MEETINGS, meetingLabelKey, previewSchedule, scheduleErrors } from './meeting-schedule';

const d = (y: number, m: number, day: number, h = 10, min = 0) => new Date(y, m - 1, day, h, min);
const days = (list: Date[]) => list.map(x => `${x.getDate()}/${x.getMonth() + 1} ${x.getHours()}:${x.getMinutes()}`);

describe('meeting schedule preview', () => {
  it('WEEKLY from Monday 4/01/2027 10:00 to 1/02 → 5 dates at 10:00', () => {
    expect(days(previewSchedule('WEEKLY', d(2027, 1, 4), d(2027, 2, 1, 0))))
      .toEqual(['4/1 10:0', '11/1 10:0', '18/1 10:0', '25/1 10:0', '1/2 10:0']);
  });

  it('BIWEEKLY on the same window → 3 dates', () => {
    expect(days(previewSchedule('BIWEEKLY', d(2027, 1, 4), d(2027, 2, 1, 0))))
      .toEqual(['4/1 10:0', '18/1 10:0', '1/2 10:0']);
  });

  it('MONTHLY from 31/01 keeps the day, clamped to the last day of the month', () => {
    expect(days(previewSchedule('MONTHLY', d(2027, 1, 31), d(2027, 5, 31))))
      .toEqual(['31/1 10:0', '28/2 10:0', '31/3 10:0', '30/4 10:0', '31/5 10:0']);
    expect(addMonthsClamped(d(2028, 1, 31), 1).getDate()).toBe(29);   // leap year
  });

  it('CUSTOM sorts and drops duplicates', () => {
    const a = d(2027, 3, 1), b = d(2027, 3, 8);
    expect(previewSchedule('CUSTOM', null, d(2027, 12, 31), [b, a, new Date(a)])).toEqual([a, b]);
  });

  it('stops at MAX_MEETINGS + 1 so the screen can say « 60 at most »', () => {
    expect(previewSchedule('WEEKLY', d(2027, 1, 4), d(2029, 1, 4)).length).toBe(MAX_MEETINGS + 1);
  });

  it('gives nothing without a first date', () => {
    expect(previewSchedule('WEEKLY', null, d(2027, 2, 1))).toEqual([]);
  });

  it('checks the dates against now and the internship period', () => {
    const now = d(2027, 1, 10, 12);
    expect(scheduleErrors([], d(2027, 1, 1), d(2027, 6, 30), now)).toEqual(['INTERNSHIPS.MEETINGS.NO_DATE']);
    expect(scheduleErrors([d(2027, 1, 10, 11)], d(2027, 1, 1), d(2027, 6, 30), now)).toEqual(['INTERNSHIPS.MEETINGS.IN_PAST']);
    expect(scheduleErrors([d(2027, 2, 1)], d(2027, 2, 2), d(2027, 6, 30), now)).toEqual(['INTERNSHIPS.MEETINGS.BEFORE_START']);
    expect(scheduleErrors([d(2027, 6, 30, 18)], d(2027, 1, 1), d(2027, 6, 30, 0), now)).toEqual([]);   // end day included
    expect(scheduleErrors([d(2027, 7, 1)], d(2027, 1, 1), d(2027, 6, 30), now)).toEqual(['INTERNSHIPS.MEETINGS.AFTER_END']);
  });

  it('builds a local instant and labels the final meeting', () => {
    expect(atTime(d(2027, 3, 5, 0), 14, 30)).toEqual(d(2027, 3, 5, 14, 30));
    expect(meetingLabelKey({ isFinal: true })).toBe('INTERNSHIPS.MEETINGS.FINAL');
    expect(meetingLabelKey({ isFinal: false })).toBe('INTERNSHIPS.MEETINGS.NUMBER');
  });
});
