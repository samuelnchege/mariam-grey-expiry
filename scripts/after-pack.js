'use strict';
/**
 * electron-builder 25 sometimes leaves some libraries out of the built app (the app then fails with
 * "Cannot find module ..." although it works in `npm run dev`). This hook runs right after packing:
 * it works out every library the app needs and copies any that are missing into the built app.
 * (The app is built with asar disabled, so the libraries are ordinary folders that can be added to.)
 */
const fs = require('fs');
const path = require('path');
const { productionClosure } = require('./verify-packaged');

/** Copies every needed package that is absent from <appDir>/node_modules. Returns the list it copied. */
function copyMissingPackages(root, appDir) {
  const { found } = productionClosure(root);
  const copied = [];
  for (const rel of found) {
    const dest = path.join(appDir, rel);
    if (fs.existsSync(path.join(dest, 'package.json'))) continue;
    fs.cpSync(path.join(root, rel), dest, { recursive: true, dereference: true });
    copied.push(rel);
  }
  return copied;
}

module.exports = async function afterPack(context) {
  const p = context.packager || {};
  const root = p.projectDir || (p.info && p.info.projectDir) || process.cwd();
  const appDir = path.join(context.appOutDir, 'resources', 'app');
  if (!fs.existsSync(appDir)) { console.warn('  \u2022 after-pack: ' + appDir + ' not found, nothing to repair'); return; }
  const copied = copyMissingPackages(root, appDir);
  console.log(copied.length
    ? `  \u2022 after-pack: added ${copied.length} library folder(s) the builder had left out:\n      ${copied.join('\n      ')}`
    : '  \u2022 after-pack: all required libraries were already present');
};
module.exports.copyMissingPackages = copyMissingPackages;
