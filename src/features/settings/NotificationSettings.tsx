import { useCallback, useEffect, useState } from 'react';
import {
  getNotificationPermissionState,
  isExactAlarmGranted,
  openSystemNotificationSettings,
  requestExactAlarmAccess,
  requestNotificationPermission,
  scheduleDailyEvaluationNotification,
  sendTestNotification,
  type NotificationPermissionUiState,
} from '../../lib/notifications';
import { syncHabitReminders } from '../../lib/reminders';
import { isNative } from '../../lib/platform';

const PERMISSION_LABELS: Record<NotificationPermissionUiState, string> = {
  granted: 'Allowed',
  denied: 'Blocked',
  prompt: 'Not asked yet',
  'prompt-with-rationale': 'Not allowed yet',
  unsupported: 'Unavailable',
};

/**
 * Settings → Notifications: permission status + enable, exact-alarm opt-in
 * (Android 12+), a deep-link to system notification settings when blocked,
 * and a test-notification probe. All prompts happen from these explicit
 * button taps, never automatically.
 */
export function NotificationSettings({ flash }: { flash: (text: string, ok?: boolean) => void }) {
  const native = isNative();
  const [permission, setPermission] = useState<NotificationPermissionUiState | null>(null);
  const [exactAllowed, setExactAllowed] = useState<boolean | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setPermission(await getNotificationPermissionState());
    if (native) setExactAllowed(await isExactAlarmGranted());
  }, [native]);

  useEffect(() => {
    let cancelled = false;
    const load = () => {
      void getNotificationPermissionState().then((p) => {
        if (!cancelled) setPermission(p);
      });
      if (native) {
        void isExactAlarmGranted().then((e) => {
          if (!cancelled) setExactAllowed(e);
        });
      }
    };
    load();
    // Returning from a system settings screen should refresh the rows.
    const onVisible = () => {
      if (document.visibilityState === 'visible') load();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [native]);

  const resync = useCallback(async () => {
    await scheduleDailyEvaluationNotification();
    await syncHabitReminders();
  }, []);

  const handleEnableNotifications = async () => {
    setBusy('permission');
    try {
      const granted = await requestNotificationPermission();
      await refresh();
      if (granted) {
        await resync();
        flash('Notifications enabled.');
      } else {
        flash(
          native
            ? 'Notifications are still off. If Android stopped asking, use “Open system settings” below.'
            : 'Notifications are still off. Check your browser site settings for this origin.',
          false,
        );
      }
    } finally {
      setBusy(null);
    }
  };

  const handleExactAlarms = async () => {
    setBusy('exact');
    try {
      const granted = await requestExactAlarmAccess();
      setExactAllowed(granted);
      if (granted) {
        await resync();
        flash('Exact alarms allowed — reminders will fire at their exact minute.');
      } else {
        flash('Exact alarms are still off. Android may delay reminders to save battery.', false);
      }
    } finally {
      setBusy(null);
    }
  };

  const handleOpenSystemSettings = async () => {
    setBusy('system');
    try {
      const opened = await openSystemNotificationSettings();
      if (!opened) {
        flash('Open Android Settings → Apps → Evolve → Notifications to change permission.', false);
      }
    } finally {
      setBusy(null);
    }
  };

  const handleTestNotification = async () => {
    setBusy('test');
    try {
      if (permission !== 'granted') {
        await requestNotificationPermission();
        await refresh();
      }
      const sent = await sendTestNotification();
      flash(
        sent
          ? 'Test notification scheduled — it should arrive in about 2 seconds.'
          : 'Could not send the test notification. Allow notifications above and try again.',
        sent,
      );
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="card">
      <h2 className="mb-3 font-semibold">Notifications</h2>

      <div className="flex items-center justify-between gap-3">
        <div>
          <p className="font-medium">Permission</p>
          <p className="muted text-sm">
            {permission === null ? 'Checking…' : PERMISSION_LABELS[permission]}
          </p>
        </div>
        {permission !== 'granted' && (
          <button className="btn btn-primary" onClick={handleEnableNotifications} disabled={busy !== null}>
            {busy === 'permission' ? 'Asking…' : 'Enable notifications'}
          </button>
        )}
      </div>
      <p className="muted mt-2 text-xs">
        Covers habit reminders, the daily 23:00 Adjutant evaluation notice, and a single
        undone-items summary after evaluation.
      </p>

      {native && permission === 'denied' && (
        <button className="btn btn-ghost mt-3 w-full" onClick={handleOpenSystemSettings} disabled={busy !== null}>
          Open system settings
        </button>
      )}

      {native && (
        <div className="mt-4 flex items-center justify-between gap-3">
          <div>
            <p className="font-medium">Exact alarms</p>
            <p className="muted text-sm">
              {exactAllowed === null ? 'Checking…' : exactAllowed ? 'Allowed' : 'Off'}
            </p>
          </div>
          {exactAllowed !== true && (
            <button className="btn btn-primary" onClick={handleExactAlarms} disabled={busy !== null}>
              {busy === 'exact' ? 'Opening…' : 'Allow exact alarms'}
            </button>
          )}
        </div>
      )}
      {native && (
        <p className="muted mt-2 text-xs">
          Exact alarms let reminders fire at their precise minute. Without them Android may
          bundle and delay notifications to save battery.
        </p>
      )}

      <button className="btn btn-ghost mt-4 w-full" onClick={handleTestNotification} disabled={busy !== null}>
        {busy === 'test' ? 'Sending…' : 'Send test notification'}
      </button>

      <p className="muted mt-3 text-xs">
        If reminders still arrive late on some phones (especially Xiaomi, Samsung and other
        aggressive battery savers), exempt Evolve from battery optimisation in system settings.
      </p>
    </section>
  );
}
