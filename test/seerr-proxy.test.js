// Seerr through the VPN: its proxy is pointed at the VPN helper's relay while the VPN is on (goat/init.js, seerrProxy).
'use strict';
const test = require('node:test'), assert = require('node:assert'), fs = require('fs'), os = require('os'), path = require('path');
const { seerrProxy } = require('../goat/init');
const file = o => { const f = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'sp-')), 'settings.json'); fs.writeFileSync(f, JSON.stringify(o)); return f; };
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));

test('on with the VPN, apps set by name stay direct, off again without it', () => {
  const f = file({ plex: { ip: 'tower' }, radarr: [{ hostname: '127.0.0.1' }], sonarr: [{ hostname: 'nas.lan' }], network: { forceIpv4First: true } });
  assert.equal(seerrProxy(f, { VPN_ENABLED: 'true' }), 'turned on');
  const p = read(f).network.proxy;
  assert.equal(p.enabled, true); assert.equal(p.hostname, '127.0.0.1'); assert.equal(p.port, 8899); assert.equal(p.bypassLocalAddresses, true);
  assert.match(p.bypassFilter, /(^|,)tower(,|$)/); assert.match(p.bypassFilter, /nas\.lan/); assert.doesNotMatch(p.bypassFilter, /127\.0\.0\.1/);
  assert.equal(read(f).network.forceIpv4First, true, 'other network settings kept');
  assert.equal(seerrProxy(f, { VPN_ENABLED: 'true' }), 'on', 'nothing to change');
  assert.equal(seerrProxy(f, { VPN_ENABLED: 'false' }), 'turned off'); assert.equal(read(f).network.proxy.enabled, false);
  assert.equal(seerrProxy(f, { VPN_ENABLED: 'false' }), 'off');
});

test('TMDB_VPN=false keeps it direct; a proxy of your own is left alone', () => {
  const f = file({});
  assert.equal(seerrProxy(f, { VPN_ENABLED: 'true', TMDB_VPN: 'false' }), 'off');
  const g = file({ network: { proxy: { enabled: true, hostname: 'proxy.example', port: 3128 } } });
  assert.equal(seerrProxy(g, { VPN_ENABLED: 'true' }), 'your own proxy'); assert.equal(read(g).network.proxy.hostname, 'proxy.example');
  assert.equal(seerrProxy(path.join(os.tmpdir(), 'nope-none.json'), {}), 'no settings yet');
});
