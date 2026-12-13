import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../../store/useStore';
import { formatDate, getTodayLocal, monthLabel } from '../../lib/dates';
import { bestStreak, completionRate, currentStreak, heatmap } from '../../lib/streaks';
import { ensureContrast, habitFill } from '../../lib/color';
import { EmptyState, Icon, Modal, type IconName } from '../../components/ui';
import { resolveAdjutantDisplayTitle } from '../../lib/adjutant';

function Heatmap({ habitId }: { habitId: string }) {
  const habits = useStore((s) => s.habits);
  const entries = useStore((s) => s.entries);
  const h = habits.find((x) => x.id === habitId);
  const cells = useMemo(() => (h ? heatmap(h, entries, getTodayLocal(), 16) : []), [h, entries]);

  if (!h) return null;

  const fill = habitFill(h.color);

  return (
    <div className="overflow-x-auto">
      <div className="grid grid-flow-col grid-rows-7 gap-1" style={{ width: 'max-content' }}>
        {cells.map((c) => (
          <div
            key={c.date}
            title={`${c.date}${c.done ? ' · done' : c.scheduled ? ' · not done' : ''}`}
            className="h-4 w-4"
            style={{
              background: c.done ? fill : c.scheduled ? 'var(--border)' : 'transparent',
              borderRadius: 'var(--r-sm)',
              outline: c.date === getTodayLocal() ? '2px solid var(--text)' : 'none',
              outlineOffset: 1,
            }}
          />
        ))}
      </div>
      <div className="muted mt-2 flex items-center gap-2 text-xs">
        <span>Less</span>
        <span className="h-3 w-3" style={{ background: 'var(--border)', borderRadius: 'var(--r-xs)' }} />
        <span className="h-3 w-3" style={{ background: fill, opacity: 0.5, borderRadius: 'var(--r-xs)' }} />
        <span className="h-3 w-3" style={{ background: fill, borderRadius: 'var(--r-xs)' }} />
        <span>More</span>
        <span className="ml-auto">Last 16 weeks</span>
      </div>
    </div>
  );
}

export function AdjutantPopup({ open, onClose, outstandingAdjutantRestrictions, privileges, onAtone }: {
  open: boolean;
  onClose: () => void;
  outstandingAdjutantRestrictions: { id: string; title: string; count: number; sourceItemType: 'habit' | 'task'; sourceItemName: string }[];
  privileges: number;
  onAtone: (id: string) => void;
}) {
  const [pendingAtoneId, setPendingAtoneId] = useState<string | null>(null);
  if (!open) return null;

  const confirmAtone = () => {
    if (pendingAtoneId) onAtone(pendingAtoneId);
    setPendingAtoneId(null);
  };

  return (
    <>
    <Modal open={open} onClose={onClose} title="Outstanding Adjutant restrictions">
      <div className="flex flex-col gap-3 max-h-[60vh] overflow-y-auto">
        {outstandingAdjutantRestrictions.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-3 py-8 text-center">
            <div className="control p-4" style={{ borderRadius: 'var(--r-xl)' }}>
              <span style={{ color: 'var(--success)' }}>
                <Icon name="check" className="h-8 w-8" />
              </span>
            </div>
            <h3 className="font-semibold">No outstanding Adjutant restrictions</h3>
            <p className="muted max-w-sm text-sm">Great job! You're all caught up.</p>
          </div>
        ) : (
          <>
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <span className="control px-3 py-1 rounded-full text-sm font-semibold" style={{ background: 'var(--brand)', color: 'var(--brand-text)' }}>
                  Privileges: {privileges}/2
                </span>
              </div>
            </div>
            <div className="flex flex-col gap-2">
              {outstandingAdjutantRestrictions.map((r) => (
                <div key={r.id} className="card flex items-center justify-between gap-3 animate-fade">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{r.title}</div>
                    <div className="muted text-xs flex items-center gap-2">
                      <span className="flex items-center gap-1">
                        <Icon name={r.sourceItemType === 'habit' ? 'habits' : 'tasks'} className="h-3 w-3" />
                        {r.sourceItemName}
                      </span>
                      {r.count > 1 && (
                        <span className="font-medium" style={{ color: 'var(--brand)' }}>×{r.count}</span>
                      )}
                    </div>
                  </div>
                  <button
                    className="btn btn-primary flex-shrink-0"
                    onClick={() => setPendingAtoneId(r.id)}
                    style={{ minWidth: '80px' }}
                  >
                    Atone
                  </button>
                </div>
              ))}
            </div>
          </>
        )}
      </div>
    </Modal>
    <Modal open={pendingAtoneId !== null} onClose={() => setPendingAtoneId(null)} title="Adjutant">
      <p className="mb-4">Morally It's a</p>
      <div className="flex gap-2">
        <button className="btn btn-ghost flex-1" onClick={() => setPendingAtoneId(null)}>Lie</button>
        <button className="btn btn-primary flex-1" onClick={confirmAtone}>Truth</button>
      </div>
    </Modal>
    </>
  );
}

