/**
 * Fails if package.json `version` and android/app/build.gradle `versionName`
 * disagree. The web version is derived from package.json (src/lib/version.ts
 * imports it), so only the gradle side can drift. Run in CI.
 */
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const gradle = readFileSync(join(root, 'android/app/build.gradle'), 'utf8');

const m = /versionName\s*=\s*"([^"]+)"/.exec(gradle);
if (!m) {
  console.error('[evolve] could not find versionName in android/app/build.gradle');
  process.exit(1);
}
if (m[1] !== pkg.version) {
  console.error(
    `[evolve] version mismatch: package.json=${pkg.version} gradle versionName=${m[1]}. ` +
      'Bump both together before tagging a release.',
  );
  process.exit(1);
}
console.log(`[evolve] version OK: ${pkg.version} (package.json = gradle versionName)`);
