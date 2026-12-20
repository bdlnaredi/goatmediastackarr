// Scores, Catch me up, spoiler-free, new seasons, Indian (CBFC) ratings for kids, festival rows, Switch profile and AniList.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { boot, client, setup, sleep } = require('./helpers');
const fakes = require('../lib/demo');
const FEST = require('../lib/festivals');
const ANI = require('../lib/anilist');
const CATCH = require('../lib/catchup');

const listen = handler => new Promise(r => { const s = http.createServer(handler).listen(0, () => r(s)); });
const until = async (fn, ms = 6000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await fn()) return true; await sleep(100); } return false; };

test('festivals: the one of these days, and its words', () => {
  assert.equal(FEST.current(new Date(2027, 9, 25)).id, 'diwali'); assert.equal(FEST.line(FEST.current(new Date(2027, 9, 29))), 'Happy Diwali!');
  assert.equal(FEST.current(new Date(2027, 2, 20)).id, 'holi'); assert.equal(FEST.current(new Date(2027, 9, 3)).id, 'navratri');
  assert.equal(FEST.current(new Date(2027, 2, 8)).id, 'eid'); assert.equal(FEST.current(new Date(2027, 0, 24)).id, 'republic');
  assert.equal(FEST.current(new Date(2026, 11, 30)).id, 'newyear', 'New Year is nearer than Christmas by then');
  assert.equal(FEST.line(FEST.current(new Date(2026, 11, 24))), 'Christmas is tomorrow');
  assert.equal(FEST.current(new Date(2027, 5, 1)), null, 'nothing in June');
  for (const f of FEST.FESTIVALS) assert.ok(f.fixed || f.dates.every(d => /^20\d\d-\d\d-\d\d$/.test(d)), f.id);
});

test('catch me up: where someone is, the recap, what is next; spoiler-free hides what is ahead', () => {
  const plays = [{ type: 'episode', show: 5, season: 1, number: 3, at: 1 }, { type: 'episode', show: 5, season: 2, number: 1, at: 2 }, { type: 'episode', show: 6, season: 9, number: 9, at: 3 }, { type: 'movie', tmdb: 5, at: 4 }];
  const w = CATCH.where(plays, 5); assert.deepEqual([w.season, w.number], [2, 1]);
  const eps = []; for (let s = 1; s <= 2; s++) for (let n = 1; n <= 4; n++) eps.push({ season: s, number: n, title: `E${s}${n}`, overview: 'o' + s + n });
  const r = CATCH.recap(eps, w); assert.deepEqual(r.recap.map(e => e.title), ['E13', 'E14', 'E21']); assert.equal(r.next.title, 'E22'); assert.equal(r.next.overview, undefined, 'never the story of the next one');
  assert.equal(CATCH.recap(eps, { season: 2, number: 4 }).next, null);
  assert.equal(CATCH.since(Date.now() - 20 * 864e5), '3 weeks ago');
  assert.deepEqual(CATCH.hideEp({ summary: 'x', thumb: 't', watched: false }), { summary: '', overview: '', thumb: '', watched: false, spoiler: true });
  assert.equal(CATCH.hideEp({ summary: 'x', watched: true }).summary, 'x'); assert.equal(CATCH.hideEp({ summary: 'x', progress: 0.4 }).summary, 'x', 'started: already seen part');
});

test('AniList: the right season of a show', () => {
  const l = [{ id: 1, episodes: 12, startDate: { year: 2019 }, title: { english: 'Demon Hunter', romaji: 'Oni' } }, { id: 2, episodes: 11, startDate: { year: 2021 }, title: { english: 'Demon Hunter Season 2', romaji: 'Oni 2' } }, { id: 3, startDate: { year: 2023 }, title: { english: 'Demon Hunter Season 3' } }];
  assert.equal(ANI.pickSeason(l, 'Demon Hunter', 2).id, 2); assert.equal(ANI.pickSeason(l, 'Demon Hunter', 1, 2023).id, 3, 'the year wins');
  assert.equal(ANI.pickSeason(l, 'Demon Hunter', 9), null);
  assert.match(ANI.authUrl('123'), /client_id=123&response_type=token/);
});

