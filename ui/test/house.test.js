// Missing episodes, request limits per kind, guest passes, leaving soon, movie night intro, live TV, wake and sleep.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { boot, client, setup, sleep } = require('./helpers');
const fakes = require('../lib/demo');
const GAPS = require('../lib/gaps');
const LEAVE = require('../lib/leaving');
const LIVE = require('../lib/livetv');
const POWER = require('../lib/power');

test('gaps: missing between, stopping early, or nothing of a season yet', () => {
  const past = '2020-01-01T00:00:00Z', future = '2999-01-01T00:00:00Z';
  const ep = (s, n, hasFile, air = past, monitored = true) => ({ id: s * 100 + n, seasonNumber: s, episodeNumber: n, hasFile, monitored, airDateUtc: air });
  const l = GAPS.seasons([
    ...[1, 2, 3, 4, 5, 6, 8].map(n => ep(1, n, true)), ep(1, 7, false),          // a gap
    ...[1, 2, 3].map(n => ep(2, n, true)), ep(2, 4, false), ep(2, 5, false), ep(2, 6, false, future),   // stops early; 6 not aired
    ep(3, 1, false), ep(3, 2, false),                                               // nothing yet
    ep(0, 1, false), ep(4, 1, false, past, false),                                  // specials and unmonitored: left out
  ]);
  assert.deepEqual(l.map(x => [x.season, x.kind]), [[1, 'gap'], [2, 'unfinished'], [3, 'none']]);
  assert.equal(l[0].text, 'S01: 1–6, 8 here, 7 missing');
  assert.equal(l[1].text, 'S02: 1–3 here, 4–5 missing');
  assert.deepEqual(l[1].missing.map(e => e.id), [204, 205]);
  assert.equal(GAPS.ranges([5, 1, 2, 3, 9]), '1–3, 5, 9');
});

test('leaving soon: rules, people who asked, the warning days, and only when space is short', () => {
  const D = LEAVE.DAY, now = 100 * D;
  const lib = [
    { key: 'movie:1', title: 'Old watched', size: 5, added: 1 },
    { key: 'movie:2', title: 'Recent', size: 5, added: 1 },
    { key: 'movie:3', title: 'Never watched', size: 5, added: 1 },
    { key: 'tv:4', tv: true, ended: false, title: 'Still running', size: 5, added: 1 },
    { key: 'movie:5', title: 'Kept', size: 5, added: 1 },
    { key: 'movie:6', title: 'Asker has not seen it', size: 5, added: 1 },
  ];
  const watched = new Map([['movie:1', 1 * D], ['movie:2', 95 * D], ['tv:4', 1 * D], ['movie:5', 1 * D], ['movie:6', 1 * D]]);
  const r = { on: true, days: 30, unwatchedDays: 60, freePct: 15, warn: 7, movies: true, shows: true };
  const c = LEAVE.candidates(lib, watched, new Set(['movie:5']), new Map([['movie:6', ['u2']]]), () => false, r, now);
  assert.deepEqual(c.map(x => x.key), ['movie:1', 'movie:3']);
  assert.match(c[0].why, /watched 99 days ago/); assert.match(c[1].why, /never watched/);
  assert.deepEqual(LEAVE.candidates(lib, watched, new Set(), new Map(), () => true, { ...r, on: false }, now), []);
  // Day one: on the list, nothing goes. A week later: goes, but only while space is short.
  let s = LEAVE.step([], c, r, true, now); assert.equal(s.added.length, 2); assert.equal(s.go.length, 0);
  assert.equal(s.list[0].at, now + 7 * D);
  const later = LEAVE.step(s.list, c, r, false, now + 8 * D); assert.equal(later.go.length, 0, 'space is fine');
  const short = LEAVE.step(s.list, c.slice(0, 1), r, true, now + 8 * D);
  assert.deepEqual(short.go.map(x => x.key), ['movie:1']); assert.equal(short.list.length, 0, 'the other no longer fits: off the list');
});

test('live TV: reading an M3U list', () => {
  const l = LIVE.parseM3u('#EXTM3U\n#EXTINF:-1 tvg-id="aaj.in" tvg-logo="https://x/l.png" tvg-language="Hindi" group-title="News",Aaj Tak\nhttps://cdn.example/aaj/index.m3u8\n#EXTVLCOPT:x\n#EXTINF:-1,Plain\nhttp://cdn.example/plain.ts\nnot a url\n');
  assert.equal(l.length, 2);
  assert.deepEqual([l[0].name, l[0].group, l[0].lang, l[0].logo, l[0].url], ['Aaj Tak', 'News', 'Hindi', 'https://x/l.png', 'https://cdn.example/aaj/index.m3u8']);
  assert.equal(l[0].id.length, 12); assert.notEqual(l[0].id, l[1].id);
  assert.equal(l[1].name, 'Plain');
});

