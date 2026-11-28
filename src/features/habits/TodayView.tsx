import { useMemo, useState, useCallback, useEffect } from 'react';
import { useStore } from '../../store/useStore';
import { formatDate, getTodayLocal } from '../../lib/dates';
import { isScheduledOn } from '../../lib/streaks';
import { habitFill, readableTextColor } from '../../lib/color';
import { EmptyState, Icon, KickStarterModal } from '../../components/ui';
import { isNative } from '../../lib/platform';
import type { KickStarterSource } from '../../types';

export function TodayView({ onAdd, onAddTask }: { onAdd: () => void; onAddTask: () => void }) {
  const habits = useStore((s) => s.habits);
  const entries = useStore((s) => s.entries);
  const tasks = useStore((s) => s.tasks);
  const dayKey = useStore((s) => s.dayKey);
  const toggleEntry = useStore((s) => s.toggleEntry);
  const toggleTask = useStore((s) => s.toggleTask);
  const getRandomKickStarter = useStore((s) => s.getRandomKickStarter);

  const today = dayKey || getTodayLocal();
  const active = useMemo(() => habits.filter((h) => !h.archived), [habits]);
  const scheduled = useMemo(
    () => active.filter((h) => isScheduledOn(h, today)),
    [active, today],
  );

  const todayTasks = useMemo(
    () => tasks.filter((t) => t.dueDate === today && !t.done),
    [tasks, today],
  );
  const doneTodayTasks = useMemo(
    () => tasks.filter((t) => t.dueDate === today && t.done),
    [tasks, today],
  );

  // Kick Starter state
  const [kickStarterOpen, setKickStarterOpen] = useState(false);
  
  // Initialize selectedSource from sessionStorage on first render
  const [selectedSource, setSelectedSource] = useState<KickStarterSource | null>(() => {
    if (!isNative()) return null;
    const sessionKey = 'evolve-kickstarter-session';
    const sourceId = sessionStorage.getItem(sessionKey);
    if (sourceId) {
      const sources = useStore.getState().kickStarters;
      const saved = sources.find((s) => s.id === sourceId);
      if (saved) return saved;
    }
    const random = getRandomKickStarter();
    if (random) {
      sessionStorage.setItem(sessionKey, random.id);
      return random;
    }
    return null;
  });

  const handleKickStarter = useCallback(() => {
    if (!isNative()) return;
    const random = getRandomKickStarter();
    if (!random) {
      // Navigate to settings or show toast
      alert('No motivation sources saved. Go to Settings → Kick Starter to add some.');
      return;
    }
    setSelectedSource(random);
    sessionStorage.setItem('evolve-kickstarter-session', random.id);
    setKickStarterOpen(true);
  }, [getRandomKickStarter]);

  // Listen for global kick-starter event (triggered by Evolve header button)
  useEffect(() => {
    const onKickStarter = () => handleKickStarter();
    window.addEventListener('evolve:kick-starter', onKickStarter);
    return () => window.removeEventListener('evolve:kick-starter', onKickStarter);
  }, [handleKickStarter]);

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">Today</h1>
          <p className="muted text-sm">{formatDate(today, { weekday: 'long', month: 'long', day: 'numeric' })}</p>
        </div>
        <div className="flex items-center gap-2">
          <button className="btn btn-ghost" onClick={onAddTask}><Icon name="plus" className="h-5 w-5" /> Add task</button>
        </div>
      </div>

      {/* Daily Progress Bar */}
      {(() => {
        const totalItems = scheduled.length + todayTasks.length + doneTodayTasks.length;
        const completedHabits = scheduled.filter((h) => entries.some((e) => e.habitId === h.id && e.date === today && e.done)).length;
        const completedItems = completedHabits + doneTodayTasks.length;
        const progressPercent = totalItems > 0 ? Math.round((completedItems / totalItems) * 100) : 0;
        
        return (
          <div className="card">
            <div className="flex items-center justify-between mb-2">
              <span className="font-medium">Daily progress</span>
              <span className="muted text-sm">{completedItems}/{totalItems} {progressPercent}%</span>
            </div>
            <div className="h-3 overflow-hidden rounded-full" style={{ background: 'var(--border)' }}>
              <div 
                className="h-full rounded-full transition-all duration-300" 
                style={{ width: `${progressPercent}%`, background: 'var(--brand)' }}
              />
            </div>
          </div>
        );
      })()}

      {/* Habits */}
      {(active.length > 0 || todayTasks.length > 0 || doneTodayTasks.length > 0) ? (
        <div className="flex flex-col gap-3">
          {/* Habits section */}
          {scheduled.length > 0 && (
            <>
              <div className="flex items-center justify-between text-sm mb-2">
                <span className="font-medium">Habits</span>
              </div>
              {scheduled.map((h) => {
                const done = entries.some((e) => e.habitId === h.id && e.date === today && e.done);
                // Solid fill: must stay visible on this theme's card surface.
                const fill = habitFill(h.color);
                return (
                  <button
                    key={h.id}
                    onClick={() => toggleEntry(h.id, today)}
                    className="card flex w-full items-center gap-4 text-left transition active:scale-[0.99] animate-fade control-pressed"
                    style={done ? { borderColor: fill, boxShadow: '0 0 0 2px ' + fill + '40' } : undefined}
                  >
                    <div className="grid h-12 w-12 shrink-0 place-items-center text-2xl" style={{ background: `${fill}22`, borderRadius: 'var(--r-lg)' }}>
                      {h.icon}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className={`truncate font-semibold ${done ? 'line-through muted' : ''}`}>{h.name}</div>
                      <div className="muted text-xs">
                        {h.schedule.type === 'daily' ? 'Every day' : 'Selected days'}
                      </div>
                    </div>
                    <div
                      className="tap grid h-10 w-10 shrink-0 place-items-center rounded-full"
                      style={{
                        background: done ? fill : 'var(--surface-2)',
                        color: done ? readableTextColor(fill) : 'var(--muted)',
                        border: done ? 'none' : '2px solid var(--border-strong)',
                      }}
                    >
                      {done && <Icon name="check" className="h-6 w-6 animate-pop" />}
                    </div>
                  </button>
                );
              })}
            </>
          )}

          {/* Tasks due today */}
          {(todayTasks.length > 0 || doneTodayTasks.length > 0) && (
            <>
              <div className="flex items-center justify-between text-sm mb-2">
                <span className="font-medium">Tasks</span>
              </div>
              {todayTasks.map((t) => (
                <button
                  key={t.id}
                  onClick={() => toggleTask(t.id)}
                  className="card flex w-full items-center gap-4 text-left transition active:scale-[0.99] animate-fade control-pressed"
                >
                  <div className="grid h-12 w-12 shrink-0 place-items-center text-2xl" style={{ background: 'var(--surface-2)', borderRadius: 'var(--r-lg)' }}>
                    <Icon name="tasks" className="h-6 w-6 muted" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold">{t.title}</div>
                    {t.dueTime && <div className="muted text-xs flex items-center gap-1"><Icon name="calendar" className="h-3 w-3" /> {t.dueTime}</div>}
                  </div>
                  <div
                    className="tap grid h-10 w-10 shrink-0 place-items-center rounded-full"
                    style={{
                      background: 'var(--surface-2)',
                      color: 'var(--muted)',
                      border: '2px solid var(--border-strong)',
                    }}
                  />
                </button>
              ))}
              {doneTodayTasks.map((t) => (
                <button
                  key={t.id}
                  onClick={() => toggleTask(t.id)}
                  className="card flex w-full items-center gap-4 text-left transition active:scale-[0.99] animate-fade control-pressed opacity-90"
                >
                  <div className="grid h-12 w-12 shrink-0 place-items-center text-2xl" style={{ background: 'var(--brand)', borderRadius: 'var(--r-lg)' }}>
                    <div style={{ color: 'var(--brand-text)' }}><Icon name="tasks" className="h-6 w-6" /></div>
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-semibold line-through muted">{t.title}</div>
                    {t.dueTime && <div className="muted text-xs flex items-center gap-1"><Icon name="calendar" className="h-3 w-3" /> {t.dueTime}</div>}
                  </div>
                  <div
                    className="tap grid h-10 w-10 shrink-0 place-items-center rounded-full"
                    style={{
                      background: 'var(--brand)',
                      color: 'var(--brand-text)',
                      border: 'none',
                    }}
                  >
                    <Icon name="check" className="h-6 w-6" />
                  </div>
                </button>
              ))}
            </>
          )}

          {(active.length === 0 && todayTasks.length === 0 && doneTodayTasks.length === 0) && (
            <EmptyState
              icon="habits"
              title="Nothing scheduled today"
              hint="Add a habit or task to see it here."
              action={<button className="btn btn-primary mt-2" onClick={onAdd}><Icon name="plus" /> Add a habit</button>}
            />
          )}
        </div>
      ) : (
        <EmptyState
          icon="habits"
          title="No habits yet"
          hint="Add your first habit to see it here. Everything stays on this device."
          action={<button className="btn btn-primary mt-2" onClick={onAdd}><Icon name="plus" /> Add a habit</button>}
        />
      )}
      <KickStarterModal open={kickStarterOpen} onClose={() => setKickStarterOpen(false)} source={selectedSource} />
    </div>
  );
}