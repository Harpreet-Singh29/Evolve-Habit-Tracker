/**
 * Hybrid offline-fallback helpers (web side).
 *
 * The Android APK primarily loads the live Vercel origin. When the device is
 * offline at launch (or the live load fails), the native shell intercepts
 * requests for the locked origin and serves the bundled web copy instead —
 * under the same origin, so localStorage is shared with the live app.
 *
 * Native exposes the active mode and the bundled copy's version through the
 * `window.Android` bridge (see MainActivity). This module is the pure,
 * testable logic around those signals: parsing them, and deciding when an
 * offline bundle is too old to safely touch the data (store written by a
 * newer live version) and must be blocked before first render.
 */

export type HybridLoadMode = 'live' | 'offline-fallback' | 'unknown';

/** localStorage key stamped with APP_VERSION on every normal startup. */
export const LAST_SEEN_VERSION_KEY = 'evolve-last-seen-version';

/** Normalize the native bridge mode string. Unknown/absent -> 'unknown'. */
export function normalizeLoadMode(raw: string | null | undefined): HybridLoadMode {
  if (raw === 'OFFLINE_FALLBACK') return 'offline-fallback';
  if (raw === 'LIVE') return 'live';
  return 'unknown';
}

/** Read the native load mode, if the bridge is present. Never throws. */
export function getNativeLoadMode(): HybridLoadMode {
  try {
    const raw = window.Android?.getLoadMode?.();
    return normalizeLoadMode(typeof raw === 'string' ? raw : null);
  } catch {
    return 'unknown';
  }
}

/** Read the bundled copy's version from the native bridge, if present. */
export function getNativeBundleVersion(): string | null {
  try {
    const v = window.Android?.getBundleVersion?.();
    return typeof v === 'string' && v ? v : null;
  } catch {
    return null;
  }
}

/** Numeric-core semver compare: -1 if a<b, 0 if equal, 1 if a>b. */
export function compareVersions(a: string, b: string): number {
  const pa = a.replace(/^v/, '').split('.').map((s) => parseInt(s, 10) || 0);
  const pb = b.replace(/^v/, '').split('.').map((s) => parseInt(s, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d !== 0) return d > 0 ? 1 : -1;
  }
  return 0;
}

/** Extract the zustand-persist envelope version from raw localStorage JSON. */
export function parseStoredPersistVersion(raw: string | null | undefined): number | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { version?: unknown };
    return typeof parsed.version === 'number' && Number.isInteger(parsed.version)
      ? parsed.version
      : null;
  } catch {
    return null;
  }
}

export interface OfflineBlockInput {
  mode: HybridLoadMode;
  storedPersistVersion: number | null;
  supportedPersistVersion: number;
  lastSeenVersion: string | null;
  bundleVersion: string | null;
}

/**
 * True when this offline bundle must NOT touch the store: the data was last
 * written by a newer live version than the bundle understands. Blocking
 * prevents the old code from migrating/dropping fields it doesn't know.
 */
export function shouldBlockOfflineBundle(input: OfflineBlockInput): boolean {
  if (input.mode !== 'offline-fallback') return false;
  if (
    input.storedPersistVersion !== null &&
    input.storedPersistVersion > input.supportedPersistVersion
  ) {
    return true;
  }
  if (
    input.lastSeenVersion &&
    input.bundleVersion &&
    compareVersions(input.lastSeenVersion, input.bundleVersion) > 0
  ) {
    return true;
  }
  return false;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readLastSeenVersion(storage: StorageLike | null = defaultStorage()): string | null {
  try {
    return storage?.getItem(LAST_SEEN_VERSION_KEY) ?? null;
  } catch {
    return null;
  }
}

export function writeLastSeenVersion(
  version: string,
  storage: StorageLike | null = defaultStorage(),
): void {
  try {
    storage?.setItem(LAST_SEEN_VERSION_KEY, version);
  } catch {
    // Storage unavailable (private mode, quota) — the stamp is best-effort.
  }
}