test('wake and sleep: addresses, the wake packet, the hours, the key', () => {
  assert.equal(POWER.mac('AA-BB-CC-DD-EE-FF'), 'aa:bb:cc:dd:ee:ff'); assert.equal(POWER.mac('nope'), '');
  const p = POWER.magic('aa:bb:cc:dd:ee:ff'); assert.equal(p.length, 102); assert.equal(p[0], 0xff); assert.equal(p[6], 0xaa); assert.equal(p[101], 0xff);
  const at = (h, m) => { const d = new Date(2026, 0, 1, h, m); return d; };
  assert.equal(POWER.inHours('00:30', '06:30', at(3, 0)), true); assert.equal(POWER.inHours('00:30', '06:30', at(7, 0)), false);
  assert.equal(POWER.inHours('23:00', '06:00', at(23, 30)), true); assert.equal(POWER.inHours('23:00', '06:00', at(12, 0)), false);
  const n = POWER.nextAt('07:00', at(3, 0)); assert.equal(new Date(n * 1000).getHours(), 7); assert.equal(new Date(n * 1000).getDate(), 1);
  assert.equal(new Date(POWER.nextAt('07:00', at(8, 0)) * 1000).getDate(), 2, 'tomorrow when it is past');
  assert.match(POWER.command(n), /rtcwake/);
  assert.match(POWER.makeKey().pub, /^ssh-ed25519 AAAA\S+ goatmediastackarr$/);
});

