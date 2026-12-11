'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs'); const os = require('os'); const path = require('path');
const { productionClosure, findMissing, findMissingOnDisk } = require('../scripts/verify-packaged');
const { copyMissingPackages } = require('../scripts/after-pack');

function pkg(root, rel, json) {
  const d = path.join(root, rel); fs.mkdirSync(d, { recursive: true });
  fs.writeFileSync(path.join(d, 'package.json'), JSON.stringify(json));
}
function fakeProject() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-pack-'));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ dependencies: { a: '1', '@s/b': '1' }, devDependencies: { devonly: '1' } }));
  pkg(root, 'node_modules/a', { name: 'a', dependencies: { c: '1', d: '2' }, optionalDependencies: { fsevents: '1' } });
  pkg(root, 'node_modules/@s/b', { name: '@s/b', dependencies: { c: '1' } });
  pkg(root, 'node_modules/c', { name: 'c', dependencies: { helper: '1' } });
  pkg(root, 'node_modules/helper', { name: 'helper' });
  pkg(root, 'node_modules/a/node_modules/d', { name: 'd', dependencies: { helper: '1' } }); // nested copy of d
  pkg(root, 'node_modules/d', { name: 'd' });                                               // different d at top level
  pkg(root, 'node_modules/devonly', { name: 'devonly' });
  return root;
}

test('closure follows nested folders, scoped packages, skips dev and missing optional packages', () => {
  const { found, notInstalled } = productionClosure(fakeProject());
  assert.deepEqual([...found].sort(), ['node_modules/@s/b', 'node_modules/a', 'node_modules/a/node_modules/d', 'node_modules/c', 'node_modules/helper'].sort());
  assert.deepEqual(notInstalled, []);
});
test('a required package that is not installed is reported', () => {
  const root = fakeProject(); fs.rmSync(path.join(root, 'node_modules/helper'), { recursive: true });
  assert.deepEqual(productionClosure(root).notInstalled, ['helper']);
});
test('findMissing spots a library absent from the built archive (Windows-style paths too)', () => {
  const found = ['node_modules/a', 'node_modules/call-bind-apply-helpers', 'node_modules/x/node_modules/y'];
  const archive = ['\\node_modules\\a\\package.json', '\\node_modules\\x\\node_modules\\y\\package.json', '\\electron\\main.js'];
  assert.deepEqual(findMissing(found, archive), ['node_modules/call-bind-apply-helpers']);
  assert.deepEqual(findMissing(found.slice(0, 1), archive), []);
});

test('after-pack repair copies exactly the missing libraries (including nested ones) and never overwrites', () => {
  const root = fakeProject();
  const appDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mg-app-'));
  // the "builder" only packed some of them; mark the existing one so we can see it is not overwritten
  pkg(appDir, 'node_modules/a', { name: 'a', marker: 'original' });
  pkg(appDir, 'node_modules/c', { name: 'c' });
  const { found } = productionClosure(root);
  assert.equal(findMissingOnDisk(found, appDir).length, 3);
  const copied = copyMissingPackages(root, appDir);
  assert.deepEqual(copied.sort(), ['node_modules/@s/b', 'node_modules/a/node_modules/d', 'node_modules/helper'].sort());
  assert.equal(findMissingOnDisk(found, appDir).length, 0);
  assert.equal(JSON.parse(fs.readFileSync(path.join(appDir, 'node_modules/a/package.json'))).marker, 'original');
  assert.deepEqual(copyMissingPackages(root, appDir), []); // second run changes nothing
});
