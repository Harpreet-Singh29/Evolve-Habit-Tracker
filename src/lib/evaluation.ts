import { useStore } from '../store/useStore';
import { getTodayLocal, addDays, latestEvaluableDate, evaluationCutoffForDate } from './dates';

/**
 * Adjutant catch-up evaluation.
 *
 * A date becomes evaluable at 23:00 local that day. Catch-up (on app
 * open/resume, and via the in-app timer when the app is open across 23:00)
 * evaluates every due date after `lastEvaluatedDate`, in order, stopping
 * at the latest evaluable date. Days missed while the app was closed are
 * caught up at the next open with the same cutoff — before 23:00, today
 * is never evaluated.
 *
 * Pause: while paused, catch-up is a no-op and paused days are never
 * marked evaluated. Toggling pause OFF jumps `lastEvaluatedDate` past
 * the paused period (see togglePauseAdjutant), so paused days are
 * skipped permanently rather than evaluated retroactively.
 */
export function runCatchUpEvaluation(now: Date = new Date()): void {
  const { lastEvaluatedDate, pauseAdjutant, evaluateAdjutantForDate } = useStore.getState();
  if (pauseAdjutant) {
    return;
  }

  const latest = latestEvaluableDate(now);

  let startDate: string;
  if (lastEvaluatedDate === null) {
    // First run — evaluate from the earliest habit/task creation date.
    const { habits, tasks } = useStore.getState();
    let earliestDate = latest;
    for (const habit of habits) {
      if (habit.createdAt < earliestDate) earliestDate = habit.createdAt;
    }
    for (const task of tasks) {
      if (task.createdAt < earliestDate) earliestDate = task.createdAt;
    }
    startDate = earliestDate;
  } else {
    startDate = addDays(lastEvaluatedDate, 1);
  }

  if (startDate > latest) return;

  let currentDate = startDate;
  let guard = 0;
  while (currentDate <= latest && guard < 3650) {
    evaluateAdjutantForDate(currentDate, now);
    currentDate = addDays(currentDate, 1);
    guard++;
  }
}

/**
 * In-app timer: fires catch-up shortly after the next 23:00 cutoff and
 * reschedules itself daily. Only matters while the app stays open across
 * 23:00; resume handlers cover the suspended case. Returns a stop fn.
 */
let dailyTimer: ReturnType<typeof setTimeout> | null = null;

export function startDailyEvaluationTimer(): () => void {
  const stop = () => {
    if (dailyTimer !== null) {
      clearTimeout(dailyTimer);
      dailyTimer = null;
    }
  };
  stop();
  const schedule = () => {
    const now = new Date();
    const today = getTodayLocal(now);
    let nextCutoff = evaluationCutoffForDate(today).getTime() + 1000;
    if (nextCutoff <= now.getTime()) {
      nextCutoff = evaluationCutoffForDate(addDays(today, 1)).getTime() + 1000;
    }
    dailyTimer = setTimeout(() => {
      dailyTimer = null;
      runCatchUpEvaluation();
      schedule();
    }, Math.max(0, nextCutoff - now.getTime()));
  };
  schedule();
  return stop;
}

/** Initializes the evaluation system on app load (legacy helper, unused). */
export function initializeEvaluation(): void {
  const { lastEvaluatedDate, habits, tasks } = useStore.getState();

  if (lastEvaluatedDate === null && (habits.length > 0 || tasks.length > 0)) {
    const today = getTodayLocal();
    const yesterday = addDays(today, -1);
    useStore.getState().evaluateAdjutantForDate(yesterday);
  }
}
