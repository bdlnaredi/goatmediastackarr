// Bedtime, Surprise me, watch history brought in, following people, the player's languages and torrents a tracker
// has removed ("unregistered").
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { boot, client, setup } = require('./helpers');
const fakes = require('../lib/demo');
const BED = require('../lib/bedtime');
const SURP = require('../lib/surprise');
const HIST = require('../lib/history');

test('bedtime: overnight, daytime and school nights', () => {
  const at = (day, h, m = 0) => new Date(2026, 11, 13 + ((day - 0 + 7) % 7), h, m);   // 13 Dec 2026 is a Sunday
  const bt = { from: '21:00', to: '07:00' };
  assert.equal(BED.isNow(bt, at(0, 22)), true); assert.equal(BED.isNow(bt, at(1, 6, 59)), true);
  assert.equal(BED.isNow(bt, at(1, 7)), false); assert.equal(BED.isNow(bt, at(1, 20, 59)), false);
  const school = { ...bt, school: true };
  assert.equal(BED.isNow(school, at(4, 23)), true, 'Thursday night');
  assert.equal(BED.isNow(school, at(5, 23)), false, 'Friday night is free');
  assert.equal(BED.isNow(school, at(6, 6)), false, 'Saturday morning (after Friday night)');
  assert.equal(BED.isNow(school, at(1, 6)), true, 'Monday morning (after Sunday night)');
  assert.equal(BED.isNow({ from: '13:00', to: '15:00' }, at(2, 14)), true, 'an afternoon nap');
  assert.equal(BED.clean({ from: '25:00', to: '07:00' }), null); assert.equal(BED.clean(null), null);
});

test('surprise: leaves out what was watched and leans to liked genres', () => {
  const lib = [
    { tmdb: 1, title: 'Seen Comedy', genres: ['Comedy'], have: 1, runtime: 90, rating: 7 },
    { tmdb: 2, title: 'Comedy Two', genres: ['Comedy'], have: 1, runtime: 95, rating: 6 },
    { tmdb: 3, title: 'Long Drama', genres: ['Drama'], have: 1, runtime: 170, rating: 9 },
    { tmdb: 4, title: 'Missing', genres: ['Comedy'], have: 0, runtime: 80 },
    { tmdb: 5, title: 'A Show', genres: ['Comedy'], have: 3, tv: true, cert: 'TV-PG' },
  ], seen = new Set(['movie:1']);
  assert.deepEqual(SURP.taste(lib, seen), { Comedy: 1 });
  let r = SURP.pick(lib, seen, { kind: 'movie', max: 120 }, 3, () => 0);
  assert.deepEqual(r.picks.map(x => x.title), ['Comedy Two']); assert.equal(r.pool, 1);
  r = SURP.pick(lib, seen, { kind: 'any', family: true }, 3, () => 0);
  assert.deepEqual(r.picks.map(x => x.title), ['A Show'], 'only rated family-friendly');
  assert.equal(SURP.pick(lib, seen, { mood: 'scary' }).pool, 0);
});

test('history: Letterboxd and Netflix exports', () => {
  const lb = HIST.parse('Date,Name,Year,Letterboxd URI\n2024-01-02,"Paper Lanterns, Again",2025,https://boxd.it/a\n2024-01-05,Glass Meridian,2024,https://boxd.it/b\n');
  assert.equal(lb.kind, 'letterboxd'); assert.deepEqual(lb.items.map(x => [x.title, x.year, x.type]), [['Paper Lanterns, Again', 2025, 'movie'], ['Glass Meridian', 2024, 'movie']]);
  const nf = HIST.parse('﻿Title,Date\n"Stranger Things: Season 1: Chapter One",1/2/24\n"Stranger Things: Season 1: Chapter Two",1/3/24\n"Mission: Impossible",2/2/24\n"Squid Game: Episode 1",3/3/24\n');
  assert.equal(nf.kind, 'netflix');
  assert.deepEqual(nf.items.map(x => [x.title, x.type]), [['Stranger Things', 'tv'], ['Mission: Impossible', 'movie'], ['Squid Game', 'tv']]);
  assert.equal(HIST.parse('a,b\n1,2').kind, '');
  const lib = [{ title: 'The Glass Meridian', year: 2024, tmdb: 9, tv: false }, { title: 'Stranger Things', year: 2016, tmdb: 66, tv: true }];
  assert.equal(HIST.matchLib({ title: 'Glass Meridian', year: 2025, type: 'movie' }, lib).tmdb, 9, '"the" and a year apart');
  assert.equal(HIST.matchLib({ title: 'Glass Meridian', year: 2010, type: 'movie' }, lib), null);
  assert.equal(HIST.matchLib({ title: 'stranger things', type: 'tv' }, lib).tmdb, 66);
});

