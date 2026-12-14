import { registerPlugin } from '@capacitor/core';
import type { LocalNotificationSchema } from '@capacitor/local-notifications';
import { isNative } from './platform';
import { evaluationCutoffForDate, getTodayLocal } from './dates';

/** Fixed id for the generic undone-items notification. */
export const UNDONE_NOTIFICATION_ID = 1;

/** Fixed id for the daily 23:00 Adjutant evaluation notification (per-habit reminder ids are >= 1000). */
export const DAILY_EVALUATION_NOTIFICATION_ID = 2;

/** Fixed id for the Settings "send test notification" probe. */
export const TEST_NOTIFICATION_ID = 9999;

/**
 * Shared Android notification channel for every Evolve notification. Created
 * from JS (see ensureNotificationChannel) so its sound applies on installs
 * where the plugin's built-in default channel already exists without one —
 * channel settings are immutable after creation.
 */
export const EVOLVE_NOTIFICATION_CHANNEL_ID = 'evolve-reminders';

const UNDONE_NOTIFIED_KEY = 'evolve-undone-notified';

export type NotificationPermissionUiState =
  | 'granted'
  | 'denied'
  | 'prompt'
  | 'prompt-with-rationale'
  | 'unsupported';

interface NotificationSettingsPlugin {
  openNotificationSettings(): Promise<void>;
}

// Native bridge (MainActivity-registered plugin) for the system
// notification-settings screen. Only invoked on native.
const NotificationSettings = registerPlugin<NotificationSettingsPlugin>('NotificationSettings');

function warnNotification(context: string, err: unknown): void {
  console.warn(`[notifications] ${context}`, err);
}

function warnIfInexact(context: string, result: unknown): void {
  const warning = (result as { warning?: unknown } | null)?.warning;
  if (warning) warnNotification(`${context}: scheduled inexact`, warning);
}

// ---------------------------------------------------------------------------
// Permission state / prompting
// ---------------------------------------------------------------------------

let notificationPromptAttempted = false;

/** Current notification permission state, without prompting. */
export async function getNotificationPermissionState(): Promise<NotificationPermissionUiState> {
  if (isNative()) {
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const perm = await LocalNotifications.checkPermissions();
      return perm.display;
    } catch (err) {
      warnNotification('checkPermissions failed', err);
      return 'unsupported';
    }
  }
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission === 'default' ? 'prompt' : Notification.permission;
}

/**
 * Request notification permission from an explicit user action (saving a
 * habit reminder, or the Settings toggle). Returns the resulting state.
 * Already-granted short-circuits to true; the system prompt is shown at
 * most once per app session.
 */
export async function requestNotificationPermission(): Promise<boolean> {
  if (isNative()) {
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const current = await LocalNotifications.checkPermissions().catch(() => null);
      if (current?.display === 'granted') return true;
      if (notificationPromptAttempted) return false;
      notificationPromptAttempted = true;
      const result = await LocalNotifications.requestPermissions();
      return result.display === 'granted';
    } catch (err) {
      warnNotification('requestPermissions failed', err);
      return false;
    }
  }
  if (typeof window === 'undefined' || !('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  if (notificationPromptAttempted) return false;
  notificationPromptAttempted = true;
  try {
    return (await Notification.requestPermission()) === 'granted';
  } catch (err) {
    warnNotification('web requestPermission failed', err);
    return false;
  }
}

/** True when Android exact alarms are currently allowed (always false off-native). */
export async function isExactAlarmGranted(): Promise<boolean> {
  if (!isNative()) return false;
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    const result = await LocalNotifications.checkExactNotificationSetting();
    return result.exact_alarm === 'granted';
  } catch (err) {
    warnNotification('checkExactNotificationSetting failed', err);
    return false;
  }
}

/**
 * Open the system "Alarms & reminders" screen (Android 12+). Must be called
 * from a user gesture. Resolves with the resulting exact-alarm state.
 */
export async function requestExactAlarmAccess(): Promise<boolean> {
  if (!isNative()) return false;
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    const result = await LocalNotifications.changeExactNotificationSetting();
    return result.exact_alarm === 'granted';
  } catch (err) {
    warnNotification('changeExactNotificationSetting failed', err);
    return false;
  }
}

/** Open the system per-app notification settings screen (native only). */
export async function openSystemNotificationSettings(): Promise<boolean> {
  if (!isNative()) return false;
  try {
    await NotificationSettings.openNotificationSettings();
    return true;
  } catch (err) {
    warnNotification('openNotificationSettings failed', err);
    return false;
  }
}

// ---------------------------------------------------------------------------
// Channel
// ---------------------------------------------------------------------------

let channelPromise: Promise<void> | null = null;

