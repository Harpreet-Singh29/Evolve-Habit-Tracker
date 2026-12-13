import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import type { Backup, Entry, EvaluationEvent, Habit, KickStarterSource, OutstandingAdjutantRestriction, AdjutantTitle, Task } from '../types';
import { getTodayLocal, addDays, evaluationCutoffForDate } from '../lib/dates';
import { isAdjutantEligibleOn } from '../lib/streaks';
import {
  createBackup,
  fromLegacyEvent,
  fromLegacyOutstanding,
  toLegacyEvent,
  toLegacyOutstanding,
  type LegacyEvent,
  type LegacyOutstanding,
} from '../lib/backup';

export type IconState = 'DEFAULT' | 'ATTENTION';

export interface TodayWidgetProgress {
  completedHabits: number;
  totalHabits: number;
  remainingHabits: number;
}

export interface StoreState {
  habits: Habit[];
  entries: Entry[];
  tasks: Task[];
  kickStarters: KickStarterSource[];
  /** Bumped on app resume so "today" is recomputed (device slept past midnight). */
  dayKey: string;

  // Adjutant System (persisted under legacy "restriction*" keys — see
  // the serialization aliases in the persist config at the bottom).
  adjutantTitles: AdjutantTitle[];
  outstandingAdjutantRestrictions: OutstandingAdjutantRestriction[];
  privileges: number;
  evaluatedDates: string[];
  events: EvaluationEvent[];
  pauseAdjutant: boolean;
  lastEvaluatedDate: string | null;
  /** Lifetime Adjutant restrictions caused per task id (cap: 10 per task). */
  adjutantTaskRestrictionCounts: Record<string, number>;

  addHabit: (h: Omit<Habit, 'id' | 'createdAt' | 'archived'>) => string;
  updateHabit: (id: string, patch: Partial<Omit<Habit, 'id'>>) => void;
  archiveHabit: (id: string) => void;
  deleteHabit: (id: string) => void;

  toggleEntry: (habitId: string, date: string) => void;
  setEntry: (habitId: string, date: string, done: boolean) => void;

  addTask: (t: Omit<Task, 'id' | 'createdAt'>) => string;
  updateTask: (id: string, patch: Partial<Omit<Task, 'id'>>) => void;
  deleteTask: (id: string) => void;
  toggleTask: (id: string) => void;

  addKickStarter: (source: Omit<KickStarterSource, 'id' | 'createdAt'>) => string;
  updateKickStarter: (id: string, patch: Partial<Omit<KickStarterSource, 'id'>>) => void;
  deleteKickStarter: (id: string) => void;
  getRandomKickStarter: () => KickStarterSource | null;

  // Adjutant Actions
  addAdjutantTitle: (title: string) => string;
  updateAdjutantTitle: (id: string, title: string) => void;
  deleteAdjutantTitle: (id: string) => void;
  atoneAdjutantRestriction: (adjutantRestrictionId: string) => void;
  togglePauseAdjutant: (enabled: boolean) => void;
  evaluateAdjutantForDate: (date: string, now?: Date) => void;
  getTodayProgress: () => TodayWidgetProgress;
  getUndoneCount: () => number;
  getOutstandingAdjutantRestrictionCount: () => number;

  replaceAll: (data: { habits: Habit[]; entries: Entry[]; tasks: Task[]; kickStarters?: KickStarterSource[]; adjutantTitles?: AdjutantTitle[]; outstandingAdjutantRestrictions?: OutstandingAdjutantRestriction[]; privileges?: number; evaluatedDates?: string[]; events?: EvaluationEvent[]; pauseAdjutant?: boolean; lastEvaluatedDate?: string | null; taskRestrictionCounts?: Record<string, number> }) => void;
  clearAll: () => void;
  refreshDay: () => void;
  toBackup: () => Backup;

  // Icon state helpers
  computeIconState: () => IconState;
  isHabitDueToday: (habit: Habit, today: string) => boolean;
}

/** Persisted-store schema version. Bump (with migrate()) on any shape change;
 *  the hybrid offline guard compares the stored version against this. */
export const STORE_PERSIST_VERSION = 2;

/** Max retained Adjutant evaluation events (FIFO). */
export const EVENT_LOG_CAP = 10000;