test('through the server: bedtime blocks playing, history, surprise, languages and following', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  await new Promise(r => srv.once('listening', r));
  const fb = `http://127.0.0.1:${srv.address().port}`;
  const s = await boot({ PERSON_FIRST_MS: '600000' }), a = client(s.base); await setup(a);
  try {
    const ids = {};
    for (const t of ['radarr', 'sonarr', 'seerr', 'plex']) ids[t] = (await a.post('/api/services', { type: t, name: t, url: `${fb}/${t}`, apiKey: 'k' })).data.id;
    await a.post('/api/users', { name: 'kid', password: 'kidkidkid', role: 'user' });
    const kid = (await a.get('/api/users')).data.find(u => u.name === 'kid'); await a.put(`/api/users/${kid.id}/access`, { access: Object.values(ids) });
    const k = client(s.base); await k.post('/api/login', { name: 'kid', password: 'kidkidkid' });
    // Bedtime all day long (so the test does not depend on the clock): playing waits.
    const now = new Date(), hm = d => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    assert.equal((await a.put(`/api/users/${kid.id}`, { bedtime: { from: hm(new Date(now - 3600e3)), to: hm(new Date(+now + 3600e3)) } })).status, 200);
    const me = (await k.get('/api/me')).data.user; assert.equal(me.bedNow, true); assert.ok(me.bedtime.from);
    const pl = await k.post('/api/play', { sid: ids.plex, key: '901' }); assert.equal(pl.status, 403); assert.equal(pl.data.bedtime, true);
    assert.equal((await a.put(`/api/users/${(await a.get('/api/users')).data.find(u => u.role === 'admin').id}`, { bedtime: { from: '21:00', to: '07:00' } })).status, 400, 'admins have no bedtime');
    await a.put(`/api/users/${kid.id}`, { bedtime: null });
    assert.equal((await k.get('/api/me')).data.user.bedNow, false);
    // Languages for the player.
    assert.deepEqual((await k.put('/api/me/langs', { audio: ['hi', 'xx', 'en', 'hi'], subs: 'en' })).data, { audio: ['hi', 'en'], subs: 'en' });
    assert.deepEqual((await k.get('/api/me')).data.user.audioLangs, ['hi', 'en']);
    // Surprise me, then Glass Meridian brought in from Letterboxd as watched: it is left out.
    let sp = (await a.get('/api/surprise?kind=movie')).data; assert.ok(sp.pool > 0);
    const before = sp.pool;
    const h = (await a.post('/api/me/history', { csv: 'Date,Name,Year,Letterboxd URI\n2024-01-02,Glass Meridian,2024,https://boxd.it/x\n' })).data;
    assert.equal(h.kind, 'letterboxd'); assert.equal(h.found, 1);
    sp = (await a.get('/api/surprise?kind=movie')).data; assert.equal(sp.pool, before - 1); assert.ok(!sp.picks.some(x => x.title === 'Glass Meridian'));
    assert.equal((await a.post('/api/me/history', { csv: 'nope' })).status, 400);
    assert.equal((await a.get('/api/me/history')).data.count, 1);
    // Following a person: what they were in already is not news.
    assert.deepEqual((await a.post('/api/people/9001/follow', { name: 'Ana Reyes', auto: true })).data, { following: true, auto: true });
    assert.equal((await a.get('/api/people/follows')).data[0].name, 'Ana Reyes');
    assert.deepEqual((await a.get('/api/person?id=9001')).data.follow, { on: true, auto: true });
    assert.equal((await k.post('/api/people/9001/follow', { name: 'x', auto: true })).data.auto, true);
    await a.del('/api/people/9001/follow'); assert.equal((await a.get('/api/people/follows')).data.length, 0);
  } finally { await s.stop(); srv.close(); }
});

