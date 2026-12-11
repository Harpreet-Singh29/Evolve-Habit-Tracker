/**
 * Verifies the hybrid offline bundle copied into the Android shell by
 * `npx cap sync android` (run as part of `npm run cap:sync` and in release CI).
 *
 * Checks:
 *  - android/app/src/main/assets/public/index.html exists (bundle copied)
 *  - every /assets/* file referenced by index.html exists in the bundle
 *  - the generated capacitor config still points at the LOCKED origin
 *  - writes bundle-meta.json {version, persistVersion, builtAt} into the
 *    bundle; the native shell reads the version from it in offline mode
 *
 * The bundle directory is generated output: it stays gitignored and is
 * produced fresh by cap:sync / release CI from the tagged source.
 */
import { existsSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const LOCKED_HOST = 'evolve-habit-tracker-two.vercel.app';

function fail(msg) {
  console.error(`[evolve] hybrid bundle verification FAILED: ${msg}`);
  process.exit(1);
}

const publicDir = join(root, 'android/app/src/main/assets/public');
const indexPath = join(publicDir, 'index.html');
if (!existsSync(indexPath)) {
  fail('missing android/app/src/main/assets/public/index.html — run: npm run cap:sync');
}

const html = readFileSync(indexPath, 'utf8');
const refs = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map((m) => m[1]);
for (const ref of refs) {
  const file = join(publicDir, ref);
  if (!existsSync(file)) fail(`index.html references missing bundle file: ${ref}`);
}

// Locked-origin check against the generated config (fall back to the TS source).
const genConfig = join(root, 'android/app/src/main/assets/capacitor.config.json');
const tsConfig = join(root, 'capacitor.config.ts');
const configText = existsSync(genConfig) ? readFileSync(genConfig, 'utf8') : readFileSync(tsConfig, 'utf8');
if (!configText.includes(LOCKED_HOST)) {
  fail(`capacitor config does not contain the locked origin host ${LOCKED_HOST}`);
}

// Persist schema version the bundle was built with (for the offline guard).
const storeSrc = readFileSync(join(root, 'src/store/useStore.ts'), 'utf8');
const persistMatch = /STORE_PERSIST_VERSION\s*=\s*(\d+)/.exec(storeSrc);
if (!persistMatch) fail('could not find STORE_PERSIST_VERSION in src/store/useStore.ts');
const persistVersion = Number(persistMatch[1]);

const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const meta = { version: pkg.version, persistVersion, builtAt: new Date().toISOString() };
writeFileSync(join(publicDir, 'bundle-meta.json'), JSON.stringify(meta, null, 2));

// Size / sanity report.
let files = 0;
let bytes = 0;
const walk = (dir) => {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) walk(p);
    else {
      files++;
      bytes += statSync(p).size;
    }
  }
};
walk(publicDir);
if (bytes > 50 * 1024 * 1024) fail(`bundle suspiciously large: ${(bytes / 1048576).toFixed(1)} MB`);

console.log(
  `[evolve] hybrid bundle OK: ${files} files, ${(bytes / 1024).toFixed(0)} KB, ` +
    `version ${meta.version}, persist v${persistVersion}, locked host ${LOCKED_HOST}`,
);
