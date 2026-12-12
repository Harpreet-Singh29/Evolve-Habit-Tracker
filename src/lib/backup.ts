import type { Backup, Entry, Habit, KickStarterSource, Task, AdjutantTitle, OutstandingAdjutantRestriction, EvaluationEvent } from '../types';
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

function isKickStarterMedia(v: unknown): v is KickStarterSource['media'][number] {
  if (!v || typeof v !== 'object') return false;
  const m = v as Record<string, unknown>;
  if (
    typeof m.id !== 'string' ||
    typeof m.type !== 'string' ||
    !['image', 'audio', 'video', 'text'].includes(m.type) ||
    (m.label !== undefined && typeof m.label !== 'string') ||
    (m.data !== undefined && typeof m.data !== 'string') ||
    (m.storageKey !== undefined && typeof m.storageKey !== 'string') ||
    (m.size !== undefined && typeof m.size !== 'number') ||
    (m.mimeType !== undefined && typeof m.mimeType !== 'string')
  ) {
    return false;
  }
  // Text media carries its content in `data`; native media files carry a
  // storageKey and no data (the file itself is not part of the backup).
  return m.type === 'text'
    ? typeof m.data === 'string'
    : typeof m.storageKey === 'string' && m.storageKey.length > 0;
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

function isAdjutantTitle(v: unknown): v is AdjutantTitle {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  return (
    typeof r.id === 'string' &&
    typeof r.title === 'string' &&
    typeof r.createdAt === 'string' &&
    isValidDateKey(r.createdAt)
  );
}

function isOutstandingAdjutantRestriction(v: unknown): v is OutstandingAdjutantRestriction {
  if (!v || typeof v !== 'object') return false;
  const r = v as Record<string, unknown>;
  const titleId = r.adjutantTitleId ?? r.restrictionTitleId;
  return (
    typeof r.id === 'string' &&
    typeof r.title === 'string' &&
    typeof r.count === 'number' &&
    typeof r.sourceItemId === 'string' &&
    typeof r.sourceItemType === 'string' &&
    ['habit', 'task'].includes(r.sourceItemType) &&
    typeof r.sourceItemName === 'string' &&
    typeof r.assignedAt === 'string' &&
    (titleId === undefined || typeof titleId === 'string')
  );
}

function isEvaluationEvent(v: unknown): v is EvaluationEvent {
  if (!v || typeof v !== 'object') return false;
  const e = v as Record<string, unknown>;
  return (
    typeof e.id === 'string' &&
    typeof e.type === 'string' &&
    ['RESTRICTION_ASSIGNED', 'PRIVILEGE_EARNED', 'PRIVILEGE_USED', 'ATONEMENT', 'PAUSE_TOGGLED'].includes(e.type) &&
    typeof e.date === 'string' &&
    isValidDateKey(e.date) &&
    (e.restrictionId === undefined || typeof e.restrictionId === 'string') &&
    (e.adjutantRestrictionId === undefined || typeof e.adjutantRestrictionId === 'string') &&
    (e.restrictionTitle === undefined || typeof e.restrictionTitle === 'string') &&
    (e.adjutantTitle === undefined || typeof e.adjutantTitle === 'string') &&
    (e.count === undefined || typeof e.count === 'number') &&
    (e.sourceItemId === undefined || typeof e.sourceItemId === 'string') &&
    (e.sourceItemType === undefined || typeof e.sourceItemType === 'string') &&
    (e.sourceItemName === undefined || typeof e.sourceItemName === 'string') &&
    (e.privilegeCountAfter === undefined || typeof e.privilegeCountAfter === 'number') &&
    (e.pauseEnabled === undefined || typeof e.pauseEnabled === 'boolean') &&
    typeof e.timestamp === 'string'
  );
}

/**
 * Serialization aliases: internal code uses Adjutant names, persisted data
 * (store blob + backup v2) keeps legacy "restriction*" keys. These helpers
 * are the single translation point in both directions. Newer fields with no
 * legacy counterpart (adjutantTitleId inside outstanding items is written
 * as restrictionTitleId; pauseEnabled/taskRestrictionCounts pass through
 * as extra properties older builds ignore).
 */
export type LegacyOutstanding = OutstandingAdjutantRestriction & { restrictionTitleId?: string };
export type LegacyEvent = EvaluationEvent & { restrictionId?: string; restrictionTitle?: string };

export function toLegacyOutstanding(o: OutstandingAdjutantRestriction): LegacyOutstanding {
  const { adjutantTitleId, ...rest } = o;
  return adjutantTitleId ? { ...rest, restrictionTitleId: adjutantTitleId } : rest;
}

export function fromLegacyOutstanding(o: LegacyOutstanding): OutstandingAdjutantRestriction {
  const { restrictionTitleId, ...rest } = o;
  const adjutantTitleId = rest.adjutantTitleId ?? restrictionTitleId;
  return adjutantTitleId ? { ...rest, adjutantTitleId } : rest;
}

export function toLegacyEvent(e: EvaluationEvent): LegacyEvent {
  const { adjutantRestrictionId, adjutantTitle, ...rest } = e;
  const out: LegacyEvent = { ...rest };
  if (adjutantRestrictionId !== undefined) out.restrictionId = adjutantRestrictionId;
  if (adjutantTitle !== undefined) out.restrictionTitle = adjutantTitle;
  return out;
}

export function fromLegacyEvent(e: LegacyEvent): EvaluationEvent {
  const { restrictionId, restrictionTitle, ...rest } = e;
  const out: EvaluationEvent = { ...rest };
  const adjutantRestrictionId = rest.adjutantRestrictionId ?? restrictionId;
  const adjutantTitle = rest.adjutantTitle ?? restrictionTitle;
  if (adjutantRestrictionId !== undefined) out.adjutantRestrictionId = adjutantRestrictionId;
  if (adjutantTitle !== undefined) out.adjutantTitle = adjutantTitle;
  return out;
}

/** Throws a readable error instead of corrupting the store on bad input. */
export function parseBackup(text: string): { habits: Habit[]; entries: Entry[]; tasks: Task[]; kickStarters?: KickStarterSource[]; adjutantTitles?: AdjutantTitle[]; outstandingAdjutantRestrictions?: OutstandingAdjutantRestriction[]; privileges?: number; evaluatedDates?: string[]; events?: EvaluationEvent[]; pauseAdjutant?: boolean; lastEvaluatedDate?: string | null; taskRestrictionCounts?: Record<string, number> } {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('That file is not valid JSON.');
  }
  if (!raw || typeof raw !== 'object') throw new Error('Unexpected file format.');
  const b = raw as Record<string, unknown>;
  if (b.app !== 'evolve') throw new Error('This is not an Evolve backup file.');
  if (b.version !== 1 && b.version !== 2) throw new Error(`Unsupported backup version: ${String(b.version)}.`);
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
  if (b.kickStarters !== undefined) {
    if (!Array.isArray(b.kickStarters) || !b.kickStarters.every(isKickStarterSource)) {
      throw new Error('Backup contains an invalid Kick Starter source.');
    }
    kickStarters = b.kickStarters as KickStarterSource[];
  }
  
  // v2 fields (optional for v1 backups). File keys are legacy ("restriction*");
  // returned names are the internal Adjutant ones (serialization alias).
  let adjutantTitles: AdjutantTitle[] | undefined;
  if (b.restrictionTitles !== undefined) {
    if (!Array.isArray(b.restrictionTitles) || !b.restrictionTitles.every(isAdjutantTitle)) {
      throw new Error('Backup contains an invalid Adjutant title.');
    }
    adjutantTitles = b.restrictionTitles as AdjutantTitle[];
  }

  let outstandingAdjutantRestrictions: OutstandingAdjutantRestriction[] | undefined;
  if (b.outstandingRestrictions !== undefined) {
    if (!Array.isArray(b.outstandingRestrictions) || !b.outstandingRestrictions.every(isOutstandingAdjutantRestriction)) {
      throw new Error('Backup contains an invalid outstanding Adjutant restriction.');
    }
    outstandingAdjutantRestrictions = (b.outstandingRestrictions as LegacyOutstanding[]).map(fromLegacyOutstanding);
  }
  
  let privileges: number | undefined;
  if (b.privileges !== undefined) {
    if (typeof b.privileges !== 'number' || b.privileges < 0) {
      throw new Error('Backup contains an invalid privileges value.');
    }
    privileges = b.privileges;
  }

  let evaluatedDates: string[] | undefined;
  if (b.evaluatedDates !== undefined) {
    if (!Array.isArray(b.evaluatedDates) || !b.evaluatedDates.every((d) => typeof d === 'string' && isValidDateKey(d))) {
      throw new Error('Backup contains invalid evaluated dates.');
    }
    evaluatedDates = b.evaluatedDates as string[];
  }

  let events: EvaluationEvent[] | undefined;
  if (b.events !== undefined) {
    if (!Array.isArray(b.events) || !b.events.every(isEvaluationEvent)) {
      throw new Error('Backup contains an invalid Adjutant event.');
    }
    events = (b.events as LegacyEvent[]).map(fromLegacyEvent);
  }

  let pauseAdjutant: boolean | undefined;
  if (b.pauseRestrictions !== undefined) {
    if (typeof b.pauseRestrictions !== 'boolean') {
      throw new Error('Backup contains an invalid pause flag.');
    }
    pauseAdjutant = b.pauseRestrictions;
  }

  let taskRestrictionCounts: Record<string, number> | undefined;
  if (b.taskRestrictionCounts !== undefined) {
    if (!b.taskRestrictionCounts || typeof b.taskRestrictionCounts !== 'object' || Array.isArray(b.taskRestrictionCounts)) {
      throw new Error('Backup contains invalid task restriction counts.');
    }
    const rawCounts = b.taskRestrictionCounts as Record<string, unknown>;
    const parsed: Record<string, number> = {};
    for (const [k, v] of Object.entries(rawCounts)) {
      if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) {
        throw new Error('Backup contains invalid task restriction counts.');
      }
      parsed[k] = v;
    }
    taskRestrictionCounts = parsed;
  }
  
  let lastEvaluatedDate: string | null | undefined;
  if (b.lastEvaluatedDate !== undefined) {
    if (!(b.lastEvaluatedDate === null || (typeof b.lastEvaluatedDate === 'string' && isValidDateKey(b.lastEvaluatedDate)))) {
      throw new Error('Backup contains an invalid last evaluated date.');
    }
    lastEvaluatedDate = b.lastEvaluatedDate as string | null;
  }
  
  return { habits, entries: b.entries as Entry[], tasks: b.tasks as Task[], kickStarters, adjutantTitles, outstandingAdjutantRestrictions, privileges, evaluatedDates, events, pauseAdjutant, lastEvaluatedDate, taskRestrictionCounts };
}

export function createBackup(habits: Habit[], entries: Entry[], tasks: Task[] = [], kickStarters: KickStarterSource[] = [], adjutantTitles: AdjutantTitle[] = [], outstandingAdjutantRestrictions: OutstandingAdjutantRestriction[] = [], privileges: number = 0, evaluatedDates: string[] = [], events: EvaluationEvent[] = [], pauseAdjutant: boolean = false, lastEvaluatedDate: string | null = null, taskRestrictionCounts: Record<string, number> = {}): Backup {
  return {
    app: 'evolve',
    version: 2,
    exportedAt: new Date().toISOString(),
    habits,
    entries,
    tasks,
    kickStarters,
    restrictionTitles: adjutantTitles,
    outstandingRestrictions: outstandingAdjutantRestrictions.map(toLegacyOutstanding),
    privileges,
    evaluatedDates,
    events: events.map(toLegacyEvent),
    pauseRestrictions: pauseAdjutant,
    lastEvaluatedDate,
    taskRestrictionCounts,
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
