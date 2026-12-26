// App packs (goat/packs.js): downloaded from the registry only for apps switched on, checked, unpacked, linked into
// /opt, kept until the app has a new version, and the old version used when a new one cannot be downloaded.
'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path'), http = require('http'), crypto = require('crypto');
const { execFileSync } = require('child_process');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'packs-'));
const mk = (name, files) => { // a gzip tar like a registry layer: top folders become /opt/<folder>
  const src = fs.mkdtempSync(path.join(root, 'src-'));
  for (const [f, t] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(src, f)), { recursive: true }); fs.writeFileSync(path.join(src, f), t); }
  const out = path.join(root, name + '.tgz'); execFileSync('tar', ['-czf', out, '-C', src, '.']);
  const b = fs.readFileSync(out); return { digest: 'sha256:' + crypto.createHash('sha256').update(b).digest('hex'), size: b.length, body: b };
};
let served = 0, down = false; const blobs = {};
const reg = http.createServer((q, r) => {
  if (q.url.startsWith('/token')) return r.end(JSON.stringify({ token: 'T' }));
  if (q.headers.authorization !== 'Bearer T') { r.statusCode = 401; r.setHeader('WWW-Authenticate', `Bearer realm="http://127.0.0.1:${reg.address().port}/token",service="test",scope="repository:me/goat:pull"`); return r.end(); }
  const m = q.url.match(/^\/v2\/me\/goat\/blobs\/(sha256:[0-9a-f]+)$/);
  if (down || !m || !blobs[m[1]]) { r.statusCode = 404; return r.end(); }
  served++; r.end(blobs[m[1]]);
});
const env = (extra = {}) => ({ ...process.env, GOAT_PACKS_FILE: path.join(root, 'packs.json'), GOAT_PACKS_DIR: path.join(root, 'config', '.packs'), GOAT_OPT_DIR: path.join(root, 'opt'), ...extra });
const run = (args, e) => execFileSync(process.execPath, [path.join(__dirname, '..', 'goat', 'packs.js'), ...args], { env: env(e) }).toString();
const write = apps => fs.writeFileSync(path.join(root, 'packs.json'), JSON.stringify({ registry: `http://127.0.0.1:${reg.address().port}`, repo: 'me/goat', apps }));

test.before(() => new Promise(ok => reg.listen(0, '127.0.0.1', ok)));
test.after(() => reg.close());

test('only the apps switched on are downloaded, checked and linked into /opt; a second start downloads nothing', async () => {
  fs.mkdirSync(path.join(root, 'opt'), { recursive: true });
  const t1 = mk('tautulli1', { 'tautulli/Tautulli.py': 'v1' }), ru = mk('ru', { 'rutorrent/index.php': 'r' }), rt = mk('rt', { 'rtorrent/bin/rtorrent': 'x' });
  for (const l of [t1, ru, rt]) blobs[l.digest] = l.body;
  write({ tautulli: { version: '2.1', layers: [{ digest: t1.digest, size: t1.size }] }, rutorrent: { version: '5', layers: [ru, rt].map(l => ({ digest: l.digest, size: l.size })) }, seerr: { version: '3', layers: [{ digest: 'sha256:' + '0'.repeat(64), size: 1 }] } });
  await new Promise((ok, no) => { const c = require('child_process').execFile(process.execPath, [path.join(__dirname, '..', 'goat', 'packs.js'), 'ensure'], { env: env({ GOAT_ENGINES: 'sonarr,tautulli,rutorrent-web' }) }, (e, o) => e ? no(e) : ok(o)); });
  assert.equal(fs.readFileSync(path.join(root, 'opt', 'tautulli', 'Tautulli.py'), 'utf8'), 'v1');
  assert.ok(fs.lstatSync(path.join(root, 'opt', 'rtorrent')).isSymbolicLink() && fs.existsSync(path.join(root, 'opt', 'rutorrent', 'index.php')));
  assert.ok(!fs.existsSync(path.join(root, 'opt', 'seerr')), 'Seerr is off: not downloaded');
  const n = served;
  await new Promise((ok, no) => require('child_process').execFile(process.execPath, [path.join(__dirname, '..', 'goat', 'packs.js'), 'ensure'], { env: env({ GOAT_ENGINES: 'tautulli,rutorrent' }) }, e => e ? no(e) : ok()));
  assert.equal(served, n, 'nothing downloaded again');
});

