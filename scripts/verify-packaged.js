'use strict';
/**
 * Checks that every production dependency (and its dependencies) really made it into the built app.
 * Run automatically at the end of `npm run dist`. If something is missing it tells you the exact fix.
 * (electron-builder 25 sometimes leaves out a small helper library; the app then fails at runtime
 *  with "Cannot find module ..." even though it works in `npm run dev`.)
 */
const fs = require('fs');
const path = require('path');

const readJson = (p) => { try { return JSON.parse(fs.readFileSync(p, 'utf8')); } catch { return null; } };

/** Node-style lookup: <dir>/node_modules/<name>, then each parent folder up to the project root. */
function resolvePkg(name, fromDir, root) {
  let dir = fromDir;
  for (;;) {
    const cand = path.join(dir, 'node_modules', name);
    if (fs.existsSync(path.join(cand, 'package.json'))) return cand;
    if (path.resolve(dir) === path.resolve(root)) return null;
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/** Every installed package the running app can need, as paths like 'node_modules/get-intrinsic'. */
function productionClosure(root) {
  const rootPkg = readJson(path.join(root, 'package.json')) || {};
  const seen = new Set(); const found = []; const notInstalled = [];
  const queue = Object.keys(rootPkg.dependencies || {}).map((name) => ({ name, from: root, optional: false }));
  while (queue.length) {
    const { name, from, optional } = queue.shift();
    const dir = resolvePkg(name, from, root);
    if (!dir) { if (!optional) notInstalled.push(name); continue; }
    if (seen.has(dir)) continue;
    seen.add(dir);
    found.push(path.relative(root, dir).split(path.sep).join('/'));
    const pkg = readJson(path.join(dir, 'package.json')) || {};
    for (const d of Object.keys(pkg.dependencies || {})) queue.push({ name: d, from: dir, optional: false });
    for (const d of Object.keys(pkg.optionalDependencies || {})) queue.push({ name: d, from: dir, optional: true });
  }
  return { found, notInstalled: [...new Set(notInstalled)] };
}

const norm = (p) => p.replace(/\\/g, '/').replace(/^\/+/, '');
function findMissing(packages, archiveEntries) {
  const have = new Set(archiveEntries.map(norm));
  return packages.filter((p) => !have.has(`${p}/package.json`));
}
/** Same check for a built app whose files are plain folders (asar disabled). */
function findMissingOnDisk(packages, appDir) {
  return packages.filter((p) => !fs.existsSync(path.join(appDir, p, 'package.json')));
}

function main() {
  const root = path.resolve(__dirname, '..');
  const resources = path.join(root, 'release', 'win-unpacked', 'resources');
  const archive = path.join(resources, 'app.asar');
  const folder = path.join(resources, 'app');
  const { found, notInstalled } = productionClosure(root);
  let missing;
  if (fs.existsSync(folder)) missing = findMissingOnDisk(found, folder);
  else if (fs.existsSync(archive)) {
    let asar;
    try { asar = require('@electron/asar'); } catch { try { asar = require('asar'); } catch { console.error('verify-packaged: asar tool not found in node_modules.'); process.exit(2); } }
    missing = findMissing(found, asar.listPackage(archive));
  } else { console.error('verify-packaged: no built app found in ' + resources + '. Run "npm run dist" first.'); process.exit(2); }
  if (notInstalled.length) console.warn('Warning: not installed in node_modules: ' + notInstalled.join(', ') + ' (run npm install)');
  if (missing.length === 0) { console.log(`\nOK: all ${found.length} libraries the app needs are inside the installed app.`); return; }
  console.error('\nPROBLEM: the built app is missing ' + missing.length + ' librar' + (missing.length === 1 ? 'y' : 'ies') + ':');
  missing.forEach((m) => console.error('  - ' + m));
  console.error('\nDo NOT use this installer. The automatic repair step (scripts/after-pack.js) should have added these.');
  console.error('Check that package.json still has "afterPack": "./scripts/after-pack.js" and "asar": false, then run npm run dist again.\n');
  process.exit(1);
}
if (require.main === module) main();
module.exports = { productionClosure, findMissing, findMissingOnDisk, resolvePkg };
