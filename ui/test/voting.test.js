// Family voting (everyone sees open requests and can say "I want this too"; enough votes approve it) and
// "What uses the space" (library sizes, the biggest titles, what each person asked for).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { boot, client, setup } = require('./helpers');
const fakes = require('../lib/demo');
const VOTES = require('../lib/votes');
const STOR = require('../lib/storage');

test('votes: who asked counts once, toggling, joining, ranking and auto-approve', () => {
  const x = { id: 'a', uid: 'u1', status: 'pending', at: 1 };
  assert.equal(VOTES.wantsOf(x), 1);
  assert.equal(VOTES.toggle(x, 'u1'), false, 'asking already counts');
  assert.equal(VOTES.toggle(x, 'u2'), true); assert.equal(VOTES.wantsOf(x), 2);
  assert.equal(VOTES.toggle(x, 'u2'), false, 'pressed again: taken back'); assert.equal(VOTES.wantsOf(x), 1);
  const list = [x, { id: 'b', uid: 'u3', status: 'approved', stage: 'available', mediaType: 'movie', mediaId: 7, at: 2 }, { ...x, id: 'c', mediaType: 'movie', mediaId: 9, votes: [], at: 3 }];
  assert.equal(VOTES.joinOpen(list, { mediaType: 'movie', mediaId: 7 }, 'u4'), null, 'already in the library: a new request');
  const j = VOTES.joinOpen(list, { mediaType: 'movie', mediaId: 9 }, 'u4');
  assert.equal(j.id, 'c'); assert.deepEqual(j.votes, ['u4']);
  VOTES.joinOpen(list, { mediaType: 'movie', mediaId: 9 }, 'u4'); assert.equal(VOTES.wantsOf(j), 2, 'asking twice is one vote');
  assert.deepEqual(VOTES.rank([x, j]).map(r => r.id), ['c', 'a']);
  assert.equal(VOTES.autoApproves(j, 0), false, 'never'); assert.equal(VOTES.autoApproves(j, 3), false); assert.equal(VOTES.autoApproves(j, 2), true);
  const v = VOTES.view({ ...j, user: 'sam', msgs: ['secret'] }, { id: 'u9' }, false);
  assert.equal(v.others, true); assert.equal(v.user, undefined, 'who asked is not shown to others'); assert.equal(v.msgs, undefined);
});

test('storage: library sizes, the biggest, the last 30 days and each person', () => {
  const now = Date.parse('2026-12-01');
  const s = STOR.summarize([
    { sid: 's', name: 'Sonarr', type: 'sonarr', items: [{ id: 1, title: 'Big Show', tmdbId: 11, added: '2026-11-20', statistics: { sizeOnDisk: 50e9, episodeFileCount: 20 } }, { id: 2, title: 'Empty', statistics: { sizeOnDisk: 0 } }] },
    { sid: 'r', name: 'Radarr', type: 'radarr', items: [{ id: 3, title: 'Film', tmdbId: 22, added: '2025-01-01', sizeOnDisk: 8e9 }] },
  ], [{ uid: 'u1', status: 'approved', mediaType: 'tv', mediaId: 11 }, { uid: 'u1', status: 'approved', mediaType: 'tv', mediaId: 11 }, { uid: 'u2', status: 'pending', mediaType: 'movie', mediaId: 22 }],
  [{ id: 'u1', name: 'Mira' }, { id: 'u2', name: 'Leo' }], now);
  assert.equal(s.total, 58e9); assert.equal(s.recent, 50e9);
  assert.deepEqual(s.apps.map(a => [a.name, a.count]), [['Sonarr', 1], ['Radarr', 1]]);
  assert.deepEqual(s.top.map(t => t.title), ['Big Show', 'Film']); assert.equal(s.top[0].files, 20);
  assert.deepEqual(s.people, [{ id: 'u1', name: 'Mira', bytes: 50e9, count: 1 }], 'counted once; waiting requests do not count');
});

test('family voting through the server', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  await new Promise(r => srv.once('listening', r));
  const fb = `http://127.0.0.1:${srv.address().port}`;
  const s = await boot(), a = client(s.base); await setup(a);
  try {
    const ids = {};
    for (const t of ['radarr', 'sonarr', 'seerr']) ids[t] = (await a.post('/api/services', { type: t, name: t, url: `${fb}/${t}`, apiKey: 'k' })).data.id;
    const people = {};
    for (const n of ['sam', 'mira', 'leo']) {
      await a.post('/api/users', { name: n, password: n + n + n + n, role: 'user' });
      const u = (await a.get('/api/users')).data.find(x => x.name === n); await a.put(`/api/users/${u.id}/access`, { access: Object.values(ids) });
      people[n] = client(s.base); await people[n].post('/api/login', { name: n, password: n + n + n + n });
    }
    const { sam, mira, leo } = people;
    const r1 = (await sam.post('/api/requests', { sid: ids.seerr, mediaType: 'movie', mediaId: 5100, title: 'Demo movie 5100' })).data;
    assert.equal(r1.status, 'pending');
    // Mira sees it (without who asked) only on the Requests page; her own list stays hers.
    assert.equal((await mira.get('/api/requests')).data.length, 0);
    let l = (await mira.get('/api/requests?others=1')).data;
    assert.equal(l.length, 1); assert.equal(l[0].others, true); assert.equal(l[0].user, undefined); assert.equal(l[0].wants, 1);
    let v = (await mira.post(`/api/requests/${r1.id}/vote`)).data;
    assert.equal(v.voted, true); assert.equal(v.wants, 2);
    assert.equal((await sam.post(`/api/requests/${r1.id}/vote`)).status, 400, 'your own request already counts');
    // Leo asks for the same film: that is a vote, not a second request.
    const j = (await leo.post('/api/requests', { sid: ids.seerr, mediaType: 'movie', mediaId: 5100, title: 'Demo movie 5100' })).data;
    assert.equal(j.joined, true); assert.equal(j.wants, 3);
    assert.equal((await a.get('/api/requests')).data.filter(x => +x.mediaId === 5100).length, 1);
    // Taken back, then auto-approve at 3 people: Leo's vote again approves it.
    assert.equal((await leo.post(`/api/requests/${r1.id}/vote`)).data.voted, false);
    assert.equal((await mira.put('/api/requests/voting', { auto: 3 })).status, 403, 'admins only');
    assert.deepEqual((await a.put('/api/requests/voting', { auto: 3 })).data, { on: true, auto: 3 });
    v = (await leo.post(`/api/requests/${r1.id}/vote`)).data;
    assert.equal(v.status, 'approved'); assert.equal(v.wants, 3);
    const mine = (await sam.get('/api/requests')).data[0];
    assert.equal(mine.byVotes, true); assert.equal(mine.mine, true);
    // Turned off: no one sees the others' requests and voting says so.
    await a.put('/api/requests/voting', { on: false });
    const r2 = (await sam.post('/api/requests', { sid: ids.seerr, mediaType: 'movie', mediaId: 5101, title: 'Demo movie 5101' })).data;
    assert.equal((await mira.get('/api/requests?others=1')).data.length, 0);
    assert.equal((await mira.post(`/api/requests/${r2.id}/vote`)).status, 400);
    // What uses the space: admins only.
    assert.equal((await mira.get('/api/storage')).status, 403);
    const st = (await a.get('/api/storage')).data;
    assert.ok(st.total > 0); assert.ok(st.top.length > 0); assert.deepEqual(st.apps.map(x => x.type).sort(), ['radarr', 'sonarr']);
  } finally { s.stop(); srv.close(); }
});
