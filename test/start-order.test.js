// The start order (goat/start-order.js): helpers first, main apps later, and nobody waits forever.
'use strict';
const test = require('node:test'), assert = require('node:assert');
const S = require('../goat/start-order');

const all = Object.keys(S.PORT).concat(['bazarr', 'seerr', 'kometa', 'membarr', 'tunarr', 'lingarr', 'suggestarr', 'posterr']);

test('the helpers come before the main apps, and the main apps before the ones that use them', () => {
  const at = a => S.stepOf(a);
  for (const helper of ['flaresolverr', 'byparr', 'qbittorrent', 'sabnzbd', 'prowlarr'])
    for (const main of ['sonarr', 'radarr', 'lidarr', 'plex', 'jellyfin']) assert.ok(at(helper) < at(main), `${helper} before ${main}`);
  assert.ok(at('flaresolverr') < at('prowlarr') && at('qbittorrent') < at('prowlarr'));
  for (const late of ['seerr', 'tautulli', 'kometa', 'bazarr', 'unpackerr', 'wizarr', 'membarr', 'tunarr', 'lingarr', 'suggestarr', 'posterr']) assert.ok(at(late) > at('plex') && at(late) > at('sonarr'), late);
  assert.deepStrictEqual(S.before('flaresolverr', { engines: all }), []);
});

test('only switched-on apps that were not stopped by hand are waited for', () => {
  assert.deepStrictEqual(S.before('sonarr', { engines: ['sonarr', 'qbittorrent', 'prowlarr', 'radarr'], stopped: ['prowlarr'] }), ['qbittorrent']);
  assert.deepStrictEqual(S.before('ui', { engines: all }), []);
  assert.deepStrictEqual(S.before('rutorrent-web', { engines: all }), []);
});

test('an app starts once the ones before it answer, and starts anyway after the limit', async () => {
  const up = new Set([8080]), lines = [];
  let now = 0; const realNow = Date.now; Date.now = () => now;
  try {
    const sleep = async () => { now += 2000; if (now >= 6000) up.add(9696); };
    const r = await S.wait('sonarr', { engines: ['qbittorrent', 'prowlarr', 'sonarr'], stopped: [], limit: 60, check: async p => up.has(p), sleep, log: l => lines.push(l) });
    assert.deepStrictEqual(r, { waited: ['qbittorrent', 'prowlarr'], late: [] });
    now = 0;
    const r2 = await S.wait('radarr', { engines: ['qbittorrent', 'sabnzbd', 'radarr'], stopped: [], limit: 10, check: async p => p === 8080, sleep: async () => { now += 2000; }, log: l => lines.push(l) });
    assert.deepStrictEqual(r2.late, ['sabnzbd']);
    assert.ok(lines.some(l => /radarr starts now; still not answering after 10s: sabnzbd/.test(l)));
  } finally { Date.now = realNow; }
});
