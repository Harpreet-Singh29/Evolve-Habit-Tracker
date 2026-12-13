import { useCallback, useEffect, useReducer, useRef, useState, Suspense, lazy } from 'react';
import type { Habit, KickStarterSource, Task } from './types';
import { useStore } from './store/useStore';
import { Layout, type Tab } from './components/Layout';
import { HabitForm, type HabitDraft } from './features/habits/HabitForm';
import { TaskForm, type TaskDraft } from './features/habits/TaskForm';
import { TodayView } from './features/habits/TodayView';
import { HabitsView } from './features/habits/HabitsView';
import { TasksView } from './features/habits/TasksView';
import { KickStarterModal } from './components/ui';
import { runCatchUpEvaluation, startDailyEvaluationTimer } from './lib/evaluation';
import { scheduleDailyEvaluationNotification, scheduleUndoneNotification } from './lib/notifications';
import { ensureReminderPermission, syncHabitReminders, syncHabitRemindersSoon } from './lib/reminders';

// Code-split non-critical views to reduce initial bundle size
const StatsView = lazy(() => import('./features/stats/StatsView').then(m => ({ default: m.StatsView })));
const SettingsView = lazy(() => import('./features/settings/SettingsView').then(m => ({ default: m.SettingsView })));

// Detect if running in Capacitor Android WebView
const isAndroidWebView = () => {
  return typeof window !== 'undefined' && 'Capacitor' in window && 
         (window as Window & { Capacitor?: { getPlatform?: () => string } }).Capacitor?.getPlatform?.() === 'android';
};

// Extend Window interface for native bridge
declare global {
  interface Window {
    Android?: {
      setAppTheme: (theme: 'dark' | 'light') => void;
      exportBackup: (json: string, filename: string) => void;
      // Update check only: the app never downloads or installs APKs itself
      // (Play Protect flags self-updating APKs). Updates open in the browser.
      getCurrentVersion: () => string;
      getCurrentVersionCode: () => number;
      checkForUpdates: (callbackId: string) => void;
      openInBrowser: (url: string) => void;
      updateIconState: (state: string) => void;
      saveWidgetData: (json: string) => void;
      // Hybrid offline fallback (see HybridFallbackClient.java)
      getLoadMode: () => string;
      getBundleVersion: () => string;
      reloadLive: () => void;
    };
    EvolveNative?: {
      requestIconUpdate: () => void;
    };
    Capacitor?: {
      getPlatform: () => string;
    };
    AndroidUpdateCallbacks?: Record<string, (result: UpdateCheckResult) => void>;
  }
}

interface UpdateCheckResult {
  hasUpdate: boolean;
  error?: string;
  latestVersion?: string;
  downloadUrl?: string;
  currentVersion?: string;
}

const TAB_KEYS: Record<string, Tab> = {
  '1': 'today', '2': 'habits', '3': 'tasks', '4': 'stats', '5': 'settings',
};

function initialTab(): Tab {
  const params = new URLSearchParams(window.location.search);
  if (params.has('new')) return 'habits';
  // Deep links (e.g. home-screen widget ?tab=stats) win over the saved tab.
  const tabParam = params.get('tab');
  if (tabParam === 'today' || tabParam === 'habits' || tabParam === 'tasks' || tabParam === 'stats' || tabParam === 'settings') return tabParam;
  const saved = window.localStorage.getItem('evolve-tab');
  if (saved === 'today' || saved === 'habits' || saved === 'tasks' || saved === 'stats' || saved === 'settings') return saved;
  return 'today';
}