/** Create the shared Evolve channel once per session (idempotent natively). */
export function ensureNotificationChannel(): Promise<void> {
  if (!isNative()) return Promise.resolve();
  channelPromise ??= (async () => {
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      await LocalNotifications.createChannel({
        id: EVOLVE_NOTIFICATION_CHANNEL_ID,
        name: 'Reminders',
        description: 'Habit reminders, undone items and the daily Adjutant evaluation',
        sound: 'beep.wav',
        importance: 3,
        vibration: true,
      });
    } catch (err) {
      channelPromise = null;
      warnNotification('createChannel failed', err);
    }
  })();
  return channelPromise;
}

// ---------------------------------------------------------------------------
// Daily 23:00 Adjutant evaluation notification
// ---------------------------------------------------------------------------

/**
 * Pure builder for the daily evaluation notification. Uses the plugin's
 * cron-style `on` schedule: TimedNotificationPublisher reschedules the next
 * 23:00 after each firing, so it stays at 23:00 indefinitely without the
 * app being opened. (`at` + `repeats: true` would instead repeat at the
 * interval-until-first-fire and drift.)
 */
export function buildDailyEvaluationNotification(
  isExactNotification: boolean,
): LocalNotificationSchema {
  return {
    title: 'Adjutant evaluation',
    body: "It's 23:00 — time for today's Adjutant evaluation. Tap to open Evolve.",
    id: DAILY_EVALUATION_NOTIFICATION_ID,
    schedule: { on: { hour: 23, minute: 0 }, allowWhileIdle: true },
    isExactNotification,
    channelId: EVOLVE_NOTIFICATION_CHANNEL_ID,
    extra: { type: 'adjutant-daily-evaluation' },
  };
}

/**
 * (Re)schedule the daily 23:00 evaluation notification. Native only, and
 * only when notification permission is already granted — never prompts.
 * Idempotent: scheduling with the fixed id replaces any previous entry.
 */
export async function scheduleDailyEvaluationNotification(): Promise<void> {
  if (!isNative()) return;
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    const perm = await LocalNotifications.checkPermissions().catch(() => null);
    if (perm?.display !== 'granted') return;
    const exact = await isExactAlarmGranted();
    await ensureNotificationChannel();
    const result = await LocalNotifications.schedule({
      notifications: [buildDailyEvaluationNotification(exact)],
    });
    warnIfInexact('daily evaluation notification', result);
  } catch (err) {
    warnNotification('scheduleDailyEvaluationNotification failed', err);
  }
}

// ---------------------------------------------------------------------------
// Undone-items notification (once per day, after the 23:00 evaluation)
// ---------------------------------------------------------------------------

export function undoneNotificationDateKey(now: Date): string {
  return getTodayLocal(now);
}

/** True when `now` is at/after today's 23:00 evaluation cutoff. */
export function canNotifyUndoneAfterEvaluation(now: Date): boolean {
  return now.getTime() >= evaluationCutoffForDate(getTodayLocal(now)).getTime();
}

/** True when an undone notification was already sent for `now`'s local date. */
export function isUndoneAlreadyNotifiedFor(storedKey: string | null, now: Date): boolean {
  return storedKey !== null && storedKey === undoneNotificationDateKey(now);
}

function readUndoneNotifiedKey(): string | null {
  try {
    return window.localStorage.getItem(UNDONE_NOTIFIED_KEY);
  } catch {
    return null;
  }
}

function writeUndoneNotified(now: Date): void {
  try {
    window.localStorage.setItem(UNDONE_NOTIFIED_KEY, undoneNotificationDateKey(now));
  } catch {
    // Best-effort: without persistence the dedupe just degrades.
  }
}

function clearUndoneNotified(): void {
  try {
    window.localStorage.removeItem(UNDONE_NOTIFIED_KEY);
  } catch {
    // Ignore — see above.
  }
}

/** Pure builder for the immediate undone-items notification. */
export function buildUndoneNotification(undoneCount: number, now: Date): LocalNotificationSchema {
  const today = now.toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });
  return {
    title: 'Items undone',
    body: `You have ${undoneCount} undone item${undoneCount !== 1 ? 's' : ''} for ${today}.`,
    id: UNDONE_NOTIFICATION_ID,
    schedule: { at: new Date(now.getTime() + 1000), allowWhileIdle: true },
    // Immediate ping: exact alarms are pointless here and requesting one
    // would trigger the plugin's settings-screen prompt on Android 12+.
    isExactNotification: false,
    channelId: EVOLVE_NOTIFICATION_CHANNEL_ID,
    extra: { type: 'undone' },
  };
}

async function showWebNotification(title: string, body: string, tag: string): Promise<boolean> {
  try {
    if ('serviceWorker' in navigator) {
      const registration = await navigator.serviceWorker.getRegistration();
      if (registration) {
        await registration.showNotification(title, { body, tag });
        return true;
      }
    }
  } catch {
    // Fall through to the constructor.
  }
  try {
    new Notification(title, { body, tag });
    return true;
  } catch (err) {
    warnNotification('web Notification failed', err);
    return false;
  }
}

