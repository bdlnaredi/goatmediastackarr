// "Can my friends reach it?" (lib/reach.js): each outside address is checked the way a friend's phone would open it.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const R = require('../lib/reach');
const pub = async () => [{ address: '104.21.3.4' }];
const res = (status, body = '', headers = {}) => async () => new Response(body, { status, headers });

test('the right app answering is fine; the wrong one, Cloudflare errors and home-only names are explained', async () => {
  assert.equal((await R.check('https://req.example.com', 'seerr', { lookup: pub, fetch: res(200, '{"version":"2.7.3"}') })).ok, true);
  const wrong = await R.check('https://req.example.com', 'seerr', { lookup: pub, fetch: res(200, '<html>Sonarr</html>') });
  assert.equal(wrong.ok, false); assert.match(wrong.problem, /not this app/);
  assert.match((await R.check('https://req.example.com', 'seerr', { lookup: pub, fetch: res(530, 'error 1033') })).problem, /tunnel \(cloudflared\) is not running/);
  assert.match((await R.check('https://req.example.com', 'seerr', { lookup: pub, fetch: res(502) })).problem, /reached your tunnel, but not the app/);
  assert.match((await R.check('https://req.example.com', 'jellyfin', { lookup: pub, fetch: res(302, '', { location: 'https://me.cloudflareaccess.com/cdn-cgi/access/login' }) })).problem, /Cloudflare Access/);
  assert.match((await R.check('https://home.example.com', 'jellyfin', { lookup: async () => [{ address: '192.168.1.20' }], fetch: res(200) })).problem, /only works at home/);
  assert.match((await R.check('https://nope.example.com', 'wizarr', { lookup: async () => { throw new Error('ENOTFOUND'); } })).problem, /does not exist/);
  const tm = await R.check('https://slow.example.com', 'wizarr', { lookup: pub, fetch: async () => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }); } });
  assert.match(tm.problem, /Nothing answered/);
  assert.equal((await R.check('https://wz.example.com', 'wizarr', { lookup: pub, fetch: res(302, '', { location: '/login' }) })).ok, true, 'its own sign-in page counts');
  assert.equal((await R.check('https://app.plex.tv', 'plex', {})).skipped, true);
});

test("Plex's Remote Access, as Plex reports it", async () => {
  assert.equal((await R.plexRemote(async () => '<MyPlex signInState="ok" mappingState="mapped" publicAddress="1.2.3.4" publicPort="32400"/>')).ok, true);
  assert.match((await R.plexRemote(async () => '<MyPlex signInState="ok" mappingState="failed" mappingError="unreachable"/>')).problem, /Forward the port/);
  assert.match((await R.plexRemote(async () => '<MyPlex signInState="none"/>')).problem, /not signed in/);
});
