// Requests from a Telegram chat: link with a code, search, tap Request, hear back. (Discord shares the same steps.)
const { test } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { boot, client, setup } = require('./helpers');
const fakes = require('../lib/demo');

test('Telegram: link, search with posters, request with a tap, and the request is theirs', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  const queue = [], sent = [];
  let uid = 1;
  const tg = http.createServer((req, res) => { let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
    const body = JSON.parse(b || '{}'), method = req.url.split('/').pop(), ok = r => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ ok: true, result: r })); };
    if (method === 'getMe') return ok({ username: 'goat_bot' });
    if (method === 'getUpdates') { const l = queue.splice(0).filter(u => u.update_id >= (body.offset || 0)); return setTimeout(() => ok(l), l.length ? 0 : 150); }
    sent.push({ method, ...body }); ok({ message_id: sent.length });
  }); });
  await Promise.all([new Promise(r => srv.once('listening', r)), new Promise(r => tg.listen(0, r))]);
  const fb = `http://127.0.0.1:${srv.address().port}`;
  const s = await boot({ TELEGRAM_API: `http://127.0.0.1:${tg.address().port}`, BOT_RETRY_MS: '200' }), a = client(s.base); await setup(a);
  const wait = async (f, ms = 6000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) return false; await new Promise(r => setTimeout(r, 50)); } return true; };
  const say = (text, chat = 555) => queue.push({ update_id: uid++, message: { chat: { id: chat, type: 'private' }, from: { id: chat, first_name: 'Nana' }, text } });
  try {
    const seerr = (await a.post('/api/services', { type: 'seerr', name: 'Seerr', url: `${fb}/seerr`, apiKey: 'k' })).data.id;
    assert.equal((await a.put('/api/bots', { telegram: 'nope' })).status, 400);
    assert.equal((await a.put('/api/bots', { telegram: '123456:' + 'A'.repeat(35) })).status, 200);
    let b = (await a.get('/api/bots')).data; assert.equal(b.telegram.name, '@goat_bot'); assert.equal(b.telegram.set, true);
    await a.post('/api/users', { name: 'nana', password: 'nananana1', role: 'user' });
    const nid = (await a.get('/api/users')).data.find(u => u.name === 'nana').id;
    await a.put(`/api/users/${nid}/access`, { access: [seerr] });
    const n = client(s.base); await n.post('/api/login', { name: 'nana', password: 'nananana1' });

    say('hello');
    assert.ok(await wait(() => sent.some(x => /not linked yet/.test(x.text || ''))));
    const code = (await n.post('/api/me/chats/code')).data.code;
    say('/link ' + code);
    assert.ok(await wait(() => sent.some(x => /Linked to nana/.test(x.text || ''))));
    assert.equal((await n.get('/api/me/chats')).data.telegram, true);
    say('/link ' + code, 777); assert.ok(await wait(() => sent.some(x => x.chat_id === 777 && /not right/.test(x.text || ''))), 'a code works once');

    say('hidden');
    assert.ok(await wait(() => sent.some(x => x.reply_markup)));
    const btn = sent.find(x => x.reply_markup).reply_markup.inline_keyboard[0][0];
    assert.match(btn.text, /^Request /);
    queue.push({ update_id: uid++, callback_query: { id: 'cb1', from: { id: 555 }, message: { chat: { id: 555 } }, data: btn.callback_data } });
    assert.ok(await wait(() => sent.some(x => /^Asked for /.test(x.text || '') && String(x.chat_id) === '555')), JSON.stringify(sent.slice(-3)));
    assert.ok(sent.some(x => x.method === 'answerCallbackQuery'));
    const rq = (await n.get('/api/requests')).data;
    assert.equal(rq.length, 1); assert.equal(rq[0].user, 'nana'); assert.equal(rq[0].status, 'pending', 'their own rights: an admin approves');
    say('/requests'); assert.ok(await wait(() => sent.some(x => /Your latest requests/.test(x.text || '') && /waiting for approval/.test(x.text))));
    // Approval reaches the chat.
    const ap = await a.post(`/api/requests/${rq[0].id}/approve`); assert.equal(ap.status, 200, JSON.stringify(ap.data));
    assert.ok(await wait(() => sent.some(x => /Request approved/.test(x.text || '') && x.chat_id === '555')), JSON.stringify(sent.slice(-2).map(x=>[x.chat_id,x.text])));
    assert.ok(!(await n.get('/api/sessions')).data.some(x => x.device && /chat/.test(x.ip || '')), 'the bot does not show as a device');
    await a.put('/api/bots', { telegram: '' }); assert.equal((await a.get('/api/bots')).data.telegram.set, false);
  } finally { await s.stop(); srv.close(); tg.close(); }
});

