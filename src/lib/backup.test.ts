import { describe, expect, it } from 'vitest';
import { createBackup, parseBackup } from './backup';

const base = (overrides: Record<string, unknown> = {}) =>
  JSON.stringify({
    app: 'evolve',
    version: 2,
    exportedAt: '2026-01-05T00:00:00.000Z',
    habits: [],
    entries: [],
    tasks: [],
    ...overrides,
  });

describe('parseBackup Kick Starter media', () => {
  it('accepts native media with a storageKey and no data field', () => {
    const parsed = parseBackup(base({
      kickStarters: [{
        id: 's1', name: 'Source 1', createdAt: '2026-01-01',
        media: [{ id: 'm1', type: 'image', storageKey: 'kickstarter/abc.png', size: 123, mimeType: 'image/png' }],
      }],
    }));
    expect(parsed.kickStarters).toHaveLength(1);
    expect(parsed.kickStarters![0].media[0].storageKey).toBe('kickstarter/abc.png');
  });

  it('accepts text media with an inline data field', () => {
    const parsed = parseBackup(base({
      kickStarters: [{
        id: 's1', name: 'Source 1', createdAt: '2026-01-01',
        media: [{ id: 'm1', type: 'text', storageKey: 'text_1', data: 'Keep going' }],
      }],
    }));
    expect(parsed.kickStarters![0].media[0].data).toBe('Keep going');
  });

  it('rejects text media without data and image media without storageKey', () => {
    expect(() => parseBackup(base({
      kickStarters: [{ id: 's1', name: 'S', createdAt: '2026-01-01', media: [{ id: 'm1', type: 'text', storageKey: 'text_1' }] }],
    }))).toThrow(/invalid Kick Starter/);
    expect(() => parseBackup(base({
      kickStarters: [{ id: 's1', name: 'S', createdAt: '2026-01-01', media: [{ id: 'm1', type: 'image' }] }],
    }))).toThrow(/invalid Kick Starter/);
  });

  it('rejects a present-but-invalid kickStarters field instead of dropping it', () => {
    expect(() => parseBackup(base({ kickStarters: 'nope' }))).toThrow(/invalid Kick Starter/);
    expect(() => parseBackup(base({ kickStarters: [{ id: 1 }] }))).toThrow(/invalid Kick Starter/);
  });
});

describe('parseBackup Adjutant fields strictness', () => {
  it('rejects present-but-invalid Adjutant arrays instead of silently dropping them', () => {
    expect(() => parseBackup(base({ restrictionTitles: [{ id: 1 }] }))).toThrow(/invalid Adjutant title/);
    expect(() => parseBackup(base({ outstandingRestrictions: [{ id: 'o1' }] }))).toThrow(/invalid outstanding/);
    expect(() => parseBackup(base({ events: [{ id: 'e1', type: 'BOGUS' }] }))).toThrow(/invalid Adjutant event/);
    expect(() => parseBackup(base({ taskRestrictionCounts: { t1: -1 } }))).toThrow(/invalid task restriction counts/);
  });

  it('still accepts v1 backups with missing v2 fields', () => {
    const parsed = parseBackup(base({ version: 1 }));
    expect(parsed.adjutantTitles).toBeUndefined();
    expect(parsed.outstandingAdjutantRestrictions).toBeUndefined();
    expect(parsed.kickStarters).toBeUndefined();
  });
});

describe('backup round-trip', () => {
  it('preserves adjutantTitleId, pauseEnabled, and task restriction counts', () => {
    const backup = createBackup(
      [], [], [], [],
      [{ id: 't1', title: 'Pushups', createdAt: '2026-01-01' }],
      [{
        id: 'o1', adjutantTitleId: 't1', title: 'Pushups', count: 2,
        sourceItemId: 'task1', sourceItemType: 'task', sourceItemName: 'Call',
        assignedAt: '2026-01-05T23:00:00.000Z',
      }],
      1,
      ['2026-01-05'],
      [{ id: 'e1', type: 'PAUSE_TOGGLED', date: '2026-01-05', pauseEnabled: true, timestamp: '2026-01-05T12:00:00.000Z' }],
      false,
      '2026-01-05',
      { task1: 3 },
    );
    const parsed = parseBackup(JSON.stringify(backup));
    expect(parsed.outstandingAdjutantRestrictions?.[0].adjutantTitleId).toBe('t1');
    expect(parsed.events?.[0].pauseEnabled).toBe(true);
    expect(parsed.taskRestrictionCounts).toEqual({ task1: 3 });
    expect(parsed.pauseAdjutant).toBe(false);
  });
});
