import type { Habit } from '../types';
import { useStore } from '../store/useStore';
import { toDateKey } from './dates';
import { isScheduledOn } from './streaks';
import { isNative } from './platform';
import { requestNotificationPermission } from './notifications';

/**
 * Per-habit reminders (Habit.reminder, "HH:mm" local).
 *
 * Scheduling model: for every habit with a reminder time we schedule exactly
 * ONE upcoming notification — the next occurrence at which the habit is due,
 * the time is still in the future, and it isn't already checked off. After
 * it fires (or the habit is done/edited/archived), the next app sync
 * reschedules the following occurrence. Sync is driven by a store
 * subscription in App.tsx, so toggles and edits take effect immediately.
 *
 * Native (Android): @capacitor/local-notifications; works fully offline and
 * survives reboot via the OS alarm stack.
 * Web: in-page timers + the Notification API while the app stays open
 * (no background scheduling without a push backend — accepted limitation).
 */

const KNOWN_IDS_KEY = 'evolve-reminder-ids';
const GENERIC_UNDONE_NOTIFICATION_ID = 1;

export function parseReminderTime(reminder: string | undefined): { h: number; m: number } | null {
  if (!reminder) return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(reminder);
  if (!match) return null;
  return { h: Number(match[1]), m: Number(match[2]) };
}

/** Stable notification id per habit (FNV-1a), kept clear of the generic undone id (1). */
export function notificationIdForHabit(habitId: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < habitId.length; i++) {
    hash ^= habitId.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  const unsigned = hash >>> 0;
  return 1000 + (unsigned % 2_000_000_000);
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
  const time = parseReminderTime(habit.reminder);
  if (!time || habit.archived) return null;
  for (let offset = 0; offset < 15; offset++) {
    const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset);
    const key = toDateKey(day);
    if (!isScheduledOn(habit, key)) continue;
    const at = new Date(day.getFullYear(), day.getMonth(), day.getDate(), time.h, time.m, 0, 0);
    if (at.getTime() <= now.getTime()) continue;
    if (isDoneOn(key)) continue;
    return at;
  }
  return null;
}

function readKnownIds(): string[] {
  try {
    const raw = window.localStorage.getItem(KNOWN_IDS_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

function writeKnownIds(ids: string[]): void {
  try {
    window.localStorage.setItem(KNOWN_IDS_KEY, JSON.stringify(ids));
  } catch {
    // Best-effort: without persistence, deleted-habit cleanup just degrades.
  }
}

function assertNotGenericId(id: number): void {
  if (id === GENERIC_UNDONE_NOTIFICATION_ID) throw new Error('reminder id collision with generic notification');
}

interface DesiredReminder {
  habit: Habit;
  id: number;
  at: Date;
}

function desiredReminders(now = new Date()): DesiredReminder[] {
  const { habits, entries } = useStore.getState();
  const doneOn = (habitId: string) => (dateKey: string) =>
    entries.some((e) => e.habitId === habitId && e.date === dateKey && e.done);
  const out: DesiredReminder[] = [];
  for (const habit of habits) {
    const at = nextReminderOccurrence(habit, now, doneOn(habit.id));
    if (!at) continue;
    const id = notificationIdForHabit(habit.id);
    assertNotGenericId(id);
    out.push({ habit, id, at });
  }
  return out;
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

async function syncNative(desired: DesiredReminder[]): Promise<void> {
  const { LocalNotifications } = await import('@capacitor/local-notifications');
  const knownIds = new Set(readKnownIds());
  for (const d of desired) knownIds.add(d.habit.id);
  // Cancel everything previously scheduled (covers edited/archived/deleted).
  if (knownIds.size > 0) {
    await LocalNotifications.cancel({
      notifications: [...knownIds].map((habitId) => ({ id: notificationIdForHabit(habitId) })),
    }).catch(() => undefined);
  }
  if (desired.length === 0) {
    writeKnownIds([]);
    return;
  }
  const perm = await LocalNotifications.checkPermissions().catch(() => null);
  const granted = perm?.display === 'granted';
  if (!granted) {
    // Don't schedule without permission; keep known ids so a later sync
    // (after the user grants via the habit form) cancels cleanly.
    writeKnownIds(desired.map((d) => d.habit.id));
    return;
  }
  await LocalNotifications.schedule({
    notifications: desired.map(({ habit, id, at }) => ({
      title: 'Evolve reminder',
      body: `${habit.name} is due at ${habit.reminder}.`,
      id,
      schedule: { at, allowWhileIdle: true },
      extra: { type: 'habit-reminder', habitId: habit.id },
    })),
  });
  writeKnownIds(desired.map((d) => d.habit.id));
}

function syncWeb(desired: DesiredReminder[]): void {
  clearWebTimers();
  writeKnownIds(desired.map((d) => d.habit.id));
  const now = Date.now();
  for (const { habit, at } of desired) {
    const delay = at.getTime() - now;
    if (delay < 0 || delay > 2_147_483_647) continue;
    const timer = setTimeout(() => {
      webTimers.delete(notificationIdForHabit(habit.id));
      if ('Notification' in window && Notification.permission === 'granted') {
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
    webTimers.set(notificationIdForHabit(habit.id), timer);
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
      const desired = desiredReminders();
      if (isNative()) {
        await syncNative(desired);
      } else {
        syncWeb(desired);
      }
    } catch {
      // Reminders must never break the app; failures are silent by design.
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
