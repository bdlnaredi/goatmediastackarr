'use strict';
const test = require('node:test'), assert = require('node:assert');
const M = require('../lib/membarr');

test('Membarr config: our keys set, its own kept', () => {
  const old = '[bot_envs]\nowner_id = 123\nchannel_id = 9\nplex_roles = Old\nplex_libs = Movies\n';
  const out = M.build(old, { plexToken: 'tok', plexUrl: 'http://127.0.0.1:32400/', plexName: 'Goat', roles: ['Plex Member', 'VIP\nx'], libs: [] });
  const b = M.parse(out).bot_envs;
  assert.equal(b.owner_id, '123'); assert.equal(b.channel_id, '9');
  assert.equal(b.plex_token, 'tok'); assert.equal(b.plex_base_url, 'http://127.0.0.1:32400');
  assert.equal(b.plex_roles, 'Plex Member,VIP x'); assert.equal(b.plex_enabled, 'True');
  assert.ok(!('plex_libs' in b));
  assert.deepEqual(M.state(out), { roles: ['Plex Member', 'VIP x'], server: 'Goat', libs: [], plex: true });
  assert.deepEqual(M.state(''), { roles: [], server: '', libs: [], plex: false });
});

test('Membarr token: checked, and the add-the-bot link made from it', () => {
  const id = '123456789012345678', t = Buffer.from(id).toString('base64').replace(/=+$/, '') + '.GaBcDe.' + 'x'.repeat(38);
  assert.ok(M.tokenOk(t)); assert.ok(!M.tokenOk('hello')); assert.ok(!M.tokenOk(''));
  assert.equal(M.botId(t), id);
  assert.match(M.inviteUrl(M.botId(t)), /client_id=123456789012345678&scope=bot%20applications\.commands/);
  assert.equal(M.inviteUrl(''), '');
});

test('Membarr on the Stack page: checks, writes its config.ini and token, restarts it', async () => {
  const fs = require('fs'), path = require('path'), os = require('os'), http = require('http'), net = require('net');
  const { boot, client, setup } = require('./helpers');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbr-')), cfg = path.join(dir, 'cfg'), run = path.join(dir, 'run');
  fs.mkdirSync(cfg); fs.mkdirSync(run);
  const plex = http.createServer((q, s) => { s.setHeader('Content-Type', 'application/json'); s.end(JSON.stringify(q.headers['x-plex-token'] === 'ptok' ? { MediaContainer: { friendlyName: 'GoatPlex' } } : {})); });
  await new Promise(r => plex.listen(0, '127.0.0.1', r));
  const mf = path.join(dir, 'managed.json');
  fs.writeFileSync(mf, JSON.stringify({ services: [], extras: [{ key: 'membarr', name: 'Membarr' }] }));
  const sock = path.join(run, 'control.sock'), got = [];
  const ctl = net.createServer(s => s.on('data', d => { got.push(JSON.parse(String(d))); s.end(JSON.stringify({ ok: true }) + '\n'); }));
  await new Promise(r => ctl.listen(sock, r));
  const s = await boot({ GOAT_MANAGED: mf, GOAT_RUN: run, GOAT_CONFIG_DIR: cfg, GOAT_CONTROL_SOCK: sock }, dir);
  try {
    const c = client(s.base); await setup(c);
    const id = '123456789012345678', tok = Buffer.from(id).toString('base64').replace(/=+$/, '') + '.GaBcDe.' + 'x'.repeat(38);
    // No Plex yet.
    let r = await c.post('/api/goat/membarr', { token: tok, roles: 'Plex Member' });
    assert.equal(r.status, 400); assert.match(r.data.error, /Plex/);
    const pid = (await c.post('/api/services', { type: 'plex', name: 'Plex', url: `http://127.0.0.1:${plex.address().port}`, apiKey: 'ptok' })).data.id
      || (await c.get('/api/services')).data.find(x => x.type === 'plex').id;
    assert.equal((await c.post('/api/goat/membarr', { token: tok, roles: '' })).status, 400, 'a role is needed');
    assert.equal((await c.post('/api/goat/membarr', { token: 'nope', roles: 'Plex Member' })).status, 400, 'a bad token is refused');
    assert.equal((await c.post('/api/goat/membarr', { roles: 'Plex Member' })).status, 400, 'no token saved yet');
    fs.mkdirSync(path.join(cfg, 'membarr'), { recursive: true }); fs.writeFileSync(path.join(cfg, 'membarr', '.restarts'), '1 3');
    r = await c.post('/api/goat/membarr', { token: tok, roles: 'Plex Member, VIP', plex: pid });
    assert.equal(r.status, 200, JSON.stringify(r.data)); assert.equal(r.data.server, 'GoatPlex'); assert.equal(r.data.restarted, true);
    assert.match(r.data.invite, /client_id=123456789012345678/);
    const ini = fs.readFileSync(path.join(cfg, 'membarr', 'config.ini'), 'utf8');
    assert.match(ini, /plex_token = ptok/); assert.match(ini, /plex_roles = Plex Member,VIP/); assert.match(ini, /plex_server_name = GoatPlex/); assert.match(ini, /plex_enabled = True/);
    assert.equal(fs.readFileSync(path.join(cfg, 'membarr', 'token'), 'utf8').trim(), tok);
    assert.equal(fs.statSync(path.join(cfg, 'membarr', 'token')).mode & 0o077, 0, 'the token file is private');
    assert.deepEqual(got.map(g => g.cmd + ':' + g.engine), ['restart:membarr']);
    assert.ok(!fs.existsSync(path.join(cfg, 'membarr', '.restarts')), 'new settings: no wait before it starts');
    // Saved again without a token: the old one stays; Membarr's own keys stay.
    fs.appendFileSync(path.join(cfg, 'membarr', 'config.ini'), 'owner_id = 42\n');
    r = await c.post('/api/goat/membarr', { roles: 'Plex Member' }); assert.equal(r.status, 200);
    assert.match(fs.readFileSync(path.join(cfg, 'membarr', 'config.ini'), 'utf8'), /owner_id = 42/);
    r = await c.get('/api/goat/membarr');
    assert.equal(r.data.on, true); assert.equal(r.data.token, true); assert.deepEqual(r.data.roles, ['Plex Member']); assert.equal(r.data.server, 'GoatPlex');
    assert.ok(!JSON.stringify(r.data).includes(tok), 'the token is never sent back');
  } finally { await s.stop(); plex.close(); ctl.close(); }
});