const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `h_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 9)}`;

const randomIndex = (max: number): number => {
  if (typeof crypto !== 'undefined' && 'getRandomValues' in crypto) {
    const arr = new Uint32Array(1);
    crypto.getRandomValues(arr);
    return arr[0] % max;
  }
  return Math.floor(Math.random() * max);
};

const normalizeTitle = (title: string): string => {
  return title.trim().replace(/\s+/g, ' ');
};

const isDuplicateTitle = (titles: AdjutantTitle[], title: string, excludeId?: string): boolean => {
  const normalized = normalizeTitle(title).toLowerCase();
  return titles.some(t => t.id !== excludeId && normalizeTitle(t.title).toLowerCase() === normalized);
};

/**
 * Serialization alias layer: code state uses Adjutant names, the persisted
 * blob (v2, unchanged) uses legacy "restriction*" keys. partialize writes
 * legacy; merge/migrate translate legacy back to current state.
 */
interface LegacyPersistedState {
  habits: Habit[];
  entries: Entry[];
  tasks: Task[];
  kickStarters: KickStarterSource[];
  restrictionTitles: AdjutantTitle[];
  outstandingRestrictions: LegacyOutstanding[];
  privileges: number;
  evaluatedDates: string[];
  events: LegacyEvent[];
  pauseRestrictions: boolean;
  lastEvaluatedDate: string | null;
  taskRestrictionCounts: Record<string, number>;
}

const fromLegacyPersisted = (p: Partial<LegacyPersistedState>): Partial<StoreState> => ({
  habits: p.habits ?? [],
  entries: p.entries ?? [],
  tasks: p.tasks ?? [],
  kickStarters: p.kickStarters ?? [],
  adjutantTitles: p.restrictionTitles ?? [],
  outstandingAdjutantRestrictions: (p.outstandingRestrictions ?? []).map(fromLegacyOutstanding),
  privileges: p.privileges ?? 0,
  evaluatedDates: p.evaluatedDates ?? [],
  events: (p.events ?? []).map(fromLegacyEvent),
  pauseAdjutant: p.pauseRestrictions ?? false,
  lastEvaluatedDate: p.lastEvaluatedDate ?? null,
  adjutantTaskRestrictionCounts: p.taskRestrictionCounts ?? {},
  dayKey: getTodayLocal(),
});

const toLegacyPersisted = (s: StoreState): LegacyPersistedState => ({
  habits: s.habits,
  entries: s.entries,
  tasks: s.tasks,
  kickStarters: s.kickStarters,
  restrictionTitles: s.adjutantTitles,
  outstandingRestrictions: s.outstandingAdjutantRestrictions.map(toLegacyOutstanding),
  privileges: s.privileges,
  evaluatedDates: s.evaluatedDates,
  events: s.events.map(toLegacyEvent),
  pauseRestrictions: s.pauseAdjutant,
  lastEvaluatedDate: s.lastEvaluatedDate,
  taskRestrictionCounts: s.adjutantTaskRestrictionCounts,
});

/**
 * Resilient storage: keeps a rotating `<name>.bak` copy of the previous
 * good blob. If the primary blob is corrupt JSON, getItem falls back to
 * the backup instead of zustand resetting to empty defaults (which the
 * next write would then make permanent). Write failures (quota) are
 * logged, not thrown, so in-memory state keeps working for the session.
 */
export const storeStorage = {
  getItem: (name: string): string | null => {
    let raw: string | null;
    try {
      raw = localStorage.getItem(name);
    } catch {
      return null;
    }
    if (!raw) return null;
    try {
      JSON.parse(raw);
      return raw;
    } catch {
      try {
        const bak = localStorage.getItem(`${name}.bak`);
        if (bak) {
          JSON.parse(bak);
          console.warn('[Evolve] persist data corrupt; recovered from backup copy');
          return bak;
        }
      } catch {
        // fall through to the corrupt value (zustand will log + default)
      }
      return raw;
    }
  },
  setItem: (name: string, newValue: string): void => {
    try {
      const prev = localStorage.getItem(name);
      if (prev) {
        try {
          JSON.parse(prev);
          localStorage.setItem(`${name}.bak`, prev);
        } catch {
          // Don't overwrite a good backup with a corrupt previous value.
        }
      }
      localStorage.setItem(name, newValue);
    } catch (e) {
      console.error('[Evolve] persist write failed (storage full?)', e);
    }
  },
  removeItem: (name: string): void => {
    try {
      localStorage.removeItem(name);
      localStorage.removeItem(`${name}.bak`);
    } catch {
      // Ignore.
    }
  },
};

