import { isNative } from './platform';
import { addDays, evaluationCutoffForDate, getTodayLocal } from './dates';

/** Fixed id for the daily 23:00 Adjutant evaluation notification (generic undone id is 1; per-habit reminder ids are >= 1000). */
export const DAILY_EVALUATION_NOTIFICATION_ID = 2;

let notificationPermissionRequested = false;

/**
 * Request notification permission on first app open.
 * Returns true if permission granted, false otherwise.
 */
export async function requestNotificationPermission(): Promise<boolean> {
  if (notificationPermissionRequested) return false;
  notificationPermissionRequested = true;

  if (isNative()) {
    // Android: @capacitor/local-notifications handles permission
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      const result = await LocalNotifications.requestPermissions();
      return result.display === 'granted';
    } catch {
      // Plugin not available or error
      return false;
    }
  } else {
    // Web: standard Notification API
    if (!('Notification' in window)) return false;
    if (Notification.permission === 'granted') return true;
    if (Notification.permission === 'denied') return false;
    
    const permission = await Notification.requestPermission();
    return permission === 'granted';
  }
}

/**
 * Schedule a local notification for undone items.
 * Called after evaluation if there are undone items for today.
 */
export async function scheduleUndoneNotification(undoneCount: number): Promise<void> {
  if (undoneCount === 0) return;

  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
  const title = 'Items undone';
  const body = `You have ${undoneCount} undone item${undoneCount !== 1 ? 's' : ''} for ${today}.`;

  if (isNative()) {
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      // Only schedule if permission was already granted (via the reminder
      // flow). Never prompt from a background resume check — the plugin's
      // schedule() would auto-prompt too, so we must not call it ungranted.
      const perm = await LocalNotifications.checkPermissions().catch(() => null);
      if (perm?.display !== 'granted') {
        return;
      }
      await LocalNotifications.schedule({
        notifications: [
          {
            title,
            body,
            id: 1, // Use fixed ID to replace previous undone notification
            schedule: { at: new Date(Date.now() + 1000) }, // Show shortly after evaluation
            smallIcon: 'ic_stat_evolve', // Will use default if not found
            sound: undefined,
            attachments: undefined,
            actionTypeId: '',
            extra: { type: 'undone' },
          },
        ],
      });
    } catch {
      // Plugin not available or error - silently fail
    }
  } else {
    // Web: show in-app toast instead (handled by caller)
    // Could also use Notification API if permission granted and SW active
    if ('Notification' in window && Notification.permission === 'granted') {
      try {
        new Notification(title, { body, tag: 'evolve-undone' });
      } catch {
        // Ignore
      }
    }
  }
}

/**
 * Schedule the repeating daily 23:00 Adjutant evaluation notification.
 * Native only; only when notification permission is already granted
 * (never prompts here). Tapping it opens the app, whose catch-up then
 * evaluates with the 23:00 cutoff. Idempotent: scheduling with the fixed
 * id replaces any previous daily notification. Safe to call on every
 * launch/resume sync.
 */
export async function scheduleDailyEvaluationNotification(): Promise<void> {
  if (!isNative()) return;
  try {
    const { LocalNotifications } = await import('@capacitor/local-notifications');
    const perm = await LocalNotifications.checkPermissions().catch(() => null);
    if (perm?.display !== 'granted') {
      return;
    }
    const now = new Date();
    const today = getTodayLocal(now);
    const todayCutoff = evaluationCutoffForDate(today);
    const at = now.getTime() < todayCutoff.getTime()
      ? todayCutoff
      : evaluationCutoffForDate(addDays(today, 1));
    await LocalNotifications.schedule({
      notifications: [
        {
          title: 'Adjutant evaluation',
          body: "It's 23:00 — time for today's Adjutant evaluation. Tap to open Evolve.",
          id: DAILY_EVALUATION_NOTIFICATION_ID,
          schedule: { at, repeats: true, allowWhileIdle: true },
          extra: { type: 'adjutant-daily-evaluation' },
        },
      ],
    });
  } catch {
    // Best-effort: lazy catch-up on next open covers missed evaluations.
  }
}

/**
 * Cancel any pending undone notifications.
 */
export async function cancelUndoneNotification(): Promise<void> {
  if (isNative()) {
    try {
      const { LocalNotifications } = await import('@capacitor/local-notifications');
      await LocalNotifications.cancel({ notifications: [{ id: 1 }] });
    } catch {
      // Ignore
    }
  }
}