test('through the server: limits per kind, gaps, leaving, movie night, live TV, wake info and guest passes', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  await new Promise(r => srv.once('listening', r));
  const fb = `http://127.0.0.1:${srv.address().port}`;
  const s = await boot(), a = client(s.base); await setup(a);
  try {
    const ids = {};
    for (const t of ['radarr', 'sonarr', 'seerr']) ids[t] = (await a.post('/api/services', { type: t, name: t, url: `${fb}/${t}`, apiKey: 'k' })).data.id;
    await a.post('/api/users', { name: 'sam', password: 'samsamsam', role: 'user' });
    const sam = (await a.get('/api/users')).data.find(u => u.name === 'sam'); await a.put(`/api/users/${sam.id}/access`, { access: Object.values(ids) });
    assert.equal((await a.put(`/api/users/${sam.id}`, { reqLimit: { movies: 1, tv: 0, n: 0, days: 7 } })).status, 200);
    const k = client(s.base); await k.post('/api/login', { name: 'sam', password: 'samsamsam' });

    // Request limits: one movie a week, shows not limited.
    let lim = (await k.get('/api/me/limits')).data;
    assert.deepEqual([lim.movies, lim.left.movie, lim.left.tv], [1, 1, null]);
    assert.equal((await k.post('/api/requests', { sid: ids.seerr, mediaType: 'movie', mediaId: 5100, title: 'One' })).status, 200);
    const no = await k.post('/api/requests', { sid: ids.seerr, mediaType: 'movie', mediaId: 5101, title: 'Two' });
    assert.equal(no.status, 429); assert.equal(no.data.limit, true); assert.match(no.data.error, /1 movie request/);
    assert.equal((await k.post('/api/requests', { sid: ids.seerr, mediaType: 'tv', mediaId: 900, title: 'Show', seasons: [1] })).status, 200, 'shows still fine');
    lim = (await k.get('/api/me/limits')).data; assert.equal(lim.left.movie, 0); assert.ok(lim.next > Date.now());
    assert.equal((await a.get('/api/me/limits')).data.none, true, 'admins have none');

    // Missing episodes: for admins and people who may add; others are told no.
    const g = await a.get('/api/gaps'); assert.equal(g.status, 200); assert.ok(Array.isArray(g.data.shows));
    assert.equal((await client(s.base).get('/api/gaps')).status, 401, 'signed in only');
    assert.equal((await a.put('/api/gaps/auto', { auto: true })).data.auto, true);

    // Leaving soon: off by default; rules for admins only; anyone can keep.
    let lv = (await k.get('/api/leaving')).data; assert.equal(lv.rules.on, false); assert.equal(lv.rules.days, undefined, 'members see only on and warn');
    assert.equal((await k.put('/api/leaving/rules', { on: true })).status, 403);
    assert.equal((await k.post('/api/leaving/keep', { key: 'movie:5100', title: 'One' })).data.kept, true);
    lv = (await a.get('/api/leaving')).data; assert.equal(lv.kept[0].key, 'movie:5100'); assert.equal(lv.kept[0].by, 'sam');
    assert.equal((await a.post('/api/leaving/keep', { key: 'bad' })).status, 400);

    // Movie night intro: off by default (no trailers), then on.
    assert.deepEqual((await k.get('/api/preroll?title=One')).data.trailers, []);
    assert.deepEqual((await k.put('/api/me/cinema', { on: 'on', count: 2 })).data, { on: 'on', count: 2 });
    assert.deepEqual((await k.put('/api/me/cinema', { on: 'sometimes', count: 9 })).data, { on: 'off', count: 1 }, 'cleaned up');

    // Live TV: nothing yet; a list that cannot be read is refused; admins only.
    assert.deepEqual((await k.get('/api/livetv')).data.channels, []);
    assert.equal((await k.post('/api/livetv/lists', { url: 'https://example.com/x.m3u' })).status, 403);
    const m3u = http.createServer((req, res) => { res.end(req.url === '/ok.m3u' ? '#EXTM3U\n#EXTINF:-1 group-title="News",Test News\nhttp://127.0.0.1:9/a.m3u8\n' : 'nothing'); }).listen(0);
    await new Promise(r => m3u.once('listening', r));
    try {
      const mb = `http://127.0.0.1:${m3u.address().port}`;
      assert.equal((await a.post('/api/livetv/lists', { name: 'Bad', url: mb + '/bad' })).status, 400);
      assert.equal((await a.post('/api/livetv/lists', { name: 'Mine', url: mb + '/ok.m3u' })).status, 200);
      const tv = (await k.get('/api/livetv')).data; assert.equal(tv.channels[0].name, 'Test News'); assert.equal(tv.lists[0].url, undefined, 'members do not see the list address');
    } finally { m3u.close(); }

    // Wake: the address, once an admin set it; the sleep settings are for admins.
    assert.deepEqual((await k.get('/api/power/wake-info')).data, { mac: '', on: false });
    assert.equal((await k.get('/api/power')).status, 403);
    const pw = await a.put('/api/power', { mac: 'AA-BB-CC-DD-EE-FF' }); assert.equal(pw.status, 200);
    assert.deepEqual((await k.get('/api/power/wake-info')).data, { mac: 'aa:bb:cc:dd:ee:ff', on: true });
    assert.match((await a.get('/api/power')).data.pub, /^ssh-ed25519 /);

    // Guest pass: ends by itself; signed out and cannot sign in again.
    assert.equal((await a.put(`/api/users/${sam.id}`, { guestUntil: Date.now() + 1500 })).status, 200);
    assert.equal((await k.get('/api/me')).data.user.name, 'sam');
    await sleep(1800);
    assert.equal((await k.get('/api/me')).data.user, null, 'signed out');
    assert.equal((await k.get('/api/me/limits')).status, 401);
    const again = await client(s.base).post('/api/login', { name: 'sam', password: 'samsamsam' });
    assert.equal(again.status, 403); assert.match(again.data.error, /guest pass has ended/);
    assert.equal((await a.put(`/api/users/${(await a.get('/api/me')).data.user.id}`, { guestUntil: Date.now() + 864e5 })).status, 400, 'an admin cannot be a guest');
  } finally { await s.stop(); srv.close(); }
});

test('downloads: each torrent says which tracker it is from', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  await new Promise(r => srv.once('listening', r));
  const s = await boot(), a = client(s.base); await setup(a);
  try {
    const sid = (await a.post('/api/services', { type: 'qbittorrent', name: 'qB', url: `http://127.0.0.1:${srv.address().port}/qbittorrent`, user: 'u', pass: 'p' })).data.id;
    const l = (await a.get(`/api/qb/${sid}/list`)).data.torrents;
    assert.deepEqual(l.map(x => x.tracker), ['demo-tracker.org', 'open.tracker.example', 'private-hd.net', 'torrent.ubuntu.com']);
  } finally { await s.stop(); srv.close(); }
});
