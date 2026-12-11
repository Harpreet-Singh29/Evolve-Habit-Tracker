import { describe, expect, it } from 'vitest';
import type { Habit } from '../types';
import { nextReminderOccurrence, notificationIdForHabit, parseReminderTime } from './reminders';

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
