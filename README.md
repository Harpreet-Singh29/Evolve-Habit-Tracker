# Evolve

A local-first habit tracker. One **Android APK** plus a **browser/PWA**, both
serving the same app — with **no account, no sync, no sign-in, no analytics and
no backend**. Your habits never leave your device.

- **Web / PWA:** <https://evolve-habit-tracker-two.vercel.app>
- **Android APK (stable download):**
  <https://github.com/Harpreet-Singh29/Evolve-Habit-Tracker/releases/latest/download/Evolve.apk>
- **Source:** <https://github.com/Harpreet-Singh29/Evolve-Habit-Tracker> (public)

> 📌 A local master plan records every decision, risk and phase. Consult and
> update it **before** making changes — note it is never committed to the
> public repo.

---

## How it works (the update model)

| Surface | Loads from | Data lives in | Offline? |
|---------|-----------|---------------|----------|
| Browser / PWA | Vercel site | Browser `localStorage` | Yes (service worker) |
| Android `Evolve.apk` | The **same Vercel site**, live, on every launch when online; a **bundled copy** (same origin) when offline | WebView `localStorage` (one store for both modes) | Yes — bundled snapshot from APK release |

The APK is a **hybrid Capacitor WebView** whose `server.url` points at the locked
production origin. Online, it loads the live site exactly as before. Offline
(no validated network at launch, or the live load fails), the native shell
(`HybridFallbackClient`) intercepts requests for the locked origin and serves
the bundled web copy from `assets/public/` **under the same origin**, so both
modes share one `localStorage` and no data is stranded. It registers **no
service worker** in either mode. This means:

- **Web content** (features, UI, fixes) pushed to `main` reaches **both** the
  browser and the installed APK the **next time the app is opened online** — no
  reinstall, no new release needed.
- **Offline**, the APK opens the bundled snapshot taken when that APK was
  built. Habit check-offs made offline are in the same store and visible the
  next time the app loads live.
- The **APK binary** only needs a new tag + sideload when the **native shell**
  itself changes (Capacitor plugins, `applicationId`, `capacitor.config.ts`,
  including the origin, signing/Gradle config, or to refresh the bundled
  offline snapshot).

Two honest caveats (accepted by design): the offline snapshot can lag the live
site until a new APK is installed (a version-skew guard blocks an old bundle
from touching data written by a newer live version). And `server.url` is a
dev-oriented Capacitor feature — fine for **sideloading**, but such a wrapped
site would be rejected by the Play Store (not a target here).

---

## ⚠️ The production origin is LOCKED — do not change

`https://evolve-habit-tracker-two.vercel.app` is baked into
`capacitor.config.ts` → into the committed `android/` project → into the
installed APK. Consequences:

- Changing the domain will **never** reach already-installed APKs (no reinstall
  = no new config).
- The WebView's `localStorage` is keyed to that origin, so switching domains
  would **strand existing habit data** under the old origin.

Keep the Vercel project `evolve-habit-tracker-two` and its production domain.
A custom domain, if ever wanted, should be a **browser-only alias**. Changing
`capacitor.config.ts` requires `npm run cap:sync`, a commit of `android/`, and a
**new tagged APK release**.

---

## Two separate datasets

Chrome and Android WebView use separate browser profiles. Even though both load
the same origin, they do **not** share `localStorage`. A habit checked off in
the browser will **not** appear in the APK, and vice versa.

**Export / Import JSON** (Settings → Your data) is the only bridge between the
two stores. Export a backup file from one surface and import it into the other.
Import **replaces** the current data on that device, so export first if you want
to keep it.

---

## Local development

Requirements: **Node ≥ 22** (Capacitor 8 minimum), npm, Git. (JDK 21 / Android
SDK are only needed to build the APK — see below.)

```bash
npm install
npm run dev          # http://localhost:5173
```

Quality gates (must all pass before pushing / releasing):

```bash
npm run typecheck    # tsc --noEmit
npm test             # vitest (pure date/streak logic, incl. DST boundaries)
npm run lint         # eslint
npm run build        # typecheck + vite build + PWA service worker -> dist/
```

