import type { Habit } from '../types';
import { useStore } from '../store/useStore';
import { toDateKey } from './dates';
import { isScheduledOn } from './streaks';
import { isNative } from './platform';
import {
  EVOLVE_NOTIFICATION_CHANNEL_ID,
  ensureNotificationChannel,
  isExactAlarmGranted,
  requestNotificationPermission,
} from './notifications';

/**
 * Per-habit reminders (Habit.reminder, "HH:mm" local).
 *
 * Scheduling model: for every habit with a reminder time we pre-schedule
 * the next REMINDER_HORIZON_DAYS of due occurrences as individual one-shot
 * notifications (one per scheduled, not-yet-done, still-future slot), each
 * with a deterministic per-occurrence id. Reminders therefore keep firing
 * for a month without the app being opened; any app open / store change
 * re-syncs the horizon (rolling it forward, and cancelling occurrences
 * that are now done/edited/archived/deleted). Sync is driven by a store
 * subscription in App.tsx, so toggles and edits take effect immediately.
 *
 * Native (Android): @capacitor/local-notifications; works fully offline and
 * survives reboot via the OS alarm stack.
 * Web: in-page timers + the Notification API while the app stays open
 * (no background scheduling without a push backend — accepted limitation).
 */

/** How many days of occurrences are pre-scheduled per habit on native. */
export const REMINDER_HORIZON_DAYS = 31;

/** Safety cap on total pre-scheduled occurrences across all habits. */
const MAX_OCCURRENCES = 1000;

const KNOWN_IDS_KEY = 'evolve-reminder-ids';
const GENERIC_UNDONE_NOTIFICATION_ID = 1;
const DAILY_EVALUATION_NOTIFICATION_ID = 2;

export function parseReminderTime(reminder: string | undefined): { h: number; m: number } | null {
  if (!reminder) return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(reminder);
  if (!match) return null;
  return { h: Number(match[1]), m: Number(match[2]) };
}

function fnv1a(value: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return hash >>> 0;
}

/**
 * Legacy stable notification id per habit (FNV-1a), kept clear of the
 * fixed ids (1 = undone, 2 = daily evaluation). Still used to cancel
 * occurrences scheduled by older versions during migration.
 */
export function notificationIdForHabit(habitId: string): number {
  return 1000 + (fnv1a(habitId) % 2_000_000_000);
}

/** Stable notification id for one occurrence of one habit on one date. */
export function notificationIdForOccurrence(habitId: string, dateKey: string): number {
  return 1000 + (fnv1a(`${habitId}@${dateKey}`) % 2_000_000_000);
}

export interface ReminderOccurrence {
  dateKey: string;
  at: Date;
}

/**
 * The next `horizonDays` reminder datetimes for a habit, skipping
 * unscheduled days, past slots, and days already checked off.
 */
export function reminderOccurrences(
  habit: Habit,
  now: Date,
  isDoneOn: (dateKey: string) => boolean,
  horizonDays: number = REMINDER_HORIZON_DAYS,
): ReminderOccurrence[] {
  const time = parseReminderTime(habit.reminder);
  if (!time || habit.archived) return [];
  const out: ReminderOccurrence[] = [];
  for (let offset = 0; offset < horizonDays; offset++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const key = toDateKey(day);
    if (!isScheduledOn(habit, key)) continue;
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.h, time.m, 0, 0);
    if (at.getTime() <= now.getTime()) continue;
    if (isDoneOn(key)) continue;
    out.push({ dateKey: key, at });
  }
  return out;
}

/**
 * Next reminder datetime for a habit, or null. Searches the next 15 days
 * (any weekly schedule repeats within 7), skipping unscheduled days,
 * today's already-passed slot, and days already checked off.
 */
export function nextReminderOccurrence(
  habit: Habit,
  now: Date,
  isDoneOn: (dateKey: string) => boolean,
): Date | null {
  return reminderOccurrences(habit, now, isDoneOn, 15)[0]?.at ?? null;
}

/**
 * Read previously issued notification ids. The current format stores raw
 * occurrence ids (numbers); older versions stored habit id strings, which
 * are translated through the legacy hash so their alarms get cancelled.
 */