export default function App() {
  const [tab, setTabState] = useState<Tab>(initialTab);
  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    (window.localStorage.getItem('evolve-theme') as 'dark' | 'light') ?? 'light',
  );
  const [habitFormOpen, setHabitFormOpen] = useState(() => new URLSearchParams(window.location.search).has('new'));
  const [taskFormOpen, setTaskFormOpen] = useState(false);
  const [editingHabit, setEditingHabit] = useState<Habit | null>(null);
  const [editingTask, setEditingTask] = useState<Task | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  // Hide loading after first render
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial loading state
    setIsLoading(false);
  }, []);

  const addHabit = useStore((s) => s.addHabit);
  const updateHabit = useStore((s) => s.updateHabit);
  const addTask = useStore((s) => s.addTask);
  const updateTask = useStore((s) => s.updateTask);
  const refreshDay = useStore((s) => s.refreshDay);

  const setTab = useCallback((t: Tab) => {
    setTabState(t);
    window.localStorage.setItem('evolve-tab', t);
  }, []);

  const closeHabitForm = useCallback(() => {
    setHabitFormOpen(false);
    setEditingHabit(null);
  }, []);

  const closeTaskForm = useCallback(() => {
    setTaskFormOpen(false);
    setEditingTask(null);
  }, []);

  const openNewHabit = useCallback(() => { setEditingHabit(null); setHabitFormOpen(true); }, []);
  const openEditHabit = useCallback((h: Habit) => { setEditingHabit(h); setHabitFormOpen(true); }, []);
  const openNewTask = useCallback(() => { setEditingTask(null); setTaskFormOpen(true); }, []);
  const openTasksTab = useCallback(() => { setTab('tasks'); }, [setTab]);

  // Kick Starter modal lives at App level so the Evolve header button works
  // from every tab (previously only Today had the listener/modal mounted).
  const [kickStarterOpen, setKickStarterOpen] = useState(false);
  const [kickStarterSource, setKickStarterSource] = useState<KickStarterSource | null>(null);

  const handleKickStarter = useCallback(() => {
    if (!isAndroidWebView()) return;
    const random = useStore.getState().getRandomKickStarter();
    if (!random) {
      alert('No motivation sources saved. Go to Settings → Kick Starter to add some.');
      return;
    }
    setKickStarterSource(random);
    try {
      sessionStorage.setItem('evolve-kickstarter-session', random.id);
    } catch {
      // Session storage unavailable — selection just won't persist.
    }
    setKickStarterOpen(true);
  }, []);

  // Native Android bridge for dynamic icon
  const computeAndUpdateIconRef = useRef<() => void>(() => {});

  const computeAndUpdateIcon = useCallback(() => {
    const state = useStore.getState().computeIconState();
    
    // Call native Android if available
    if (isAndroidWebView() && window.Android) {
      window.Android.updateIconState(state);
    }
  }, []);

  // Push widget data to native Android
  const pushWidgetData = useCallback(() => {
    if (!isAndroidWebView() || !window.Android?.saveWidgetData) return;
    const { getTodayProgress, getOutstandingAdjutantRestrictionCount } = useStore.getState();
    const { completedHabits, remainingHabits, totalHabits } = getTodayProgress();
    const restrictionsToAton = getOutstandingAdjutantRestrictionCount();
    const privileges = useStore.getState().privileges;
    const json = JSON.stringify({
      completedHabits,
      remainingHabits,
      totalHabits,
      restrictionsToAton,
      // Legacy fields retained for rollback/one-release compatibility.
      undoneCount: remainingHabits,
      outstandingCount: restrictionsToAton,
      privilegeCount: privileges,
    });
    window.Android.saveWidgetData(json);
  }, []);

  // Initialize native bridge and update icon on store changes
  useEffect(() => {
    if (!isAndroidWebView()) return;

    // Update ref and expose for native-to-web calls
    computeAndUpdateIconRef.current = computeAndUpdateIcon;
    window.EvolveNative = {
      requestIconUpdate: () => computeAndUpdateIconRef.current(),
    };

    // Initial computation
    computeAndUpdateIcon();
    pushWidgetData();

    // Subscribe to store changes; only recompute when a slice the
    // icon/widget depend on actually changed (prev-state compare).
    const unsubscribe = useStore.subscribe((state, prev) => {
      const relevantChanged =
        state.habits !== prev.habits ||
        state.entries !== prev.entries ||
        state.tasks !== prev.tasks ||
        state.outstandingAdjutantRestrictions !== prev.outstandingAdjutantRestrictions ||
        state.privileges !== prev.privileges;
      if (relevantChanged) {
        computeAndUpdateIcon();
        pushWidgetData();
      }
    });

    return unsubscribe;
  }, [computeAndUpdateIcon, pushWidgetData]);

  // Update icon on app resume / visibility change (date may have changed)
  useEffect(() => {
    if (!isAndroidWebView()) return;
    
    const onVisibilityChange = () => {
      if (!document.hidden) {
        computeAndUpdateIcon();
        pushWidgetData();
      }
    };

    const onFocus = () => {
      computeAndUpdateIcon();
      pushWidgetData();
    };
    
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('focus', onFocus);
    
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('focus', onFocus);
    };
  }, [computeAndUpdateIcon, pushWidgetData]);

  // Theme
  // lib/color.ts computes some text colors at render time from the <html>
  // class, which this effect sets after render. Refresh once more now that
  // the class matches the theme so those colors are never one render behind.
  const [, refreshComputedColors] = useReducer((n: number) => n + 1, 0);
  useEffect(() => {
    document.documentElement.classList.toggle('light', theme === 'light');
    window.localStorage.setItem('evolve-theme', theme);
    if (isAndroidWebView() && window.Android?.setAppTheme) {
      window.Android.setAppTheme(theme);
    }
    refreshComputedColors();
  }, [theme]);

  // Expose modal state to the native back-button handler (lib/backButton.ts).
  useEffect(() => {
    window.__evolveModalOpen = habitFormOpen || taskFormOpen;
    return () => { window.__evolveModalOpen = false; };
  }, [habitFormOpen, taskFormOpen]);

  // Native back button: close an open modal, or return to the Today tab.
  useEffect(() => {
    const onClose = () => { closeHabitForm(); closeTaskForm(); };
    const onToday = () => setTab('today');
    window.addEventListener('evolve:close-modal', onClose);
    window.addEventListener('evolve:go-today', onToday);
    return () => {
      window.removeEventListener('evolve:close-modal', onClose);
      window.removeEventListener('evolve:go-today', onToday);
    };
  }, [closeHabitForm, closeTaskForm, setTab]);

  // Home-screen widget deep links while the app is already running: Capacitor
  // delivers them as appUrlOpen instead of reloading, so route them here.
  // Cold starts are already handled by initialTab() + StatsView's adjutant
  // param; when Stats isn't mounted yet, putting the URL in history lets its
  // lazy initial state open the popup, and the event covers the mounted case.
  useEffect(() => {
    if (!isAndroidWebView()) return;
    let cancelled = false;
    let handle: { remove: () => Promise<void> } | undefined;
    void import('@capacitor/app')
      .then(({ App: CapacitorApp }) => CapacitorApp.addListener('appUrlOpen', ({ url }) => {
        try {
          const parsed = new URL(url);
          const tabParam = parsed.searchParams.get('tab');
          if (tabParam !== 'today' && tabParam !== 'habits' && tabParam !== 'tasks' && tabParam !== 'stats' && tabParam !== 'settings') return;
          const openAdjutant = parsed.searchParams.get('adjutant') === '1';
          if (openAdjutant) {
            try {
              window.history.replaceState({}, '', `${parsed.pathname}${parsed.search}${parsed.hash}`);
            } catch {
              // Keep the current URL; navigation below still applies.
            }
          }
          setTab(tabParam);
          if (openAdjutant) window.dispatchEvent(new Event('evolve:open-adjutant'));
        } catch {
          return;
        }
      }))
      .then((h) => {
        if (cancelled) void h.remove();
        else handle = h;
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
      void handle?.remove();
    };
  }, [setTab]);

  // Keyboard shortcuts for desktop: 1-4 switch tabs, N adds a habit, T adds a task,
  // Esc closes the form. Ignored while typing in an input/textarea/contenteditable.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const typing = target && (
        target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.isContentEditable
      );
      if (e.key === 'Escape' && (habitFormOpen || taskFormOpen)) { closeHabitForm(); closeTaskForm(); return; }
      if (typing) return;
      if (TAB_KEYS[e.key]) { setTab(TAB_KEYS[e.key]); return; }
      if (e.key.toLowerCase() === 'n') { e.preventDefault(); openNewHabit(); }
      if (e.key.toLowerCase() === 't') { e.preventDefault(); openNewTask(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [habitFormOpen, taskFormOpen, closeHabitForm, closeTaskForm, openNewHabit, openNewTask, setTab]);

  // Recompute "today" when the device wakes / tab regains focus (slept across midnight)
  useEffect(() => {
    const onResume = () => refreshDay();
    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('focus', onResume);
    // Capacitor app resume is also handled here via the App plugin in main.tsx.
    return () => {
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('focus', onResume);
    };
  }, [refreshDay]);

  const saveHabit = (draft: HabitDraft) => {
    if (editingHabit) updateHabit(editingHabit.id, draft);
    else addHabit(draft);
    // Ask for notification permission in the context of the user setting a
    // reminder (previously requested blanket at launch in main.tsx).
    if (draft.reminder) {
      void ensureReminderPermission().then((granted) => {
        if (granted) void scheduleDailyEvaluationNotification();
      });
    }
    closeHabitForm();
    // Clear the ?new=1 query so a refresh doesn't reopen the form.
    if (window.location.search) window.history.replaceState({}, '', window.location.pathname);
  };

  const saveTask = (draft: TaskDraft) => {
    if (editingTask) updateTask(editingTask.id, draft);
    else addTask({ title: draft.title, dueDate: draft.dueDate, dueTime: draft.dueTime, done: false });
    closeTaskForm();
  };

  // Run catch-up evaluation on app mount and on resume/visibility change,
  // plus an in-app timer that fires shortly after each 23:00 cutoff.
  useEffect(() => {
    // Initial evaluation
    runCatchUpEvaluation();
    const stopDailyTimer = startDailyEvaluationTimer();
    
    // Check for undone items after evaluation and notify
    const checkAndNotify = () => {
      const undoneCount = useStore.getState().getUndoneCount();
      if (undoneCount > 0) {
        void scheduleUndoneNotification(undoneCount);
      }
    };
    
    // Evaluation is synchronous; the short delay just lets state settle.
    const pendingTimeouts = new Set<number>();
    const scheduleCheck = () => {
      const id = window.setTimeout(() => {
        pendingTimeouts.delete(id);
        checkAndNotify();
      }, 100);
      pendingTimeouts.add(id);
    };
    scheduleCheck();

    const onResume = () => {
      runCatchUpEvaluation();
      scheduleCheck();
    };

    document.addEventListener('visibilitychange', onResume);
    window.addEventListener('focus', onResume);

    return () => {
      stopDailyTimer();
      for (const id of pendingTimeouts) window.clearTimeout(id);
      pendingTimeouts.clear();
      document.removeEventListener('visibilitychange', onResume);
      window.removeEventListener('focus', onResume);
    };
  }, []);

  // Keep per-habit reminder notifications reconciled with habits/entries:
  // initial sync (also reschedules after reboot/next-day), then debounced
  // re-sync whenever habits or check-ins change.
  useEffect(() => {
    void syncHabitReminders();
    // Idempotent: (re)schedules the daily 23:00 evaluation notification
    // whenever permission is already granted; never prompts here.
    void scheduleDailyEvaluationNotification();
    const unsubscribe = useStore.subscribe((state, prev) => {
      if (state.habits !== prev.habits || state.entries !== prev.entries) {
        syncHabitRemindersSoon();
      }
    });
    return unsubscribe;
  }, []);

  return (
    <>
      <Layout tab={tab} onTab={setTab} onKickStarter={handleKickStarter} isLoading={isLoading}>
        {tab === 'today' && <TodayView onAdd={openNewHabit} onAddTask={openTasksTab} />}
        {tab === 'habits' && <HabitsView onAdd={openNewHabit} onEdit={openEditHabit} />}
        {tab === 'tasks' && <TasksView />}
        {tab === 'stats' && (
          <Suspense fallback={null}>
            <StatsView />
          </Suspense>
        )}
        {tab === 'settings' && (
          <Suspense fallback={null}>
            <SettingsView theme={theme} onToggleTheme={() => setTheme((t) => (t === 'dark' ? 'light' : 'dark'))} />
          </Suspense>
        )}
      </Layout>
      <HabitForm open={habitFormOpen} onClose={closeHabitForm} onSave={saveHabit} initial={editingHabit} />
      <TaskForm open={taskFormOpen} onClose={closeTaskForm} onSave={saveTask} initial={editingTask} />
      <KickStarterModal open={kickStarterOpen} onClose={() => setKickStarterOpen(false)} source={kickStarterSource} />
    </>
  );
}