Regenerate PWA/launcher icons after changing `scripts/gen-icons.mjs`:

```bash
npm run icons        # writes public/icons/*.png + icon.svg
```

Capacitor commands:

```bash
npm run cap:sync     # build web + copy web bundle/config/plugins to android/
                     # + verify the hybrid bundle (scripts/verify-hybrid-bundle.mjs)
npm run cap:verify   # re-verify the copied bundle without rebuilding
npm run cap:open     # open android/ in Android Studio
```

> **Hybrid bundle:** `cap:sync` copies `dist/` into
> `android/app/src/main/assets/public/` — that copy is the APK's **offline
> fallback** and *is* shipped in the APK. It is **generated output and stays
> gitignored** (regenerated by `cap:sync` locally and by release CI from the
> tagged source; keep `assets/capacitor.config.json` and
> `assets/capacitor.plugins.json` committed). A Gradle guard
> (`verifyHybridBundle`) fails `assembleDebug`/`assembleRelease` with a clear
> message if the bundle is missing — run `npm run cap:sync` first.

---

## Deployment

- **Vercel** is connected to the GitHub repo. Production = `main`, previews on
  PRs, build command `npm run build`, output `dist`. `vercel.json` sets the SPA
  rewrite, `no-cache` on `sw.js` / `index.html`, immutable caching for
  `/assets/*`, and security headers.
- Pushing to `main` deploys the web app automatically. That is also how the
  installed APK picks up new content.
- **CI** (`.github/workflows/ci.yml`) runs lint, typecheck, tests and the web
  build on every push/PR to `main`, and fails if any signing material is
  committed.

### First-time setup (one-off, done by the repo owner)

1. ✅ **Done** — Delete leftover Vercel projects from earlier domain attempts;
   keep **only** `evolve-habit-tracker-two` connected to the repo
   (Production Branch = `main`). All other projects removed and confirmed.
2. Generate a release keystore **once** and back it up **outside the repo**:
   ```bash
   keytool -genkeypair -v -keystore release.keystore -alias <alias> \
     -keyalg RSA -keysize 2048 -validity 10000
   ```
   Losing it means **no APK updates ever** (the app ID must stay signed by the
   same key).
3. Add four GitHub **Secrets** (Settings → Secrets and variables → Actions):
   `KEYSTORE_BASE64` (base64 of the `.keystore` file), `KEYSTORE_PASSWORD`,
   `KEY_ALIAS`, `KEY_PASSWORD`. **Never commit these** — the repo is public.
   Enable secret scanning / push protection.
4. Decide/finalize the `applicationId` (`com.harpreetsingh29.habittracker` by
   default) **before** the first install — it is immutable afterwards.

---

## Cutting a release (new APK binary)

A new APK is **only** needed when the native shell changes. For ordinary web
changes, just push to `main` — no release required.

```bash
# ensure the native config + hybrid bundle are synced (bundle stays
# gitignored; release CI regenerates it from the tag)
npm run cap:sync
npm run check:version   # package.json version must match gradle versionName
git add -A && git commit -m "chore: sync native shell"

git tag v0.4.0
git push origin main --tags
```

`.github/workflows/release.yml` then: sets up JDK 21 → decodes the keystore from
secrets → `./gradlew assembleRelease` → renames the output to the exact,
case-sensitive **`Evolve.apk`** → publishes a GitHub Release. The stable URL
`.../releases/latest/download/Evolve.apk` never changes because the asset
filename contains **no version number**.

---

## Installing the APK