/**
 * Post the undone-items notification, at most once per local day. A count
 * of 0 cancels any pending undone notification and clears the delivered
 * shade entry + dedupe record. Never prompts for permission.
 */
export async function scheduleUndoneNotification(
  undoneCount: number,
  now: Date = new Date(),
): Promise<void> {
  if (undoneCount === 0) {
    clearUndoneNotified();
    await cancelUndoneNotification();
    return;
  }
  if (isUndoneAlreadyNotifiedFor(readUndoneNotifiedKey(), now)) return;

  if (isNative()) {
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const perm = await LocalNotifications.checkPermissions().catch(() => null);
      if (perm?.display !== 'granted') return;
      await ensureNotificationChannel();
      await LocalNotifications.schedule({
        notifications: [buildUndoneNotification(undoneCount, now)],
      });
      writeUndoneNotified(now);
    } catch (err) {
      warnNotification('scheduleUndoneNotification failed', err);
    }
    return;
  }

  if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
    const n = buildUndoneNotification(undoneCount, now);
    if (await showWebNotification(n.title, n.body ?? '', 'evolve-undone')) {
      writeUndoneNotified(now);
    }
  }
}

/**
 * App-facing entry point: only notify once today's 23:00 evaluation cutoff
 * has passed (the in-app evaluation flow calls this after catch-up).
 */
export async function notifyUndoneAfterEvaluation(
  undoneCount: number,
  now: Date = new Date(),
): Promise<void> {
  if (undoneCount === 0) {
    await scheduleUndoneNotification(0, now);
    return;
  }
  if (!canNotifyUndoneAfterEvaluation(now)) return;
  await scheduleUndoneNotification(undoneCount, now);
}

/** Cancel any pending undone notification and dismiss its shade entry. */
export async function cancelUndoneNotification(): Promise<void> {
  if (!isNative()) return;
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    await LocalNotifications.cancel({ notifications: [{ id: UNDONE_NOTIFICATION_ID }] });
    await LocalNotifications.removeDeliveredNotificationsById({
      ids: [UNDONE_NOTIFICATION_ID],
    }).catch((err) => warnNotification('removeDeliveredNotificationsById(undone) failed', err));
  } catch (err) {
    warnNotification('cancelUndoneNotification failed', err);
  }
}

// ---------------------------------------------------------------------------
// Test notification (Settings)
// ---------------------------------------------------------------------------

/** Schedule a probe notification ~2 s out. Returns false when not permitted. */
export async function sendTestNotification(): Promise<boolean> {
  if (isNative()) {
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const perm = await LocalNotifications.checkPermissions().catch(() => null);
      if (perm?.display !== 'granted') return false;
      await ensureNotificationChannel();
      await LocalNotifications.schedule({
        notifications: [
          {
            title: 'Evolve test notification',
            body: 'Notifications are working. Nice.',
            id: TEST_NOTIFICATION_ID,
            schedule: { at: new Date(Date.now() + 2000), allowWhileIdle: true },
            isExactNotification: false,
            channelId: EVOLVE_NOTIFICATION_CHANNEL_ID,
            extra: { type: 'test' },
          },
        ],
      });
      return true;
    } catch (err) {
      warnNotification('sendTestNotification failed', err);
      return false;
    }
  }
  if (typeof window !== 'undefined' && 'Notification' in window && Notification.permission === 'granted') {
    return showWebNotification('Evolve test notification', 'Notifications are working. Nice.', 'evolve-test');
  }
  return false;
}

// ---------------------------------------------------------------------------
// Tap / received listeners
// ---------------------------------------------------------------------------

export interface NotificationListenerCallbacks {
  onActionPerformed: (extra: Record<string, unknown>) => void;
  onReceived: () => void;
}

/**
 * Register local-notification tap + received listeners (native only).
 * The plugin retains the tap event, so a cold start from a notification
 * tap still delivers it to the first registration. Returns a remover.
 */
export async function installLocalNotificationListeners(
  callbacks: NotificationListenerCallbacks,
): Promise<() => void> {
  if (!isNative()) return () => undefined;
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    const actionHandle = await LocalNotifications.addListener(
      'localNotificationActionPerformed',
      (action) => {
        const extra = (action.notification?.extra ?? {}) as Record<string, unknown>;
        callbacks.onActionPerformed(extra);
      },
    );
    const receivedHandle = await LocalNotifications.addListener(
      'localNotificationReceived',
      () => callbacks.onReceived(),
    );
    return () => {
      void actionHandle.remove().catch(() => undefined);
      void receivedHandle.remove().catch(() => undefined);
    };
  } catch (err) {
    warnNotification('installLocalNotificationListeners failed', err);
    return () => undefined;
  }
}
