// Transmission and NZBGet answer like the apps the pages already know; Kometa's config; Audiobookshelf on Home.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const tc = require('../lib/torrentclients');
const { nzbget } = require('../lib/nzbget');
const K = require('../lib/kometa');
const { boot, client, setup } = require('./helpers');
const listen = srv => new Promise(r => srv.listen(0, '127.0.0.1', () => r(srv.address().port)));
const body = async req => { let d = ''; for await (const c of req) d += c; return d ? JSON.parse(d) : {}; };

test('Transmission: the session id dance, the list shaped like qBittorrent, and its actions', async () => {
  const calls = [];
  const srv = http.createServer(async (req, res) => {
    assert.equal(req.url, '/transmission/rpc');
    if (req.headers['x-transmission-session-id'] !== 'S1') { res.writeHead(409, { 'X-Transmission-Session-Id': 'S1' }); return res.end(); }
    const b = await body(req); calls.push(b);
    const j = a => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ result: 'success', arguments: a })); };
    if (b.method === 'torrent-get') return j({ torrents: [{ hashString: 'ABC', name: 'Show.S01E01', status: 4, percentDone: 0.5, rateDownload: 1000, rateUpload: 0, sizeWhenDone: 2000, addedDate: 5, eta: 2, uploadRatio: 0.1,
      peersSendingToUs: 3, peersGettingFromUs: 1, labels: ['tv'], downloadDir: '/d', queuePosition: 0, error: 0, leftUntilDone: 1000, isPrivate: true, trackerStats: [{ seederCount: 9 }] }] });
    if (b.method === 'session-stats') return j({ downloadSpeed: 1000, uploadSpeed: 5 });
    if (b.method === 'session-get') return j({ version: '4.0.6', 'alt-speed-enabled': false, 'download-dir': '/d' });
    return j({});
  });
  const port = await listen(srv);
  try {
    const c = tc.clientFor({ id: 't1', type: 'transmission', url: `http://127.0.0.1:${port}` });
    assert.equal((await c.test()).version, '4.0.6');
    const l = await c.list();
    assert.equal(l.dl, 1000); assert.deepEqual(l.torrents[0], { hash: 'abc', name: 'Show.S01E01', state: 'downloading', progress: 0.5, dlspeed: 1000, upspeed: 0, size: 2000, added: 5, eta: 2, ratio: 0.1,
      seeds: 9, peers: 1, category: 'tv', tags: '', path: '/d', prio: 0, private: true });
    await c.act('pause', ['abc']); await c.act('delete', ['abc'], { files: true }); await c.act('category', ['abc'], { value: 'movies' });
    assert.deepEqual(calls.slice(-3).map(x => [x.method, x.arguments]), [['torrent-stop', { ids: ['abc'] }], ['torrent-remove', { ids: ['abc'], 'delete-local-data': true }], ['torrent-set', { ids: ['abc'], labels: ['movies'] }]]);
    await c.add({ urls: ['magnet:?xt=1'], category: 'tv', paused: true });
    assert.deepEqual(calls.at(-1), { method: 'torrent-add', arguments: { filename: 'magnet:?xt=1', paused: true, labels: ['tv'] } });
  } finally { srv.close(); }
});

test('NZBGet answers SABnzbd\'s questions: queue, history, pause, add', async () => {
  const calls = [];
  const srv = http.createServer(async (req, res) => {
    assert.equal(req.url, '/jsonrpc'); assert.equal(req.headers.authorization, 'Basic ' + Buffer.from('u:p').toString('base64'));
    const b = await body(req); calls.push(b);
    const r = { version: '25.0', status: { DownloadRate: 2048, RemainingSizeMB: 10, DownloadPaused: false },
      listgroups: [{ NZBID: 7, NZBName: 'Movie.2024', FileSizeMB: 20, RemainingSizeMB: 10, Status: 'DOWNLOADING', Category: 'movies' }],
      history: [{ NZBID: 3, Name: 'Old', Status: 'FAILURE/PAR', FileSizeMB: 5, Category: 'tv', HistoryTime: 100 }], append: 9 }[b.method];
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ result: r === undefined ? true : r }));
  });
  const port = await listen(srv);
  try {
    const n = nzbget({ url: `http://127.0.0.1:${port}`, user: 'u', pass: 'p' });
    const q = (await n.sab('mode=queue&limit=5')).queue;
    assert.equal(q.kbpersec, '2'); assert.equal(q.slots[0].filename, 'Movie.2024'); assert.equal(q.slots[0].percentage, '50'); assert.equal(q.noofslots, 1);
    const h = (await n.sab('mode=history&limit=30')).history.slots[0];
    assert.equal(h.status, 'Failed'); assert.equal(h.nzo_id, '3');
    await n.sab('mode=pause'); assert.equal(calls.at(-1).method, 'pausedownload');
    await n.sab('mode=retry&value=3'); assert.deepEqual(calls.at(-1).params, ['HistoryRedownload', '', [3]]);
    await n.add({ url: 'https://x/a.nzb', category: 'tv' }); assert.equal(calls.at(-1).method, 'append'); assert.equal(calls.at(-1).params[1], 'https://x/a.nzb');
  } finally { srv.close(); }
});

