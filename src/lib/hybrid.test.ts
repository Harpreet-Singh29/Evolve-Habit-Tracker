import { describe, expect, it } from 'vitest';
import {
  compareVersions,
  normalizeLoadMode,
  parseStoredPersistVersion,
  readLastSeenVersion,
  shouldBlockOfflineBundle,
  writeLastSeenVersion,
  type OfflineBlockInput,
} from './hybrid';

describe('normalizeLoadMode', () => {
  it('maps native bridge strings', () => {
    expect(normalizeLoadMode('LIVE')).toBe('live');
    expect(normalizeLoadMode('OFFLINE_FALLBACK')).toBe('offline-fallback');
  });
  it('treats absent/unknown as unknown', () => {
    expect(normalizeLoadMode(null)).toBe('unknown');
    expect(normalizeLoadMode(undefined)).toBe('unknown');
    expect(normalizeLoadMode('whatever')).toBe('unknown');
  });
});

describe('compareVersions', () => {
  it('orders numeric cores', () => {
    expect(compareVersions('0.4.0', '0.3.1')).toBe(1);
    expect(compareVersions('0.3.1', '0.4.0')).toBe(-1);
    expect(compareVersions('1.0', '1.0.0')).toBe(0);
    expect(compareVersions('v2.0.0', '10.0.0')).toBe(-1);
    expect(compareVersions('0.3.0-beta', '0.3.0')).toBe(0);
  });
});

describe('parseStoredPersistVersion', () => {
  it('reads the zustand persist envelope version', () => {
    expect(parseStoredPersistVersion('{"state":{},"version":2}')).toBe(2);
    expect(parseStoredPersistVersion('{"state":{},"version":3}')).toBe(3);
  });
  it('returns null for missing/garbage/non-integer', () => {
    expect(parseStoredPersistVersion(null)).toBeNull();
    expect(parseStoredPersistVersion('')).toBeNull();
    expect(parseStoredPersistVersion('nope')).toBeNull();
    expect(parseStoredPersistVersion('{"version":"2"}')).toBeNull();
    expect(parseStoredPersistVersion('{"version":2.5}')).toBeNull();
  });
});

const base: OfflineBlockInput = {
  mode: 'offline-fallback',
  storedPersistVersion: 2,
  supportedPersistVersion: 2,
  lastSeenVersion: '0.4.0',
  bundleVersion: '0.4.0',
};

describe('shouldBlockOfflineBundle', () => {
  it('never blocks online or unknown modes', () => {
    expect(shouldBlockOfflineBundle({ ...base, mode: 'live', storedPersistVersion: 99 })).toBe(false);
    expect(shouldBlockOfflineBundle({ ...base, mode: 'unknown', storedPersistVersion: 99 })).toBe(false);
  });
  it('allows same-version offline bundles', () => {
    expect(shouldBlockOfflineBundle(base)).toBe(false);
    expect(shouldBlockOfflineBundle({ ...base, storedPersistVersion: null, lastSeenVersion: null })).toBe(false);
  });
  it('blocks when the store was written by a newer persist schema', () => {
    expect(shouldBlockOfflineBundle({ ...base, storedPersistVersion: 3 })).toBe(true);
  });
  it('blocks when the last-seen app version is newer than the bundle', () => {
    expect(shouldBlockOfflineBundle({ ...base, bundleVersion: '0.3.1' })).toBe(true);
    expect(shouldBlockOfflineBundle({ ...base, lastSeenVersion: '0.3.1', bundleVersion: '0.4.0' })).toBe(false);
  });
});

describe('last-seen version storage', () => {
  const fake = () => {
    const m = new Map<string, string>();
    return {
      getItem: (k: string) => m.get(k) ?? null,
      setItem: (k: string, v: string) => void m.set(k, v),
    };
  };
  it('round-trips and tolerates a missing store', () => {
    const s = fake();
    writeLastSeenVersion('0.4.0', s);
    expect(readLastSeenVersion(s)).toBe('0.4.0');
    expect(readLastSeenVersion(null)).toBeNull();
    expect(() => writeLastSeenVersion('0.4.0', null)).not.toThrow();
  });
});