test('a torrent the tracker removed is taken out at once and searched for again', async () => {
  const calls = [];
  const qb = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'); calls.push(u.pathname);
    const j = o => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (u.pathname === '/api/v2/auth/login') { res.writeHead(200, { 'Set-Cookie': 'SID=x' }); return res.end('Ok.'); }
    if (u.pathname === '/api/v2/torrents/info') return j([{ hash: 'a'.repeat(40), name: 'Gone.Release', state: 'downloading', progress: 0.3, size: 1e9 }, { hash: 'b'.repeat(40), name: 'Fine.Release', state: 'downloading', progress: 0.2, size: 1e9 }]);
    if (u.pathname === '/api/v2/torrents/trackers') return j(u.searchParams.get('hash') === 'a'.repeat(40) ? [{ url: '** [DHT] **', msg: '' }, { url: 'https://tracker.example/announce', msg: 'Unregistered torrent' }] : [{ url: 'https://tracker.example/announce', msg: '' }]);
    if (u.pathname === '/api/v2/app/version') return res.end('v5.0.0');
    let b = ''; req.on('data', c => b += c); req.on('end', () => { if (u.pathname === '/api/v2/torrents/delete') calls.push('delete:' + b); res.end('Ok.'); });
  }).listen(0);
  await new Promise(r => qb.once('listening', r));
  const s = await boot({ MONITOR_MS: '300' }), a = client(s.base); await setup(a);
  try {
    await a.post('/api/services', { type: 'qbittorrent', name: 'qB', url: `http://127.0.0.1:${qb.address().port}`, user: 'u', pass: 'p' });
    assert.equal((await a.put('/api/dlrules', { stuck: { on: true, hours: 6, onlyArr: false, block: false, search: false } })).status, 200);
    const t = Date.now(); while (!calls.some(c => c.startsWith('delete:')) && Date.now() - t < 8000) await new Promise(r => setTimeout(r, 100));
    const del = calls.find(c => c.startsWith('delete:'));
    assert.ok(del, 'removed'); assert.match(decodeURIComponent(del), /a{40}/); assert.doesNotMatch(decodeURIComponent(del), /b{40}/, 'the other one stays');
    const d = (await a.get('/api/dlrules')).data;
    assert.equal(d.stuck.unreg, true); assert.match(JSON.stringify(d.stuckLog), /removed by the tracker: Unregistered torrent/);
  } finally { await s.stop(); qb.close(); }
});

test('Refract: a personal key connects, its history comes in, and plays go to it', async () => {
  const got = [];
  const rf = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'), j = (o, c = 200) => { res.writeHead(c, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)); };
    if (req.headers.authorization !== 'Bearer rfk_goodkey123') return j({ error: 'no' }, 401);
    let b = ''; req.on('data', c => b += c); req.on('end', () => {
      got.push(req.method + ' ' + u.pathname + u.search + (b ? ' ' + b : '') + (req.headers['idempotency-key'] ? ' ik' : ''));
      if (u.pathname === '/v1/me') return j({ username: 'ann' });
      if (u.pathname === '/v1/history/movies' && req.method === 'GET') return u.searchParams.get('cursor')
        ? j({ data: [{ movie: { type: 'movie', ids: { refract: 'r2', tmdb: 5002 } } }], next_cursor: null, has_more: false })
        : j({ data: [{ movie: { type: 'movie', ids: { refract: 'r1', tmdb: 5001 } } }], next_cursor: 'c2', has_more: true });
      if (u.pathname === '/v1/history/episodes' && req.method === 'GET') return j({ data: [{ show: { type: 'show', ids: { refract: 's1', tmdb: 7001 } }, episode: { season: 1, number: 2 } }], next_cursor: null, has_more: false });
      if (u.pathname.startsWith('/v1/search/tmdb/')) return j({ data: [{ type: u.searchParams.get('type'), ids: { refract: 'x' + u.pathname.split('/').pop() } }] });
      if (u.pathname === '/v1/history/movies' && req.method === 'POST') return j({ id: 'p1' }, 201);
      if (u.pathname.startsWith('/v1/history/episodes/') && req.method === 'PUT') return j({}, 201);
      j({}, 404);
    });
  }).listen(0);
  await new Promise(r => rf.once('listening', r));
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  await new Promise(r => srv.once('listening', r));
  const s = await boot({ REFRACT_URL: `http://127.0.0.1:${rf.address().port}` }), a = client(s.base); await setup(a);
  try {
    const plex = (await a.post('/api/services', { type: 'plex', name: 'Plex', url: `http://127.0.0.1:${srv.address().port}/plex`, apiKey: 'k' })).data.id;
    assert.equal((await a.put('/api/me/sync', { refract: 'nope' })).status, 400);
    assert.match((await a.put('/api/me/sync', { refract: 'rfk_wrongkey999' })).data.error, /did not accept/);
    assert.equal((await a.put('/api/me/sync', { refract: 'rfk_goodkey123' })).status, 200);
    let st = (await a.get('/api/me/sync')).data.refract; assert.equal(st.connected, true); assert.equal(st.name, 'ann');
    // Its history: two pages of movies and a show.
    const h = (await a.post('/api/me/history', { source: 'refract' })).data;
    assert.equal(h.kind, 'refract'); assert.equal(h.found, 3);
    assert.equal((await a.get('/api/me/history')).data.refract, true);
    // Watched in the app's player: sent to Refract (found by its TMDB number), once.
    got.length = 0;
    await a.post('/api/play/done', { sid: plex, key: '901' });
    const t = Date.now(); while (!got.some(x => x.startsWith('POST /v1/history/movies')) && Date.now() - t < 5000) await new Promise(r => setTimeout(r, 50));
    assert.ok(got.some(x => /^POST \/v1\/history\/movies .*"movie_id":"x\d+".* ik$/.test(x)), got.join('\n'));
    await a.put('/api/me/sync', { refract: '' }); assert.equal((await a.get('/api/me/sync')).data.refract.connected, false);
  } finally { await s.stop(); rf.close(); srv.close(); }
});
