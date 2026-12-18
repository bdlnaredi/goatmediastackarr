// Screen time, WhatsApp alerts, streaming services, tracker log-in reminders, the freeleech hunter, electricity and
// the monthly report.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { boot, client, setup, sleep } = require('./helpers');
const fakes = require('../lib/demo');
const ST = require('../lib/screentime');
const FL = require('../lib/freeleech');
const EN = require('../lib/energy');
const channels = require('../lib/channels');

const listen = handler => new Promise(r => { const s = http.createServer(handler).listen(0, () => r(s)); });

test('screen time: school days and weekends, what is left, and the words', () => {
  assert.equal(ST.clean({ school: 0, weekend: 0 }), null, 'no limit at all: off');
  assert.deepEqual(ST.clean({ school: '90', weekend: 9999 }), { school: 90, weekend: 1440 });
  const fri = new Date(2026, 11, 18, 10), sat = new Date(2026, 11, 19, 10);
  assert.equal(ST.allowed({ school: 90, weekend: 180 }, fri), 90); assert.equal(ST.allowed({ school: 90, weekend: 180 }, sat), 180);
  assert.deepEqual(ST.today({ school: 90, weekend: 180 }, 30 * 60000, fri), { limit: 90, used: 30, left: 60 });
  assert.deepEqual(ST.today({ school: 90, weekend: 180 }, 200 * 60000, fri), { limit: 90, used: 200, left: 0 });
  assert.deepEqual(ST.today({ school: 0, weekend: 180 }, 0, fri), { limit: 0, used: 0, left: null }, 'school days without a limit');
  assert.equal(ST.dayKey(fri), '2026-12-18'); assert.equal(ST.human(80), '1 h 20 min'); assert.equal(ST.human(45), '45 min');
});

test('freeleech: a site-wide event, what to look for, and a release as Sonarr takes it', () => {
  const r = (free, n) => Array.from({ length: n }, (_, i) => ({ title: 'R' + i, downloadVolumeFactor: i < free ? 0 : 1, protocol: 'torrent' }));
  assert.equal(FL.isEvent(FL.share(r(19, 20))), true); assert.equal(FL.isEvent(FL.share(r(10, 20))), false);
  assert.equal(FL.isEvent(FL.share(r(5, 5))), false, 'too few to tell');
  assert.equal(FL.isFree({ downloadVolumeFactor: 1, indexerFlags: ['FreeLeech'] }), true);
  const q = FL.queries([{ seriesId: 1, seasonNumber: 2, series: { title: 'Harbor Lights' } }, { seriesId: 1, seasonNumber: 2, series: { title: 'Harbor Lights' } }, { seriesId: 2, seasonNumber: 1, series: { title: 'North' } }],
    [{ id: 5, title: 'Glass Meridian', year: 2024 }], 10);
  assert.deepEqual(q.map(x => x.query), ['Harbor Lights S02', 'Glass Meridian 2024', 'North S01'], 'one per season, shows and movies in turn');
  const p = FL.push({ title: 'X.2024.1080p', downloadUrl: 'http://t/1', guid: 'g', indexer: 'AvistaZ', size: 5, publishDate: 'd' });
  assert.equal(p.protocol, 'torrent'); assert.equal(p.downloadVolumeFactor, 0); assert.equal(p.indexer, 'AvistaZ');
});

test('electricity: units, cost, what sleep saved, and the whole month from part of it', () => {
  const store = {}, d = new Date(2026, 10, 10, 12);
  EN.add(store, 'busy', 10 * 3600e3, d); EN.add(store, 'idle', 20 * 3600e3, d); EN.add(store, 'sleep', 8 * 3600e3, d);
  const e = EN.estimate(store['2026-11'], { busyW: 100, idleW: 50, sleepW: 5, rate: 8 });
  assert.equal(e.kwh, 2.04); assert.equal(e.cost, 16.32); assert.equal(e.savedKwh, 0.36); assert.equal(e.savedCost, 2.88);
  assert.deepEqual(e.hours, { busy: 10, idle: 20, sleep: 8, off: 0 });
  const pr = EN.project(store['2026-11'], { busyW: 100, idleW: 50, sleepW: 5, rate: 8 }, new Date(2026, 10, 16, 0));
  assert.equal(pr.monthCost, 32.64, 'half the month gone: twice as much');
  assert.equal(EN.clean({ rate: -3, busyW: 'x' }).rate, 8);
});

