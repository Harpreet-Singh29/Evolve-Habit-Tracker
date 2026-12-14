import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { useStore, STORE_PERSIST_VERSION } from './store/useStore';
import { shouldRegisterServiceWorker, isNative } from './lib/platform';
import { APP_VERSION } from './lib/version';
import {
  getNativeBundleVersion,
  getNativeLoadMode,
  parseStoredPersistVersion,
  readLastSeenVersion,
  shouldBlockOfflineBundle,
  writeLastSeenVersion,
} from './lib/hybrid';
import './index.css';

/**
 * CRITICAL (production design, Phase 3):
 * Service workers are registered ONLY in the browser / PWA. The Android APK is
 * a LIVE Capacitor WebView loading https://evolve-habit-tracker-two.vercel.app.
 * If an SW registered there it would serve stale precached content and defeat
 * the whole "updates on next launch without reinstalling" design.
 */

// Initialize async parts (dynamic imports for code splitting)
async function initAsync() {
  // Web-only: Service worker registration with workbox-window
  if (shouldRegisterServiceWorker()) {
    const { registerSW } = await import('virtual:pwa-register');

    const updateSW = registerSW({
      immediate: true,
      onNeedRefresh: () => showUpdateToast(() => void updateSW(true)),
    });
  }

  // Native-only: Capacitor plugins and back button handler
  if (isNative()) {
    const { App: CapacitorApp } = await import('@capacitor/app');
    const { installBackButtonHandler } = await import('./lib/backButton');

    // Recompute "today" when the native app resumes (device slept past midnight).
    void CapacitorApp.addListener('resume', () => {
      useStore.getState().refreshDay();
    });

    /**
     * Android hardware back button (Phase 5). The handler lives in lib/backButton
     * and reads live UI state through the getters below, so no React re-render is
     * needed to keep it in sync. Installed on native only.
     */
    installBackButtonHandler({
      getModalOpen: () => window.__evolveModalOpen === true,
      closeModal: () => window.dispatchEvent(new Event('evolve:close-modal')),
      getTab: () => window.localStorage.getItem('evolve-tab') ?? 'today',
      goToToday: () => window.dispatchEvent(new Event('evolve:go-today')),
    });
  }
  // Notification permission is requested contextually instead of at launch:
  // when a habit reminder is first set (lib/reminders) or from the explicit
  // Settings → Notifications toggle. Scheduling paths never prompt.
}

// Start async initialization (non-blocking)
void initAsync();

function showUpdateToast(reload: () => void): void {
  if (document.getElementById('evolve-update-toast')) return;
  const el = document.createElement('div');
  el.id = 'evolve-update-toast';
  el.setAttribute('role', 'status');
  el.style.cssText =
    'position:fixed;left:50%;bottom:88px;transform:translateX(-50%);z-index:60;' +
    'display:flex;align-items:center;gap:12px;max-width:calc(100vw - 32px);' +
    'padding:10px 14px;border-radius:var(--r-xl);background:var(--surface-3);' +
    'border:1px solid var(--border);color:var(--text);' +
    'box-shadow:var(--shadow-lg);font:14px system-ui,sans-serif;';
  const label = document.createElement('span');
  label.textContent = 'A new version of Evolve is ready.';
  const button = document.createElement('button');
  button.className = 'btn btn-primary';
  button.style.minHeight = '36px';
  button.textContent = 'Reload';
  button.addEventListener('click', reload, { once: true });
  el.append(label, button);
  document.body.appendChild(el);
}

// Native UI bridge on window (see App.tsx). Exposed here so the back-button
// handler can read modal/tab state without importing React app internals.
declare global {
  interface Window {
    __evolveModalOpen?: boolean;
  }
}

// Apply the persisted theme BEFORE the first render: CSS variables and any
// render-time contrast colors (src/lib/color.ts) then see the right theme
// from the very first paint. App.tsx keeps the class in sync afterwards.
document.documentElement.classList.toggle(
  'light',
  (window.localStorage.getItem('evolve-theme') ?? 'light') === 'light',
);

/**
 * Hybrid skew guard: an offline bundled copy that is older than the data
 * written by a newer live version must not touch the store (its migrate()
 * would drop unknown fields). Block before React renders — nothing in the
 * app runs, so nothing can save. See src/lib/hybrid.ts.
 */