// A tiny WebSocket server (text frames only), standing in for Discord's Gateway.
function fakeGateway(onMsg) {
  const crypto = require('node:crypto'), socks = [];
  const srv = http.createServer().on('upgrade', (req, sock) => {
    const key = crypto.createHash('sha1').update(req.headers['sec-websocket-key'] + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
    sock.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${key}\r\n\r\n`);
    const out = o => { const b = Buffer.from(JSON.stringify(o)); const h = b.length < 126 ? Buffer.from([0x81, b.length]) : Buffer.from([0x81, 126, b.length >> 8, b.length & 255]); sock.write(Buffer.concat([h, b])); };
    let buf = Buffer.alloc(0);
    sock.on('data', d => { buf = Buffer.concat([buf, d]);
      while (buf.length >= 6) { let len = buf[1] & 127, off = 2; if (len === 126) { len = buf.readUInt16BE(2); off = 4; } if (buf.length < off + 4 + len) break;
        const mask = buf.slice(off, off + 4), data = Buffer.from(buf.slice(off + 4, off + 4 + len).map((x, i) => x ^ mask[i % 4])); const op = buf[0] & 15; buf = buf.slice(off + 4 + len);
        if (op === 1) onMsg(JSON.parse(data.toString()), out); } });
    sock.on('error', () => {}); socks.push(sock); out({ op: 10, d: { heartbeat_interval: 30000 } });
  });
  return { srv, close: () => { socks.forEach(x => x.destroy()); srv.close(); } };
}

test('Discord: slash commands are added, /link and /request answer privately, a button asks for it', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  const rest = [];
  const api = http.createServer((req, res) => { let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
    rest.push({ m: req.method, u: req.url, b: b ? JSON.parse(b) : null }); res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(req.url === '/users/@me' ? { id: '9', username: 'GoatBot' } : req.url === '/users/@me/channels' ? { id: 'dm1' } : {})); }); }).listen(0);
  let send = null;
  const gw = fakeGateway((m, out) => { if (m.op === 2) { send = out; out({ op: 0, s: 1, t: 'READY', d: { application: { id: 'app1' }, user: { username: 'GoatBot' } } }); } });
  await Promise.all([new Promise(r => srv.once('listening', r)), new Promise(r => api.once('listening', r)), new Promise(r => gw.srv.listen(0, r))]);
  const fb = `http://127.0.0.1:${srv.address().port}`;
  const s = await boot({ DISCORD_API: `http://127.0.0.1:${api.address().port}`, DISCORD_GATEWAY: `ws://127.0.0.1:${gw.srv.address().port}`, BOT_RETRY_MS: '200' }), a = client(s.base); await setup(a);
  const wait = async (f, ms = 6000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) return false; await new Promise(r => setTimeout(r, 50)); } return true; };
  const edits = () => rest.filter(x => x.m === 'PATCH' && /messages\/@original$/.test(x.u)).map(x => x.b);
  const cmd = (name, value, id) => send({ op: 0, s: 2, t: 'INTERACTION_CREATE', d: { id, token: 't' + id, application_id: 'app1', type: 2, user: { id: '42', username: 'nana' }, data: { name, options: value ? [{ value }] : [] } } });
  try {
    await a.post('/api/services', { type: 'seerr', name: 'Seerr', url: `${fb}/seerr`, apiKey: 'k' });
    assert.equal((await a.put('/api/bots', { discord: 'A'.repeat(26) + '.' + 'B'.repeat(6) + '.' + 'C'.repeat(30) })).status, 200);
    assert.ok(await wait(() => rest.some(x => x.m === 'PUT' && x.u === '/applications/app1/commands')));
    assert.deepEqual(rest.find(x => x.u === '/applications/app1/commands').b.map(c => c.name), ['request', 'requests', 'report', 'reports', 'suggest', 'status', 'help', 'link']);
    assert.match((await a.get('/api/bots')).data.discord.invite, /client_id=app1/);
    const code = (await a.post('/api/me/chats/code')).data.code;
    cmd('link', code, 'i1');
    assert.ok(await wait(() => edits().some(e => /Linked to admin/.test(e.content))));
    assert.ok(rest.some(x => x.u === '/interactions/i1/ti1/callback' && x.b.type === 5 && x.b.data.flags === 64), 'answered at once, privately');
    cmd('request', 'hidden', 'i2');
    assert.ok(await wait(() => edits().some(e => (e.components || []).length)));
    const msg = edits().find(e => (e.components || []).length), btn = msg.components[0].components[0];
    assert.ok(msg.embeds.length >= 1); assert.match(btn.custom_id, /^rq\|/);
    send({ op: 0, s: 3, t: 'INTERACTION_CREATE', d: { id: 'i3', token: 'ti3', application_id: 'app1', type: 3, user: { id: '42' }, data: { custom_id: btn.custom_id } } });
    assert.ok(await wait(() => edits().some(e => /^Asked for /.test(e.content))));
    assert.equal((await a.get('/api/requests')).data.length, 1);
  } finally { await a.put('/api/bots', { discord: '' }); await s.stop(); srv.close(); api.close(); gw.close(); }
});

