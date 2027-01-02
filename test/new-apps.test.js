// Transmission, NZBGet, Emby, Kometa, Byparr and Wizarr inside the container: their settings, the VPN,
// and how GoatMediaStackarr lists them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
const E = require('../goat/engines');
const I = require('../goat/init');

test('Transmission only answers inside the container, at /engines/transmission/', () => {
  const c = JSON.parse(I.transmissionConfig('', {}));
  assert.equal(c['rpc-bind-address'], '127.0.0.1'); assert.equal(c['rpc-url'], '/engines/transmission/'); assert.equal(c['rpc-authentication-required'], false);
  assert.match(c['download-dir'], /torrents\/complete$/);
  const kept = JSON.parse(I.transmissionConfig(JSON.stringify({ 'download-dir': '/mine', 'rpc-bind-address': '0.0.0.0' }), {}));
  assert.equal(kept['download-dir'], '/mine', 'your own folder stays'); assert.equal(kept['rpc-bind-address'], '127.0.0.1');
});

test('NZBGet starts from its template, listens inside the container and keeps your changes', () => {
  const t = I.nzbgetConfig('', 'MainDir=~/downloads\nControlIP=0.0.0.0\nControlPassword=tegbzn6789\nServer1.Host=\n');
  assert.match(t, /^ControlIP=127\.0\.0\.1$/m); assert.match(t, /^ControlPassword=$/m); assert.match(t, /^MainDir=.*usenet\/nzbget$/m); assert.match(t, /^Category2\.Name=tv$/m);
  const again = I.nzbgetConfig(t.replace('MainDir=', 'MainDir=/x').replace('Server1.Host=', 'Server1.Host=news.example.com'), '');
  assert.match(again, /^Server1\.Host=news\.example\.com$/m);
});

test('Emby gets its own port next to Jellyfin', () => {
  assert.match(I.embySystem(''), /<HttpServerPortNumber>8097</);
  assert.match(I.embySystem('<ServerConfiguration><HttpServerPortNumber>8096</HttpServerPortNumber></ServerConfiguration>'), /8097/);
  assert.match(I.embySystem('<ServerConfiguration><HttpServerPortNumber>9999</HttpServerPortNumber></ServerConfiguration>'), /9999/, 'a port you chose stays');
});

test('they follow the right app onto the VPN', () => {
  const env = { VPN_ENABLED: 'true', VPN_APPS: 'qbittorrent,sabnzbd,prowlarr', GOAT_APP_TRANSMISSION: 'true', GOAT_APP_NZBGET: 'true', GOAT_APP_BYPARR: 'true' };
  const l = E.vpnApps(env);
  for (const k of ['transmission', 'nzbget', 'byparr']) assert.ok(l.includes(k), k);
  assert.ok(!E.vpnApps({ ...env, VPN_APPS: 'qbittorrent' }).includes('nzbget'));
});

test('the apps GoatMediaStackarr shows: a login made for Emby, the others listed', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'goat-new-'));
  const env = { ...process.env, GOAT_CONFIG_DIR: path.join(root, 'config'), MEDIA_DIR: path.join(root, 'm'), DOWNLOADS_DIR: path.join(root, 'd'), GOAT_ENGINES: '',
    GOAT_APP_TRANSMISSION: 'true', GOAT_APP_NZBGET: 'true', GOAT_APP_EMBY: 'true', GOAT_APP_KOMETA: 'true', GOAT_APP_BYPARR: 'true', GOAT_APP_WIZARR: 'true', GOAT_APP_MEMBARR: 'true', GOAT_APP_TUNARR: 'true', GOAT_APP_LINGARR: 'true', GOAT_APP_SUGGESTARR: 'true', GOAT_APP_POSTERR: 'true' };
  // init.js reads the folders from engines.js when it loads, so run it in a fresh process.
  const out = require('node:child_process').execFileSync(process.execPath, ['-e', `const r=require(${JSON.stringify(path.join(__dirname, '..', 'goat', 'init.js'))}).run(process.env);console.log(JSON.stringify(r.managed))`], { env }).toString();
  const m = JSON.parse(out.trim().split('\n').pop());
  const types = m.services.map(x => x.type);
  for (const k of ['transmission', 'nzbget', 'emby']) assert.ok(types.includes(k), k);
  assert.equal(m.services.find(x => x.type === 'nzbget').url, 'http://127.0.0.1:6789');
  assert.deepEqual(m.extras.map(x => x.key).filter(k => ['kometa', 'byparr', 'wizarr', 'membarr', 'tunarr', 'lingarr', 'suggestarr', 'posterr'].includes(k)).sort(), ['byparr', 'kometa', 'lingarr', 'membarr', 'posterr', 'suggestarr', 'tunarr']);
  const sec = JSON.parse(fs.readFileSync(path.join(root, 'config', 'goat', 'secrets.json'), 'utf8'));
  assert.ok(sec.embyPass && !sec.absPass);
  // Wizarr is a built-in app now: its admin login and the key GoatMediaStackarr uses are made for it.
  const wz = m.services.find(x => x.type === 'wizarr');
  assert.ok(wz && wz.url === 'http://127.0.0.1:5690' && sec.wizarrUser === 'goat-admin' && sec.wizarrPass && sec.wizarrKey && wz.apiKey === sec.wizarrKey);
  assert.ok(fs.existsSync(path.join(root, 'config', 'transmission', 'settings.json')));
});
