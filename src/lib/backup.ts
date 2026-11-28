import type { Backup, Entry, Habit, KickStarterSource, Task } from '../types';
import { isValidDateKey } from './dates';
import { isNative } from './platform';

/**
 * Export/Import JSON is the ONLY bridge between the two separate local stores
 * (browser localStorage vs the APK WebView localStorage).
 * No network, no accounts — the file never leaves the user's control.
 */

const VALID_SCHEDULES = new Set(['daily', 'weekdays', 'timesPerWeek']);
const HEX = /^#[0-9a-fA-F]{6}$/;

function isHabit(v: unknown): v is Habit {
  if (!v || typeof v !== 'object') return false;
  const h = v as Record<string, unknown>;
  const s = h.schedule as Record<string, unknown> | undefined;
  return (
    typeof h.id === 'string' &&
    typeof h.name === 'string' &&
    typeof h.icon === 'string' &&
    typeof h.color === 'string' &&
    HEX.test(h.color) &&
    typeof h.createdAt === 'string' &&
    isValidDateKey(h.createdAt) &&
    typeof h.archived === 'boolean' &&
    !!s &&
    typeof s.type === 'string' &&
    VALID_SCHEDULES.has(s.type) &&
    (s.type !== 'weekdays' || (Array.isArray(s.days) && s.days.every((d) => Number.isInteger(d)))) &&
    (s.type !== 'timesPerWeek' || (typeof s.target === 'number' && s.target >= 1 && s.target <= 7)) &&
    (h.reminder === undefined || typeof h.reminder === 'string')
  );
}

function isEntry(v: unknown): v is Entry {
  if (!v || typeof v !== 'object') return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e.habitId === 'string' &&
    typeof e.date === 'string' &&
    isValidDateKey(e.date) &&
    typeof e.done === 'boolean' &&
    (e.completedAt === undefined || typeof e.completedAt === 'string')
  );
}

function isTask(v: unknown): v is Task {
  if (!v || typeof v !== 'object') return false;
  const t = v as Record<string, unknown>;
  return (
    typeof t.id === 'string' &&
    typeof t.title === 'string' &&
    typeof t.dueDate === 'string' &&
    isValidDateKey(t.dueDate) &&
    typeof t.done === 'boolean' &&
    (t.dueTime === undefined || typeof t.dueTime === 'string') &&
    typeof t.createdAt === 'string' &&
    isValidDateKey(t.createdAt) &&
    (t.completedAt === undefined || typeof t.completedAt === 'string')
  );
}

function isKickStarterMedia(v: unknown): v is { id: string; type: 'image' | 'audio' | 'video' | 'text'; data: string; label?: string } {
  if (!v || typeof v !== 'object') return false;
  const m = v as Record<string, unknown>;
  return (
    typeof m.id === 'string' &&
    typeof m.type === 'string' &&
    ['image', 'audio', 'video', 'text'].includes(m.type) &&
    typeof m.data === 'string' &&
    (m.label === undefined || typeof m.label === 'string')
  );
}

function isKickStarterSource(v: unknown): v is KickStarterSource {
  if (!v || typeof v !== 'object') return false;
  const s = v as Record<string, unknown>;
  return (
    typeof s.id === 'string' &&
    typeof s.name === 'string' &&
    Array.isArray(s.media) &&
    s.media.every(isKickStarterMedia) &&
    typeof s.createdAt === 'string'
  );
}

/** Throws a readable error instead of corrupting the store on bad input. */
export function parseBackup(text: string): { habits: Habit[]; entries: Entry[]; tasks: Task[]; kickStarters?: KickStarterSource[] } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  if (!raw || typeof raw !== 'object') throw new Error('Unexpected file format.');
  const b = raw as Record<string, unknown>;
  if (b.app !== 'evolve') throw new Error('This is not an Evolve backup file.');
  if (b.version !== 1) throw new Error(`Unsupported backup version: ${String(b.version)}.`);
  if (!Array.isArray(b.habits) || !Array.isArray(b.entries) || !Array.isArray(b.tasks)) {
    throw new Error('Backup is missing habits, entries, or tasks.');
  }
  if (!b.habits.every(isHabit)) throw new Error('Backup contains an invalid habit.');
  if (!b.entries.every(isEntry)) throw new Error('Backup contains an invalid entry.');
  if (!b.tasks.every(isTask)) throw new Error('Backup contains an invalid task.');
  const habits = b.habits as Habit[];
  const ids = new Set(habits.map((h) => h.id));
  if (!b.entries.every((e) => ids.has((e as Entry).habitId))) {
    throw new Error('Backup contains an entry for a missing habit.');
  }
  let kickStarters: KickStarterSource[] | undefined;
  if (Array.isArray(b.kickStarters) && b.kickStarters.every(isKickStarterSource)) {
    kickStarters = b.kickStarters as KickStarterSource[];
  }
  return { habits, entries: b.entries as Entry[], tasks: b.tasks as Task[], kickStarters };
}

export function createBackup(habits: Habit[], entries: Entry[], tasks: Task[] = [], kickStarters: KickStarterSource[] = []): Backup {
  return {
    app: 'evolve',
    version: 1,
    exportedAt: new Date().toISOString(),
    habits,
    entries,
    tasks,
    kickStarters,
  };
}

export function downloadBackup(backup: Backup): void {
  const filename = `evolve-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const json = JSON.stringify(backup, null, 2);

  // Android WebView does not consistently support downloads from blob: URLs.
  // Use the native CreateDocument picker so the user can choose where to save.
  if (isNative() && window.Android?.exportBackup) {
    window.Android.exportBackup(json, filename);
    return;
  }

  const blob = new Blob([json], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `evolve-backup-${new Date().toISOString().slice(0, 10)}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}
