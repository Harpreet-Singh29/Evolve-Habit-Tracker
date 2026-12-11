import type { ReactNode } from 'react';
import { Icon, type IconName } from './ui';
import { isNative } from '../lib/platform';

export type Tab = 'today' | 'habits' | 'tasks' | 'stats' | 'settings';

const TABS: { id: Tab; label: string; icon: IconName }[] = [
  { id: 'today', label: 'Today', icon: 'today' },
  { id: 'habits', label: 'Habits', icon: 'habits' },
  { id: 'tasks', label: 'Tasks', icon: 'tasks' },
  { id: 'stats', label: 'Stats', icon: 'stats' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
];

export function Layout({
  tab,
  onTab,
  children,
  onKickStarter,
  isLoading = false,
}: {
  tab: Tab;
  onTab: (t: Tab) => void;
  children: ReactNode;
  onKickStarter: () => void;
  isLoading?: boolean;
}) {
  return (
    <div className="min-h-full lg:flex relative">
      {/* Loading overlay - shows launcher icon while app initializes */}
      {isLoading && (
        <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ background: 'var(--bg)' }}>
          <div className="flex flex-col items-center gap-4">
            <div className="w-24 h-24 rounded-2xl" style={{ 
              background: 'var(--surface)', 
              boxShadow: 'var(--shadow-lg)',
              backgroundImage: 'url("/icons/icon-192.png")',
              backgroundSize: 'cover',
              backgroundPosition: 'center',
              borderRadius: '16px'
            }} />
            <p className="text-lg font-bold" style={{ color: 'var(--text)' }}>Evolve</p>
          </div>
        </div>
      )}

      {/* Desktop sidebar (>=1024px) */}
      <aside className="hidden lg:flex lg:w-60 lg:flex-col lg:shrink-0 surface lg:border-r lg:border-b-0" style={{ background: 'var(--surface)' }}>
        <div className="flex items-center gap-3 px-5 py-6">
          {isNative() ? (
            <button onClick={onKickStarter} className="text-lg font-bold leading-tight tap" aria-label="Motivation">
              Evolve
            </button>
          ) : (
            <span className="text-lg font-bold leading-tight">Evolve</span>
          )}
          <div className="muted text-xs">Habit tracker</div>
        </div>
        <nav aria-label="Main navigation" className="flex flex-col gap-1 px-3 pt-6">
          {TABS.map((t) => (
            <button
              key={t.id}
              onClick={() => onTab(t.id)}
              className={`btn justify-start !px-3 ${tab === t.id ? '' : 'muted'}`}
              style={tab === t.id ? { background: 'var(--brand)', color: 'var(--brand-text)' } : undefined}
              aria-current={tab === t.id ? 'page' : undefined}
            >
              <Icon name={t.icon} />
              <span>{t.label}</span>
            </button>
          ))}
        </nav>
        <div className="mt-auto p-3">
          <p className="muted mt-3 px-2 text-[11px] leading-relaxed">
            Local-only · no account · no sync
          </p>
          <p className="muted mt-1 px-2 text-[11px] leading-relaxed">
            Keys 1–5 switch tabs · N new habit · T new task · Esc closes
          </p>
        </div>
      </aside>

      {/* Main content */}
      <main className="flex-1 pb-24 lg:pb-0">
        {/* Mobile header — Evolve button on Android, preserves spacing on web */}
        <header className="lg:hidden h-16 flex items-center px-4">
          {isNative() ? (
            <button onClick={onKickStarter} className="text-lg font-bold tap" aria-label="Motivation">
              Evolve
            </button>
          ) : (
            <span className="text-lg font-bold">Evolve</span>
          )}
        </header>
        <div className="mx-auto w-full max-w-2xl px-4 lg:max-w-4xl lg:px-8 lg:py-8">{children}</div>
      </main>

      {/* Mobile bottom tab bar */}
      <nav aria-label="Main navigation"
        className="fixed inset-x-0 bottom-0 z-40 flex lg:hidden"
        style={{ background: 'var(--surface-3)', borderTop: '1px solid var(--border)', paddingBottom: 'env(safe-area-inset-bottom)', boxShadow: 'var(--shadow-lg)' }}
      >
        {TABS.map((t) => (
          <button
            key={t.id}
            onClick={() => onTab(t.id)}
            className={`tap flex flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-medium ${tab === t.id ? '' : 'muted'}`}
            style={tab === t.id ? { color: 'var(--brand)' } : undefined}
            aria-current={tab === t.id ? 'page' : undefined}
          >
            <Icon name={t.icon} className="h-5 w-5" />
            <span>{t.label}</span>
          </button>
        ))}
      </nav>
    </div>
  );
}