1. Download [`Evolve.apk`](https://github.com/Harpreet-Singh29/Evolve-Habit-Tracker/releases/latest/download/Evolve.apk)
   on an Android device (or from the Settings → Get Evolve screen in the app).
2. Enable **Install from unknown sources** when prompted, then install.
3. Open **Evolve**. Online it loads the live site; offline it opens the
   bundled copy from when the APK was built (same data store either way).
   Habit data is stored locally on the device.

For local verification with the Android SDK + `adb`:

```bash
npm run cap:sync   # bundle must exist locally first (Gradle guard enforces)
cd android && ./gradlew assembleRelease   # needs JDK 21 + Android SDK
adb install -r ../Evolve.apk
```

### The acceptance test (the whole design hinges on this)

1. Install `Evolve.apk`, open it, note the current UI.
2. Push a small change to `main` and wait for the Vercel deploy.
3. **Reopen** the installed APK — **without reinstalling** — and confirm the
   change appears.
4. Confirm the APK registers **no service worker** (the browser PWA does).
5. **Offline check:** enable airplane mode, force-stop and reopen the APK.
   The bundled copy should load ("You're offline" banner); check off a habit,
   disable airplane mode, reopen — the check-off is still there (same store).
   Settings → Privacy shows "(offline bundled copy)" while offline.

---

## Privacy

- No habit data ever leaves the device.
- No sign-in, no accounts, no authentication.
- No analytics, tracking, or third-party scripts/fonts/CDNs.
- The **only** network traffic is loading the app's code from the locked Vercel
  origin.
- The app fetches **code**, never your **data**.

---

## Tech stack

Vite + React + TypeScript + Tailwind CSS · Zustand (`persist`, versioned +
`migrate`) · Vitest · `vite-plugin-pwa` (browser only) · Capacitor 8 (hybrid
Android WebView shell: live origin + bundled offline fallback) · GitHub
Actions (CI + signed releases).

Per-habit reminder times (`Habit.reminder`, "HH:mm") are supported: the habit
form has an optional time picker, and the next 31 days of due occurrences are
pre-scheduled as native local notifications (in-page timers on web, so web
reminders fire only while the tab is open), re-synced whenever habits or
check-ins change. After the 23:00 evaluation, a single undone-items summary is
posted once per day if anything due that day remains. Notification permission
and Android exact alarms are managed in **Settings → Notifications** (which
also has a test-notification button); scheduling itself never prompts.
Reminders that arrive late on aggressive battery savers (Xiaomi, Samsung…)
usually need Evolve exempted from battery optimisation in system settings.

---

## License / ownership

Public repository, owner `Harpreet-Singh29`. Full plan, risks, phases and
changelog are recorded in the local master plan file.

## Feature: x/week day selection

In the habit form, the **x / week** schedule supports an optional set of weekday
chips (the same M T W T F S S chips used by the **Days** schedule). Selecting
days scopes the habit to those days: it appears in **Today** only on the chosen
weekdays, while the weekly target still counts distinct completions in the
current week. With no days selected, the habit behaves as "any day counts" and
is shown every day (this keeps older saved habits and backups compatible).

Guardrails in the form: you cannot select more days than the weekly target, and
an inline hint appears when the target exceeds the number of selected days (the
goal is then impossible to reach in one week).

## Feature: Adjutant (restriction & privilege system)

The **Adjutant** evaluates each day at **23:00 local time** (on next app open
if the app was closed then; on Android a self-rescheduling 23:00 notification
is scheduled when notification permission is granted — enable it in
Settings → Notifications). Before 23:00, today is never evaluated.

- **Habits** are evaluated only from their `createdAt` day onward, and
  `timesPerWeek` habits only on their **selected days** (the form now
  requires selecting days; older no-days weekly habits are shown in Today as
  before but are not Adjutant-evaluated).
- **Tasks** are evaluated from their creation day; an overdue task is
  re-evaluated daily but can cause at most **10 restrictions in its lifetime**
  (privilege consumption is not capped by this).
- Per miss: consume a privilege (max 2 banked) if available, else assign a
  random Adjutant restriction title (max 10 outstanding units). Perfect days
  with at least one eligible item earn a privilege. Pausing the Adjutant
  skips days permanently (no retroactive evaluation) and earns nothing.
- Renaming a title updates outstanding/future restrictions to the new name;
  already-atoned records keep the name from when they were atoned.
- Atoning asks "Morally It's a" — **Truth** atones one unit, **Lie** does
  nothing. Everything stays on-device; no account or server is involved.
