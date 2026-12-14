import { describe, expect, it } from 'vitest';
import type { Habit } from '../types';
import {
  nextReminderOccurrence,
  notificationIdForHabit,
  notificationIdForOccurrence,
  parseReminderTime,
  reminderOccurrences,
} from './reminders';

const habit = (patch: Partial<Habit> = {}): Habit => ({
  id: 'h1',
  name: 'Read',
  icon: '📚',
  color: '#3b82f6',
  schedule: { type: 'daily' },
  reminder: '07:30',
  createdAt: '2026-01-01',
  archived: false,
  ...patch,
});

const neverDone = () => false;

describe('parseReminderTime', () => {
  it('parses valid HH:mm and rejects junk', () => {
    expect(parseReminderTime('07:30')).toEqual({ h: 7, m: 30 });
    expect(parseReminderTime('23:59')).toEqual({ h: 23, m: 59 });
    expect(parseReminderTime('24:00')).toBeNull();
    expect(parseReminderTime('7:30')).toBeNull();
    expect(parseReminderTime('07:60')).toBeNull();
    expect(parseReminderTime(undefined)).toBeNull();
    expect(parseReminderTime('')).toBeNull();
  });
});

describe('notificationIdForHabit', () => {
  it('is stable, positive, and never the generic undone id', () => {
    const a = notificationIdForHabit('habit-123');
    expect(a).toBe(notificationIdForHabit('habit-123'));
    expect(a).toBeGreaterThan(1);
    expect(a).toBeLessThan(2_147_483_647);
    expect(notificationIdForHabit('other')).not.toBe(a);
  });
});

describe('nextReminderOccurrence', () => {
  const now = new Date(2026, 0, 5, 6, 0); // Mon 2026-01-05 06:00 local

  it('returns today when the time is still ahead', () => {
    expect(nextReminderOccurrence(habit(), now, neverDone)?.getTime()).toBe(
      new Date(2026, 0, 5, 7, 30).getTime(),
    );
  });

  it('rolls to tomorrow once todays slot has passed', () => {
    const later = new Date(2026, 0, 5, 8, 0);
    expect(nextReminderOccurrence(habit(), later, neverDone)?.getTime()).toBe(
      new Date(2026, 0, 6, 7, 30).getTime(),
    );
  });

  it('skips days already checked off', () => {
    const doneToday = (key: string) => key === '2026-01-05';
    expect(nextReminderOccurrence(habit(), now, doneToday)?.getTime()).toBe(
      new Date(2026, 0, 6, 7, 30).getTime(),
    );
  });

  it('weekday habits only fire on scheduled days (2026-01-05 is Monday)', () => {
    const weekdays = habit({ schedule: { type: 'weekdays', days: [1, 3] } }); // Mon, Wed
    // Mon 08:00 -> next slot is Wednesday
    expect(nextReminderOccurrence(weekdays, new Date(2026, 0, 5, 8, 0), neverDone)?.getTime()).toBe(
      new Date(2026, 0, 7, 7, 30).getTime(),
    );
  });

  it('returns null without a reminder or when archived', () => {
    expect(nextReminderOccurrence(habit({ reminder: undefined }), now, neverDone)).toBeNull();
    expect(nextReminderOccurrence(habit({ archived: true }), now, neverDone)).toBeNull();
    expect(nextReminderOccurrence(habit({ reminder: 'bogus' }), now, neverDone)).toBeNull();
  });
});

describe('notificationIdForOccurrence', () => {
  it('is deterministic per habit+date and differs across dates/habits', () => {
    const a = notificationIdForOccurrence('h1', '2026-01-05');
    expect(a).toBe(notificationIdForOccurrence('h1', '2026-01-05'));
    expect(a).not.toBe(notificationIdForOccurrence('h1', '2026-01-06'));
    expect(a).not.toBe(notificationIdForOccurrence('h2', '2026-01-05'));
  });

  it('stays in the safe positive int range and never collides with fixed ids 1/2', () => {
    for (const d of ['2026-01-05', '2026-12-31', '2999-01-01']) {
      const id = notificationIdForOccurrence('habit-xyz', d);
      expect(id).toBeGreaterThanOrEqual(1000);
      expect(id).toBeLessThan(2_147_483_647);
      expect(id).not.toBe(1);
      expect(id).not.toBe(2);
    }
  });
});

describe('reminderOccurrences', () => {
  const now = new Date(2026, 0, 5, 6, 0); // Mon 2026-01-05 06:00 local

  it('pre-schedules a full horizon of daily occurrences', () => {
    const occ = reminderOccurrences(habit(), now, neverDone);
    expect(occ).toHaveLength(31);
    expect(occ[0]).toEqual({ dateKey: '2026-01-05', at: new Date(2026, 0, 5, 7, 30) });
    expect(occ[30].dateKey).toBe('2026-02-04');
  });

  it('skips done days inside the horizon but keeps later ones', () => {
    const done = (key: string) => key === '2026-01-06' || key === '2026-01-07';
    const occ = reminderOccurrences(habit(), now, done);
    expect(occ.map((o) => o.dateKey)).not.toContain('2026-01-06');
    expect(occ.map((o) => o.dateKey)).not.toContain('2026-01-07');
    expect(occ[1].dateKey).toBe('2026-01-08');
  });

  it('only includes scheduled weekdays for weekday habits', () => {
    const weekdays = habit({ schedule: { type: 'weekdays', days: [1, 3] } }); // Mon, Wed
    const occ = reminderOccurrences(weekdays, now, neverDone, 14);
    expect(occ.map((o) => o.dateKey)).toEqual([
      '2026-01-05', '2026-01-07', '2026-01-12', '2026-01-14',
    ]);
  });

  it('returns [] without a reminder or when archived', () => {
    expect(reminderOccurrences(habit({ reminder: undefined }), now, neverDone)).toEqual([]);
    expect(reminderOccurrences(habit({ archived: true }), now, neverDone)).toEqual([]);
  });

  it('nextReminderOccurrence agrees with the first horizon occurrence', () => {
    expect(nextReminderOccurrence(habit(), now, neverDone)?.getTime()).toBe(
      reminderOccurrences(habit(), now, neverDone)[0].at.getTime(),
    );
  });
});