test('Kometa\'s config: chosen sets per library, and what it needs first', () => {
  const t = K.build({ plexUrl: 'http://127.0.0.1:32400', plexToken: 'tok', tmdbKey: ' 0123456789abcdef0123456789abcdef ', libs: [{ name: 'Movies', type: 'movie' }, { name: 'TV Shows', type: 'show' }, { name: 'Music', type: 'artist' }],
    collections: ['basic', 'oscars', 'network'], overlays: ['resolution', 'status'] });
  assert.match(t, /"Movies":\n    collection_files:\n      - default: basic\n      - default: oscars\n    overlay_files:\n      - default: resolution\n/);
  assert.match(t, /"TV Shows":\n    collection_files:\n      - default: basic\n      - default: network\n    overlay_files:\n      - default: resolution\n      - default: status\n/);
  assert.doesNotMatch(t, /Music/); assert.match(t, /apikey: "0123456789abcdef0123456789abcdef"/);
  assert.throws(() => K.build({ plexUrl: 'x', plexToken: 't', tmdbKey: '', libs: [] }), /TMDB/);
});

test('Kometa gets the short TMDB API Key, also when the long Read Access Token was pasted', () => {
  const b = o => Buffer.from(JSON.stringify(o)).toString('base64url');
  const token = `eyJhbGciOiJIUzI1NiJ9.${b({ aud: 'fedcba9876543210fedcba9876543210', sub: 'x', scopes: ['api_read'], version: 1 })}.sig`;
  assert.strictEqual(K.v3Key(token), 'fedcba9876543210fedcba9876543210');
  assert.strictEqual(K.v3Key('ABCDEF0123456789abcdef0123456789'), 'ABCDEF0123456789abcdef0123456789');
  assert.throws(() => K.v3Key('my-password'), /API Key/);
  assert.throws(() => K.v3Key(`eyJhbGciOiJIUzI1NiJ9.${b({ sub: 'x' })}.sig`), /API Key/);
});

test('Transmission, NZBGet, Emby, Audiobookshelf and Wizarr can be added as apps', async () => {
  const s = await boot(), a = client(s.base); await setup(a);
  try {
    for (const type of ['transmission', 'nzbget', 'emby', 'audiobookshelf', 'wizarr']) {
      const r = await a.post('/api/services', { type, name: type, url: 'http://127.0.0.1:1', apiKey: 'k' });
      assert.equal(r.status, 200, type + ': ' + JSON.stringify(r.data));
    }
  } finally { await s.stop(); }
});

test('a Wizarr invite link is a whole address friends can open, never Wizarr\'s path or 127.0.0.1', async () => {
  const http = require('http'); let got = null;
  const wz = http.createServer((q, r) => {
    let b = ''; q.on('data', c => b += c); q.on('end', () => {
      r.setHeader('Content-Type', 'application/json');
      if (q.url === '/api/servers') return r.end(JSON.stringify({ servers: [{ id: 3, name: 'Plex' }] }));
      if (q.url === '/api/invitations' && q.method === 'POST') { got = JSON.parse(b); r.statusCode = 201; return r.end(JSON.stringify({ message: 'ok', invitation: { code: 'ABC123', url: '/j/ABC123' } })); }
      r.statusCode = 404; r.end('{}');
    });
  });
  await new Promise(ok => wz.listen(0, '127.0.0.1', ok));
  const s = await boot(), a = client(s.base); await setup(a);
  try {
    const add = await a.post('/api/services', { type: 'wizarr', name: 'Wizarr', url: `http://127.0.0.1:${wz.address().port}`, apiKey: 'k' });
    const r = await a.post(`/api/wizarr/${add.data.id}/invite`, { days: 3, uses: 1 });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.equal(r.data.url, `http://127.0.0.1:${wz.address().port}/j/ABC123`, 'no outside address and opened on 127.0.0.1: the address it was reached at');
    assert.deepStrictEqual({ e: got.expires_in_days, s: got.server_ids, u: got.unlimited }, { e: 7, s: [3], u: false });
  } finally { await s.stop(); wz.close(); }
});

test('where a title can be watched: asks for a title, and lists nothing without Plex, Jellyfin or Emby', async () => {
  const s = await boot(), a = client(s.base); await setup(a);
  try {
    assert.equal((await a.get('/api/watch/where?kind=movie')).status, 400);
    const r = await a.get('/api/watch/where?kind=movie&tmdb=5001&title=Glass%20Meridian');
    assert.equal(r.status, 200); assert.deepStrictEqual(r.data, []);
  } finally { await s.stop(); }
});

test('Kometa: ratings badges get their ratings filled in, streaming badges your country, shows the badges on episodes too', () => {
  const K = require('../lib/kometa');
  const t = K.build({ plexUrl: 'http://p', plexToken: 't', tmdbKey: '0123456789abcdef0123456789abcdef', region: 'IN', libs: [{ name: 'TV', type: 'show' }, { name: 'Films', type: 'movie' }], overlays: ['resolution', 'ratings', 'streaming'] });
  assert.match(t, /mass_critic_rating_update: imdb/); assert.match(t, /rating1: critic/); assert.match(t, /region: "IN"/);
  const tv = t.split('"Films":')[0], films = t.split('"Films":')[1].split('settings:')[0];
  assert.match(tv, /builder_level: episode/); assert.doesNotMatch(films, /builder_level/);
});
