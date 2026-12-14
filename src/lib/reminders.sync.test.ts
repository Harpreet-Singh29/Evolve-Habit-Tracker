import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Habit } from '../types';

vi.mock('./platform', () => ({ isNative: () => true }));

const plugin = vi.hoisted(() => ({
  checkPermissions: vi.fn(async () => ({ display: 'granted' })),
  requestPermissions: vi.fn(async () => ({ display: 'granted' })),
  schedule: vi.fn(async (_opts: unknown) => ({ notifications: [] as Array<{ id: number }> })),
  cancel: vi.fn(async (_opts: unknown) => undefined),
  createChannel: vi.fn(async (_opts: unknown) => undefined),
  checkExactNotificationSetting: vi.fn(async () => ({ exact_alarm: 'denied' })),
  changeExactNotificationSetting: vi.fn(async () => ({ exact_alarm: 'denied' })),
  removeDeliveredNotificationsById: vi.fn(async (_opts: unknown) => undefined),
  addListener: vi.fn(async () => ({ remove: async () => undefined })),
}));

vi.mock('@capacitor/local-notifications', () => ({ LocalNotifications: plugin }));

import { useStore } from '../store/useStore';
import { syncHabitReminders } from './reminders';

const habit = (patch: Partial<Habit> = {}): Habit => ({
  id: 'h1',
  name: 'Read',
  icon: '📚',
  color: '#3b82f6',
  schedule: { type: 'daily' },
  reminder: '07:30',
  createdAt: '2026-01-01',
  archived: false,
  ...patch,
});

interface ScheduledNotification {
  id: number;
  title: string;
  channelId?: string;
  isExactNotification?: boolean;
  schedule?: { at?: Date; on?: unknown; repeats?: boolean };
}

function scheduledPayloads(): ScheduledNotification[] {
  return plugin.schedule.mock.calls.flatMap(
    (c) => (c[0] as { notifications: ScheduledNotification[] }).notifications,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  plugin.checkPermissions.mockResolvedValue({ display: 'granted' });
  plugin.schedule.mockResolvedValue({ notifications: [] });
  plugin.checkExactNotificationSetting.mockResolvedValue({ exact_alarm: 'denied' });
  const store = new Map<string, string>();
  vi.stubGlobal('window', {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
      removeItem: (k: string) => void store.delete(k),
    },
  });
  useStore.setState({ habits: [habit()], entries: [] });
});

describe('syncHabitReminders (native)', () => {
  it('schedules a horizon of occurrences with channel + inexact fallback when exact alarms are denied', async () => {
    await syncHabitReminders();
    const notes = scheduledPayloads();
    expect(notes.length).toBeGreaterThan(1);
    expect(new Set(notes.map((n) => n.id)).size).toBe(notes.length);
    for (const n of notes) {
      expect(n.channelId).toBe('evolve-reminders');
      expect(n.isExactNotification).toBe(false);
      expect(n.schedule?.at?.getTime()).toBeGreaterThan(Date.now() - 1000);
      expect(n.schedule?.repeats).toBeUndefined();
    }
    expect(plugin.createChannel).toHaveBeenCalled();
  });

  it('marks occurrences exact when exact-alarm permission is granted', async () => {
    plugin.checkExactNotificationSetting.mockResolvedValue({ exact_alarm: 'granted' });
    await syncHabitReminders();
    for (const n of scheduledPayloads()) {
      expect(n.isExactNotification).toBe(true);
    }
  });

  it('schedules nothing without notification permission', async () => {
    plugin.checkPermissions.mockResolvedValue({ display: 'denied' });
    await syncHabitReminders();
    expect(plugin.schedule).not.toHaveBeenCalled();
  });

  it('cancels previously issued occurrence ids when the reminder is removed', async () => {
    await syncHabitReminders();
    const issued = scheduledPayloads().map((n) => n.id);
    expect(issued.length).toBeGreaterThan(0);

    vi.clearAllMocks();
    plugin.checkPermissions.mockResolvedValue({ display: 'granted' });
    useStore.setState({ habits: [habit({ reminder: undefined })], entries: [] });
    await syncHabitReminders();

    expect(plugin.schedule).not.toHaveBeenCalled();
    const cancelArg = plugin.cancel.mock.calls[0]?.[0] as { notifications: Array<{ id: number }> };
    expect(cancelArg.notifications.map((n) => n.id).sort((a, b) => a - b))
      .toEqual([...issued].sort((a, b) => a - b));
  });
});