test('a layer that does not match is refused; without the new version the old one stays in use', async () => {
  const t2 = mk('tautulli2', { 'tautulli/Tautulli.py': 'v2' });
  blobs[t2.digest] = Buffer.from('not what was built');
  const keep = JSON.parse(fs.readFileSync(path.join(root, 'packs.json'), 'utf8')).apps.rutorrent;
  write({ tautulli: { version: '2.2', layers: [{ digest: t2.digest, size: t2.size }] }, rutorrent: keep });
  const out = await new Promise(ok => require('child_process').execFile(process.execPath, [path.join(__dirname, '..', 'goat', 'packs.js'), 'ensure'], { env: env({ GOAT_ENGINES: 'tautulli' }) }, (e, o) => ok(o)));
  assert.match(out, /did not match/); assert.match(out, /using the one already here/);
  assert.equal(fs.readFileSync(path.join(root, 'opt', 'tautulli', 'Tautulli.py'), 'utf8'), 'v1');
  blobs[t2.digest] = t2.body;
  await new Promise(ok => require('child_process').execFile(process.execPath, [path.join(__dirname, '..', 'goat', 'packs.js'), 'ensure'], { env: env({ GOAT_ENGINES: 'tautulli' }) }, () => ok()));
  assert.equal(fs.readFileSync(path.join(root, 'opt', 'tautulli', 'Tautulli.py'), 'utf8'), 'v2');
  assert.equal(fs.readdirSync(path.join(root, 'config', '.packs', 'tautulli')).filter(n => !n.startsWith('.')).length, 2, 'the version before is kept, for going back');
  assert.ok(!fs.existsSync(path.join(root, 'config', '.packs', 'rutorrent')), 'ruTorrent switched off: its download removed');
  assert.ok(!fs.existsSync(path.join(root, 'opt', 'rtorrent')) && !fs.existsSync(path.join(root, 'opt', 'rutorrent')), 'and its links');
});

test('a release with the same version, made the same way, downloads nothing (even under a new checksum)', async () => {
  const t3 = mk('tautulli3', { 'tautulli/Tautulli.py': 'v3' }); blobs[t3.digest] = t3.body;
  const keep = JSON.parse(fs.readFileSync(path.join(root, 'packs.json'), 'utf8')).apps.rutorrent;
  write({ tautulli: { version: '2.3', recipe: 'abc123', layers: [{ digest: t3.digest, size: t3.size }] }, rutorrent: keep });
  const go = () => new Promise(ok => require('child_process').execFile(process.execPath, [path.join(__dirname, '..', 'goat', 'packs.js'), 'ensure'], { env: env({ GOAT_ENGINES: 'tautulli' }) }, (e, o) => ok(o)));
  await go(); const n = served;
  const t4 = mk('tautulli4', { 'tautulli/Tautulli.py': 'v3', 'tautulli/x': 'same app, other timestamps' }); blobs[t4.digest] = t4.body;
  write({ tautulli: { version: '2.3', recipe: 'abc123', layers: [{ digest: t4.digest, size: t4.size }] }, rutorrent: keep });
  const out = await go();
  assert.equal(served, n, 'not downloaded again'); assert.doesNotMatch(out, /downloading/);
  assert.equal(fs.readFileSync(path.join(root, 'opt', 'tautulli', 'Tautulli.py'), 'utf8'), 'v3');
  const t5 = mk('tautulli5', { 'tautulli/Tautulli.py': 'v3-fixed' }); blobs[t5.digest] = t5.body;
  write({ tautulli: { version: '2.3', recipe: 'def456', layers: [{ digest: t5.digest, size: t5.size }] }, rutorrent: keep });
  await go(); assert.ok(served > n, 'made another way: downloaded');
  assert.equal(fs.readFileSync(path.join(root, 'opt', 'tautulli', 'Tautulli.py'), 'utf8'), 'v3-fixed');
});

test('going back to the version before an update, for one app, and forward again', async () => {
  const go = () => new Promise(ok => require('child_process').execFile(process.execPath, [path.join(__dirname, '..', 'goat', 'packs.js'), 'ensure'], { env: env({ GOAT_ENGINES: 'tautulli' }) }, (e, o) => ok(o)));
  const t6 = mk('tautulli6', { 'tautulli/Tautulli.py': 'v6' }); blobs[t6.digest] = t6.body;
  write({ tautulli: { version: '2.6', recipe: 'r6', layers: [{ digest: t6.digest, size: t6.size }] } });
  await go();
  const opt = () => fs.readFileSync(path.join(root, 'opt', 'tautulli', 'Tautulli.py'), 'utf8');
  assert.equal(opt(), 'v6');
  process.env.GOAT_PACKS_DIR = path.join(root, 'config', '.packs');
  delete require.cache[require.resolve('../goat/packs')]; const P = require('../goat/packs');
  assert.deepEqual(P.state('tautulli'), { app: 'tautulli', current: '2.6', previous: '2.3', held: false, using: '2.6' });
  assert.ok(P.hold('tautulli', true).ok);
  const out = await go(); assert.match(out, /earlier version 2\.3/); assert.equal(opt(), 'v3-fixed');
  assert.equal(P.state('tautulli').using, '2.3');
  const t7 = mk('tautulli7', { 'tautulli/Tautulli.py': 'v7' }); blobs[t7.digest] = t7.body;
  write({ tautulli: { version: '2.7', recipe: 'r7', layers: [{ digest: t7.digest, size: t7.size }] } });
  await go(); assert.equal(opt(), 'v7', 'a newer version than the one that broke ends the hold');
  assert.equal(P.state('tautulli').held, false);
  assert.ok(P.hold('tautulli', false).ok);
  assert.equal(P.hold('nothing-here', true).ok, false);
});
