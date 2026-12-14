import { describe, expect, it } from 'vitest';
import {
  DAILY_EVALUATION_NOTIFICATION_ID,
  EVOLVE_NOTIFICATION_CHANNEL_ID,
  buildDailyEvaluationNotification,
  buildUndoneNotification,
  canNotifyUndoneAfterEvaluation,
  isUndoneAlreadyNotifiedFor,
  undoneNotificationDateKey,
} from './notifications';

describe('buildDailyEvaluationNotification', () => {
  it('uses a self-rescheduling 23:00 cron (on), never at+repeats', () => {
    const n = buildDailyEvaluationNotification(true);
    expect(n.id).toBe(DAILY_EVALUATION_NOTIFICATION_ID);
    expect(n.schedule?.on).toEqual({ hour: 23, minute: 0 });
    expect(n.schedule?.at).toBeUndefined();
    expect(n.schedule?.repeats).toBeUndefined();
    expect(n.schedule?.allowWhileIdle).toBe(true);
  });

  it('carries the exact-alarm choice and the shared channel', () => {
    expect(buildDailyEvaluationNotification(true).isExactNotification).toBe(true);
    expect(buildDailyEvaluationNotification(false).isExactNotification).toBe(false);
    expect(buildDailyEvaluationNotification(false).channelId).toBe(EVOLVE_NOTIFICATION_CHANNEL_ID);
  });
});

describe('buildUndoneNotification', () => {
  const now = new Date(2026, 0, 5, 23, 0, 0);

  it('is an immediate inexact one-shot on the fixed undone id', () => {
    const n = buildUndoneNotification(3, now);
    expect(n.id).toBe(1);
    expect(n.title).toBe('Items undone');
    expect(n.body).toContain('3 undone items');
    expect(n.schedule?.at?.getTime()).toBe(now.getTime() + 1000);
    expect(n.isExactNotification).toBe(false);
    expect(n.channelId).toBe(EVOLVE_NOTIFICATION_CHANNEL_ID);
    expect(n.smallIcon).toBeUndefined();
  });

  it('uses singular wording for one item', () => {
    expect(buildUndoneNotification(1, now).body).toContain('1 undone item for');
  });
});

describe('undone gating', () => {
  it('does not notify before the 23:00 evaluation cutoff', () => {
    expect(canNotifyUndoneAfterEvaluation(new Date(2026, 0, 5, 7, 0))).toBe(false);
    expect(canNotifyUndoneAfterEvaluation(new Date(2026, 0, 5, 22, 59, 59))).toBe(false);
  });

  it('allows notification at/after 23:00', () => {
    expect(canNotifyUndoneAfterEvaluation(new Date(2026, 0, 5, 23, 0, 0))).toBe(true);
    expect(canNotifyUndoneAfterEvaluation(new Date(2026, 0, 5, 23, 30))).toBe(true);
  });

  it('dedupes to one notification per local date', () => {
    const now = new Date(2026, 0, 5, 23, 5);
    expect(isUndoneAlreadyNotifiedFor(undoneNotificationDateKey(now), now)).toBe(true);
    expect(isUndoneAlreadyNotifiedFor('2026-01-04', now)).toBe(false);
    expect(isUndoneAlreadyNotifiedFor(null, now)).toBe(false);
  });
});
