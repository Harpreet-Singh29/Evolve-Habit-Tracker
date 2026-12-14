## Summary of Current Codebase (Evolve Habit Tracker)

### Data Models (src/types.ts)
- **Habit**: id, name, icon, color, schedule (daily/weekdays/timesPerWeek), reminder?, createdAt, archived
- **Entry**: habitId, date (YYYY-MM-DD local), done, completedAt (ISO for audit only)
- **Task**: id, title, dueDate (YYYY-MM-DD local), dueTime? (HH:mm), done, createdAt, completedAt (ISO)
- **Backup**: app, version, exportedAt, habits[], entries[], tasks[], kickStarters[]

### Storage (src/store/useStore.ts)
- Zustand persist middleware → localStorage
- State: habits[], entries[], tasks[], kickStarters[], dayKey (today)
- Persisted across app launches; separate per platform (browser vs Android Capacitor)
- Version 1 migrate function exists for future schema changes
- Key actions: addHabit, updateHabit, archiveHabit, deleteHabit, toggleEntry, setEntry, addTask, updateTask, deleteTask, toggleTask

### Scheduling Logic (src/lib/streaks.ts)
- `isScheduledOn(habit, date)`: returns true if habit is due on that date
  - daily → always; weekdays → specific days; timesPerWeek → if days list present
- `currentStreak(habit, entries, today)`: consecutive scheduled days completed
- `bestStreak(habit, entries)`: longest consecutive in history
- `completionRate(...)`: fraction of scheduled days completed
- `weeklyProgress`, `weeklyTarget`

### Daily Rendering (src/features/habits/TodayView.tsx)
- **Scheduled habits**: `isHabitDueToday(habit, today)` → habits filtered via `isScheduledOn` + done-check via entries
- **Tasks due today**: `t.dueDate === today && !t.done`
- **Progress bar**: 
  - totalItems = scheduledHabitsCount + todayTasksCount + doneTodayTasksCount
  - completedItems = completedHabitsCount + doneTodayTasksCount
  - shows % complete
- **Habit buttons**: `toggleEntry(h.id, today)` — toggles done status, adds/removes Entry record
- **Task buttons**: `toggleTask(t.id)` — flips the `done` boolean on the task itself
- **Empty states** for when nothing is due today

### Android Dynamic Icon (AndroidManifest.xml + App.tsx)
- Two icon states: Default (all complete or nothing due) and Attention (incomplete due today)
- Driven by `computeIconState()` which counts incomplete items among scheduled habits + tasks due today
- Uses `window.Android.updateIconState(state)` native bridge

### Adjutant system (restriction/privilege engine)
- Daily 23:00 evaluation (catch-up on open): misses consume privileges (max 2) or assign random Adjutant restrictions (max 10 outstanding; max 10 lifetime per task); perfect eligible days earn privileges
- Settings manages Adjutant titles + pause; Stats shows outstanding Adjutant restrictions with Atone ("Morally It's a" Truth/Lie)
- No external APIs or backend — entirely local-first
- Notifications: per-habit `reminder?: string` times (next 31 days pre-scheduled), daily 23:00 Adjutant evaluation (cron-scheduled), once-a-day undone summary after evaluation; permission + exact alarms managed in Settings → Notifications (lib/notifications.ts, lib/reminders.ts)
- Backup/export exists via JSON (backup.ts, v2)

### Key UI touchpoints
- **Today tab**: Shows habits + tasks due daily, progress bar
- **Habits tab**: List of all habits with edit/archive/delete
- **Tasks tab**: List of all tasks with filter (today/upcoming/overdue/all), week agenda view
- **Settings**: Export/import backup, theme toggle, app updates (APK only), kick starter (APK only)
- **Dynamic Android icon**: Shows attention state when any habit/task due today is incomplete

### Things that will need changes for the new system
1. *(Implemented)* Store state slices: Adjutant titles, outstanding restrictions, privileges, evaluation events
2. *(Implemented)* Miss detection runs at the 23:00 cutoff (catch-up on open)
3. *(Implemented)* Settings Adjutant section + Stats Adjutant popup with atone confirmation
4. *(Implemented)* Widget is a fixed 2x2 semicircle progress gauge (WOFL heading, remaining count, "`<n>` 💀 to atone" chip) using theme-resolved PNG frames, driven by the v2 completed/total payload with legacy fallback; privileges are no longer shown in the widget (see contest.txt §17–18)
5. Streak logic unchanged — privilege use does not repair streaks