function offlineBundleTooOld(): boolean {
  return shouldBlockOfflineBundle({
    mode: getNativeLoadMode(),
    storedPersistVersion: parseStoredPersistVersion(
      (() => { try { return window.localStorage.getItem('evolve-store'); } catch { return null; } })(),
    ),
    supportedPersistVersion: STORE_PERSIST_VERSION,
    lastSeenVersion: readLastSeenVersion(),
    bundleVersion: getNativeBundleVersion(),
  });
}

function showBlockedOfflineScreen(): void {
  const el = document.createElement('div');
  el.setAttribute('role', 'alert');
  el.style.cssText =
    'position:fixed;inset:0;display:flex;align-items:center;justify-content:center;padding:24px;' +
    'background:var(--bg);color:var(--text);font:16px system-ui,sans-serif;text-align:center;';
  const card = document.createElement('div');
  card.style.cssText = 'max-width:420px;display:flex;flex-direction:column;gap:16px;align-items:center;';
  const text = document.createElement('p');
  text.textContent =
    'This offline copy of Evolve is older than your data. Connect to the internet and reopen Evolve to update — your data is untouched.';
  const button = document.createElement('button');
  button.className = 'btn btn-primary';
  button.textContent = 'Reconnect & reload';
  button.addEventListener('click', () => window.Android?.reloadLive?.(), { once: true });
  card.append(text, button);
  el.appendChild(card);
  document.body.appendChild(el);
}

const OFFLINE_BANNER_COLLAPSED_KEY = 'evolve-offline-banner-collapsed';

function showOfflineBanner(): void {
  if (document.getElementById('evolve-offline-banner')) return;
  const el = document.createElement('div');
  el.id = 'evolve-offline-banner';
  el.setAttribute('role', 'status');
  // Anchored bottom-right (above the tab bar) so it covers as little
  // content as possible; collapsible to a small "Offline" pill.
  el.style.cssText =
    'position:fixed;right:12px;bottom:88px;z-index:60;' +
    'display:flex;align-items:center;gap:12px;max-width:calc(100vw - 24px);' +
    'padding:10px 14px;border-radius:var(--r-xl);background:var(--surface-3);' +
    'border:1px solid var(--border);color:var(--text);' +
    'box-shadow:var(--shadow-lg);font:14px system-ui,sans-serif;';
  const label = document.createElement('span');
  label.textContent = "You're offline — using the bundled copy.";
  const button = document.createElement('button');
  button.className = 'btn btn-primary';
  button.style.minHeight = '36px';
  button.textContent = 'Reconnect';
  button.addEventListener('click', () => window.Android?.reloadLive?.(), { once: true });
  const toggle = document.createElement('button');
  toggle.className = 'btn btn-ghost';
  toggle.style.minHeight = '36px';
  toggle.style.padding = '0 10px';

  const setCollapsed = (collapsed: boolean) => {
    try {
      sessionStorage.setItem(OFFLINE_BANNER_COLLAPSED_KEY, collapsed ? '1' : '0');
    } catch {
      // Session storage unavailable — collapse lasts for this page only.
    }
    label.style.display = collapsed ? 'none' : '';
    button.style.display = collapsed ? 'none' : '';
    el.style.padding = collapsed ? '6px 10px' : '10px 14px';
    toggle.textContent = collapsed ? 'Offline' : '⌄';
    toggle.setAttribute('aria-expanded', String(!collapsed));
    toggle.setAttribute('aria-label', collapsed ? 'Expand offline banner' : 'Collapse offline banner');
  };
  const readCollapsed = (): boolean => {
    try {
      return sessionStorage.getItem(OFFLINE_BANNER_COLLAPSED_KEY) === '1';
    } catch {
      return toggle.textContent === 'Offline';
    }
  };
  toggle.addEventListener('click', () => setCollapsed(!readCollapsed()));

  el.append(label, button, toggle);
  document.body.appendChild(el);

  setCollapsed(readCollapsed());
}

if (offlineBundleTooOld()) {
  showBlockedOfflineScreen();
} else {
  // Normal startup: stamp the version that last saw this data (skew guard).
  writeLastSeenVersion(APP_VERSION);

  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <App />
    </React.StrictMode>,
  );

  if (getNativeLoadMode() === 'offline-fallback') {
    showOfflineBanner();
  }
}