test('Discord server: the bot makes the channels, members are linked from Membarr, /report and /status, fixed reports are told', async () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  const rest = [], G = '111111111111111111', chans = [], members = [{ user: { id: '31', username: 'old' }, roles: ['77'] }]; let nid = 0;
  const api = http.createServer((req, res) => { let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
    let body = null; try { body = b ? JSON.parse(b) : null; } catch { const m = b.match(/"title":"([^"]*)"/); body = { raw: b.length, title: m && m[1], pic: /filename="poster.jpg"/.test(b) }; }
    rest.push({ m: req.method, u: req.url, b: body }); res.writeHead(200, { 'Content-Type': 'application/json' });
    const u = req.url;
    res.end(JSON.stringify(u === '/users/@me' ? { id: '9', username: 'GoatBot' } : u === '/users/@me/channels' ? { id: 'dm1' } : u === '/users/@me/guilds' ? [{ id: G, name: 'Goat' }]
      : u === `/guilds/${G}/roles` ? [{ id: G, name: '@everyone' }, { id: '77', name: 'Plex Member' }] : u.startsWith(`/guilds/${G}/members`) ? members : u === `/guilds/${G}/channels` && req.method === 'GET' ? chans
      : u === `/guilds/${G}/channels` ? (chans.push({ id: 'c' + (++nid), ...body }), chans[chans.length - 1]) : /\/messages$/.test(u) ? { id: 'm' + (++nid) } : {})); }); }).listen(0);
  let send = null;
  const gw = fakeGateway((m, out) => { if (m.op === 2) { send = out; out({ op: 0, s: 1, t: 'READY', d: { application: { id: 'app1' }, user: { username: 'GoatBot' } } }); } });
  await Promise.all([new Promise(r => srv.once('listening', r)), new Promise(r => api.once('listening', r)), new Promise(r => gw.srv.listen(0, r))]);
  // Membarr's list: Discord user 4242 was invited with nana@example.com.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mbdb-')), dbf = path.join(dir, 'app.db');
  { const { DatabaseSync } = require('node:sqlite'), d = new DatabaseSync(dbf); d.exec('CREATE TABLE clients (id INTEGER PRIMARY KEY AUTOINCREMENT, discord_username TEXT NOT NULL UNIQUE, email TEXT, jellyfin_username TEXT)');
    d.prepare('INSERT INTO clients (discord_username, email) VALUES (?, ?)').run('4242', 'Nana@Example.com'); d.close(); }
  const s = await boot({ DISCORD_API: `http://127.0.0.1:${api.address().port}`, DISCORD_GATEWAY: `ws://127.0.0.1:${gw.srv.address().port}`, BOT_RETRY_MS: '200', MEMBARR_DB: dbf, MONITOR_MS: '250', DISCORD_RHYTHM_MS: '300' }), a = client(s.base); await setup(a);
  const wait = async (f, ms = 6000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) return false; await new Promise(r => setTimeout(r, 50)); } return true; };
  const edits = () => rest.filter(x => x.m === 'PATCH' && /messages\/@original$/.test(x.u)).map(x => x.b.content || '');
  const cmd = (name, options, id, uid = '4242') => send({ op: 0, s: 2, t: 'INTERACTION_CREATE', d: { id, token: 't' + id, application_id: 'app1', type: 2, user: { id: uid, username: 'nana' }, data: { name, options } } });
  try {
    const radarrId = (await a.post('/api/services', { type: 'radarr', name: 'Radarr', url: `http://127.0.0.1:${srv.address().port}/radarr`, apiKey: 'k' })).data.id;
    assert.equal((await a.put('/api/bots', { discord: 'A'.repeat(26) + '.' + 'B'.repeat(6) + '.' + 'C'.repeat(30) })).status, 200);
    assert.ok(await wait(() => rest.some(x => x.u === '/applications/app1/commands')));
    assert.match((await a.get('/api/bots')).data.discord.invite, /permissions=268528656/);
    // Set up the server.
    let r = await a.get('/api/bots/discord/server');
    assert.deepEqual(r.data.guilds, [{ id: G, name: 'Goat' }]);
    r = await a.post('/api/bots/discord/setup', { guild: G, roles: 'Plex Member, VIPs' });
    assert.equal(r.status, 200, JSON.stringify(r.data));
    assert.deepEqual(r.data.made, ['welcome', 'new-on-plex', 'server-status', 'requests', 'report-a-problem']);
    assert.deepEqual(r.data.missingRoles, ['vips']);
    const made = rest.filter(x => x.m === 'POST' && x.u === `/guilds/${G}/channels`).map(x => x.b);
    assert.equal(made[0].type, 4, 'a category first');
    const welcome = made.find(c => c.name === 'welcome'), news = made.find(c => c.name === 'new-on-plex'), reqs = made.find(c => c.name === 'requests');
    const ow = (c, id) => c.permission_overwrites.find(o => o.id === id);
    assert.equal(ow(welcome, G).allow, '1024', 'everyone reads #welcome'); assert.ok(+ow(welcome, G).deny & 2048, 'but does not write there');
    assert.ok(+ow(news, G).deny & 1024, 'others do not see member channels'); assert.ok(+ow(news, '77').allow & 1024 && +ow(news, '77').deny & 2048, 'members read #new-on-plex, do not write');
    assert.ok(+ow(reqs, '77').allow & 2048, 'members write in #requests'); assert.ok(ow(news, '9'), 'the bot itself may post');
    assert.ok(rest.some(x => x.m === 'PUT' && /\/pins\//.test(x.u)), 'the welcome note is pinned');
    const wmsg = rest.find(x => x.m === 'POST' && x.u === `/channels/${r.data.channels.welcome}/messages`).b.content;
    assert.match(wmsg, /\/request/); assert.match(wmsg, /\/report/);
    // Again: nothing new is made, no second welcome.
    const before = rest.length; r = await a.post('/api/bots/discord/setup', { guild: G, roles: 'Plex Member' }); assert.equal(r.status, 200);
    assert.ok(!rest.slice(before).some(x => x.m === 'POST' && /\/guilds\/|\/messages$/.test(x.u)), 'kept, not made again, no second welcome');
    // Not linked, no profile with that email yet.
    cmd('requests', [], 'i1'); assert.ok(await wait(() => edits().some(e => /Sign in to GoatMediaStackarr once with your Plex/.test(e))));
    // A profile with Membarr's email: linked by itself.
    const nana = (await a.post('/api/users', { name: 'nana', password: 'nana-password-1', role: 'user', email: 'nana@example.com' })).data;
    await a.put(`/api/users/${nana.id}/access`, { access: [radarrId] });
    cmd('report', [{ name: 'title', value: 'Inception' }, { name: 'problem', value: 'audio' }, { name: 'details', value: 'Hindi | track missing' }], 'i2');
    assert.ok(await wait(() => edits().some(e => /Thanks, reported: Inception/.test(e))), edits().join(' / '));
    const rep = (await a.get('/api/reports')).data.find(x => x.title === 'Inception');
    assert.equal(rep.user, 'nana'); assert.match(rep.text, /No sound, or the wrong language: Hindi \/ track missing/);
    assert.equal((await a.get('/api/users')).data.find(u => u.id === nana.id).name, 'nana');
    cmd('status', [], 'i3', '5555'); assert.ok(await wait(() => edits().some(e => /No media server|is up|Down right now/.test(e))), 'status answers anyone');
    // Fixed: nana hears in Discord.
    const dms = () => rest.filter(x => x.m === 'POST' && x.u === '/channels/dm1/messages').map(x => x.b.content);
    assert.equal((await a.post(`/api/reports/${rep.id}/resolve`)).status, 200);
    assert.ok(await wait(() => dms().some(t => /Fixed: Inception/.test(t))), dms().join(' / '));
    // New arrivals: a movie on its own, a show's episodes together, with the poster.
    fake.state.fresh = 0; await a.post('/api/services', { type: 'plex', name: 'Plex', url: `http://127.0.0.1:${srv.address().port}/plex`, apiKey: 'k' });
    const newsPosts = () => rest.filter(x => x.m === 'POST' && x.u === `/channels/${r.data.channels.news}/messages`);
    await new Promise(res => setTimeout(res, 2500));   // the first look only notes where things stand
    const now = Math.round(Date.now() / 1000) + 5;
    fake.state.added = [{ type: 'movie', ratingKey: '991', title: 'Fresh Film', year: 2026, addedAt: now, summary: 'New.', thumb: '/library/metadata/991/thumb', librarySectionTitle: 'Movies' },
      { type: 'episode', ratingKey: '992', title: 'Pilot', grandparentTitle: 'Good Show', parentIndex: 1, index: 1, addedAt: now + 1, grandparentThumb: '/library/metadata/990/thumb' },
      { type: 'episode', ratingKey: '993', title: 'Two', grandparentTitle: 'Good Show', parentIndex: 1, index: 2, addedAt: now + 2, grandparentThumb: '/library/metadata/990/thumb' }];
    // (the stand-in Plex's own made-up titles move forward in time, so only ours are counted)
    const ours = () => newsPosts().filter(x => /Fresh Film|Good Show/.test((x.b && x.b.title) || ''));
    assert.ok(await wait(() => ours().length >= 2, 15000), 'posted: ' + newsPosts().length);
    await new Promise(res => setTimeout(res, 800));
    assert.deepEqual(ours().map(x => x.b.title).sort(), ['Fresh Film (2026)', 'Good Show'], 'one post for the movie, one for the two episodes, each with its poster');
    // /suggest: a pick from the library, with a button for something else.
    const answers = () => rest.filter(x => x.m === 'PATCH' && /messages\/@original$/.test(x.u)).map(x => x.b);
    const n0 = answers().length;
    cmd('suggest', [{ name: 'kind', value: 'movie' }, { name: 'family', value: true }], 'i7');
    assert.ok(await wait(() => answers().length > n0 && answers().slice(n0).some(b => b.embeds && b.embeds[0] && b.embeds[0].title)), JSON.stringify(answers().slice(n0)));
    const sg = answers().slice(n0).find(b => b.embeds && b.embeds[0]);
    assert.equal(sg.components[0].components[0].custom_id, 'sg|movie||1'); assert.match(sg.embeds[0].footer.text, /everyone/);
    send({ op: 0, s: 3, t: 'INTERACTION_CREATE', d: { id: 'i8', token: 'ti8', application_id: 'app1', type: 3, user: { id: '4242', username: 'nana' }, data: { custom_id: 'sg|movie||1' } } });
    assert.ok(await wait(() => rest.some(x => x.m === 'PATCH' && x.u.includes('/ti8/') && x.b.embeds && x.b.embeds[0])), 'something else');
    // Keep, from the digest's buttons.
    send({ op: 0, s: 4, t: 'INTERACTION_CREATE', d: { id: 'i9', token: 'ti9', application_id: 'app1', type: 3, user: { id: '4242', username: 'nana' }, data: { custom_id: 'kp|movie:5003' } } });
    assert.ok(await wait(() => rest.some(x => x.m === 'PATCH' && x.u.includes('/ti9/') && /Kept!/.test(x.b.content || ''))));
    // The digest, by hand.
    const dgr = await a.post('/api/bots/discord/digest'); assert.equal(dgr.status, 200, JSON.stringify(dgr.data));
    const newsId = (await a.get('/api/bots/discord/server')).data.channels.news;
    const dg = rest.filter(x => x.m === 'POST' && x.u === `/channels/${newsId}/messages`).pop();
    assert.ok(dg && /This week on our Plex/.test(dg.b.content), 'digest posted');
    // Welcome: the first look only noted who was there; someone new with the member role gets the guide once.
    const dmsTo = id => rest.filter(x => x.m === 'POST' && x.u === '/users/@me/channels' && x.b && x.b.recipient_id === id).length;
    await new Promise(res => setTimeout(res, 900));
    assert.equal(dmsTo('31'), 0, 'members already there are not messaged');
    members.push({ user: { id: '4343', username: 'newbie' }, roles: ['77'] }, { user: { id: '4444', username: 'guest' }, roles: [] });
    assert.ok(await wait(() => dmsTo('4343') === 1), 'welcomed');
    await new Promise(res => setTimeout(res, 900));
    assert.equal(dmsTo('4343'), 1, 'once'); assert.equal(dmsTo('4444'), 0, 'not without the member role');
    assert.ok(rest.some(x => x.m === 'POST' && x.u === '/channels/dm1/messages' && /plex\.tv\/link/.test(x.b.content)), 'the guide');
    // Test post, posts off.
    assert.equal((await a.post('/api/bots/discord/test')).status, 200);
    assert.ok(rest.some(x => x.m === 'POST' && x.u === `/channels/${r.data.channels.status}/messages`));
    await a.put('/api/bots/discord/server', { news: false, status: false });
    assert.equal((await a.post('/api/bots/discord/test')).status, 400);
  } finally { await a.put('/api/bots', { discord: '' }); await s.stop(); srv.close(); api.close(); gw.close(); }
});

