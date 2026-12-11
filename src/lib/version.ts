/**
 * The app's human-facing version. Single source of truth: package.json.
 * Importing it here keeps the Settings footer and the update-checker's web
 * fallbacks in sync automatically.
 *
 * android/app/build.gradle `versionName` must still be bumped manually to
 * match whenever a release tag is cut — scripts/check-version.mjs (run in
 * CI) fails the build if package.json and gradle drift apart. The APK reads
 * its real version from BuildConfig via the native bridge.
 */
import pkg from '../../package.json';

export const APP_VERSION: string = pkg.version;
