import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { useStore } from './store/useStore';
import { shouldRegisterServiceWorker, isNative } from './lib/platform';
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

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);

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

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>,
);