test('the monthly report does not touch the problem reports', async () => {
  const s = await boot(), a = client(s.base); await setup(a);
  try {
    assert.equal((await a.post('/api/reports', { title: 'Old Film', text: 'no sound' })).status, 200);
    assert.equal((await a.get('/api/report?month=2026-11')).status, 200);
    const l = (await a.get('/api/reports')).data; assert.ok(Array.isArray(l) && l.some(x => x.title === 'Old Film'));
  } finally { await s.stop(); }
});

test('Plex access by profile: Discord roles → each person\'s libraries and age ratings on plex.tv', async () => {
  const fs = require('node:fs'), os = require('node:os'), path = require('node:path');
  const G = '111111111111111111', calls = [];
  // plex.tv: three friends (one in Plex Home, one not accepted yet), the server's sections.
  const tv = http.createServer((req, res) => { let b = ''; req.on('data', d => { b += d; }); req.on('end', () => {
    calls.push({ m: req.method, u: req.url, b }); const u = req.url.split('?')[0];
    if (u === '/api/users') { res.setHeader('Content-Type', 'application/xml'); return res.end(`<MediaContainer>
      <User id="501" title="Chintu" username="chintu" email="chintu@example.com" allowSync="0" filterMovies="" filterTelevision=""><Server id="71" machineIdentifier="mid" numLibraries="3" allLibraries="1"/></User>
      <User id="502" title="Mama" username="mama" email="mama@example.com" allowSync="1" filterMovies="" filterTelevision=""><Server id="72" machineIdentifier="mid" numLibraries="3" allLibraries="1"/></User>
      <User id="503" title="Stranger" username="str" email="str@example.com" allowSync="0" filterMovies="" filterTelevision=""><Server id="73" machineIdentifier="mid" numLibraries="3" allLibraries="1"/></User>
      <User id="504" title="Newbie" email="new@example.com"/><User id="505" home="1" title="HomeKid"/></MediaContainer>`); }
    if (u === '/api/servers/mid') { res.setHeader('Content-Type', 'application/xml'); return res.end('<MediaContainer><Server><Section id="9001" key="1" title="Movies"/><Section id="9002" key="2" title="TV Shows"/><Section id="9003" key="3" title="Adults"/></Server></MediaContainer>'); }
    res.setHeader('Content-Type', 'application/json'); res.end('{}'); }); }).listen(0);
  const pxs = { sessions: [], calls: [], prefs: { WanTotalMaxUploadRate: '0' } };
  const px = http.createServer((req, res) => { res.setHeader('Content-Type', 'application/json'); const u = req.url.split('?')[0], q = new URLSearchParams(req.url.split('?')[1] || '');
    if (u === '/status/sessions/terminate') { pxs.calls.push('terminate ' + q.get('sessionId') + ' ' + q.get('reason')); return res.end('{}'); }
    if (u === '/status/sessions') return res.end(JSON.stringify({ MediaContainer: { Metadata: pxs.sessions } }));
    if (u === '/:/prefs' && req.method === 'PUT') { for (const [k, v] of q) { pxs.prefs[k] = v; pxs.calls.push('pref ' + k + '=' + v); } return res.end('{}'); }
    if (u === '/:/prefs') return res.end(JSON.stringify({ MediaContainer: { Setting: Object.entries(pxs.prefs).map(([id, value]) => ({ id, value })) } }));
    res.end(JSON.stringify(u === '/identity' ? { MediaContainer: { machineIdentifier: 'mid' } } : u === '/library/sections' ? { MediaContainer: { Directory: [{ key: '1', title: 'Movies', type: 'movie' }, { key: '2', title: 'TV Shows', type: 'show' }, { key: '3', title: 'Adults', type: 'movie' }] } }
      : /contentRating$/.test(u) ? { MediaContainer: { Directory: [{ title: 'G' }, { title: 'in/U' }, { title: 'PG-13' }, { title: 'in/UA' }, { title: 'R' }, { title: 'TV-MA' }, { title: 'in/A' }] } } : { MediaContainer: {} })); }).listen(0);
  // Discord: Chintu is a Kid, Mama is Family; Membarr knows their emails.
  const rest = [];
  const api = http.createServer((req, res) => { let b = ''; req.on('data', d => { b += d; }); req.on('end', () => { rest.push({ m: req.method, u: req.url, b }); res.writeHead(200, { 'Content-Type': 'application/json' }); const u = req.url.split('?')[0];
    res.end(JSON.stringify(u === `/guilds/${G}/roles` ? (req.method === 'POST' ? { id: 'new' } : [{ id: G, name: '@everyone' }, { id: 'rk', name: 'Kids' }, { id: 'rf', name: 'Family' }])
      : u === `/guilds/${G}/members` ? [{ user: { id: '11', username: 'chintu' }, roles: ['rk'] }, { user: { id: '12', username: 'mama' }, roles: ['rf'] }, { user: { id: '99', username: 'bot', bot: true }, roles: [] }]
      : u === `/guilds/${G}/channels` ? (req.method === 'GET' ? [] : { id: 'c' + rest.length }) : u === '/users/@me' ? { id: '9' } : {})); }); }).listen(0);
  const gw = fakeGateway((m, out) => { if (m.op === 2) out({ op: 0, s: 1, t: 'READY', d: { application: { id: 'app1' }, user: { username: 'GoatBot' } } }); });
  await Promise.all([tv, px, api].map(x => new Promise(r => x.once('listening', r))).concat(new Promise(r => gw.srv.listen(0, r))));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pa-')), dbf = path.join(dir, 'app.db');
  { const { DatabaseSync } = require('node:sqlite'), d = new DatabaseSync(dbf); d.exec('CREATE TABLE clients (id INTEGER PRIMARY KEY AUTOINCREMENT, discord_username TEXT NOT NULL UNIQUE, email TEXT, jellyfin_username TEXT)');
    d.prepare('INSERT INTO clients (discord_username, email) VALUES (?, ?)').run('11', 'Chintu@example.com'); d.prepare('INSERT INTO clients (discord_username, email) VALUES (?, ?)').run('12', 'mama@example.com'); d.close(); }
  const s = await boot({ PLEX_TV_URL: `http://127.0.0.1:${tv.address().port}`, DISCORD_API: `http://127.0.0.1:${api.address().port}`, DISCORD_GATEWAY: `ws://127.0.0.1:${gw.srv.address().port}`, MEMBARR_DB: dbf, PLEXACCESS_MS: '3600000', MONITOR_MS: '250' }), a = client(s.base); await setup(a);
  try {
    await a.post('/api/services', { type: 'plex', name: 'Plex', url: `http://127.0.0.1:${px.address().port}`, apiKey: 'ptok' });
    assert.equal((await a.put('/api/bots', { discord: 'A'.repeat(26) + '.' + 'B'.repeat(6) + '.' + 'C'.repeat(30) })).status, 200);
    assert.equal((await a.post('/api/bots/discord/setup', { guild: G, roles: 'Kids, Family' })).status, 200);
    let r = await a.get('/api/plexaccess');
    assert.equal(r.data.on, false); assert.ok(r.data.starter); assert.deepEqual(r.data.profiles.map(p => p.role).slice(0, 2), ['Kids', 'Teenager']);
    assert.deepEqual(r.data.libs.map(l => l.title), ['Movies', 'TV Shows', 'Adults']);
    // Kids: Movies and TV only, up to 7. Family: everything. Default: up to 15, no Adults library.
    const prof = r.data.profiles.map(p => p.id === 'kids' ? { ...p, libs: ['1', '2'] } : p);
    assert.equal((await a.put('/api/plexaccess', { on: false, profiles: prof, def: { ...r.data.def, maxAge: 15, libs: ['1', '2'] } })).status, 200);
    assert.equal((await a.put('/api/plexaccess', { profiles: [{ id: 'a', role: 'X' }, { id: 'b', role: 'x' }] })).status, 400, 'one role, one profile');
    // A look first: nothing sent to plex.tv.
    r = await a.post('/api/plexaccess/run', { dry: true }); assert.equal(r.status, 200, JSON.stringify(r.data));
    const who = n => r.data.people.find(x => x.name === n);
    assert.equal(who('Chintu').profile, 'kids'); assert.equal(who('Chintu').discord, 'chintu'); assert.equal(who('Chintu').state, 'change');
    assert.equal(who('Mama').profile, 'family'); assert.equal(who('Mama').state, 'ok', 'family sees everything: already right');
    assert.equal(who('Stranger').profile, 'default'); assert.equal(who('Newbie').state, 'pending'); assert.ok(!who('HomeKid'));
    assert.ok(!calls.some(c => c.m === 'PUT'), 'a look changes nothing');
    // On: applied.
    await a.put('/api/plexaccess', { on: true });
    r = await a.post('/api/plexaccess/run', {}); assert.equal(r.status, 200);
    const puts = calls.filter(c => c.m === 'PUT');
    const kidF = puts.find(c => c.u.startsWith('/api/friends/501')), kidL = puts.find(c => c.u.startsWith('/api/servers/mid/shared_servers/71'));
    assert.ok(kidF && kidL, JSON.stringify(puts.map(c => c.u)));
    const q = new URLSearchParams(kidF.u.split('?')[1]);
    assert.equal(q.get('filterMovies'), 'contentRating=G%2Cin/U'); assert.equal(q.get('filterTelevision'), 'contentRating=G%2Cin/U'); assert.equal(q.get('allowSync'), '0');
    assert.deepEqual(JSON.parse(kidL.b), { server_id: 'mid', shared_server: { library_section_ids: [9001, 9002], invited_id: 501 } });
    const strF = new URLSearchParams(puts.find(c => c.u.startsWith('/api/friends/503')).u.split('?')[1]);
    assert.equal(strF.get('filterMovies'), 'contentRating=G%2CPG-13%2Cin/U%2Cin/UA', 'Default: up to 15');
    assert.ok(!puts.some(c => /501|502|503/.test(c.u) && /\/502|shared_servers\/72/.test(c.u)), 'Mama was already right');
    assert.ok(!puts.some(c => /504|505/.test(c.u)), 'not accepted yet / Plex Home: left alone');
    assert.equal(r.data.people.find(x => x.name === 'Chintu').state, 'changed');
    // By hand beats the role; "leave alone" leaves them alone.
    await a.put('/api/plexaccess', { manual: { 501: 'mature' }, skip: ['503'] });
    r = await a.post('/api/plexaccess/run', { dry: true });
    assert.equal(r.data.people.find(x => x.name === 'Chintu').profile, 'mature'); assert.equal(r.data.people.find(x => x.name === 'Stranger').state, 'skip');
    const wait = async (f, ms = 6000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) return false; await new Promise(r => setTimeout(r, 50)); } return true; };
    // Stream rules: Chintu (Kids, back to his role) may watch on one screen, up to 720p; Mama (Family) anything.
    await a.put('/api/plexaccess', { manual: {}, skip: [], profiles: prof.map(p => p.id === 'kids' ? { ...p, maxStreams: 1, maxRes: 720, bedtime: null } : p) });
    await a.post('/api/plexaccess/run', {});
    const sess = (id, uid, h, kind = 'movie') => ({ type: kind, title: 'Film ' + id, Session: { id, bandwidth: 3000, location: 'lan' }, User: { id: uid, title: 'u' + uid }, Player: { title: 'TV', state: 'playing' }, Media: [{ videoResolution: String(h), height: h }] });
    pxs.sessions = [sess('a1', '501', 720), sess('a2', '501', 720), sess('m1', '502', 2160), sess('m2', '502', 1080)];
    const term = () => pxs.calls.filter(c => c.startsWith('terminate'));
    assert.ok(await wait(() => term().length >= 1, 6000), 'stopped: ' + term().join(' / '));
    await new Promise(res => setTimeout(res, 800));
    assert.deepEqual(term().map(c => c.split(' ')[1]), ['a2'], 'only Chintu\'s second screen: ' + term().join(' / '));
    assert.match(term()[0], /1 screen at once/);
    pxs.sessions = [sess('a3', '501', 1080)];
    assert.ok(await wait(() => term().some(c => c.startsWith('terminate a3')), 6000)); assert.match(term().find(c => c.startsWith('terminate a3')), /720p or lower/);
    // Bedtime now: his stream stops; Mama's does not.
    const hm = d => String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'), now = new Date();
    await a.put('/api/plexaccess', { profiles: prof.map(p => p.id === 'kids' ? { ...p, bedtime: { from: hm(new Date(now - 3600e3)), to: hm(new Date(+now + 3600e3)), school: false } } : p) });
    pxs.sessions = [sess('b1', '501', 480), sess('b2', '502', 2160)];
    assert.ok(await wait(() => term().some(c => c.startsWith('terminate b1')), 6000)); assert.match(term().find(c => c.startsWith('terminate b1')), /bedtime/);
    await new Promise(res => setTimeout(res, 600)); assert.ok(!term().some(c => c.startsWith('terminate b2')));
    pxs.sessions = [];
    // Roles made in Discord for the profiles that have none there.
    r = await a.post('/api/plexaccess/roles'); assert.equal(r.status, 200);
    assert.deepEqual(r.data.made, ['Teenager', 'Young adult', 'Mature', 'Friends']);
    assert.ok(rest.some(x => x.m === 'POST' && x.u === `/guilds/${G}/roles` && JSON.parse(x.b).hoist === true));
  } finally { await a.put('/api/bots', { discord: '' }); await s.stop(); tv.close(); px.close(); api.close(); gw.close(); }
});

