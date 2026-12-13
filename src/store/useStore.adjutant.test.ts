import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AdjutantTitle, Entry, Habit, OutstandingAdjutantRestriction, Task } from '../types';
import { fromDateKey, getTodayLocal } from '../lib/dates';

class MemoryStorage implements Storage {
  private m = new Map<string, string>();
  get length() { return this.m.size; }
  clear() { this.m.clear(); }
  getItem(k: string) { return this.m.get(k) ?? null; }
  setItem(k: string, v: string) { this.m.set(k, String(v)); }
  removeItem(k: string) { this.m.delete(k); }
  key(i: number) { return [...this.m.keys()][i] ?? null; }
}

type StoreApi = (typeof import('./useStore'))['useStore'];
let useStore: StoreApi;

const at = (dateKey: string, h = 23, min = 0): Date => {
  const d = fromDateKey(dateKey);
  d.setHours(h, min, 0, 0);
  return d;
};

const habit = (patch: Partial<Habit> = {}): Habit => ({
  id: 'h1', name: 'Run', icon: '🏃', color: '#3b82f6',
  schedule: { type: 'daily' }, createdAt: '2026-01-01', archived: false, ...patch,
});

const task = (patch: Partial<Task> = {}): Task => ({
  id: 'task1', title: 'Call dentist', dueDate: '2026-01-05', done: false,
  createdAt: '2026-01-05', ...patch,
});

const title = (patch: Partial<AdjutantTitle> = {}): AdjutantTitle => ({
  id: 't1', title: 'Pushups', createdAt: '2026-01-01', ...patch,
});

const outstanding = (patch: Partial<OutstandingAdjutantRestriction> = {}): OutstandingAdjutantRestriction => ({
  id: 'o1', adjutantTitleId: 't1', title: 'Pushups', count: 1,
  sourceItemId: 'h1', sourceItemType: 'habit', sourceItemName: 'Run',
  assignedAt: '2026-01-01T23:00:00.000Z', ...patch,
});

const done = (habitId: string, date: string): Entry => ({ habitId, date, done: true });

function seed(partial: Partial<ReturnType<StoreApi['getState']>>) {
  useStore.setState({
    habits: [], entries: [], tasks: [], adjutantTitles: [title()],
    outstandingAdjutantRestrictions: [], privileges: 0, evaluatedDates: [],
    events: [], pauseAdjutant: false, lastEvaluatedDate: null,
    adjutantTaskRestrictionCounts: {},
    ...(partial as object),
  });
}

