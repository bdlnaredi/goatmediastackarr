// The Unraid template keeps up with the app: every setting the README lists, and every app that can run, is in it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), path = require('node:path');
const root = path.join(__dirname, '..', '..');

test('the Unraid template has every setting and every app', () => {
  const tpl = fs.readFileSync(path.join(root, 'unraid', 'goatmediastackarr.xml'), 'utf8');
  // Every setting in the template is explained in the wiki (docs/wiki), where the README sends people.
  const wiki = fs.readdirSync(path.join(root, 'docs', 'wiki')).map(f => fs.readFileSync(path.join(root, 'docs', 'wiki', f), 'utf8')).join('\n');
  const inTpl = [...new Set([...tpl.matchAll(/Target="([A-Z_0-9]+)"/g)].map(m => m[1]))];
  assert.ok(inTpl.length > 10);
  assert.deepEqual(inTpl.filter(v => !v.startsWith('GOAT_APP_') && !wiki.includes(v)), [], 'settings in the template the wiki does not explain');
  const { ENGINES } = require(path.join(root, 'goat', 'engines.js'));
  const over = (tpl.match(/<Overview>([\s\S]*?)<\/Overview>/) || [])[1] || '';
  const missing = Object.entries(ENGINES).filter(([k, e]) => !new RegExp(e.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'i').test(over)).map(([k]) => k);
  assert.deepEqual(missing, [], 'apps the overview does not name');
  // And each app has its own on/off switch (test/engines.test.js checks their names and defaults).
  const switches = [...tpl.matchAll(/<Config Name="App: ([^"]+)"/g)].map(m => m[1]);
  assert.equal(switches.length, Object.keys(ENGINES).length, 'one App: switch per app: ' + switches.join(', '));
});