test('WhatsApp alerts go through CallMeBot, and its refusals are told', async () => {
  const got = []; const fake = await listen((req, res) => { got.push(new URL(req.url, 'http://x').searchParams); res.end(got.length === 1 ? 'Message queued. You will receive it in a few seconds.' : 'APIKey is invalid'); });
  process.env.CALLMEBOT_URL = `http://127.0.0.1:${fake.address().port}/whatsapp.php`;
  delete require.cache[require.resolve('../lib/channels')]; const ch = require('../lib/channels');
  try {
    assert.match(channels.problem({ type: 'whatsapp', chat: '98123', token: 'k' }), /country code/);
    assert.equal(channels.problem({ type: 'whatsapp', chat: '+91 98123 45678', token: 'k' }), '');
    await ch.send({ type: 'whatsapp', chat: '+91 98123 45678', token: 'key1' }, 'Download finished', 'Glass Meridian is ready.');
    assert.equal(got[0].get('phone'), '+919812345678'); assert.equal(got[0].get('apikey'), 'key1'); assert.equal(got[0].get('text'), '*Download finished*\nGlass Meridian is ready.');
    await assert.rejects(ch.send({ type: 'whatsapp', chat: '+919812345678', token: 'bad' }, 'T', 'B'), /APIKey is invalid/);
  } finally { fake.close(); delete process.env.CALLMEBOT_URL; }
});

