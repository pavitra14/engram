/**
 * Writes src/lib/licenses.json, the list behind Settings, "Open source licenses".
 *
 *   npm run licenses
 *
 * The JavaScript packages come from the source map of a real Android bundle, so the list
 * holds what ships in the app and not the build tools. The libraries only the native side
 * uses are listed by hand in scripts/licenses/native.mjs. Run it again after adding,
 * removing or upgrading a package; `npm run check` fails when a dependency is missing here.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { APACHE_2, NATIVE, NATIVE_ONLY_PACKAGES, SAME_AUTHORS } from './licenses/native.mjs';

const root = join(import.meta.dirname, '..');
const out = mkdtempSync(join(tmpdir(), 'engram-licenses-'));
const run = spawnSync('npx', ['expo', 'export', '--platform', 'android', '--source-maps', '--output-dir', out], { cwd: root, stdio: ['ignore', 'ignore', 'inherit'] });
if (run.status !== 0) throw new Error('The Android bundle could not be made.');
const find = (dir) => readdirSync(dir, { recursive: true }).map(String).find((f) => f.endsWith('.map'));
const map = JSON.parse(readFileSync(join(out, find(out)), 'utf8'));
rmSync(out, { recursive: true });

const names = new Set(NATIVE_ONLY_PACKAGES);
for (const source of map.sources ?? map.sections.flatMap((s) => s.map.sources)) {
  const at = source.lastIndexOf('node_modules/');
  if (at < 0) continue;
  const parts = source.slice(at + 'node_modules/'.length).split('/');
  names.add(parts[0].startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]);
}

const texts = [];
/** The number of a license text, stored once however many packages carry it. */
function textId(text) {
  const clean = text.replace(/\r\n?/g, '\n').replace(/[ \t]+$/gm, '').trim();
  const at = texts.indexOf(clean);
  return at >= 0 ? at : texts.push(clean) - 1;
}

/** The license files in a package, or those of the package its authors keep them in. */
function licenseTexts(name) {
  const from = SAME_AUTHORS.find(([like]) => like.test(name))?.[1];
  for (const pkg of from ? [name, from] : [name]) {
    const dir = join(root, 'node_modules', pkg);
    const files = existsSync(dir) ? readdirSync(dir).filter((f) => /^(licen[sc]e|copying|notice)/i.test(f)).sort() : [];
    if (files.length) return files.map((f) => readFileSync(join(dir, f), 'utf8'));
  }
  throw new Error(`${name} has no license file. Add it to SAME_AUTHORS in scripts/licenses/native.mjs, or list its text there.`);
}

const items = [];
for (const name of names) {
  const pkg = JSON.parse(readFileSync(join(root, 'node_modules', name, 'package.json'), 'utf8'));
  items.push({ name, license: pkg.license, texts: licenseTexts(name).map(textId) });
}
for (const n of NATIVE) items.push({ name: n.name, license: n.license, texts: [textId(n.text ?? APACHE_2)], ...(n.by ? { by: n.by } : {}) });
items.sort((a, b) => a.name.replace(/^@/, '').localeCompare(b.name.replace(/^@/, ''), 'en', { sensitivity: 'base' }));

writeFileSync(join(root, 'src/lib/licenses.json'), `${JSON.stringify({ texts, items }, null, 1)}\n`);
console.log(`${items.length} libraries, ${texts.length} license texts`);