const legacyDefaults = (p: Partial<LegacyPersistedState>): LegacyPersistedState => ({
  habits: p.habits ?? [],
  entries: p.entries ?? [],
  tasks: p.tasks ?? [],
  kickStarters: p.kickStarters ?? [],
  restrictionTitles: p.restrictionTitles ?? [],
  outstandingRestrictions: p.outstandingRestrictions ?? [],
  privileges: p.privileges ?? 0,
  evaluatedDates: p.evaluatedDates ?? [],
  events: p.events ?? [],
  pauseRestrictions: p.pauseRestrictions ?? false,
  lastEvaluatedDate: p.lastEvaluatedDate ?? null,
  taskRestrictionCounts: p.taskRestrictionCounts ?? {},
});

export const useStore = create<StoreState>()(
  persist(
    (set, get) => ({
      habits: [],
      entries: [],
      tasks: [],
      kickStarters: [],
      adjutantTitles: [],
      outstandingAdjutantRestrictions: [],
      privileges: 0,
      evaluatedDates: [],
      events: [],
      pauseAdjutant: false,
      lastEvaluatedDate: null,
      adjutantTaskRestrictionCounts: {},
      dayKey: getTodayLocal(),

      addHabit: (h) => {
        const id = uid();
        const habit: Habit = {
          ...h,
          id,
          createdAt: getTodayLocal(),
          archived: false,
        };
        set((s) => ({ habits: [...s.habits, habit] }));
        return id;
      },

      updateHabit: (id, patch) => {
        set((s) => ({
          habits: s.habits.map((h) => (h.id === id ? { ...h, ...patch, id: h.id } : h)),
        }));
      },

      archiveHabit: (id) => {
        set((s) => ({
          habits: s.habits.map((h) => (h.id === id ? { ...h, archived: true } : h)),
        }));
      },

      deleteHabit: (id) => {
        set((s) => ({
          habits: s.habits.filter((h) => h.id !== id),
          entries: s.entries.filter((e) => e.habitId !== id),
        }));
      },

      toggleEntry: (habitId, date) => get().setEntry(habitId, date, !get().entries.some((e) => e.habitId === habitId && e.date === date && e.done)),

      setEntry: (habitId, date, done) => {
        set((s) => {
          const others = s.entries.filter((e) => !(e.habitId === habitId && e.date === date));
          if (!done) return { entries: others };
          return {
            entries: [
              ...others,
              { habitId, date, done: true, completedAt: new Date().toISOString() },
            ],
          };
        });
      },

      addTask: (t) => {
        const id = uid();
        const task: Task = {
          ...t,
          id,
          createdAt: getTodayLocal(),
        };
        set((s) => ({ tasks: [...s.tasks, task] }));
        return id;
      },

      updateTask: (id, patch) => {
        set((s) => ({
          tasks: s.tasks.map((t) => (t.id === id ? { ...t, ...patch, id: t.id } : t)),
        }));
      },

      deleteTask: (id) => {
        set((s) => ({
          tasks: s.tasks.filter((t) => t.id !== id),
        }));
      },

      toggleTask: (id) => {
        set((s) => {
          const task = s.tasks.find((t) => t.id === id);
          if (!task) return {};
          return {
            tasks: s.tasks.map((t) =>
              t.id === id
                ? {
                    ...t,
                    done: !t.done,
                    completedAt: t.done ? undefined : new Date().toISOString(),
                  }
                : t,
            ),
          };
        });
      },

      addKickStarter: (source) => {
        const id = uid();
        const newSource: KickStarterSource = {
          ...source,
          id,
          createdAt: getTodayLocal(),
        };
        set((s) => ({ kickStarters: [...s.kickStarters, newSource] }));
        return id;
      },

      updateKickStarter: (id, patch) => {
        set((s) => ({
          kickStarters: s.kickStarters.map((ks) => (ks.id === id ? { ...ks, ...patch, id: ks.id } : ks)),
        }));
      },

      deleteKickStarter: (id) => {
        set((s) => ({
          kickStarters: s.kickStarters.filter((ks) => ks.id !== id),
        }));
      },

      getRandomKickStarter: () => {
        const { kickStarters } = get();
        if (kickStarters.length === 0) return null;
        const idx = randomIndex(kickStarters.length);
        return kickStarters[idx];
      },

      // Check if a habit is due today based on its schedule
      isHabitDueToday: (habit: Habit, today: string) => {
        if (habit.archived) return false;
        
        const weekday = new Date(today + 'T12:00:00').getDay(); // 0=Sun..6=Sat
        
        switch (habit.schedule.type) {
          case 'daily':
            return true;
          case 'weekdays':
            return habit.schedule.days.includes(weekday);
          case 'timesPerWeek':
            if (habit.schedule.days && habit.schedule.days.length > 0) {
              return habit.schedule.days.includes(weekday);
            }
            // If no specific days, it's due every day but only counts toward weekly target
            // For icon purposes, treat as due today
            return true;
        }
      },

      // Compute icon state based on today's habits and tasks
      computeIconState: () => {
        const { habits, entries, tasks } = get();
        const today = getTodayLocal();
        
        let incompleteCount = 0;
        
        // Check habits due today
        for (const habit of habits) {
          if (get().isHabitDueToday(habit, today)) {
            const isDone = entries.some(e => e.habitId === habit.id && e.date === today && e.done);
            if (!isDone) {
              incompleteCount++;
            }
          }
        }
        
        // Check tasks due today
        for (const task of tasks) {
          if (task.dueDate === today && !task.done) {
            incompleteCount++;
          }
        }
        
        // Two states only: ATTENTION if any incomplete, DEFAULT otherwise (complete or nothing due)
        return incompleteCount > 0 ? 'ATTENTION' : 'DEFAULT';
      },

      // Adjutant Actions
      addAdjutantTitle: (title: string) => {
        const normalized = normalizeTitle(title);
        if (!normalized) throw new Error('Adjutant title cannot be empty');
        if (normalized.length > 200) throw new Error('Adjutant title cannot exceed 200 characters');
        
        const { adjutantTitles } = get();
        if (isDuplicateTitle(adjutantTitles, normalized)) {
          throw new Error('An Adjutant title with this name already exists');
        }
        
        const id = uid();
        const newTitle: AdjutantTitle = {
          id,
          title: normalized,
          createdAt: getTodayLocal(),
        };
        set((s) => ({ adjutantTitles: [...s.adjutantTitles, newTitle] }));
        return id;
      },

      updateAdjutantTitle: (id: string, title: string) => {
        const normalized = normalizeTitle(title);
        if (!normalized) throw new Error('Adjutant title cannot be empty');
        if (normalized.length > 200) throw new Error('Adjutant title cannot exceed 200 characters');
        
        const { adjutantTitles } = get();
        if (isDuplicateTitle(adjutantTitles, normalized, id)) {
          throw new Error('An Adjutant title with this name already exists');
        }
        
        set((s) => ({
          adjutantTitles: s.adjutantTitles.map((t) => (t.id === id ? { ...t, title: normalized } : t)),
        }));
      },

      deleteAdjutantTitle: (id: string) => {
        set((s) => ({
          adjutantTitles: s.adjutantTitles.filter((t) => t.id !== id),
        }));
      },

      atoneAdjutantRestriction: (adjutantRestrictionId: string) => {
        set((s) => {
          const adjutantRestriction = s.outstandingAdjutantRestrictions.find((r) => r.id === adjutantRestrictionId);
          if (!adjutantRestriction) return {};

          const newCount = adjutantRestriction.count - 1;
          const newOutstanding = newCount <= 0
            ? s.outstandingAdjutantRestrictions.filter((r) => r.id !== adjutantRestrictionId)
            : s.outstandingAdjutantRestrictions.map((r) => (r.id === adjutantRestrictionId ? { ...r, count: newCount } : r));

          // Event keeps the title snapshot from the outstanding record
          // (the name at assignment), even if the title was renamed since.
          const event: EvaluationEvent = {
            id: uid(),
            type: 'ATONEMENT',
            date: getTodayLocal(),
            adjutantRestrictionId,
            adjutantTitle: adjutantRestriction.title,
            count: 1,
            timestamp: new Date().toISOString(),
          };
          
          return {
            outstandingAdjutantRestrictions: newOutstanding,
            events: [...s.events, event].slice(-EVENT_LOG_CAP),
          };
        });
      },

      togglePauseAdjutant: (enabled: boolean) => {
        set((s) => {
          const now = new Date();
          const today = getTodayLocal(now);
          const event: EvaluationEvent = {
            id: uid(),
            type: 'PAUSE_TOGGLED',
            date: today,
            pauseEnabled: enabled,
            timestamp: now.toISOString(),
          };
          // On resume (enabled=false): jump the watermark past all paused
          // days so they are never evaluated retroactively — paused days
          // are also never appended to evaluatedDates (evaluateAdjutantForDate
          // returns early while paused). If resuming at/after today's 23:00
          // cutoff, today is skipped too; before 23:00, today stays evaluable
          // tonight. Toggling ON only sets the flag + event.
          let newLastEvaluatedDate = s.lastEvaluatedDate;
          if (!enabled) {
            const watermark = now.getTime() >= evaluationCutoffForDate(today).getTime()
              ? today
              : addDays(today, -1);
            if (!newLastEvaluatedDate || watermark > newLastEvaluatedDate) {
              newLastEvaluatedDate = watermark;
            }
          }
          return {
            pauseAdjutant: enabled,
            lastEvaluatedDate: newLastEvaluatedDate,
            events: [...s.events, event].slice(-EVENT_LOG_CAP),
          };
        });
      },

      evaluateAdjutantForDate: (date: string, now: Date = new Date()) => {
        const { habits, entries, tasks, adjutantTitles, outstandingAdjutantRestrictions, privileges, evaluatedDates, events, pauseAdjutant, adjutantTaskRestrictionCounts, lastEvaluatedDate } = get();

        // Guards: paused days are never marked evaluated; the watermark
        // (lastEvaluatedDate) skips days jumped over on pause-resume; a
        // date is evaluable only at/after its 23:00 cutoff.
        if (pauseAdjutant) return;
        if (evaluatedDates.includes(date)) return;
        if (lastEvaluatedDate && date <= lastEvaluatedDate) return;
        if (evaluationCutoffForDate(date).getTime() > now.getTime()) return;

        // Eligible habits: not archived, created on/before the date, and
        // due on their selected days (timesPerWeek without days: never).
        const eligibleHabits = habits.filter(
          (h) => !h.archived && h.createdAt <= date && isAdjutantEligibleOn(h, date),
        );

        // Eligible tasks: not done, due on/before the date, created on/before it
        // (same-day tasks count from their creation day).
        const eligibleTasks = tasks.filter((t) => !t.done && t.dueDate <= date && t.createdAt <= date);
        
        const allEligible = [
          ...eligibleHabits.map((h) => ({ type: 'habit' as const, item: h, dueDate: date })),
          ...eligibleTasks.map((t) => ({ type: 'task' as const, item: t, dueDate: t.dueDate })),
        ];
        
        // Sort: tasks by dueTime then createdAt, then habits by createdAt
        allEligible.sort((a, b) => {
          if (a.type !== b.type) return a.type === 'task' ? -1 : 1;
          if (a.type === 'task') {
            const ta = a.item as Task;
            const tb = b.item as Task;
            if (ta.dueTime && tb.dueTime) return ta.dueTime.localeCompare(tb.dueTime);
            if (ta.dueTime && !tb.dueTime) return -1;
            if (!ta.dueTime && tb.dueTime) return 1;
            return ta.createdAt.localeCompare(tb.createdAt);
          }
          const ha = a.item as Habit;
          const hb = b.item as Habit;
          return ha.createdAt.localeCompare(hb.createdAt);
        });
        
        // Check which are missed
        const missed: Array<{ type: 'habit' | 'task'; item: Habit | Task; dueDate: string }> = [];
        
        for (const { type, item, dueDate } of allEligible) {
          if (type === 'habit') {
            const habit = item as Habit;
            const isDone = entries.some((e) => e.habitId === habit.id && e.date === dueDate && e.done);
            if (!isDone) missed.push({ type, item: habit, dueDate });
          } else {
            const task = item as Task;
            if (!task.done) missed.push({ type, item: task, dueDate });
          }
        }
        
        let currentPrivileges = privileges;
        let newOutstanding = [...outstandingAdjutantRestrictions];
        const newTaskCounts = { ...adjutantTaskRestrictionCounts };
        const newEvaluatedDates = [...evaluatedDates, date];
        let newEvents = [...events];
        const newLastEvaluatedDate = date > (get().lastEvaluatedDate ?? '') ? date : get().lastEvaluatedDate;

        // Process misses (pause already handled by the early return above)
        for (const { type, item, dueDate } of missed) {
            // Consume privilege if available
            if (currentPrivileges > 0) {
              currentPrivileges--;
              const event: EvaluationEvent = {
                id: uid(),
                type: 'PRIVILEGE_USED',
                date: dueDate,
                privilegeCountAfter: currentPrivileges,
                timestamp: now.toISOString(),
              };
              newEvents.push(event);
            } else if (type === 'task' && (newTaskCounts[item.id] ?? 0) >= 10) {
              // Lifetime cap: this task has already caused 10 Adjutant
              // restrictions. No assignment (the privilege branch above is
              // unaffected — the cap covers restrictions only).
            } else {
              // Assign Adjutant restriction if titles exist and overall cap not reached
              if (adjutantTitles.length > 0) {
                const totalOutstandingUnits = newOutstanding.reduce((sum, r) => sum + r.count, 0);
                if (totalOutstandingUnits < 10) {
                  const randomIdx = randomIndex(adjutantTitles.length);
                  const selectedTitle = adjutantTitles[randomIdx];
                  
                  // Stack by stable title ID (legacy records without an ID
                  // match by title snapshot and get backfilled below).
                  const existingIdx = newOutstanding.findIndex(
                    (r) => (r.adjutantTitleId ? r.adjutantTitleId === selectedTitle.id : r.title === selectedTitle.title),
                  );
                  let targetAdjutantRestrictionId: string;
                  if (existingIdx >= 0) {
                    const updated = [...newOutstanding];
                    updated[existingIdx] = {
                      ...updated[existingIdx],
                      adjutantTitleId: updated[existingIdx].adjutantTitleId ?? selectedTitle.id,
                      count: updated[existingIdx].count + 1,
                    };
                    newOutstanding = updated;
                    targetAdjutantRestrictionId = updated[existingIdx].id;
                  } else {
                    const newAdjutantRestrictionId = uid();
                    const newAdjutantRestriction: OutstandingAdjutantRestriction = {
                      id: newAdjutantRestrictionId,
                      adjutantTitleId: selectedTitle.id,
                      title: selectedTitle.title,
                      count: 1,
                      sourceItemId: item.id,
                      sourceItemType: type,
                      sourceItemName: type === 'habit' ? (item as Habit).name : (item as Task).title,
                      assignedAt: now.toISOString(),
                    };
                    newOutstanding = [...newOutstanding, newAdjutantRestriction];
                    targetAdjutantRestrictionId = newAdjutantRestrictionId;
                  }
                  if (type === 'task') {
                    newTaskCounts[item.id] = (newTaskCounts[item.id] ?? 0) + 1;
                  }
                  
                  const event: EvaluationEvent = {
                    id: uid(),
                    type: 'RESTRICTION_ASSIGNED',
                    date: dueDate,
                    adjutantRestrictionId: targetAdjutantRestrictionId,
                    adjutantTitle: selectedTitle.title,
                    count: 1,
                    sourceItemId: item.id,
                    sourceItemType: type,
                    sourceItemName: type === 'habit' ? (item as Habit).name : (item as Task).title,
                    timestamp: now.toISOString(),
                  };
                  newEvents.push(event);
                }
              }
            }
          }

          // Award privilege if all eligible items were done
          if (missed.length === 0 && allEligible.length > 0 && currentPrivileges < 2) {
            currentPrivileges++;
            const event: EvaluationEvent = {
              id: uid(),
              type: 'PRIVILEGE_EARNED',
              date,
              privilegeCountAfter: currentPrivileges,
              timestamp: now.toISOString(),
            };
            newEvents.push(event);
          }

        // Cap events at EVENT_LOG_CAP (FIFO)
        if (newEvents.length > EVENT_LOG_CAP) {
          // For simplicity, just use FIFO after atoned-filter pass
          // We'll remove oldest events first
          newEvents = newEvents.slice(-EVENT_LOG_CAP);
        }
        
        set({
          outstandingAdjutantRestrictions: newOutstanding,
          adjutantTaskRestrictionCounts: newTaskCounts,
          privileges: currentPrivileges,
          evaluatedDates: newEvaluatedDates,
          events: newEvents,
          lastEvaluatedDate: newLastEvaluatedDate,
        });
      },

      getTodayProgress: () => {
        const { habits, entries, tasks, isHabitDueToday } = get();
        const today = getTodayLocal();
        let completedHabits = 0;
        let totalHabits = 0;
        for (const habit of habits) {
          if (isHabitDueToday(habit, today)) {
            totalHabits++;
            const isDone = entries.some(e => e.habitId === habit.id && e.date === today && e.done);
            if (isDone) completedHabits++;
          }
        }
        for (const task of tasks) {
          if (task.dueDate === today) {
            totalHabits++;
            if (task.done) completedHabits++;
          }
        }
        return {
          completedHabits,
          totalHabits,
          remainingHabits: totalHabits - completedHabits,
        };
      },

      getUndoneCount: () => get().getTodayProgress().remainingHabits,

      getOutstandingAdjutantRestrictionCount: () => {
        const { outstandingAdjutantRestrictions } = get();
        return outstandingAdjutantRestrictions.reduce((sum, r) => sum + r.count, 0);
      },

      replaceAll: ({ habits, entries, tasks, kickStarters, adjutantTitles, outstandingAdjutantRestrictions, privileges, evaluatedDates, events, pauseAdjutant, lastEvaluatedDate, taskRestrictionCounts }) => {
        set({ 
          habits, 
          entries, 
          tasks, 
          kickStarters: kickStarters ?? [], 
          adjutantTitles: adjutantTitles ?? [], 
          outstandingAdjutantRestrictions: outstandingAdjutantRestrictions ?? [], 
          privileges: privileges ?? 0, 
          evaluatedDates: evaluatedDates ?? [], 
          events: events ?? [], 
          pauseAdjutant: pauseAdjutant ?? false, 
          lastEvaluatedDate: lastEvaluatedDate ?? null,
          adjutantTaskRestrictionCounts: taskRestrictionCounts ?? {},
          dayKey: getTodayLocal()
        });
      },
      clearAll: () => {
        set({ 
          habits: [], 
          entries: [], 
          tasks: [], 
          kickStarters: [], 
          adjutantTitles: [], 
          outstandingAdjutantRestrictions: [], 
          privileges: 0, 
          evaluatedDates: [], 
          events: [], 
          pauseAdjutant: false,
          lastEvaluatedDate: null,
          adjutantTaskRestrictionCounts: {},
          dayKey: getTodayLocal()
        });
      },
      refreshDay: () => {
        set({ dayKey: getTodayLocal() });
      },

      toBackup: () => {
        const s = get();
        return createBackup(
          s.habits, s.entries, s.tasks, s.kickStarters,
          s.adjutantTitles, s.outstandingAdjutantRestrictions,
          s.privileges, s.evaluatedDates, s.events,
          s.pauseAdjutant, s.lastEvaluatedDate,
          s.adjutantTaskRestrictionCounts,
        );
      },
    }),
    {
      name: 'evolve-store',
      version: STORE_PERSIST_VERSION,
      storage: createJSONStorage(() => storeStorage),
      // Persist stays v2 with legacy keys (serialization aliases above).
      // migrate() normalizes older blobs into the legacy shape; merge()
      // then translates legacy -> current Adjutant-named state. Same flow
      // handles current-version blobs (migrate not called, merge only).
      migrate: (persisted, _version) => legacyDefaults(persisted as Partial<LegacyPersistedState>),
      merge: (persisted, current) => ({ ...current, ...fromLegacyPersisted(persisted as Partial<LegacyPersistedState>) }),
      partialize: (s) => toLegacyPersisted(s),
    },
  ),
);