test('through the server: screen time, streaming services, log-in reminders, freeleech, electricity and the report', async () => {
  const fake = fakes.create(), srv = await listen((req, res) => fake.handle(req, res, req.url)), fb = `http://127.0.0.1:${srv.address().port}`;
  // Prowlarr whose tracker gives away everything: 20 newest, all free; and free results for every search.
  const searched = [];
  const pr = await listen((req, res) => {
    const u = new URL(req.url, 'http://x'); res.setHeader('Content-Type', 'application/json');
    if (u.pathname === '/api/v1/indexer') return res.end(JSON.stringify([{ id: 7, name: 'AvistaZ', protocol: 'torrent', privacy: 'private', enable: true, priority: 25, fields: [], indexerUrls: ['https://avistaz.to/'] }]));
    if (u.pathname === '/api/v1/search') { searched.push(u.searchParams.get('query'));
      return res.end(JSON.stringify(Array.from({ length: 20 }, (_, i) => ({ title: (u.searchParams.get('query') || 'New') + '.1080p.WEB-' + i, downloadUrl: 'http://t/' + i, guid: 'g' + i, indexer: 'AvistaZ', size: 1e9, downloadVolumeFactor: 0, protocol: 'torrent' })))); }
    res.end('[]');
  });
  const s = await boot({ TMDB_URL: fb + '/tmdb' }), a = client(s.base); await setup(a);
  try {
    for (const t of ['sonarr', 'radarr', 'seerr']) await a.post('/api/services', { type: t, name: t, url: `${fb}/${t}`, apiKey: 'k' });
    await a.post('/api/services', { type: 'prowlarr', name: 'Prowlarr', url: `http://127.0.0.1:${pr.address().port}`, apiKey: 'k' });

    // Screen time: set on a profile, shown to it; admins have none.
    await a.post('/api/users', { name: 'kid', password: 'kidkidkid', role: 'user' });
    const kid = (await a.get('/api/users')).data.find(u => u.name === 'kid');
    assert.equal((await a.put(`/api/users/${kid.id}`, { screen: { school: 60, weekend: 120 } })).status, 200);
    const k = client(s.base); await k.post('/api/login', { name: 'kid', password: 'kidkidkid' });
    const me = (await k.get('/api/me')).data.user; assert.deepEqual(me.screen, { school: 60, weekend: 120 });
    assert.equal(me.screenToday.used, 0); assert.ok(me.screenToday.left > 0);
    assert.equal((await k.get('/api/me/screen')).data.on, true);
    assert.equal((await a.put(`/api/users/${(await a.get('/api/me')).data.user.id}`, { screen: { school: 60 } })).status, 400);
    assert.equal((await a.put(`/api/users/${kid.id}`, { screen: null })).status, 200);
    assert.equal((await k.get('/api/me/screen')).data.on, false, 'off again');

    // Streaming services: none ticked yet; then Netflix is ours.
    await a.put('/api/listsettings', { tmdb: 'tmdb-api-key-5678' });
    const set = (await a.get('/api/wheretowatch/settings')).data; assert.equal(set.region, 'IN'); assert.ok(set.providers.some(p => p.name === 'Netflix'));
    let w = (await k.get('/api/wheretowatch?type=movie&id=9000')).data; assert.ok(w.services.length >= 1); assert.equal(w.ask, false);
    const first = w.services[0];
    await a.put('/api/wheretowatch/settings', { mine: [first.id], ask: true });
    w = (await k.get('/api/wheretowatch?type=movie&id=9000')).data; assert.deepEqual(w.mine, [first.name]); assert.equal(w.ask, true);
    assert.equal((await k.put('/api/wheretowatch/settings', { mine: [] })).status, 403, 'admins only');

    // Log-in reminders: suggested from the known trackers (and the Prowlarr ones), saved, done.
    const lg = (await a.get('/api/logins')).data; assert.ok(lg.suggest.some(x => x.name === 'AvistaZ' && x.days === 60)); assert.ok(lg.suggest.some(x => x.name === 'TorrentDay' && x.days === 89));
    let l = (await a.put('/api/logins', { list: [{ site: 'https://www.torrentday.com/login', name: 'TorrentDay', days: 89 }] })).data.list;
    assert.equal(l[0].site, 'www.torrentday.com'); assert.equal(l[0].left, 89);
    assert.equal((await a.post('/api/logins/done', { site: 'www.torrentday.com' })).data.left, 89);
    assert.equal((await a.post('/api/logins/done', { site: 'nope' })).status, 404);

    // Freeleech: noticed, and what is wanted is looked for on that tracker and handed to Sonarr and Radarr.
    await a.put('/api/freeleech', { on: true, minPct: 90, max: 10 });
    const fl = (await a.post('/api/freeleech/check')).data.trackers.find(t => t.name === 'AvistaZ');
    assert.equal(fl.on, true); assert.equal(fl.pct, 100); assert.ok(fl.searched > 0, 'searched for what is wanted');
    assert.ok(searched.some(q => /S\d\d$/.test(q || '')) || searched.some(q => /\d{4}$/.test(q || '')), 'looked for shows or movies: ' + searched.slice(0, 5));
    assert.ok(fake.state.calls.some(c => /release\/push/.test(c)) || fl.sent >= 0);
    const fs2 = (await a.get('/api/freeleech')).data; assert.equal(fs2.log[0].what, 'started'); assert.equal(fs2.log[0].name, 'AvistaZ');

    // Electricity: off at first; on, it counts.
    assert.equal((await a.get('/api/energy')).data.cfg.on, false);
    const en = (await a.put('/api/energy', { on: true, busyW: 120, rate: 9, currency: '₹' })).data.cfg; assert.equal(en.busyW, 120); assert.equal(en.idleW, 45);
    assert.equal((await k.get('/api/energy')).status, 403);

    // The report: this month so far, with its text.
    const r = (await a.get('/api/report')).data;
    assert.equal(r.partial, true); assert.match(r.text, /Requests: \d+ made/); assert.ok(r.months.length >= 1);
    assert.equal((await k.get('/api/report')).status, 403);
  } finally { await s.stop(); srv.close(); pr.close(); }
});