function stripAdjutantParam() {
  const params = new URLSearchParams(window.location.search);
  if (!params.has('adjutant')) return;
  params.delete('adjutant');
  const query = params.toString();
  window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`);
}

export function StatsView() {
  const habits = useStore((s) => s.habits);
  const entries = useStore((s) => s.entries);
  const active = habits.filter((h) => !h.archived);
  const [selected, setSelected] = useState<string | null>(null);
  const today = getTodayLocal();
  const outstandingAdjutantRestrictions = useStore((s) => s.outstandingAdjutantRestrictions);
  const adjutantTitles = useStore((s) => s.adjutantTitles);
  const privileges = useStore((s) => s.privileges);
  const atoneAdjutantRestriction = useStore((s) => s.atoneAdjutantRestriction);
  // Home-screen widget chip deep link (?tab=stats&adjutant=1) opens the
  // existing popup via its initial state; the effect below strips the
  // one-shot parameter so remounts/rerenders don't reopen it.
  const [adjutantPopupOpen, setAdjutantPopupOpen] = useState(
    () => new URLSearchParams(window.location.search).get('adjutant') === '1',
  );

  useEffect(() => {
    stripAdjutantParam();
  }, []);

  // Widget chip tap while Stats is already mounted (App.tsx dispatches this
  // from Capacitor's appUrlOpen event; see the cold-start path above).
  useEffect(() => {
    const onOpenAdjutant = () => {
      setAdjutantPopupOpen(true);
      stripAdjutantParam();
    };
    window.addEventListener('evolve:open-adjutant', onOpenAdjutant);
    return () => window.removeEventListener('evolve:open-adjutant', onOpenAdjutant);
  }, []);

  const bestOverall = active.reduce((m, h) => Math.max(m, bestStreak(h, entries)), 0);

  const handleAtone = (id: string) => {
    atoneAdjutantRestriction(id);
    // Keep popup open
  };

  const adjutantPopup = (
    <AdjutantPopup
      open={adjutantPopupOpen}
      onClose={() => setAdjutantPopupOpen(false)}
      outstandingAdjutantRestrictions={outstandingAdjutantRestrictions.map(r => ({
        id: r.id,
        title: resolveAdjutantDisplayTitle(r, adjutantTitles),
        count: r.count,
        sourceItemType: r.sourceItemType,
        sourceItemName: r.sourceItemName,
      }))}
      privileges={privileges}
      onAtone={handleAtone}
    />
  );

  if (active.length === 0) {
    return (
      <>
        <EmptyState icon="stats" title="No stats yet" hint="Track a few days and your streaks will appear here." />
        {adjutantPopup}
      </>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-bold">Stats</h1>
        <p className="muted text-sm">Your progress, kept on this device</p>
      </div>

      <div className="grid grid-cols-3 gap-3">
        {([
          { label: 'Habits', value: active.length, icon: 'habits' as IconName | undefined, emoji: undefined as string | undefined, onClick: undefined as (() => void) | undefined },
          { label: 'Adjutant', value: outstandingAdjutantRestrictions.reduce((sum, r) => sum + r.count, 0), icon: undefined as IconName | undefined, emoji: '💀' as string | undefined, onClick: () => setAdjutantPopupOpen(true) as (() => void) | undefined },
          { label: 'Best streak', value: bestOverall, icon: 'flame' as IconName | undefined, emoji: undefined as string | undefined, onClick: undefined as (() => void) | undefined },
        ]).map((s) => (
          <div
            key={s.label}
            className={`card flex flex-col items-center gap-1 py-4 text-center ${s.onClick ? 'tap cursor-pointer active:scale-[0.98]' : ''}`}
            onClick={s.onClick}
            role={s.onClick ? 'button' : undefined}
            tabIndex={s.onClick ? 0 : undefined}
            onKeyDown={s.onClick ? (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); s.onClick?.(); }} : undefined}
          >
            {s.emoji ? (
              <span aria-hidden="true" className="text-xl leading-none">{s.emoji}</span>
            ) : s.icon ? (
              <Icon name={s.icon} className="h-5 w-5 muted" />
            ) : null}
            <div className="text-2xl font-bold">{s.value}</div>
            <div className="muted text-[11px]">{s.label}</div>
          </div>
        ))}
      </div>

      <div className="card">
        <h2 className="mb-3 font-semibold">Completion rates</h2>
        <div className="flex flex-col gap-3">
          {active.map((h) => {
            const rate = Math.round(completionRate(h, entries, today) * 100);
            return (
              <button key={h.id} onClick={() => setSelected(selected === h.id ? null : h.id)} className="text-left control w-full px-4 py-3 rounded-xl text-left transition" style={{ textAlign: 'left' }}>
                <div className="mb-1 flex items-center gap-2 text-sm">
                  <span>{h.icon}</span>
                  <span className="flex-1 truncate">{h.name}</span>
                  <span className="muted">{rate}%</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full" style={{ background: 'var(--border)' }}>
                  <div className="h-full rounded-full" style={{ width: `${rate}%`, background: habitFill(h.color) }} />
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {selected && (
        <div className="card animate-fade">
          <div className="mb-1 flex items-center justify-between">
            <h2 className="font-semibold">{active.find((h) => h.id === selected)?.name}</h2>
            <button className="tap btn-ghost !px-2" onClick={() => setSelected(null)} aria-label="Close"><Icon name="close" /></button>
          </div>
          <p className="muted mb-3 text-xs">
            Current streak {currentStreak(active.find((h) => h.id === selected)!, entries)} · month of {monthLabel(today)}
          </p>
          <Heatmap habitId={selected} />
        </div>
      )}

      {!selected && (
        <div className="card">
          <h2 className="mb-2 font-semibold">Streaks</h2>
          <div className="flex flex-col divide-y" style={{ borderColor: 'var(--border)' }}>
            {active.map((h) => (
              <div key={h.id} className="flex items-center gap-3 py-2" style={{ borderColor: 'var(--border)' }}>
                <span className="text-lg">{h.icon}</span>
                <span className="flex-1 truncate text-sm">{h.name}</span>
                <span className="muted text-xs">best {bestStreak(h, entries)}</span>
                <span className="flex items-center gap-1 text-sm font-semibold" style={{ color: ensureContrast(h.color) }}>
                  <Icon name="flame" className="h-4 w-4" /> {currentStreak(h, entries)}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      <p className="muted text-center text-xs">
        {formatDate(today, { month: 'long', year: 'numeric' })} · data stays local
      </p>

      {adjutantPopup}
    </div>
  );
}