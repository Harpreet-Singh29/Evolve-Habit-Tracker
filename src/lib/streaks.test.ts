import { describe, expect, it } from 'vitest';
import type { Habit } from '../types';
import { isAdjutantEligibleOn, isScheduledOn } from './streaks';

const habit = (patch: Partial<Habit> = {}): Habit => ({
  id: 'h1',
  name: 'Read',
  icon: '📚',
  color: '#3b82f6',
  schedule: { type: 'daily' },
  createdAt: '2026-01-01',
  archived: false,
  ...patch,
});

// 2026-01-05 Monday, 01-06 Tuesday, 01-07 Wednesday, 01-10 Saturday, 01-11 Sunday
describe('isAdjutantEligibleOn', () => {
  it('daily habits are eligible every day', () => {
    const h = habit();
    expect(isAdjutantEligibleOn(h, '2026-01-05')).toBe(true);
    expect(isAdjutantEligibleOn(h, '2026-01-11')).toBe(true);
  });

  it('weekday habits only on selected days', () => {
    const h = habit({ schedule: { type: 'weekdays', days: [1, 3] } });
    expect(isAdjutantEligibleOn(h, '2026-01-05')).toBe(true); // Mon
    expect(isAdjutantEligibleOn(h, '2026-01-06')).toBe(false); // Tue
    expect(isAdjutantEligibleOn(h, '2026-01-07')).toBe(true); // Wed
  });

  it('timesPerWeek is eligible only on selected days', () => {
    const h = habit({ schedule: { type: 'timesPerWeek', target: 3, days: [1, 2, 3] } });
    expect(isAdjutantEligibleOn(h, '2026-01-05')).toBe(true);
    expect(isAdjutantEligibleOn(h, '2026-01-10')).toBe(false);
    expect(isAdjutantEligibleOn(h, '2026-01-11')).toBe(false);
  });

  it('timesPerWeek without days is never Adjutant-eligible (but still shown daily)', () => {
    const h = habit({ schedule: { type: 'timesPerWeek', target: 3 } });
    expect(isAdjutantEligibleOn(h, '2026-01-05')).toBe(false);
    expect(isAdjutantEligibleOn(h, '2026-01-10')).toBe(false);
    // Display scheduling is unchanged:
    expect(isScheduledOn(h, '2026-01-10')).toBe(true);
  });

  it('timesPerWeek with an empty days array is never eligible', () => {
    const h = habit({ schedule: { type: 'timesPerWeek', target: 2, days: [] } });
    expect(isAdjutantEligibleOn(h, '2026-01-05')).toBe(false);
  });
});
