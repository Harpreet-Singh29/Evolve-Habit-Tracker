import { useRef, useState, useEffect, useCallback } from 'react';
import { useStore } from '../../store/useStore';
import { downloadBackup, parseBackup } from '../../lib/backup';
import { isNative } from '../../lib/platform';
import { getNativeLoadMode } from '../../lib/hybrid';
import { APP_VERSION } from '../../lib/version';
import { Icon } from '../../components/ui';
import { KickStarterSettings } from './KickStarterSettings';
import { NotificationSettings } from './NotificationSettings';

interface UpdateCheckResult {
  hasUpdate: boolean;
  error?: string;
  latestVersion?: string;
  downloadUrl?: string;
  currentVersion?: string;
}

interface UpdateInfo {
  checking: boolean;
  available: boolean;
  currentVersion: string;
  latestVersion: string;
  downloadUrl?: string;
  error?: string;
}

export function SettingsView({
  theme,
  onToggleTheme,
}: {
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
}) {
  const habits = useStore((s) => s.habits);
  const entries = useStore((s) => s.entries);
  const tasks = useStore((s) => s.tasks);
  const toBackup = useStore((s) => s.toBackup);
  const replaceAll = useStore((s) => s.replaceAll);
  const clearAll = useStore((s) => s.clearAll);
  const adjutantTitles = useStore((s) => s.adjutantTitles);
  const addAdjutantTitle = useStore((s) => s.addAdjutantTitle);
  const updateAdjutantTitle = useStore((s) => s.updateAdjutantTitle);
  const deleteAdjutantTitle = useStore((s) => s.deleteAdjutantTitle);
  const pauseAdjutant = useStore((s) => s.pauseAdjutant);
  const togglePauseAdjutant = useStore((s) => s.togglePauseAdjutant);
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState<{ text: string; ok: boolean } | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const callbackIdRef = useRef(0);
  const [newAdjutantTitle, setNewAdjutantTitle] = useState('');
  const [editingAdjutantId, setEditingAdjutantId] = useState<string | null>(null);
  const [editingAdjutantTitle, setEditingAdjutantTitle] = useState('');

  const flash = useCallback((text: string, ok = true) => {
    setMsg({ text, ok });
    window.setTimeout(() => setMsg(null), 3500);
  }, []);

  const onImport = async (file: File | undefined) => {
    if (!file) return;
    try {
      const data = parseBackup(await file.text());
      replaceAll(data);
      const ksCount = data.kickStarters?.length ?? 0;
      const rtCount = data.adjutantTitles?.length ?? 0;
      const orCount = data.outstandingAdjutantRestrictions?.length ?? 0;
      flash(`Imported ${data.habits.length} habits, ${data.entries.length} check-ins, ${data.tasks.length} tasks${ksCount ? `, ${ksCount} kick starter${ksCount !== 1 ? 's' : ''}` : ''}${rtCount ? `, ${rtCount} Adjutant title${rtCount !== 1 ? 's' : ''}` : ''}${orCount ? `, ${orCount} outstanding Adjutant restriction${orCount !== 1 ? 's' : ''}` : ''}.`);
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Import failed.', false);
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  // Initialize native update callback handler
  useEffect(() => {
    if (!isNative()) return;

    // Set up callback registry on window
    const win = window as Window & { AndroidUpdateCallbacks?: Record<string, (result: UpdateCheckResult) => void> };
    win.AndroidUpdateCallbacks = win.AndroidUpdateCallbacks || {};

    // Cleanup on unmount
    return () => {
      // Note: We don't clear the registry as other components might use it
    };
  }, []);

  const handleCheckUpdates = useCallback(() => {
    if (!isNative() || !window.Android?.checkForUpdates) {
      setUpdateInfo({
        checking: false,
        available: false,
        currentVersion: APP_VERSION,
        latestVersion: '',
        error: 'Native update check not available (running in browser?)'
      });
      return;
    }

    const callbackId = `updateCheck_${Date.now()}_${++callbackIdRef.current}`;
    
    // Register callback
    const win = window as Window & { AndroidUpdateCallbacks?: Record<string, (result: UpdateCheckResult) => void> };
    win.AndroidUpdateCallbacks![callbackId] = (result: UpdateCheckResult) => {
      delete win.AndroidUpdateCallbacks![callbackId];
      
      if (result.error === 'already_latest') {
        setUpdateInfo({
          checking: false,
          available: false,
          currentVersion: result.currentVersion || APP_VERSION,
          latestVersion: result.latestVersion || APP_VERSION,
          error: undefined
        });
      } else if (result.error) {
        setUpdateInfo({
          checking: false,
          available: false,
          currentVersion: result.currentVersion || APP_VERSION,
          latestVersion: '',
          error: result.error
        });
      } else {
        setUpdateInfo({
          checking: false,
          available: result.hasUpdate === true,
          currentVersion: result.currentVersion || APP_VERSION,
          latestVersion: result.latestVersion || '',
          downloadUrl: result.downloadUrl,
          error: undefined
        });
      }
    };

    setUpdateInfo({
      checking: true,
      available: false,
      currentVersion: '',
      latestVersion: ''
    });

    // Get current version from native
    const currentVersion = window.Android.getCurrentVersion?.() || APP_VERSION;
    
    setUpdateInfo(prev => prev ? { ...prev, currentVersion, checking: true } : {
      checking: true,
      available: false,
      currentVersion,
      latestVersion: ''
    });

    // Call native checkForUpdates
    window.Android.checkForUpdates(callbackId);
  }, []);

  const handleGetUpdate = useCallback(() => {
    const url = updateInfo?.downloadUrl;
    if (!url) {
      flash('No download URL available', false);
      return;
    }
    // The native installer was removed in v0.2.8: Play Protect blocks APKs
    // that download and install their own updates. Hand off to the browser,
    // where the user downloads the APK and installs it like any sideload.
    if (isNative() && window.Android?.openInBrowser) {
      window.Android.openInBrowser(url);
    } else {
      window.open(url, '_blank', 'noopener');
    }
    flash('Opening the release page in your browser. Install the APK when the download finishes.');
  }, [updateInfo, flash]);

  const handleAddAdjutantTitle = () => {
    const title = newAdjutantTitle.trim();
    if (!title) return;
    try {
      addAdjutantTitle(title);
      setNewAdjutantTitle('');
      flash('Restriction added.');
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Failed to add Adjutant restriction.', false);
    }
  };

  const handleSaveAdjutantTitle = (id: string) => {
    const title = editingAdjutantTitle.trim();
    if (!title) return;
    try {
      updateAdjutantTitle(id, title);
      setEditingAdjutantId(null);
      setEditingAdjutantTitle('');
      flash('Restriction updated.');
    } catch (err) {
      flash(err instanceof Error ? err.message : 'Failed to update Adjutant restriction.', false);
    }
  };

  const handleDeleteAdjutantTitle = (id: string) => {
    deleteAdjutantTitle(id);
    flash('Restriction deleted.');
  };

  const handleTogglePauseAdjutant = (enabled: boolean) => {
    togglePauseAdjutant(enabled);
    flash(enabled ? 'Adjutant stopped.' : 'Adjutant working.');
  };

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold">Settings</h1>
        <p className="muted text-sm">Evolve · local-first habit tracker</p>
      </div>

      {msg && (
        <div className="card animate-fade text-sm" style={{ borderColor: msg.ok ? 'var(--brand)' : 'var(--danger)' }}>
          {msg.text}
        </div>
      )}

      {/* Appearance */}
      <section className="card">
        <h2 className="mb-3 font-semibold">Appearance</h2>
        <button onClick={onToggleTheme} className="btn btn-ghost w-full justify-between">
          <span className="flex items-center gap-2"><Icon name={theme === 'dark' ? 'sun' : 'moon'} /> Theme</span>
          <span className="muted text-sm">{theme === 'dark' ? 'Dark' : 'Light'}</span>
        </button>
      </section>

      {/* Notifications — permission, exact alarms, test probe */}
      <NotificationSettings flash={flash} />

      {/* Backup — the only bridge between the two local stores */}
      <section className="card">
        <h2 className="font-semibold">Your data</h2>
        <p className="muted mt-1 text-sm">
          Everything stays on this device in local storage. There is no account, no sync and no server.
          Because the browser and the Android app use separate storage, use export/import to move data
          between them.
        </p>
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn btn-primary flex-1" onClick={() => downloadBackup(toBackup())} disabled={habits.length === 0 && entries.length === 0 && tasks.length === 0}>
            <Icon name="download" /> Export JSON
          </button>
          <button className="btn btn-ghost flex-1" onClick={() => fileRef.current?.click()}>
            <Icon name="upload" /> Import JSON
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => onImport(e.target.files?.[0])}
          />
        </div>
        <p className="muted mt-2 text-xs">Import replaces the current data on this device.</p>
      </section>

      {/* Adjutant */}
      <section className="card">
        <h2 className="mb-3 font-semibold">Adjutant</h2>

        {/* Pause Adjutant Toggle */}
        <div className="mb-4 flex items-center justify-between">
          <div>
            <p className="font-medium">Pause</p>
          </div>
          <button
            className="tap flex items-center gap-2 px-4 py-2.5 transition font-medium"
            onClick={() => handleTogglePauseAdjutant(!pauseAdjutant)}
            style={{
              minWidth: '100px',
              borderRadius: 'var(--r-xl)',
              background: pauseAdjutant ? 'var(--brand)' : 'var(--surface-3)',
              color: pauseAdjutant ? 'var(--brand-text)' : 'var(--text)',
              border: pauseAdjutant ? '1px solid transparent' : '1px solid var(--border-strong)',
              boxShadow: 'var(--shadow-sm)',
            }}
          >
            {pauseAdjutant ? (
              <>
                <Icon name="check" className="h-4 w-4" />
                <span>Stopped</span>
              </>
            ) : (
              <>
                <Icon name="play" className="h-4 w-4" />
                <span>Working</span>
              </>
            )}
          </button>
        </div>

        {/* Restrictions */}
        <div className="mb-4">
          <div className="flex items-center justify-between mb-2">
            <h3 className="font-medium">Restrictions</h3>
            <span className="muted text-xs">{adjutantTitles.length} restriction{adjutantTitles.length !== 1 ? 's' : ''}</span>
          </div>
          
          {/* Add new Adjutant restriction */}
          <div className="flex gap-2 mb-3">
            <input
              type="text"
              value={newAdjutantTitle}
              onChange={(e) => setNewAdjutantTitle(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleAddAdjutantTitle()}
              placeholder="Add a restriction (max 200 chars)"
              className="flex-1 input"
              maxLength={200}
            />
            <button className="btn btn-primary" onClick={handleAddAdjutantTitle} disabled={!newAdjutantTitle.trim()}>
              <Icon name="plus" className="h-4 w-4" />
            </button>
          </div>

          {/* List of restrictions */}
          {adjutantTitles.length === 0 ? (
            <p className="muted text-sm text-center py-4">No restrictions yet. Add one above to get started.</p>
          ) : (
            <div className="flex flex-col gap-2 max-h-60 overflow-y-auto">
              {adjutantTitles.map((rt) => {
                const isEditing = editingAdjutantId === rt.id;
                return (
                  <div key={rt.id} className="card flex items-center gap-2 animate-fade">
                    {isEditing ? (
                      <>
                        <input
                          type="text"
                          value={editingAdjutantTitle}
                          onChange={(e) => setEditingAdjutantTitle(e.target.value)}
                          onKeyDown={(e) => e.key === 'Enter' && handleSaveAdjutantTitle(rt.id)}
                          onBlur={() => handleSaveAdjutantTitle(rt.id)}
                          className="flex-1 input"
                          maxLength={200}
                          autoFocus
                        />
                        <button className="btn btn-ghost !px-2" onClick={() => setEditingAdjutantId(null)} aria-label="Cancel">
                          <Icon name="close" />
                        </button>
                      </>
                    ) : (
                      <>
                        <span className="flex-1 truncate">{rt.title}</span>
                        <button className="btn btn-ghost !px-2" onClick={() => { setEditingAdjutantId(rt.id); setEditingAdjutantTitle(rt.title); }} aria-label={`Edit ${rt.title}`}>
                          <Icon name="edit" className="h-4 w-4" />
                        </button>
                        <button className="btn btn-ghost !px-2" style={{ color: 'var(--danger)' }} onClick={() => handleDeleteAdjutantTitle(rt.id)} aria-label={`Delete ${rt.title}`}>
                          <Icon name="trash" className="h-4 w-4" />
                        </button>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      {/* Kick Starter — APK only */}
      {isNative() && <KickStarterSettings />}

      {/* App Updates — APK only. In a browser the web app updates itself from
          the deployed site, so there is nothing to check here. */}
      {isNative() && (
      <section className="card">
        <h2 className="mb-3 font-semibold">App Updates</h2>
        <p className="muted mt-1 text-sm">
          Check for native Android app updates. The web version updates automatically on each launch.
        </p>
        
        <div className="mt-4 flex flex-wrap gap-2">
          <button 
            className="btn btn-primary flex-1" 
            onClick={handleCheckUpdates}
            disabled={updateInfo?.checking}
          >
            <Icon name={updateInfo?.checking ? 'loader' : 'refresh-cw'} className={updateInfo?.checking ? 'h-4 w-4 animate-spin' : 'h-4 w-4'} />
            {updateInfo?.checking ? 'Checking...' : 'Check for Updates'}
          </button>
        </div>

        {updateInfo && !updateInfo.checking && (
          <div className="mt-3 p-3 rounded" style={{ background: 'var(--control)' }}>
            <p className="text-sm">
              <strong>Current:</strong> v{updateInfo.currentVersion}
              {updateInfo.latestVersion && (
                <>
                  <span className="mx-2">→</span>
                  <strong>Latest:</strong> v{updateInfo.latestVersion}
                </>
              )}
            </p>
            {updateInfo.error && updateInfo.error !== 'already_latest' && (
              <p className="text-sm mt-1" style={{ color: 'var(--danger)' }}>Error: {updateInfo.error}</p>
            )}
            {updateInfo.available && updateInfo.downloadUrl && (
              <>
                <button className="btn btn-primary mt-2 w-full" onClick={handleGetUpdate}>
                  <Icon name="download" /> Get v{updateInfo.latestVersion} in browser
                </button>
                <p className="muted mt-2 text-xs leading-relaxed">
                  Opens the APK download in your browser. When it finishes, tap the file to install
                  it — apps don't self-install updates anymore, because Google Play Protect blocks
                  APKs that download and install their own updates.
                </p>
              </>
            )}
            {!updateInfo.available && !updateInfo.error && (
              <p className="text-sm mt-1" style={{ color: 'var(--success)' }}>✓ You're on the latest version!</p>
            )}
            {updateInfo.error === 'already_latest' && (
              <p className="text-sm mt-1" style={{ color: 'var(--success)' }}>✓ You're on the latest version (v{updateInfo.latestVersion})</p>
            )}
          </div>
        )}
      </section>
      )}

      {/* Privacy */}
      <section className="card">
        <h2 className="mb-2 font-semibold">Privacy</h2>
        <ul className="muted flex flex-col gap-1 text-sm">
          <li>• No habit data ever leaves your device.</li>
          <li>• No sign-in, no accounts, no authentication.</li>
          <li>• No analytics, tracking or third-party scripts.</li>
          <li>{isNative()
            ? getNativeLoadMode() === 'offline-fallback'
              ? '• Running inside the Android app (offline bundled copy).'
              : '• Running inside the Android app (live version).'
            : '• Running in a browser.'}</li>
        </ul>
      </section>

      {/* Danger zone */}
      <section className="card" style={{ borderColor: confirmClear ? 'var(--danger)' : undefined }}>
        <h2 className="mb-2 font-semibold">Clear all data</h2>
        <p className="muted mb-3 text-sm">Permanently removes every habit and check-in on this device. Export a backup first.</p>
        <button
          className="btn btn-ghost w-full"
          style={{ color: 'var(--danger)' }}
          onClick={() => {
            if (confirmClear) { clearAll(); setConfirmClear(false); flash('All data cleared.'); }
            else setConfirmClear(true);
          }}
        >
          <Icon name="trash" />
          {confirmClear ? 'Tap again to confirm — this cannot be undone' : 'Clear all data'}
        </button>
      </section>

      <p className="muted text-center text-xs">Evolve v{APP_VERSION} · {habits.length} habits · {entries.length} check-ins</p>
    </div>
  );
}