beforeEach(async () => {
  vi.resetModules();
  vi.stubGlobal('localStorage', new MemoryStorage());
  const mod = await import('./useStore');
  useStore = mod.useStore;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('23:00 cutoff', () => {
  it('does not evaluate today before 23:00, evaluates at 23:00', () => {
    seed({ habits: [habit()] });
    const s = useStore.getState();
    s.evaluateAdjutantForDate('2026-01-05', at('2026-01-05', 22, 59));
    expect(useStore.getState().evaluatedDates).toEqual([]);
    expect(useStore.getState().outstandingAdjutantRestrictions).toEqual([]);

    s.evaluateAdjutantForDate('2026-01-05', at('2026-01-05', 23, 0));
    expect(useStore.getState().evaluatedDates).toContain('2026-01-05');
    expect(useStore.getState().getOutstandingAdjutantRestrictionCount()).toBe(1);
  });

  it('catches up yesterday on next-morning open', () => {
    seed({ habits: [habit()] });
    useStore.getState().evaluateAdjutantForDate('2026-01-05', at('2026-01-06', 9));
    expect(useStore.getState().getOutstandingAdjutantRestrictionCount()).toBe(1);
  });

  it('runCatchUpEvaluation stops at the latest evaluable date', async () => {
    const { runCatchUpEvaluation } = await import('../lib/evaluation');
    seed({
      habits: [habit()],
      lastEvaluatedDate: '2026-01-04',
      evaluatedDates: ['2026-01-04'],
    });
    runCatchUpEvaluation(at('2026-01-05', 22, 59));
    expect(useStore.getState().evaluatedDates).toEqual(['2026-01-04']);
    runCatchUpEvaluation(at('2026-01-05', 23, 0));
    expect(useStore.getState().evaluatedDates).toContain('2026-01-05');
  });
});

describe('habit createdAt guard', () => {
  it('never evaluates a habit before its creation day, but does on creation day', () => {
    seed({ habits: [habit({ createdAt: '2026-01-10' })] });
    const s = useStore.getState();
    s.evaluateAdjutantForDate('2026-01-09', at('2026-01-09'));
    expect(s.getOutstandingAdjutantRestrictionCount()).toBe(0);
    expect(s.events).toEqual([]);
    expect(s.privileges).toBe(0);

    s.evaluateAdjutantForDate('2026-01-10', at('2026-01-10'));
    expect(useStore.getState().getOutstandingAdjutantRestrictionCount()).toBe(1);
  });
});

describe('timesPerWeek selected-day evaluation', () => {
  it('evaluates only on selected days', () => {
    seed({ habits: [habit({ schedule: { type: 'timesPerWeek', target: 3, days: [1, 2, 3] } })] });
    const s = useStore.getState();
    s.evaluateAdjutantForDate('2026-01-06', at('2026-01-06')); // Tue — selected, missed
    expect(useStore.getState().getOutstandingAdjutantRestrictionCount()).toBe(1);
    s.evaluateAdjutantForDate('2026-01-10', at('2026-01-10')); // Sat — not selected
    expect(useStore.getState().getOutstandingAdjutantRestrictionCount()).toBe(1);
    expect(useStore.getState().privileges).toBe(0);
  });

  it('never evaluates timesPerWeek habits with no days selected', () => {
    seed({ habits: [habit({ schedule: { type: 'timesPerWeek', target: 3 } })] });
    const s = useStore.getState();
    s.evaluateAdjutantForDate('2026-01-05', at('2026-01-05'));
    s.evaluateAdjutantForDate('2026-01-06', at('2026-01-06'));
    expect(s.getOutstandingAdjutantRestrictionCount()).toBe(0);
    expect(s.events).toEqual([]);
    expect(s.privileges).toBe(0); // empty eligible set earns nothing
  });
});

describe('tasks', () => {
  it('evaluates a task on its creation day (createdAt <= date)', () => {
    seed({ tasks: [task()] }); // created and due 2026-01-05
    useStore.getState().evaluateAdjutantForDate('2026-01-05', at('2026-01-05'));
    expect(useStore.getState().getOutstandingAdjutantRestrictionCount()).toBe(1);
  });

  it('caps lifetime restrictions per task at 10', () => {
    seed({ tasks: [task({ dueDate: '2026-01-01', createdAt: '2026-01-01' })] });
    const s = useStore.getState();
    for (let day = 1; day <= 12; day++) {
      const key = `2026-01-${String(day).padStart(2, '0')}`;
      s.evaluateAdjutantForDate(key, at(key));
    }
    const after = useStore.getState();
    expect(after.adjutantTaskRestrictionCounts['task1']).toBe(10);
    expect(after.getOutstandingAdjutantRestrictionCount()).toBe(10);
    const assigned = after.events.filter(
      (e) => e.type === 'RESTRICTION_ASSIGNED' && e.sourceItemId === 'task1',
    );
    expect(assigned).toHaveLength(10);
  });

  it('after the 10-cap a miss still consumes a privilege (restrictions-only cap)', () => {
    seed({
      tasks: [task()],
      privileges: 1,
      adjutantTaskRestrictionCounts: { task1: 10 },
    });
    useStore.getState().evaluateAdjutantForDate('2026-01-05', at('2026-01-05'));
    const after = useStore.getState();
    expect(after.privileges).toBe(0);
    expect(after.getOutstandingAdjutantRestrictionCount()).toBe(0);
    expect(after.adjutantTaskRestrictionCounts['task1']).toBe(10);
  });
});

describe('overall caps and privilege flow', () => {
  it('consumes a privilege before assigning a restriction', () => {
    seed({ habits: [habit()], privileges: 1 });
    useStore.getState().evaluateAdjutantForDate('2026-01-05', at('2026-01-05'));
    const after = useStore.getState();
    expect(after.privileges).toBe(0);
    expect(after.getOutstandingAdjutantRestrictionCount()).toBe(0);
    expect(after.events.some((e) => e.type === 'PRIVILEGE_USED')).toBe(true);
  });

  it('caps outstanding Adjutant restrictions at 10 units', () => {
    seed({
      habits: [habit({ id: 'h1' }), habit({ id: 'h2', name: 'Read' })],
      outstandingAdjutantRestrictions: [outstanding({ count: 9 })],
    });
    useStore.getState().evaluateAdjutantForDate('2026-01-05', at('2026-01-05'));
    const after = useStore.getState();
    expect(after.getOutstandingAdjutantRestrictionCount()).toBe(10);
    expect(after.events.filter((e) => e.type === 'RESTRICTION_ASSIGNED')).toHaveLength(1);
  });

  it('caps banked privileges at 2', () => {
    const days = ['2026-01-05', '2026-01-06', '2026-01-07'];
    seed({
      habits: [habit()],
      entries: days.map((d) => done('h1', d)),
    });
    const s = useStore.getState();
    for (const d of days) s.evaluateAdjutantForDate(d, at(d));
    const after = useStore.getState();
    expect(after.privileges).toBe(2);
    expect(after.events.filter((e) => e.type === 'PRIVILEGE_EARNED')).toHaveLength(2);
  });
});

describe('pause behaviour and event log', () => {
  it('records pauseEnabled, never appends paused days, and skips them on resume', async () => {
    const { runCatchUpEvaluation } = await import('../lib/evaluation');
    seed({
      habits: [habit()],
      lastEvaluatedDate: '2026-01-03',
      evaluatedDates: ['2026-01-03'],
    });
    const s = useStore.getState();
    s.togglePauseAdjutant(true);
    expect(useStore.getState().events[useStore.getState().events.length - 1]).toMatchObject({ type: 'PAUSE_TOGGLED', pauseEnabled: true });

    // While paused, catch-up is a no-op and paused days stay unmarked.
    runCatchUpEvaluation(at('2026-01-06', 12));
    expect(useStore.getState().evaluatedDates).toEqual(['2026-01-03']);

    s.togglePauseAdjutant(false);
    expect(useStore.getState().events[useStore.getState().events.length - 1]).toMatchObject({ type: 'PAUSE_TOGGLED', pauseEnabled: false });
    // Watermark jumped past the paused days (real "today" is far after Jan 2026).
    expect(useStore.getState().lastEvaluatedDate! > '2026-01-05').toBe(true);
    expect(useStore.getState().evaluatedDates).toEqual(['2026-01-03']);

    // Paused days are not retroactively evaluated after resume.
    runCatchUpEvaluation(at('2026-01-06', 12));
    expect(useStore.getState().evaluatedDates).toEqual(['2026-01-03']);
    expect(useStore.getState().getOutstandingAdjutantRestrictionCount()).toBe(0);
  });

  it('direct evaluation while paused does not mark the date evaluated', () => {
    seed({ habits: [habit()], pauseAdjutant: true });
    useStore.getState().evaluateAdjutantForDate('2026-01-05', at('2026-01-05'));
    expect(useStore.getState().evaluatedDates).toEqual([]);
  });
});

describe('stacking by ID and rename behaviour', () => {
  it('stacks onto the existing entry by adjutantTitleId with a correct event id', () => {
    seed({
      habits: [habit()],
      adjutantTitles: [title({ title: 'New Name' })],
      outstandingAdjutantRestrictions: [outstanding({ title: 'Old Name', count: 1 })],
    });
    useStore.getState().evaluateAdjutantForDate('2026-01-05', at('2026-01-05'));
    const after = useStore.getState();
    expect(after.outstandingAdjutantRestrictions).toHaveLength(1);
    expect(after.outstandingAdjutantRestrictions[0].id).toBe('o1');
    expect(after.outstandingAdjutantRestrictions[0].count).toBe(2);
    // Snapshot title stays the assignment-time name; event uses the current (new) title.
    expect(after.outstandingAdjutantRestrictions[0].title).toBe('Old Name');
    const ev = after.events.find((e) => e.type === 'RESTRICTION_ASSIGNED');
    expect(ev?.adjutantRestrictionId).toBe('o1');
    expect(ev?.adjutantTitle).toBe('New Name');
  });

  it('does not stack different title IDs that share a display name', () => {
    vi.stubGlobal('crypto', {
      getRandomValues: (arr: Uint32Array) => { arr[0] = 1; return arr; },
    });
    seed({
      habits: [habit()],
      adjutantTitles: [title({ id: 't1', title: 'Same' }), title({ id: 't2', title: 'Same' })],
      outstandingAdjutantRestrictions: [outstanding({ adjutantTitleId: 't1', title: 'Same' })],
    });
    useStore.getState().evaluateAdjutantForDate('2026-01-05', at('2026-01-05'));
    const after = useStore.getState();
    expect(after.outstandingAdjutantRestrictions).toHaveLength(2);
    expect(after.outstandingAdjutantRestrictions[1].adjutantTitleId).toBe('t2');
  });

  it('atonement event keeps the OLD title snapshot after a rename', () => {
    seed({
      adjutantTitles: [title({ title: 'New Name' })],
      outstandingAdjutantRestrictions: [outstanding({ title: 'Old Name' })],
    });
    useStore.getState().atoneAdjutantRestriction('o1');
    const after = useStore.getState();
    expect(after.outstandingAdjutantRestrictions).toEqual([]);
    expect(after.events[after.events.length - 1]).toMatchObject({ type: 'ATONEMENT', adjutantTitle: 'Old Name' });
  });
});

describe('today widget progress', () => {
  it('reports zero completed, total, and remaining when nothing is due today', () => {
    seed({});

    expect(useStore.getState().getTodayProgress()).toEqual({
      completedHabits: 0,
      totalHabits: 0,
      remainingHabits: 0,
    });
    expect(useStore.getState().getUndoneCount()).toBe(0);
  });

  it('counts only due-today habits and tasks, matching the undone count', () => {
    const today = getTodayLocal();
    seed({
      habits: [
        habit({ id: 'done-habit' }),
        habit({ id: 'open-habit', name: 'Read' }),
        habit({ id: 'archived-habit', name: 'Archived', archived: true }),
      ],
      entries: [done('done-habit', today), done('archived-habit', today)],
      tasks: [
        task({ id: 'done-task', dueDate: today, done: true }),
        task({ id: 'open-task', title: 'Pay bill', dueDate: today, done: false }),
        task({ id: 'future-task', title: 'Later', dueDate: '2999-01-01', done: false }),
      ],
    });

    expect(useStore.getState().getTodayProgress()).toEqual({
      completedHabits: 2,
      totalHabits: 4,
      remainingHabits: 2,
    });
    expect(useStore.getState().getUndoneCount()).toBe(2);
  });
});

describe('persist corruption recovery', () => {
  it('falls back to the .bak copy when the primary blob is corrupt', async () => {
    const bakState = {
      habits: [habit({ id: 'hb' })], entries: [], tasks: [], kickStarters: [],
      restrictionTitles: [], outstandingRestrictions: [], privileges: 0,
      evaluatedDates: [], events: [], pauseRestrictions: false,
      lastEvaluatedDate: null, taskRestrictionCounts: {},
    };
    localStorage.setItem('evolve-store', '{corrupt');
    localStorage.setItem('evolve-store.bak', JSON.stringify({ state: bakState, version: 2 }));
    vi.resetModules();
    const mod = await import('./useStore');
    expect(mod.useStore.getState().habits.map((h) => h.id)).toEqual(['hb']);
  });

  it('rotates the previous good blob into .bak on each write', async () => {
    const s = useStore.getState();
    s.addHabit(habit({ id: 'ignored' })); // id is reassigned by the action; use setState below instead
    useStore.setState({ habits: [habit({ id: 'first' })] });
    useStore.setState({ habits: [habit({ id: 'first' }), habit({ id: 'second' })] });
    const bak = JSON.parse(localStorage.getItem('evolve-store.bak') ?? 'null') as {
      state: { habits: { id: string }[] };
    };
    expect(bak.state.habits.map((h) => h.id)).toEqual(['first']);
  });
});