function readKnownIds(): number[] {
  try {
    const raw = window.localStorage.getItem(KNOWN_IDS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    const ids: number[] = [];
    for (const entry of parsed) {
      if (typeof entry === 'number' && Number.isInteger(entry)) ids.push(entry);
      else if (typeof entry === 'string') ids.push(notificationIdForHabit(entry));
    }
    return ids;
  } catch {
    return [];
  }
}

function writeKnownIds(ids: number[]): void {
  try {
    window.localStorage.setItem(KNOWN_IDS_KEY, JSON.stringify(ids));
  } catch {
    // Best-effort: without persistence, deleted-habit cleanup just degrades.
  }
}

function assertUsableId(id: number): void {
  if (id === GENERIC_UNDONE_NOTIFICATION_ID || id === DAILY_EVALUATION_NOTIFICATION_ID) {
    throw new Error('reminder id collision with a fixed notification id');
  }
}

interface DesiredOccurrence {
  habit: Habit;
  dateKey: string;
  id: number;
  at: Date;
}

function desiredOccurrences(now = new Date()): DesiredOccurrence[] {
  const { habits, entries } = useStore.getState();
  const doneOn = (habitId: string) => (dateKey: string) =>
    entries.some((e) => e.habitId === habitId && e.date === dateKey && e.done);
  const out: DesiredOccurrence[] = [];
  for (const habit of habits) {
    for (const occ of reminderOccurrences(habit, now, doneOn(habit.id))) {
      const id = notificationIdForOccurrence(habit.id, occ.dateKey);
      assertUsableId(id);
      out.push({ habit, dateKey: occ.dateKey, id, at: occ.at });
    }
  }
  out.sort((a, b) => a.at.getTime() - b.at.getTime());
  return out.slice(0, MAX_OCCURRENCES);
}

/** Ask for notification permission in a user-action context (first reminder set). */
export async function ensureReminderPermission(): Promise<boolean> {
  return requestNotificationPermission();
}

const webTimers = new Map<number, ReturnType<typeof setTimeout>>();

function clearWebTimers(): void {
  for (const t of webTimers.values()) clearTimeout(t);
  webTimers.clear();
}

async function syncNative(desired: DesiredOccurrence[]): Promise<void> {
  const { LocalNotifications } = await import('@capacitor/local-notifications');
  // Cancel only occurrences that are no longer desired (edited, archived,
  // deleted, or since checked off). Continuing occurrences keep their ids
  // and are replaced in place by schedule() below.
  const desiredIds = new Set(desired.map((d) => d.id));
  const cancelIds = readKnownIds().filter((id) => !desiredIds.has(id));
  if (cancelIds.length > 0) {
    await LocalNotifications.cancel({
      notifications: [...cancelIds].map((id) => ({ id })),
    }).catch((err) => console.warn('[notifications] cancel reminders failed', err));
  }
  if (desired.length === 0) {
    writeKnownIds([]);
    return;
  }
  const perm = await LocalNotifications.checkPermissions().catch(() => null);
  const granted = perm?.display === 'granted';
  if (!granted) {
    // Don't schedule without permission; keep ids so a later sync (after
    // the user grants via the habit form / Settings) cancels cleanly.
    writeKnownIds(desired.map((d) => d.id));
    return;
  }
  const exact = await isExactAlarmGranted();
  await ensureNotificationChannel();
  const result = await LocalNotifications.schedule({
    notifications: desired.map(({ habit, dateKey, id, at }) => ({
      title: 'Evolve reminder',
      body: `${habit.name} is due at ${habit.reminder}.`,
      id,
      schedule: { at, allowWhileIdle: true },
      // Exact only when the user granted exact alarms; scheduling exact
      // without the grant makes the plugin open the settings screen.
      isExactNotification: exact,
      channelId: EVOLVE_NOTIFICATION_CHANNEL_ID,
      extra: { type: 'habit-reminder', habitId: habit.id, dateKey },
    })),
  });
  if (result.warning) {
    console.warn('[notifications] habit reminders scheduled inexact', result.warning);
  }
  writeKnownIds(desired.map((d) => d.id));
}

function syncWeb(desired: DesiredOccurrence[]): void {
  clearWebTimers();
  writeKnownIds(desired.map((d) => d.id));
  // Web timers can only cover the next occurrence per habit; the timer
  // callback re-syncs to roll to the following one while the app is open.
  const nextByHabit = new Map<string, DesiredOccurrence>();
  for (const d of desired) {
    if (!nextByHabit.has(d.habit.id)) nextByHabit.set(d.habit.id, d);
  }
  const now = Date.now();
  for (const { habit, at } of nextByHabit.values()) {
    const delay = at.getTime() - now;
    if (delay < 0 || delay > 2_147_483_647) continue;
    const timer = setTimeout(() => {
      webTimers.delete(notificationIdForOccurrence(habit.id, toDateKey(at)));
      if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
        try {
          new Notification('Evolve reminder', {
            body: `${habit.name} is due at ${habit.reminder}.`,
            tag: `habit-${habit.id}`,
          });
        } catch {
          // Ignore — reminder delivery is best-effort on web.
        }
      }
      // Reschedule the following occurrence.
      void syncHabitReminders();
    }, delay);
    webTimers.set(notificationIdForOccurrence(habit.id, toDateKey(at)), timer);
  }
}

let syncInFlight: Promise<void> | null = null;
let syncQueued = false;

/** Reconcile scheduled reminders with current habit/entry state. Best-effort. */
export function syncHabitReminders(): Promise<void> {
  if (syncInFlight) {
    syncQueued = true;
    return syncInFlight;
  }
  syncInFlight = (async () => {
    try {
      const desired = desiredOccurrences();
      if (isNative()) {
        await syncNative(desired);
      } else {
        syncWeb(desired);
      }
    } catch (err) {
      // Reminders must never break the app; failures are logged, not thrown.
      console.warn('[notifications] syncHabitReminders failed', err);
    } finally {
      syncInFlight = null;
      if (syncQueued) {
        syncQueued = false;
        void syncHabitReminders();
      }
    }
  })();
  return syncInFlight;
}

let debounceTimer: ReturnType<typeof setTimeout> | null = null;

/** Debounced sync for high-frequency store changes (toggles). */
export function syncHabitRemindersSoon(): void {
  if (debounceTimer !== null) clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    debounceTimer = null;
    void syncHabitReminders();
  }, 300);
}