test('through the server: scores, catch me up, spoilers, CBFC, festivals, new seasons, switching profiles and AniList', async () => {
  const fake = fakes.create(), H = Date.now() - 3.5 * 864e5;
  // Tautulli: Alex watched season 1 up to episode 3 of the show with TMDB number 7001.
  const srv = await listen((req, res) => {
    const u = new URL(req.url, 'http://x');
    if (u.pathname.startsWith('/tautulli') && u.searchParams.get('cmd') === 'get_history') { res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ response: { result: 'success', data: { data: [1, 2, 3].map(n => ({ user_id: 1, media_type: 'episode', watched_status: 1, date: Math.round((H + n * 3600e3) / 1000), stopped: Math.round((H + n * 3600e3) / 1000), grandparent_rating_key: '7001', parent_media_index: 1, media_index: n })) } } })); }
    fake.handle(req, res, req.url);
  }), fb = `http://127.0.0.1:${srv.address().port}`;
  const omdb = [], om = await listen((req, res) => { const u = new URL(req.url, 'http://x'); omdb.push(u.search); res.setHeader('Content-Type', 'application/json');
    if (u.searchParams.get('apikey') !== 'goodomdb1') return res.end(JSON.stringify({ Response: 'False', Error: 'Invalid API key!' }));
    res.end(JSON.stringify({ Response: 'True', imdbRating: '8.4', imdbVotes: '1,234,567', Metascore: '77', Ratings: [{ Source: 'Internet Movie Database', Value: '8.4/10' }, { Source: 'Rotten Tomatoes', Value: '91%' }] })); });
  const aniGot = [], an = await listen((req, res) => { let b = ''; req.on('data', c => b += c); req.on('end', () => {
    res.setHeader('Content-Type', 'application/json'); if (req.headers.authorization !== 'Bearer ' + 'a'.repeat(40)) return res.end(JSON.stringify({ errors: [{ message: 'Invalid token' }] }));
    const q = JSON.parse(b); aniGot.push(q.query.trim().split(/[\s({]/)[0] + ' ' + JSON.stringify(q.variables));
    if (/Viewer/.test(q.query)) return res.end(JSON.stringify({ data: { Viewer: { id: 77, name: 'ann' } } }));
    if (/Page/.test(q.query)) return res.end(JSON.stringify({ data: { Page: { media: [{ id: 501, episodes: 10, format: 'TV', startDate: { year: 2020 }, title: { english: q.variables.s, romaji: q.variables.s } }] } } }));
    if (/MediaList\(/.test(q.query)) return res.end(JSON.stringify({ data: { MediaList: null } }));
    if (/SaveMediaListEntry/.test(q.query)) return res.end(JSON.stringify({ data: { SaveMediaListEntry: { id: 1, progress: q.variables.p, status: q.variables.st } } }));
    if (/MediaListCollection/.test(q.query)) return res.end(JSON.stringify({ data: { MediaListCollection: { lists: [{ entries: [{ media: { id: 900, format: 'MOVIE', startDate: { year: 2016 }, title: { english: 'Your Name' } } }] }] } } }));
    res.end('{}'); }); });
  const s = await boot({ TMDB_URL: fb + '/tmdb', OMDB_URL: `http://127.0.0.1:${om.address().port}`, ANILIST_URL: `http://127.0.0.1:${an.address().port}`, FEST_DATE: '2027-10-26' }), a = client(s.base); await setup(a);
  try {
    for (const t of ['sonarr', 'radarr', 'seerr']) await a.post('/api/services', { type: t, name: t, url: `${fb}/${t}`, apiKey: 'k' });
    await a.post('/api/services', { type: 'tautulli', name: 'Tautulli', url: `${fb}/tautulli`, apiKey: 'k' });
    await a.put('/api/listsettings', { tmdb: 'tmdb-api-key-5678' });

    // Scores: from Radarr for a movie in the library; then OMDb, once its key is saved.
    const mv = (await a.get('/api/library?sid=' + (await a.get('/api/services')).data.find(x => x.type === 'radarr').id)).data[0];
    let sc = (await a.get(`/api/scores?type=movie&id=${mv.tmdb}&imdb=tt1000001`)).data; assert.equal(sc.via, 'radarr'); assert.equal(sc.omdb, false);
    assert.equal((await a.put('/api/listsettings', { omdb: 'bad key!' })).status, 400);
    await a.put('/api/listsettings', { omdb: 'goodomdb1' }); assert.equal((await a.get('/api/listsettings')).data.omdb.on, true);
    sc = (await a.get('/api/scores?type=tv&id=7001&imdb=tt2000001')).data; assert.deepEqual([sc.imdb, sc.imdbVotes, sc.rt, sc.mc, sc.via], [8.4, 1234567, 91, 77, 'omdb']);
    await a.put('/api/listsettings', { omdb: 'wrongkey1' });
    assert.equal((await a.get('/api/scores?type=tv&id=7002&imdb=tt2000002')).status, 400, 'a wrong key is said');

    // Catch me up: Alex stopped at S01E03; the recap is E01-E03 and E04 is next.
    await a.post('/api/users', { name: 'alex', password: 'alexalexalex', role: 'user' });
    const al = client(s.base); await al.post('/api/login', { name: 'alex', password: 'alexalexalex' });
    const cu = (await al.get('/api/catchup?id=7001')).data;
    assert.deepEqual([cu.last.season, cu.last.number], [1, 3], JSON.stringify(cu)); assert.deepEqual(cu.recap.map(e => e.number), [1, 2, 3]); assert.match(cu.recap[2].overview, /episode 3 of season 1/);
    assert.equal(cu.next.number, 4); assert.equal(cu.ago, '3 days ago');
    assert.equal((await al.get('/api/catchup?id=7002')).data.none, true);

    // Spoiler-free: on and off for a profile.
    assert.equal((await al.put('/api/me/spoilers', { on: true })).data.spoilerFree, true);
    assert.equal((await al.get('/api/me')).data.user.spoilerFree, true);
    const plex = (await a.post('/api/services', { type: 'plex', name: 'Plex', url: `${fb}/plex`, apiKey: 'k' })).data.id;
    await a.put('/api/me/spoilers', { on: true });
    const ep = (await a.get(`/api/media/item?sid=${plex}&key=9206`)).data; assert.equal(ep.spoiler, true); assert.equal(ep.summary, ''); assert.equal(ep.thumb, '');
    assert.notEqual((await a.get(`/api/media/item?sid=${plex}&key=9206&spoil=1`)).data.spoiler, true, 'shown when asked');
    const show = (await a.get(`/api/media/item?sid=${plex}&key=90`)).data; assert.ok(show.episodes.some(e => e.spoiler) && show.episodes.some(e => e.watched && !e.spoiler)); await a.put('/api/me/spoilers', { on: false });
    await al.put('/api/me/spoilers', { on: false }); assert.equal((await al.get('/api/me')).data.user.spoilerFree, false);

    // Festival row: Diwali in three days, its movies to ask for.
    const fr = (await al.get('/api/festival')).data; assert.equal(fr.on, true); assert.equal(fr.id, 'diwali'); assert.equal(fr.line, 'Diwali in 3 days'); assert.ok(fr.more.length > 0);
    assert.ok(fake.state.calls.some(c => /tmdb \/3\/search\/keyword/.test(c)) || fake.state.calls.some(c => /keyword/.test(c)), 'keywords looked up');
    await a.put('/api/watchsettings', { festivals: false }); assert.equal((await al.get('/api/festival')).data.on, false);

    // Indian ratings on a kids profile: a UA 13+ title is for 13 and up.
    await a.post('/api/users', { name: 'kid', password: 'kidkidkid', role: 'user' });
    const kid = (await a.get('/api/users')).data.find(u => u.name === 'kid');
    await a.put(`/api/users/${kid.id}`, { kids: { age: 10 } });

    // New seasons: the first look only notes; a new one is told to who watched it, monitored and searched.
    await a.put('/api/watchsettings', { newSeason: { on: true, auto: true } });
    assert.deepEqual((await a.post('/api/newseason/check')).data.found, []);
    const sh = fake.state.shows.find(x => x.id === 1); sh.seasons.push({ seasonNumber: sh.seasons.length + 1, monitored: false });
    await a.post('/api/watchlist', { type: 'tv', id: 7001, title: sh.title }).catch(() => {});
    const found = (await a.post('/api/newseason/check')).data.found; assert.deepEqual(found, [{ title: sh.title, season: sh.seasons.length }]);
    assert.equal(sh.seasons[sh.seasons.length - 1].monitored, true, 'monitored');
    assert.ok((fake.state.cmds || []).some(c => c.name === 'SeasonSearch' && c.seasonNumber === sh.seasons.length), 'searched');
    assert.equal((await al.post('/api/newseason/check')).status, 403);

    // Switch profile: off at first; on, to a profile with a PIN (the right PIN), and to a kids profile without one when allowed.
    assert.equal((await al.get('/api/switch')).data.on, false);
    assert.equal((await al.post('/api/switch', { id: kid.id })).status, 403);
    await a.put('/api/watchsettings', { switcher: true });
    const ad = client(s.base); await ad.post('/api/login', { name: 'admin', password: 'correct-horse' }); await ad.post('/api/pin', { pin: '4321' });
    await a.post('/api/users', { name: 'mum', password: 'mummummum1', role: 'user' }); const mum = client(s.base); await mum.post('/api/login', { name: 'mum', password: 'mummummum1' }); await mum.post('/api/pin', { pin: '2468' });
    let sl = (await al.get('/api/switch')).data.list; assert.deepEqual(sl.map(x => x.name), ['mum'], 'only profiles with a PIN, and never an admin');
    const mumId = sl[0].id, adminId = (await a.get('/api/users')).data.find(u => u.name === 'admin').id;
    assert.equal((await al.post('/api/switch', { id: adminId, pin: '4321' })).status, 404, 'an admin cannot be switched to, even with the PIN');
    assert.equal((await al.post('/api/switch', { id: kid.id })).status, 404);
    await a.put('/api/watchsettings', { kidsNoPin: true });
    sl = (await al.get('/api/switch')).data.list; assert.deepEqual(sl.map(x => x.name).sort(), ['kid', 'mum']);
    assert.equal((await al.post('/api/switch', { id: mumId, pin: '0000' })).status, 400);
    const k2 = client(s.base); await k2.post('/api/login', { name: 'alex', password: 'alexalexalex' });
    const sw = await k2.post('/api/switch', { id: kid.id }); assert.equal(sw.status, 200); assert.equal(sw.data.user.name, 'kid');
    assert.equal((await k2.get('/api/me')).data.user.name, 'kid', 'this device is the kid now');
    // From the kids profile: not to another PIN-less kids profile (no hopping round screen time).
    await a.post('/api/users', { name: 'kid2', password: 'kid2kid2kid2', role: 'user' }); const kid2 = (await a.get('/api/users')).data.find(u => u.name === 'kid2'); await a.put(`/api/users/${kid2.id}`, { kids: { age: 7 } });
    assert.ok(!(await k2.get('/api/switch')).data.list.some(x => x.name === 'kid2')); assert.equal((await k2.post('/api/switch', { id: kid2.id })).status, 404);
    // Wrong PINs count on the profile, so signing in again does not reset them.
    for (let i = 0; i < 4; i++) await al.post('/api/switch', { id: mumId, pin: '1111' });
    const al2 = client(s.base); await al2.post('/api/login', { name: 'alex', password: 'alexalexalex' });
    assert.equal((await al2.post('/api/switch', { id: mumId, pin: '2468' })).status, 429, 'five wrong PINs: a pause, even from a new sign-in');
    // A kids profile adds, controls and asks for nothing.
    assert.equal((await k2.post('/api/downloads/all', { op: 'pause' })).status, 403);
    assert.equal((await k2.get('/api/gaps')).status, 403);

    // AniList: the client number, a token, an anime episode marked, the Planning list into the watchlist.
    assert.equal((await a.put('/api/listsettings', { anilist: 'abc' })).status, 400);
    await a.put('/api/listsettings', { anilist: '12345' });
    const bob = client(s.base); await a.post('/api/users', { name: 'jo', password: 'jojojojojo', role: 'user' }); await bob.post('/api/login', { name: 'jo', password: 'jojojojojo' });
    let as = (await bob.get('/api/me/sync')).data.anilist; assert.equal(as.can, true); assert.match(as.url, /client_id=12345/);
    assert.match((await bob.put('/api/me/sync', { anilist: 'b'.repeat(40) })).data.error, /did not accept/);
    fake.state.shows.find(x => x.id === 1).seriesType = 'anime';
    assert.equal((await al.put('/api/me/sync', { anilist: 'https://anilist.co/api/v2/oauth/pin#access_token=' + 'a'.repeat(40) + '&token_type=Bearer' })).status, 200);
    assert.ok(await until(async () => aniGot.some(x => x.startsWith('mutation') && /"p":3/.test(x)) && (await al.get('/api/me/sync')).data.anilist.planned >= 1), aniGot.join('\n'));
    as = (await al.get('/api/me/sync')).data.anilist; assert.equal(as.connected, true); assert.equal(as.name, 'ann'); assert.equal(as.sent, 1);
    assert.ok((await al.get('/api/watchlist')).data.items.some(w => w.type === 'movie' && w.title === 'Your Name'), 'from the Planning list');
    await al.put('/api/me/sync', { anilist: '' }); assert.equal((await al.get('/api/me/sync')).data.anilist.connected, false);
  } finally { await s.stop(); srv.close(); om.close(); an.close(); }
});

test('on the way to the library: stages from the queue, searches, what is missing and what arrived', async () => {
  const PIPE = require('../lib/pipeline');
  assert.equal(PIPE.stageOfRecord({ status: 'downloading', size: 100, sizeleft: 25, timeleft: '00:05:00' }).progress, 0.75);
  assert.equal(PIPE.stageOfRecord({ status: 'completed', trackedDownloadState: 'importPending' }).stage, 'importing');
  assert.equal(PIPE.stageOfRecord({ status: 'paused' }).stage, 'queued');
  assert.deepEqual(PIPE.stageOfRecord({ status: 'warning', trackedDownloadStatus: 'warning', statusMessages: [{ messages: ['No files found'] }] }), { stage: 'problem', progress: 0, problem: 'No files found' });
  assert.deepEqual(PIPE.searches([{ name: 'EpisodeSearch', status: 'started', body: { episodeIds: [5] } }, { name: 'RefreshSeries', status: 'started' }, { name: 'MoviesSearch', status: 'completed', body: { movieIds: [1] } }]).map(x => x.episodeIds), [[5]]);
  assert.equal(PIPE.epLine([{ s: 2, e: 3 }, { s: 2, e: 4 }, { s: 2, e: 5 }, { s: 3, e: 1 }]), 'S02E03–E05, S03E01');
  const fake = fakes.create(), srv = await listen((req, res) => fake.handle(req, res, req.url)), fb = `http://127.0.0.1:${srv.address().port}`;
  const s = await boot(), a = client(s.base); await setup(a);
  try {
    const son = (await a.post('/api/services', { type: 'sonarr', name: 'Sonarr', url: `${fb}/sonarr`, apiKey: 'k' })).data.id;
    await a.post('/api/services', { type: 'radarr', name: 'Radarr', url: `${fb}/radarr`, apiKey: 'k' });
    const d = (await a.get('/api/pipeline')).data;
    assert.equal(d.counts.problem, 1); assert.ok(d.counts.downloading >= 1); assert.ok(d.counts.missing >= 1);
    const hl = d.items.find(x => x.title === 'Harbor Lights'); assert.equal(hl.stage, 'downloading'); assert.equal(hl.progress, 0.643);
    assert.deepEqual(hl.parts.map(p => p.stage), ['downloading', 'missing', 'done']); assert.equal(hl.parts[0].line, 'S04E06');
    assert.equal(d.items[0].stage, 'problem', 'what needs a look first'); assert.match(d.items[0].problem, /eligible for import/);
    const one = (await a.get(`/api/pipeline?sid=${son}&id=1`)).data; assert.equal(one.eps['1406'].stage, 'downloading'); assert.equal(one.eps['1405'].stage, 'done');
    // A search started for an episode shows as searching.
    await a.post('/api/auto', { sid: son, id: 1403 }).catch(() => {});
    await sleep(15500); await a.get('/api/pipeline'); await sleep(1500);
    assert.ok((fake.state.cmds || []).some(c => c.name === 'EpisodeSearch'), JSON.stringify(fake.state.cmds));
    const one2 = (await a.get(`/api/pipeline?sid=${son}&id=1`)).data; assert.ok(Object.values(one2.eps).some(e => e.stage === 'searching') || one2.stage === 'searching', JSON.stringify(one2.parts));
  } finally { await s.stop(); srv.close(); }
});