test('fair sharing of upload: seeding gets what remote streams leave, Plex is told the upload speed, all put back when off', async () => {
  const fake = fakes.create(), srv = http.createServer((req, res) => fake.handle(req, res, req.url)).listen(0);
  const pxs = { sessions: [], calls: [], prefs: { WanTotalMaxUploadRate: '0' } };
  const px = http.createServer((req, res) => { res.setHeader('Content-Type', 'application/json'); const u = req.url.split('?')[0], q = new URLSearchParams(req.url.split('?')[1] || '');
    if (u === '/status/sessions') return res.end(JSON.stringify({ MediaContainer: { Metadata: pxs.sessions } }));
    if (u === '/:/prefs' && req.method === 'PUT') { for (const [k, v] of q) { pxs.prefs[k] = v; pxs.calls.push(k + '=' + v); } return res.end('{}'); }
    if (u === '/:/prefs') return res.end(JSON.stringify({ MediaContainer: { Setting: Object.entries(pxs.prefs).map(([id, value]) => ({ id, value })) } }));
    res.end(JSON.stringify({ MediaContainer: {} })); }).listen(0);
  await Promise.all([srv, px].map(x => new Promise(r => x.once('listening', r))));
  const s = await boot({ MONITOR_MS: '250' }), a = client(s.base); await setup(a);
  const wait = async (f, ms = 6000) => { const t = Date.now(); while (!f()) { if (Date.now() - t > ms) return false; await new Promise(r => setTimeout(r, 50)); } return true; };
  try {
    await a.post('/api/services', { type: 'qbittorrent', name: 'qB', url: `http://127.0.0.1:${srv.address().port}/qbittorrent`, user: 'u', pass: 'p' });
    await a.post('/api/services', { type: 'plex', name: 'Plex', url: `http://127.0.0.1:${px.address().port}`, apiKey: 'k' });
    fake.state.upLimit = 5000000;   // your own limit: 40 Mbit/s
    assert.equal((await a.put('/api/fairshare', { on: true })).status, 400, 'needs the upload speed');
    await a.put('/api/throttle', { on: true });
    assert.equal((await a.put('/api/fairshare', { on: true, upMbps: 50 })).status, 200);
    assert.equal((await a.get('/api/throttle')).data.on, false, 'it replaces slowing downloads during streams');
    assert.equal((await a.put('/api/throttle', { on: true })).status, 400);
    assert.ok(await wait(() => pxs.prefs.WanTotalMaxUploadRate === '45000'), 'Plex told 90% of 50 Mbit/s');
    // Two remote streams of 8 and 12 Mbit/s: seeding kept to 45 − 23 = 22 Mbit/s = 2,750,000 bytes/s.
    const sess = (id, kbps, where) => ({ type: 'movie', title: 'F', Session: { id, bandwidth: kbps, location: where }, User: { id: '7', title: 'x' }, Player: { state: 'playing' }, Media: [{}] });
    pxs.sessions = [sess('1', 8000, 'wan'), sess('2', 12000, 'wan'), sess('3', 20000, 'lan')];
    assert.ok(await wait(() => fake.state.upLimit === 2750000), 'upload limit: ' + fake.state.upLimit);
    let r = await a.get('/api/fairshare'); assert.equal(r.data.streams, 20000); assert.equal(Math.round(r.data.limit), 22000);
    // Streams over: your own limit back.
    pxs.sessions = [sess('3', 20000, 'lan')];
    assert.ok(await wait(() => fake.state.upLimit === 5000000), 'back to your own: ' + fake.state.upLimit);
    // Off: Plex's setting back too.
    assert.equal((await a.put('/api/fairshare', { on: false })).status, 200);
    assert.ok(await wait(() => pxs.prefs.WanTotalMaxUploadRate === '0'), 'Plex back: ' + pxs.prefs.WanTotalMaxUploadRate);
  } finally { await s.stop(); srv.close(); px.close(); }
});
