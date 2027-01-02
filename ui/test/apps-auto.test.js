// Tunarr, SuggestArr and Posterr set themselves up from the stack, once.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path'), http = require('node:http'), net = require('node:net');
const { boot, client, setup } = require('./helpers');

test('Tunarr gets Plex as its source, SuggestArr gets Seerr and Plex, Posterr gets Plex, Sonarr, Radarr and a password', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'apps-')), cfg = path.join(dir, 'cfg'), run = path.join(dir, 'run');
  fs.mkdirSync(path.join(cfg, 'posterr'), { recursive: true }); fs.mkdirSync(run);
  // Posterr already made its own settings (the standard password, no Plex).
  fs.writeFileSync(path.join(cfg, 'posterr', 'settings.json'), JSON.stringify({ password: 'raidisnotabackup', slideDuration: 10, plexIP: '', plexToken: '', enableNS: 'true' }));
  const tn = { sources: [], posts: [] };
  const tunarr = http.createServer((q, s) => { let b = ''; q.on('data', d => { b += d; }); q.on('end', () => { s.setHeader('Content-Type', 'application/json');
    if (q.url === '/api/media-sources' && q.method === 'POST') { tn.posts.push(JSON.parse(b)); tn.sources.push({ id: 'x' }); return s.end('{}'); }
    if (q.url === '/api/media-sources') return s.end(JSON.stringify(tn.sources)); s.end('{}'); }); });
  await new Promise(r => tunarr.listen(0, '127.0.0.1', r));
  const mf = path.join(dir, 'managed.json');
  fs.writeFileSync(mf, JSON.stringify({ services: [], extras: ['tunarr', 'suggestarr', 'posterr'].map(key => ({ key, name: key })) }));
  const sock = path.join(run, 'control.sock'), got = [];
  const ctl = net.createServer(s => s.on('data', d => { got.push(JSON.parse(String(d))); s.end(JSON.stringify({ ok: true }) + '\n'); }));
  await new Promise(r => ctl.listen(sock, r));
  const s = await boot({ GOAT_MANAGED: mf, GOAT_RUN: run, GOAT_CONFIG_DIR: cfg, GOAT_CONTROL_SOCK: sock, GOAT_SYNC_MS: '300', GOAT_PORT_TUNARR: String(tunarr.address().port), GOAT_BIN: path.join(__dirname, '..', '..', 'goat') }, dir);
  const wait = async (f, ms = 8000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) return false; await new Promise(r => setTimeout(r, 100)); } return true; };
  try {
    const a = client(s.base); await setup(a);
    for (const [type, url] of [['plex', 'http://10.0.0.200:32400'], ['seerr', 'http://127.0.0.1:5055'], ['sonarr', 'http://127.0.0.1:8989/engines/sonarr'], ['radarr', 'http://127.0.0.1:7878/engines/radarr']])
      await a.post('/api/services', { type, name: type[0].toUpperCase() + type.slice(1), url, apiKey: type + '-key' });
    // Tunarr
    assert.ok(await wait(() => tn.posts.length === 1), 'Tunarr given a source');
    assert.deepEqual([tn.posts[0].type, tn.posts[0].uri, tn.posts[0].accessToken], ['plex', 'http://10.0.0.200:32400', 'plex-key']);
    // SuggestArr
    const sf = path.join(cfg, 'suggestarr', 'config.yaml');
    assert.ok(await wait(() => fs.existsSync(sf)));
    const sc = JSON.parse(fs.readFileSync(sf, 'utf8'));
    assert.deepEqual([sc.SEER_API_URL, sc.SEER_TOKEN, sc.SELECTED_SERVICE, sc.PLEX_API_URL, sc.PLEX_TOKEN, sc.SETUP_COMPLETED], ['http://127.0.0.1:5055', 'seerr-key', 'plex', 'http://10.0.0.200:32400', 'plex-key', false]);
    // Posterr
    const pf = path.join(cfg, 'posterr', 'settings.json');
    assert.ok(await wait(() => !!JSON.parse(fs.readFileSync(pf, 'utf8')).plexToken));
    const pc = JSON.parse(fs.readFileSync(pf, 'utf8'));
    assert.deepEqual([pc.plexIP, pc.plexPort, pc.plexHTTPS, pc.plexToken, pc.sonarrURL, pc.radarrToken, pc.slideDuration], ['10.0.0.200', '32400', 'false', 'plex-key', 'http://127.0.0.1:8989/engines/sonarr', 'radarr-key', 10]);
    assert.notEqual(pc.password, 'raidisnotabackup', 'a password of its own');
    assert.ok(await wait(() => got.some(g => g.engine === 'posterr') && got.some(g => g.engine === 'suggestarr')), 'both restarted');
    const st = (await a.get('/api/goat/status')).data;
    assert.equal(st.logins.posterr.pass, pc.password, 'the password is on the Stack page');
    // Once: a second look changes nothing.
    fs.writeFileSync(sf, 'SETUP_COMPLETED: false\nSEER_API_URL: mine\n'); tn.sources = [];
    await new Promise(r => setTimeout(r, 1200));
    assert.equal(tn.posts.length, 1); assert.match(fs.readFileSync(sf, 'utf8'), /mine/);
  } finally { await s.stop(); tunarr.close(); ctl.close(); }
});
